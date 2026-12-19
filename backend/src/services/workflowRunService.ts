import { Types } from 'mongoose';
import { ProjectModel } from '@/models/Project';
import type { RecordId } from '@/models/recordId';
import { WorkflowDefinition, WorkflowModel, WORKFLOW_TEMPLATE_TOKEN } from '@/models/Workflow';
import { getEnvironment } from '@/config/environment';
import {
  PUBLISHED_WORKFLOW_RUN, WorkflowRunModel, WORKFLOW_RUN_ACTIVE_OWNER_INDEX_NAME, WORKFLOW_RUN_ACTIVE_STATUSES, WORKFLOW_RUN_MAX_PER_OWNER,
  WORKFLOW_RUN_QUOTA_INDEX_NAME, WorkflowRunStatus, WorkflowRunTimelineType,
} from '@/models/WorkflowRun';
import { AiProviderClient, AiStreamEvent, AiUsage } from '@/services/ai/types';
import { AiProviderError } from '@/services/ai/errors';
import { getAiProvider } from '@/services/aiProvider';
import { ProjectError } from './projectService';
import { WorkflowError, WorkflowRecord, WorkflowService, normalizeWorkflowDefinition, workflowService } from './workflowService';
import { releaseWorkflowExecutionLease, tryAcquireWorkflowExecutionLease } from './workflowExecutionLease';
import { beginWorkflowExecution, renewWorkflowExecution, freshWorkflowExecutionFilter, recoverExpiredWorkflowExecutions } from './workflowRunHeartbeat';
import { monitorWorkflowExecution, WORKFLOW_EXECUTION_LEASE_MS } from './workflowExecutionMonitor';

export const WORKFLOW_RUN_LIMITS = Object.freeze({
  inputBytes: 16 * 1024,
  renderedPromptBytes: 32 * 1024,
  outputBytes: 256 * 1024,
  list: 50,
  ownerRetention: WORKFLOW_RUN_MAX_PER_OWNER,
  ownerConcurrency: 1,
});

export type WorkflowRunErrorCode =
  | 'INVALID_WORKFLOW_RUN_INPUT'
  | 'WORKFLOW_RUN_NOT_FOUND'
  | 'WORKFLOW_RUN_BUSY'
  | 'WORKFLOW_RUN_CONFLICT'
  | 'WORKFLOW_RUN_LIMIT_REACHED'
  | 'WORKFLOW_RUN_STORAGE_UNAVAILABLE'
  | 'WORKFLOW_PROVIDER_UNAVAILABLE'
  | 'WORKFLOW_TIMEOUT'
  | 'WORKFLOW_EXECUTION_FAILED'
  | 'WORKFLOW_OUTPUT_LIMIT'
  | 'WORKFLOW_INTERRUPTED';

export class WorkflowRunError extends Error {
  readonly isOperational = true;
  constructor(message: string, readonly code: WorkflowRunErrorCode, readonly statusCode: number) {
    super(message);
    this.name = 'WorkflowRunError';
  }
}

export interface WorkflowRunTimeline {
  sequence: number;
  type: WorkflowRunTimelineType;
  timestamp: Date;
  provider?: string;
  model?: string;
  code?: string;
}

export interface WorkflowRunRecord {
  _id: RecordId;
  ownerId: RecordId;
  projectId?: RecordId;
  workflowId: RecordId;
  workflowSnapshot: { name: string; schemaVersion: 1; revision: number; definition: WorkflowDefinition };
  input: string;
  status: WorkflowRunStatus;
  provider?: string;
  model?: string;
  output: string;
  outputBytes: number;
  outputTruncated: boolean;
  usage?: AiUsage;
  finishReason?: 'stop' | 'length' | 'error' | 'unknown';
  error?: { code?: string; message?: string };
  timeline: WorkflowRunTimeline[];
  queuedAt: Date;
  startedAt?: Date;
  cancelRequestedAt?: Date;
  completedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export type WorkflowRunCreateData = Pick<WorkflowRunRecord,
  'ownerId' | 'projectId' | 'workflowId' | 'workflowSnapshot' | 'input' | 'status' | 'output'
  | 'outputBytes' | 'outputTruncated' | 'timeline' | 'queuedAt'>;
export type WorkflowRunChanges = Partial<Omit<WorkflowRunRecord,
  '_id' | 'ownerId' | 'workflowId' | 'projectId' | 'workflowSnapshot' | 'input' | 'queuedAt' | 'timeline'>>;

export interface WorkflowRunRepository {
  create(value: WorkflowRunCreateData): Promise<WorkflowRunRecord>;
  list(ownerId: string, workflowId: string, offset: number, limit: number): Promise<WorkflowRunRecord[]>;
  countByOwnerWorkflow(ownerId: string, workflowId: string): Promise<number>;
  findByOwnerWorkflowAndId(ownerId: string, workflowId: string, runId: string): Promise<WorkflowRunRecord | null>;
  countByOwner(ownerId: string): Promise<number>;
  deleteTerminalByOwnerWorkflowAndId(ownerId: string, workflowId: string, runId: string): Promise<WorkflowRunRecord | null>;
  beginExecution: typeof beginWorkflowExecution;
  renewExecution: typeof renewWorkflowExecution;
  transition(
    ownerId: string,
    runId: string,
    allowed: WorkflowRunStatus[],
    changes: WorkflowRunChanges,
    events?: WorkflowRunTimeline[],
    fence?: 'leased' | 'unclaimed'
  ): Promise<WorkflowRunRecord | null>;
  interruptActive(before: Date, completedAt: Date): Promise<number>;
}

interface PendingAdmission {
  _id: Types.ObjectId;
  workflowId: RecordId;
  ownerId: RecordId;
  status: 'queued';
  admissionPending: true;
}

async function publishWorkflowRun(pending: PendingAdmission, revision: number, projectId?: RecordId): Promise<WorkflowRunRecord> {
  try {
    // Change the same document that PATCH and DELETE compare after their history checks.
    const definition = await WorkflowModel.updateOne(
      { _id: pending.workflowId, ownerId: pending.ownerId, revision },
      { $set: { admissionVersion: pending._id } }, { timestamps: false }
    );
    if (!definition.matchedCount) {
      throw new WorkflowRunError('The workflow changed before admission.', 'WORKFLOW_RUN_CONFLICT', 409);
    }
    if (projectId) {
      // This conditional write orders admission against archive/restore on the same project.
      const project = await ProjectModel.updateOne(
        { _id: projectId, ownerId: pending.ownerId, status: 'active' },
        { $set: { status: 'active' } }, { timestamps: false }
      );
      if (!project.matchedCount) throw new WorkflowRunError('The project is no longer active.', 'WORKFLOW_RUN_CONFLICT', 409);
    }
    const run = await WorkflowRunModel.findOneAndUpdate(
      pending, { $unset: { admissionPending: 1 } }, { returnDocument: 'after' }
    ).lean<WorkflowRunRecord | null>();
    if (!run) throw new WorkflowRunError('The pending workflow run has expired.', 'WORKFLOW_RUN_CONFLICT', 409);
    return run;
  } catch (error) {
    // If publication committed but its acknowledgement was lost, this cannot delete public history.
    await WorkflowRunModel.deleteOne(pending);
    throw error;
  }
}

export const mongooseWorkflowRunRepository: WorkflowRunRepository = {
  async create(value) {
    // The provisional queued row reserves both owner limits while admission checks the definition.
    await WorkflowRunModel.init();
    const indexes = await WorkflowRunModel.collection.indexes();
    const index = indexes.find(item => item.name === WORKFLOW_RUN_QUOTA_INDEX_NAME);
    if (!index?.unique || index.key.ownerId !== 1 || index.key.quotaSlot !== 1
      || Object.keys(index.key).length !== 2
      || JSON.stringify(index.partialFilterExpression) !== JSON.stringify({ quotaSlot: { $type: 'number' } })) {
      throw new Error('Workflow run quota index is unavailable');
    }
    const activeIndex = indexes.find(item => item.name === WORKFLOW_RUN_ACTIVE_OWNER_INDEX_NAME);
    if (activeIndex?.unique !== true || JSON.stringify(activeIndex.key) !== JSON.stringify({ ownerId: 1 })
      || JSON.stringify(activeIndex.partialFilterExpression) !== JSON.stringify({ status: { $in: WORKFLOW_RUN_ACTIVE_STATUSES } })) {
      throw new Error('Workflow run active owner index is unavailable');
    }
    const legacy = await WorkflowRunModel.find({ ownerId: value.ownerId, quotaSlot: { $exists: false } })
      .select({ _id: 1 }).limit(WORKFLOW_RUN_MAX_PER_OWNER).lean();
    const occupied = await WorkflowRunModel.find({ ownerId: value.ownerId, quotaSlot: { $exists: true } })
      .select({ _id: 0, quotaSlot: 1 }).limit(WORKFLOW_RUN_MAX_PER_OWNER).lean();
    const used = new Set(occupied.map(row => row.quotaSlot));
    const pending: PendingAdmission | undefined = value.status === 'queued'
      ? { _id: new Types.ObjectId(), ownerId: value.ownerId, workflowId: value.workflowId, status: 'queued', admissionPending: true }
      : undefined;
    for (let slot = legacy.length; slot < WORKFLOW_RUN_MAX_PER_OWNER; slot++) {
      if (used.has(slot)) continue;
      let run: WorkflowRunRecord;
      try {
        run = await WorkflowRunModel.create({ ...value, ...pending, quotaSlot: slot }) as unknown as WorkflowRunRecord;
      } catch (error) {
        const duplicate = error as { code?: number; keyPattern?: Record<string, unknown> };
        if (duplicate?.code !== 11000) {
          if (pending) await WorkflowRunModel.deleteOne(pending);
          throw error;
        }
        if (!duplicate.keyPattern) throw error;
        const key = JSON.stringify(duplicate.keyPattern);
        const matching = indexes.filter(item => item.unique && JSON.stringify(item.key) === key);
        if (matching.length !== 1) throw error;
        if (matching[0].name === WORKFLOW_RUN_ACTIVE_OWNER_INDEX_NAME) {
          throw new WorkflowRunError('Only one workflow run may execute at a time for this user.', 'WORKFLOW_RUN_BUSY', 429);
        }
        if (matching[0].name !== WORKFLOW_RUN_QUOTA_INDEX_NAME) throw error;
        continue;
      }
      return pending ? publishWorkflowRun(pending, value.workflowSnapshot.revision, value.projectId) : run;
    }
    throw new WorkflowRunError('The saved workflow run limit has been reached.', 'WORKFLOW_RUN_LIMIT_REACHED', 409);
  },
  async list(ownerId, workflowId, offset, limit) {
    return WorkflowRunModel.find({ ownerId, workflowId, ...PUBLISHED_WORKFLOW_RUN }).sort({ createdAt: -1, _id: -1 })
      .skip(offset).limit(limit).lean() as unknown as Promise<WorkflowRunRecord[]>;
  },
  async countByOwnerWorkflow(ownerId, workflowId) { return WorkflowRunModel.countDocuments({ ownerId, workflowId, ...PUBLISHED_WORKFLOW_RUN }); },
  async findByOwnerWorkflowAndId(ownerId, workflowId, runId) {
    return WorkflowRunModel.findOne({ _id: runId, ownerId, workflowId, ...PUBLISHED_WORKFLOW_RUN }).lean() as unknown as Promise<WorkflowRunRecord | null>;
  },
  async countByOwner(ownerId) { return WorkflowRunModel.countDocuments({ ownerId }); },
  async deleteTerminalByOwnerWorkflowAndId(ownerId, workflowId, runId) {
    return WorkflowRunModel.findOneAndDelete({
      _id: runId, ownerId, workflowId, ...PUBLISHED_WORKFLOW_RUN,
      status: { $in: ['succeeded', 'failed', 'cancelled', 'timed_out', 'output_limit', 'interrupted'] },
    }).lean() as unknown as Promise<WorkflowRunRecord | null>;
  },
  beginExecution: beginWorkflowExecution,
  renewExecution: renewWorkflowExecution,
  async transition(ownerId, runId, allowed, changes, events = [], fence) {
    const lease = fence === 'leased' ? freshWorkflowExecutionFilter()
      : fence === 'unclaimed' ? { executionLeaseUntil: { $exists: false } } : {};
    return WorkflowRunModel.findOneAndUpdate(
      { _id: runId, ownerId, status: { $in: allowed }, ...PUBLISHED_WORKFLOW_RUN, ...lease },
      { $set: changes, ...(fence ? { $unset: { executionLeaseUntil: 1 } } : {}),
        ...(events.length ? { $push: { timeline: { $each: events, $slice: -50 } } } : {}) },
      { returnDocument: 'after', runValidators: true }
    ).lean() as unknown as Promise<WorkflowRunRecord | null>;
  },
  interruptActive: recoverExpiredWorkflowExecutions,
};

export interface PublicWorkflowRun {
  id: string;
  workflowId: string;
  projectId?: string;
  status: WorkflowRunStatus;
  workflow: { name: string; revision: number; requestedModel: string; temperature: number };
  provider?: string;
  model?: string;
  usage?: AiUsage;
  finishReason?: string;
  outputBytes: number;
  outputTruncated: boolean;
  error?: { code: string; message: string };
  queuedAt: Date;
  startedAt?: Date;
  cancelRequestedAt?: Date;
  completedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
  input?: string;
  output?: string;
  timeline?: WorkflowRunTimeline[];
}

export interface PublicWorkflowRunPage {
  runs: PublicWorkflowRun[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

function llmConfig(definition: WorkflowDefinition): { model: string; temperature: number } {
  const node = definition.nodes[2];
  if (node.type !== 'llm') throw new WorkflowRunError('The workflow definition is invalid.', 'WORKFLOW_RUN_CONFLICT', 409);
  return node.config;
}

function promptConfig(definition: WorkflowDefinition): { template: string; systemPrompt: string } {
  const node = definition.nodes[1];
  if (node.type !== 'prompt') throw new WorkflowRunError('The workflow definition is invalid.', 'WORKFLOW_RUN_CONFLICT', 409);
  return node.config;
}

function serializeRun(record: WorkflowRunRecord, detail: boolean): PublicWorkflowRun {
  const requested = llmConfig(record.workflowSnapshot.definition);
  return {
    id: String(record._id), workflowId: String(record.workflowId),
    ...(record.projectId ? { projectId: String(record.projectId) } : {}), status: record.status,
    workflow: {
      name: record.workflowSnapshot.name, revision: record.workflowSnapshot.revision,
      requestedModel: requested.model, temperature: requested.temperature,
    },
    ...(record.provider ? { provider: record.provider } : {}), ...(record.model ? { model: record.model } : {}),
    ...(record.usage ? { usage: record.usage } : {}), ...(record.finishReason ? { finishReason: record.finishReason } : {}),
    outputBytes: record.outputBytes, outputTruncated: record.outputTruncated,
    ...(record.error?.code && record.error.message ? { error: { code: record.error.code, message: record.error.message } } : {}),
    queuedAt: record.queuedAt, ...(record.startedAt ? { startedAt: record.startedAt } : {}),
    ...(record.cancelRequestedAt ? { cancelRequestedAt: record.cancelRequestedAt } : {}),
    ...(record.completedAt ? { completedAt: record.completedAt } : {}),
    ...(record.createdAt ? { createdAt: record.createdAt } : {}), ...(record.updatedAt ? { updatedAt: record.updatedAt } : {}),
    ...(detail ? { input: record.input, output: record.output, timeline: [...record.timeline].sort((left, right) => left.sequence - right.sequence) } : {}),
  };
}

function requireObjectId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) {
    throw new WorkflowRunError(`${label} is invalid.`, 'INVALID_WORKFLOW_RUN_INPUT', 400);
  }
  return value.toLowerCase();
}

function requirePage(value: unknown): number {
  if (value === undefined || value === null || value === '') return 1;
  const page = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  const maximumPage = Math.ceil(WORKFLOW_RUN_LIMITS.ownerRetention / WORKFLOW_RUN_LIMITS.list);
  if (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1 || page > maximumPage) {
    throw new WorkflowRunError(`Workflow run page must be an integer from 1 to ${maximumPage}.`, 'INVALID_WORKFLOW_RUN_INPUT', 400);
  }
  return page;
}

export function validateWorkflowRunInput(value: unknown): { input: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new WorkflowRunError('Workflow run input must be a JSON object.', 'INVALID_WORKFLOW_RUN_INPUT', 400);
  }
  const request = value as Record<string, unknown>;
  if (Object.keys(request).some((key) => key !== 'input') || typeof request.input !== 'string') {
    throw new WorkflowRunError('Workflow run input must contain only an input string.', 'INVALID_WORKFLOW_RUN_INPUT', 400);
  }
  const input = request.input.normalize('NFC').trim();
  const unsafe = [...input].some((character) => {
    const point = character.codePointAt(0) ?? 0;
    return point === 0xfffd || /\p{Cf}/u.test(character)
      || (point < 32 && point !== 9 && point !== 10) || (point >= 127 && point <= 159);
  });
  if (!input || Buffer.byteLength(input, 'utf8') > WORKFLOW_RUN_LIMITS.inputBytes || unsafe) {
    throw new WorkflowRunError('Workflow input must contain 1 to 16384 safe UTF-8 bytes.', 'INVALID_WORKFLOW_RUN_INPUT', 400);
  }
  return { input };
}

function renderPrompt(definition: WorkflowDefinition, input: string): string {
  const prompt = promptConfig(definition).template.split(WORKFLOW_TEMPLATE_TOKEN).join(input);
  if (Buffer.byteLength(prompt, 'utf8') > WORKFLOW_RUN_LIMITS.renderedPromptBytes) {
    throw new WorkflowRunError('The rendered workflow prompt exceeds 32768 UTF-8 bytes.', 'INVALID_WORKFLOW_RUN_INPUT', 413);
  }
  return prompt;
}

function normalizeUsage(value: AiUsage | undefined): AiUsage | undefined {
  if (!value) return undefined;
  const output: AiUsage = {};
  for (const key of ['inputTokens', 'outputTokens', 'totalTokens', 'totalDurationMs', 'loadDurationMs'] as const) {
    const item = value[key];
    if (item !== undefined && Number.isFinite(item) && item >= 0) {
      const maximum = key === 'totalTokens' ? 200_000_000
        : key === 'inputTokens' || key === 'outputTokens' ? 100_000_000 : 86_400_000;
      output[key] = Math.min(Math.floor(item), maximum);
    }
  }
  return Object.keys(output).length ? output : undefined;
}

function safeRuntimeLabel(value: unknown, maximum: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const normalized = value.normalize('NFC').trim();
  const unsafe = [...normalized].some((character) => character.codePointAt(0) === 0xfffd || /[\p{Cc}\p{Cf}]/u.test(character));
  return normalized && Buffer.byteLength(normalized, 'utf8') <= maximum && !unsafe ? normalized : fallback;
}

interface ActiveRun { ownerId: string; controller: AbortController; cancelRequested: boolean; timedOut: boolean; outputLimit: boolean }
export interface PreparedWorkflowRun { ownerId: string; workflow: WorkflowRecord; input: string; renderedPrompt: string }
export type WorkflowRunStreamEvent =
  | { type: 'run'; run: PublicWorkflowRun }
  | { type: 'start'; runId: string; provider: string; model: string }
  | { type: 'delta'; runId: string; content: string }
  | { type: 'usage'; runId: string; usage: AiUsage }
  | { type: 'completed'; run: PublicWorkflowRun };

const TERMINAL = new Set<WorkflowRunStatus>(['succeeded', 'failed', 'cancelled', 'timed_out', 'output_limit', 'interrupted']);

export class WorkflowRunService {
  private readonly activeByRun = new Map<string, ActiveRun>();
  private readonly activeByOwner = new Map<string, string>();

  constructor(
    private readonly repository: WorkflowRunRepository = mongooseWorkflowRunRepository,
    private readonly workflows: Pick<WorkflowService, 'getRecord' | 'getDeletableRecord' | 'getActiveRecord'> = workflowService,
    private readonly provider: () => AiProviderClient = getAiProvider,
    private readonly timeoutMs = 30_000,
    private readonly now: () => Date = () => new Date()
  ) {}

  async prepare(ownerIdValue: unknown, workflowIdValue: unknown, inputValue: unknown): Promise<PreparedWorkflowRun> {
    const ownerId = requireObjectId(ownerIdValue, 'Owner id');
    const workflowId = requireObjectId(workflowIdValue, 'Workflow id');
    const input = validateWorkflowRunInput(inputValue).input;
    const workflow = await this.workflows.getActiveRecord(ownerId, workflowId);
    const definition = normalizeWorkflowDefinition(workflow.definition);
    if (this.activeByOwner.has(ownerId)) {
      throw new WorkflowRunError('Only one workflow run may execute at a time for this user.', 'WORKFLOW_RUN_BUSY', 429);
    }
    return { ownerId, workflow, input, renderedPrompt: renderPrompt(definition, input) };
  }

  async execute(
    prepared: PreparedWorkflowRun,
    onEvent: (event: WorkflowRunStreamEvent) => void,
    externalSignal?: AbortSignal
  ): Promise<PublicWorkflowRun> {
    if (this.activeByOwner.has(prepared.ownerId)) {
      throw new WorkflowRunError('Only one workflow run may execute at a time for this user.', 'WORKFLOW_RUN_BUSY', 429);
    }
    const workflowId = String(prepared.workflow._id);
    if (!tryAcquireWorkflowExecutionLease(prepared.ownerId, workflowId)) {
      throw new WorkflowRunError('The workflow is currently being changed or executed.', 'WORKFLOW_RUN_CONFLICT', 409);
    }
    this.activeByOwner.set(prepared.ownerId, 'pending');
    let executionWorkflow: WorkflowRecord;
    let definition: WorkflowDefinition;
    let renderedPrompt: string;
    try {
      executionWorkflow = await this.workflows.getActiveRecord(prepared.ownerId, workflowId);
      definition = normalizeWorkflowDefinition(executionWorkflow.definition);
      renderedPrompt = renderPrompt(definition, prepared.input);
    } catch (error) {
      this.activeByOwner.delete(prepared.ownerId);
      releaseWorkflowExecutionLease(prepared.ownerId, workflowId);
      if (error instanceof WorkflowError && error.code === 'WORKFLOW_STORAGE_UNAVAILABLE') {
        throw new WorkflowRunError('Workflow storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503);
      }
      if (error instanceof WorkflowError || error instanceof ProjectError || error instanceof WorkflowRunError) {
        throw new WorkflowRunError('The workflow is no longer available for execution.', 'WORKFLOW_RUN_CONFLICT', 409);
      }
      throw new WorkflowRunError('Workflow run storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503);
    }
    let ownerRunCount: number;
    try { ownerRunCount = await this.repository.countByOwner(prepared.ownerId); }
    catch {
      this.activeByOwner.delete(prepared.ownerId);
      releaseWorkflowExecutionLease(prepared.ownerId, workflowId);
      throw new WorkflowRunError('Workflow run storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503);
    }
    if (ownerRunCount >= WORKFLOW_RUN_LIMITS.ownerRetention) {
      this.activeByOwner.delete(prepared.ownerId);
      releaseWorkflowExecutionLease(prepared.ownerId, workflowId);
      throw new WorkflowRunError('The saved workflow run limit has been reached. Delete terminal runs before starting another.', 'WORKFLOW_RUN_LIMIT_REACHED', 409);
    }
    const queuedAt = this.now();
    let run: WorkflowRunRecord;
    try {
      run = await this.repository.create({
        ownerId: prepared.ownerId, ...(executionWorkflow.projectId ? { projectId: executionWorkflow.projectId } : {}),
        workflowId: executionWorkflow._id,
        workflowSnapshot: {
          name: executionWorkflow.name, schemaVersion: 1, revision: executionWorkflow.revision,
          definition: normalizeWorkflowDefinition(definition),
        },
        input: prepared.input, status: 'queued', output: '', outputBytes: 0, outputTruncated: false,
        timeline: [{ sequence: 1, type: 'created', timestamp: queuedAt }], queuedAt,
      });
    } catch (error) {
      this.activeByOwner.delete(prepared.ownerId);
      releaseWorkflowExecutionLease(prepared.ownerId, workflowId);
      if (error instanceof WorkflowRunError) throw error;
      throw new WorkflowRunError('Workflow run storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503);
    }

    const runId = String(run._id);
    this.activeByOwner.set(prepared.ownerId, runId);
    const active: ActiveRun = { ownerId: prepared.ownerId, controller: new AbortController(), cancelRequested: false, timedOut: false, outputLimit: false };
    this.activeByRun.set(runId, active);
    const externalAbort = (): void => { active.cancelRequested = true; active.controller.abort(); };
    const timer = setTimeout(() => { active.timedOut = true; active.controller.abort(); }, this.timeoutMs);
    timer.unref();
    let output = '';
    let providerId = 'configured';
    const requested = llmConfig(definition);
    const prompt = promptConfig(definition);
    let actualModel = requested.model;
    let usage: AiUsage | undefined;
    let finishReason: 'stop' | 'length' | 'error' | 'unknown' = 'unknown';
    let selectedAt: Date | undefined;
    let acceptingProviderEvents = true;
    let monitor: ReturnType<typeof monitorWorkflowExecution> | undefined;

    try {
      onEvent({ type: 'run', run: serializeRun(run, true) });
      if (externalSignal?.aborted) externalAbort();
      else externalSignal?.addEventListener('abort', externalAbort, { once: true });
      const startedAt = this.now();
      const sentAt = performance.now();
      const started = await this.repository.beginExecution(prepared.ownerId, runId, startedAt, WORKFLOW_EXECUTION_LEASE_MS);
      if (!started) throw new WorkflowRunError('The workflow run changed before execution.', 'WORKFLOW_RUN_CONFLICT', 409);
      monitor = monitorWorkflowExecution(sentAt,
        () => this.repository.renewExecution(prepared.ownerId, runId, WORKFLOW_EXECUTION_LEASE_MS),
        () => active.controller.abort());
      if (!monitor.valid() || active.controller.signal.aborted) throw new Error('Execution stopped before provider start');
      const provider = this.provider();
      providerId = safeRuntimeLabel(provider.id, 100, 'configured');
      const providerRequest = provider.chatStream({
        model: requested.model,
        messages: [{ role: 'system', content: prompt.systemPrompt }, { role: 'user', content: renderedPrompt }],
        temperature: requested.temperature,
      }, (event: AiStreamEvent) => {
        if (!acceptingProviderEvents || !monitor?.valid() || active.controller.signal.aborted) return;
        providerId = safeRuntimeLabel(event.provider, 100, providerId);
        actualModel = safeRuntimeLabel(event.model, 200, actualModel);
        if (event.type === 'start') {
          selectedAt = this.now();
          onEvent({ type: 'start', runId, provider: providerId, model: actualModel });
        } else if (event.type === 'delta') {
          if (typeof event.content !== 'string') return;
          const next = output + event.content;
          if (Buffer.byteLength(next, 'utf8') > WORKFLOW_RUN_LIMITS.outputBytes) {
            active.outputLimit = true;
            active.controller.abort();
            throw new WorkflowRunError('Workflow output exceeded 256 KiB.', 'WORKFLOW_OUTPUT_LIMIT', 413);
          }
          output = next;
          onEvent({ type: 'delta', runId, content: event.content });
        } else if (event.type === 'usage') {
          usage = normalizeUsage(event.usage);
          if (usage) onEvent({ type: 'usage', runId, usage });
        } else if (event.type === 'done') {
          usage = normalizeUsage(event.usage) ?? usage;
          finishReason = event.finishReason;
        }
      }, { signal: active.controller.signal });
      void providerRequest.catch(() => undefined);
      let rejectAbort!: (error: WorkflowRunError) => void;
      const aborted = new Promise<void>((_resolve, reject) => { rejectAbort = reject; });
      const abortRace = (): void => rejectAbort(new WorkflowRunError('The workflow run was stopped.', 'WORKFLOW_RUN_CONFLICT', 409));
      if (active.controller.signal.aborted) abortRace();
      else active.controller.signal.addEventListener('abort', abortRace, { once: true });
      try { await Promise.race([providerRequest, aborted]); }
      finally { active.controller.signal.removeEventListener('abort', abortRace); }

      acceptingProviderEvents = false;
      if (!monitor.valid()) throw new WorkflowRunError('Workflow execution lease lost.', 'WORKFLOW_INTERRUPTED', 409);
      if (active.cancelRequested) throw new WorkflowRunError('Workflow run was cancelled.', 'WORKFLOW_RUN_CONFLICT', 409);
      if (active.timedOut) throw new WorkflowRunError('Workflow run timed out.', 'WORKFLOW_TIMEOUT', 408);
      if (active.outputLimit) throw new WorkflowRunError('Workflow output exceeded 256 KiB.', 'WORKFLOW_OUTPUT_LIMIT', 413);
      const completedAt = this.now();
      const events: WorkflowRunTimeline[] = [
        ...(selectedAt ? [{ sequence: 3, type: 'provider_selected' as const, timestamp: selectedAt, provider: providerId, model: actualModel }] : []),
        { sequence: selectedAt ? 4 : 3, type: 'completed', timestamp: completedAt },
      ];
      const completed = await this.transition(prepared.ownerId, runId, ['running'], {
        status: 'succeeded', provider: providerId, model: actualModel, output,
        outputBytes: Buffer.byteLength(output, 'utf8'), outputTruncated: false,
        ...(usage ? { usage } : {}), finishReason, completedAt,
      }, events, 'leased');
      if (!completed) throw new WorkflowRunError('The workflow run changed before completion.', 'WORKFLOW_RUN_CONFLICT', 409);
      const result = serializeRun(completed, true);
      onEvent({ type: 'completed', run: result });
      return result;
    } catch (error) {
      acceptingProviderEvents = false;
      const completedAt = this.now();
      active.controller.abort();
      const fence = monitor ? 'leased' : 'unclaimed';
      const leaseLost = monitor && !monitor.valid();
      const classification = active.outputLimit
        ? { status: 'output_limit' as const, code: 'WORKFLOW_OUTPUT_LIMIT', message: 'Workflow output exceeded the 256 KiB limit.' }
        : active.timedOut
          ? { status: 'timed_out' as const, code: 'WORKFLOW_TIMEOUT', message: 'The workflow run timed out.' }
          : active.cancelRequested
            ? { status: 'cancelled' as const, code: undefined, message: undefined }
            : leaseLost
              ? { status: 'interrupted' as const, code: 'WORKFLOW_INTERRUPTED', message: 'The workflow execution lease was lost.' }
            : error instanceof AiProviderError && error.code === 'REQUEST_TIMEOUT'
              ? { status: 'timed_out' as const, code: 'WORKFLOW_TIMEOUT', message: 'The workflow run timed out.' }
              : error instanceof AiProviderError && error.code === 'PROVIDER_UNAVAILABLE'
                ? { status: 'failed' as const, code: 'WORKFLOW_PROVIDER_UNAVAILABLE', message: 'The configured AI provider is unavailable.' }
                : { status: 'failed' as const, code: 'WORKFLOW_EXECUTION_FAILED', message: 'The workflow run failed.' };
      const terminalValues = { provider: providerId, model: actualModel, output,
        outputBytes: Buffer.byteLength(output, 'utf8'), outputTruncated: active.outputLimit,
        ...(usage ? { usage } : {}), finishReason: 'error' as const, completedAt };
      const providerEvents: WorkflowRunTimeline[] = selectedAt
        ? [{ sequence: 3, type: 'provider_selected', timestamp: selectedAt, provider: providerId, model: actualModel }] : [];
      const terminal = await this.transition(prepared.ownerId, runId, [monitor ? 'running' : 'queued'], {
        ...terminalValues, status: classification.status,
        ...(classification.code && classification.message ? { error: { code: classification.code, message: classification.message } } : {}),
      }, [...providerEvents, { sequence: 50, type: classification.status === 'cancelled' ? 'cancelled' : 'failed',
        timestamp: completedAt, ...(classification.code ? { code: classification.code } : {}) }], fence);
      if (!terminal) {
        // A peer can commit a cancellation before any success, timeout or
        // failure publishes. Only the executor finalizes that request.
        const cancelled = await this.transition(prepared.ownerId, runId, ['cancel-requested'], {
          ...terminalValues, status: 'cancelled',
        }, [...providerEvents, { sequence: 50, type: 'cancelled', timestamp: completedAt }], fence);
        if (cancelled) throw new WorkflowRunError('Workflow run was cancelled.', 'WORKFLOW_RUN_CONFLICT', 409);
        const latest = await this.getRecord(prepared.ownerId, workflowId, runId);
        if (latest.status === 'interrupted' || (monitor && !monitor.valid())) {
          throw new WorkflowRunError('The workflow execution lease was lost.', 'WORKFLOW_INTERRUPTED', 503);
        }
        throw new WorkflowRunError('The workflow run changed state concurrently.', 'WORKFLOW_RUN_CONFLICT', 409);
      }
      if (classification.status === 'cancelled') throw new WorkflowRunError('Workflow run was cancelled.', 'WORKFLOW_RUN_CONFLICT', 409);
      throw new WorkflowRunError(
        classification.message ?? 'The workflow run failed.', classification.code as WorkflowRunErrorCode,
        classification.status === 'timed_out' ? 408 : classification.status === 'output_limit' ? 413 : 503
      );
    } finally {
      acceptingProviderEvents = false;
      monitor?.stop();
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', externalAbort);
      this.activeByRun.delete(runId);
      if (this.activeByOwner.get(prepared.ownerId) === runId) this.activeByOwner.delete(prepared.ownerId);
      releaseWorkflowExecutionLease(prepared.ownerId, workflowId);
    }
  }

  async list(ownerIdValue: unknown, workflowIdValue: unknown, pageValue?: unknown): Promise<PublicWorkflowRunPage> {
    const ownerId = requireObjectId(ownerIdValue, 'Owner id');
    const workflowId = requireObjectId(workflowIdValue, 'Workflow id');
    const page = requirePage(pageValue);
    await this.workflows.getRecord(ownerId, workflowId);
    try {
      const [records, total] = await Promise.all([
        this.repository.list(ownerId, workflowId, (page - 1) * WORKFLOW_RUN_LIMITS.list, WORKFLOW_RUN_LIMITS.list),
        this.repository.countByOwnerWorkflow(ownerId, workflowId),
      ]);
      return {
        runs: records.map((run) => serializeRun(run, false)),
        pagination: { page, pageSize: WORKFLOW_RUN_LIMITS.list, total, totalPages: Math.max(1, Math.ceil(total / WORKFLOW_RUN_LIMITS.list)) },
      };
    } catch { throw new WorkflowRunError('Workflow run storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503); }
  }

  async get(ownerIdValue: unknown, workflowIdValue: unknown, runIdValue: unknown): Promise<PublicWorkflowRun> {
    return serializeRun(await this.getRecord(ownerIdValue, workflowIdValue, runIdValue), true);
  }

  async cancel(ownerIdValue: unknown, workflowIdValue: unknown, runIdValue: unknown): Promise<{ run: PublicWorkflowRun; idempotent: boolean }> {
    const ownerId = requireObjectId(ownerIdValue, 'Owner id');
    const workflowId = requireObjectId(workflowIdValue, 'Workflow id');
    const runId = requireObjectId(runIdValue, 'Workflow run id');
    const current = await this.getRecord(ownerId, workflowId, runId);
    if (TERMINAL.has(current.status) || current.status === 'cancel-requested') return { run: serializeRun(current, true), idempotent: true };
    const timestamp = this.now();
    const requested = await this.transition(ownerId, runId, ['queued', 'running'], {
      status: 'cancel-requested', cancelRequestedAt: timestamp,
    }, [{ sequence: 49, type: 'cancel_requested', timestamp }]);
    if (!requested) {
      const latest = await this.getRecord(ownerId, workflowId, runId);
      if (TERMINAL.has(latest.status) || latest.status === 'cancel-requested') return { run: serializeRun(latest, true), idempotent: true };
      throw new WorkflowRunError('The workflow run changed state concurrently.', 'WORKFLOW_RUN_CONFLICT', 409);
    }
    const active = this.activeByRun.get(runId);
    if (active) {
      active.cancelRequested = true;
      active.controller.abort();
    }
    return { run: serializeRun(requested, true), idempotent: false };
  }

  async delete(ownerIdValue: unknown, workflowIdValue: unknown, runIdValue: unknown): Promise<{ runId: string; deleted: true }> {
    const ownerId = requireObjectId(ownerIdValue, 'Owner id');
    const workflowId = requireObjectId(workflowIdValue, 'Workflow id');
    const runId = requireObjectId(runIdValue, 'Workflow run id');
    await this.workflows.getDeletableRecord(ownerId, workflowId);
    const current = await this.getRecord(ownerId, workflowId, runId);
    if (!TERMINAL.has(current.status)) throw new WorkflowRunError('Only terminal workflow runs can be deleted.', 'WORKFLOW_RUN_CONFLICT', 409);
    let deleted: WorkflowRunRecord | null;
    try { deleted = await this.repository.deleteTerminalByOwnerWorkflowAndId(ownerId, workflowId, runId); }
    catch { throw new WorkflowRunError('Workflow run storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503); }
    if (!deleted) throw new WorkflowRunError('The workflow run changed state concurrently.', 'WORKFLOW_RUN_CONFLICT', 409);
    return { runId, deleted: true };
  }

  async recoverInterrupted(maxAgeMs = Math.max(this.timeoutMs * 2, 60_000)): Promise<number> {
    const now = this.now();
    try { return await this.repository.interruptActive(new Date(now.getTime() - maxAgeMs), now); }
    catch { throw new WorkflowRunError('Workflow run recovery could not access storage.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503); }
  }

  private async getRecord(ownerIdValue: unknown, workflowIdValue: unknown, runIdValue: unknown): Promise<WorkflowRunRecord> {
    const ownerId = requireObjectId(ownerIdValue, 'Owner id');
    const workflowId = requireObjectId(workflowIdValue, 'Workflow id');
    const runId = requireObjectId(runIdValue, 'Workflow run id');
    await this.workflows.getRecord(ownerId, workflowId);
    let run: WorkflowRunRecord | null;
    try { run = await this.repository.findByOwnerWorkflowAndId(ownerId, workflowId, runId); }
    catch { throw new WorkflowRunError('Workflow run storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503); }
    if (!run) throw new WorkflowRunError('Workflow run not found.', 'WORKFLOW_RUN_NOT_FOUND', 404);
    return run;
  }

  private async transition(
    ownerId: string,
    runId: string,
    allowed: WorkflowRunStatus[],
    changes: WorkflowRunChanges,
    events?: WorkflowRunTimeline[],
    fence?: 'leased' | 'unclaimed'
  ): Promise<WorkflowRunRecord | null> {
    try { return await this.repository.transition(ownerId, runId, allowed, changes, events, fence); }
    catch { throw new WorkflowRunError('Workflow run storage is unavailable.', 'WORKFLOW_RUN_STORAGE_UNAVAILABLE', 503); }
  }
}

export const workflowRunService = new WorkflowRunService(
  mongooseWorkflowRunRepository,
  workflowService,
  getAiProvider,
  getEnvironment().aiTimeoutMs
);
