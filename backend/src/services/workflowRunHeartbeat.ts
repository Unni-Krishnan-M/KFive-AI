import { PUBLISHED_WORKFLOW_RUN, WorkflowRunModel, WORKFLOW_RUN_ACTIVE_STATUSES } from '@/models/WorkflowRun';
import type { WorkflowRunRecord } from './workflowRunService';

export function freshWorkflowExecutionFilter() {
  return {
    executionLeaseUntil: { $type: 'date' as const },
    $expr: { $gt: ['$executionLeaseUntil', '$$NOW'] },
  };
}

export async function beginWorkflowExecution(
  ownerId: string, runId: string, startedAt: Date, ttlMs: number
): Promise<WorkflowRunRecord | null> {
  return WorkflowRunModel.findOneAndUpdate(
    { _id: runId, ownerId, status: 'queued', executionLeaseUntil: { $exists: false }, ...PUBLISHED_WORKFLOW_RUN },
    [{ $set: {
      status: 'running',
      startedAt,
      executionLeaseUntil: { $add: ['$$NOW', ttlMs] },
      updatedAt: '$$NOW',
      timeline: { $slice: [{ $concatArrays: ['$timeline', [{ sequence: 2, type: 'started', timestamp: startedAt }]] }, -50] },
    } }],
    { returnDocument: 'after', updatePipeline: true, timestamps: false }
  ).lean<WorkflowRunRecord | null>();
}

export async function renewWorkflowExecution(ownerId: string, runId: string, ttlMs: number): Promise<boolean> {
  const result = await WorkflowRunModel.updateOne(
    { _id: runId, ownerId, status: 'running', ...PUBLISHED_WORKFLOW_RUN, ...freshWorkflowExecutionFilter() },
    [{ $set: { executionLeaseUntil: { $add: ['$$NOW', ttlMs] }, updatedAt: '$$NOW' } }],
    { updatePipeline: true, timestamps: false }
  );
  return result.matchedCount === 1;
}

export async function recoverExpiredWorkflowExecutions(legacyBefore: Date, completedAt: Date): Promise<number> {
  const legacyGraceMs = completedAt.getTime() - legacyBefore.getTime();
  const stale = {
    updatedAt: { $type: 'date' as const },
    $expr: { $lt: ['$updatedAt', { $subtract: ['$$NOW', legacyGraceMs] }] },
  };
  // A crashed admission has no public history. Racing publication must still match the exact pending row.
  await WorkflowRunModel.deleteMany({ status: 'queued', admissionPending: true, ...stale });
  const result = await WorkflowRunModel.updateMany(
    {
      status: { $in: WORKFLOW_RUN_ACTIVE_STATUSES }, ...PUBLISHED_WORKFLOW_RUN,
      $or: [
        { executionLeaseUntil: { $type: 'date' }, $expr: { $lte: ['$executionLeaseUntil', '$$NOW'] } },
        { executionLeaseUntil: { $exists: false }, ...stale },
      ],
    },
    {
      $set: {
        status: 'interrupted', completedAt,
        error: { code: 'WORKFLOW_INTERRUPTED', message: 'The workflow run was interrupted before completion.' },
      },
      $unset: { executionLeaseUntil: 1 },
      $push: { timeline: { $each: [{ sequence: 50, type: 'failed', timestamp: completedAt, code: 'WORKFLOW_INTERRUPTED' }], $slice: -50 } },
    }
  );
  return result.modifiedCount;
}
