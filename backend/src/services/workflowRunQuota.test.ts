import { Types } from 'mongoose';
import { WorkflowModel } from '@/models/Workflow';
import { WorkflowRunModel, WORKFLOW_RUN_ACTIVE_OWNER_INDEX_NAME, WORKFLOW_RUN_QUOTA_INDEX_NAME } from '@/models/WorkflowRun';
import { mongooseWorkflowRunRepository, WorkflowRunCreateData } from './workflowRunService';

const ownerId = '64b000000000000000000001';
const data: WorkflowRunCreateData = {
  ownerId, workflowId: '64b000000000000000000201', input: 'fixture', status: 'succeeded',
  output: '', outputBytes: 0, outputTruncated: false, queuedAt: new Date(), timeline: [],
  workflowSnapshot: { name: 'Quota fixture', schemaVersion: 1, revision: 1, definition: {
    nodes: [
      { id: 'input', type: 'input', label: 'Input', position: { x: 0, y: 0 }, config: {} },
      { id: 'prompt', type: 'prompt', label: 'Prompt', position: { x: 320, y: 0 }, config: { template: '{{input}}', systemPrompt: 'Be concise.' } },
      { id: 'llm', type: 'llm', label: 'LLM', position: { x: 640, y: 0 }, config: { model: 'phi3', temperature: 0 } },
      { id: 'output', type: 'output', label: 'Output', position: { x: 960, y: 0 }, config: {} },
    ],
    edges: [
      { id: 'input-to-prompt', source: 'input', target: 'prompt' },
      { id: 'prompt-to-llm', source: 'prompt', target: 'llm' },
      { id: 'llm-to-output', source: 'llm', target: 'output' },
    ],
  },
} };
const index = { name: WORKFLOW_RUN_QUOTA_INDEX_NAME, unique: true, key: { ownerId: 1, quotaSlot: 1 },
  partialFilterExpression: { quotaSlot: { $type: 'number' } } };
const activeOwnerIndex = { name: WORKFLOW_RUN_ACTIVE_OWNER_INDEX_NAME, unique: true, key: { ownerId: 1 },
  partialFilterExpression: { status: { $in: ['queued', 'running', 'cancel-requested'] } } };

describe('atomic workflow run quota admission', () => {
  afterEach(() => jest.restoreAllMocks());
  function setup(legacy = 0, slots: number[] = []) {
    jest.spyOn(WorkflowRunModel, 'init').mockResolvedValue(undefined as any);
    const indexes = jest.spyOn(WorkflowRunModel.collection, 'indexes').mockResolvedValue([index, activeOwnerIndex]);
    const find = jest.spyOn(WorkflowRunModel, 'find').mockImplementation((filter?: any) => ({
      select: () => ({ limit: () => ({ lean: async () => filter.quotaSlot.$exists
        ? slots.map(quotaSlot => ({ quotaSlot })) : Array.from({ length: legacy }, () => ({ _id: 'legacy' })) }) }),
    }) as any);
    const create = jest.spyOn(WorkflowRunModel, 'create').mockImplementation(async (row: any) => row);
    return { indexes, find, create };
  }

  it('reserves legacy capacity and retries only slot contention', async () => {
    const { create } = setup(497, [497]);
    create.mockRejectedValueOnce({ code: 11000, keyPattern: { ownerId: 1, quotaSlot: 1 } });
    await expect(mongooseWorkflowRunRepository.create(data)).resolves.toMatchObject({ quotaSlot: 499 });
    expect(create.mock.calls.map(args => (args[0] as any).quotaSlot)).toEqual([498, 499]);
  });

  it.each([500, 501])('preserves %i legacy workflows and rejects new admissions', async legacy => {
    const { create } = setup(legacy);
    await expect(mongooseWorkflowRunRepository.create(data)).rejects.toMatchObject({ code: 'WORKFLOW_RUN_LIMIT_REACHED', statusCode: 409 });
    expect(create).not.toHaveBeenCalled();
  });

  it('counts slots across every project and status and rejects a full owner', async () => {
    const { create, find } = setup(0, Array.from({ length: 500 }, (_, i) => i));
    await expect(mongooseWorkflowRunRepository.create(data)).rejects.toMatchObject({ code: 'WORKFLOW_RUN_LIMIT_REACHED' });
    expect(create).not.toHaveBeenCalled();
    expect(find).toHaveBeenCalledWith({ ownerId, quotaSlot: { $exists: true } });
  });

  it('returns the busy error on an active-owner conflict without consuming another slot', async () => {
    const { create } = setup();
    create.mockRejectedValueOnce({ code: 11000, keyPattern: { ownerId: 1 } });
    await expect(mongooseWorkflowRunRepository.create({ ...data, status: 'queued' })).rejects.toMatchObject({ code: 'WORKFLOW_RUN_BUSY', statusCode: 429 });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('reserves a hidden slot, checks the snapshot revision and publishes the same queued run', async () => {
    const { create } = setup();
    const bump = jest.spyOn(WorkflowModel, 'updateOne').mockResolvedValue({ matchedCount: 1 } as any);
    const published = { ...data, status: 'queued' };
    const publish = jest.spyOn(WorkflowRunModel, 'findOneAndUpdate').mockReturnValue({ lean: async () => published } as any);
    await expect(mongooseWorkflowRunRepository.create({ ...data, status: 'queued' })).resolves.toEqual(published);
    const pending = create.mock.calls[0][0] as any;
    expect(pending).toMatchObject({ _id: expect.any(Types.ObjectId), ownerId, workflowId: data.workflowId,
      status: 'queued', admissionPending: true, quotaSlot: 0 });
    expect(bump).toHaveBeenCalledWith({ _id: data.workflowId, ownerId, revision: data.workflowSnapshot.revision },
      { $set: { admissionVersion: pending._id } }, { timestamps: false });
    expect(publish).toHaveBeenCalledWith({
      _id: pending._id, ownerId, workflowId: data.workflowId, status: 'queued', admissionPending: true,
    }, { $unset: { admissionPending: 1 } }, { returnDocument: 'after' });
  });

  it.each(['lost insert reply', 'changed definition', 'lost publish reply', 'expired row'])(
    'cleans only the exact pending run after %s', async failure => {
      const { create } = setup();
      const storageError = new Error('write acknowledgement lost');
      if (failure === 'lost insert reply') create.mockRejectedValueOnce(storageError);
      const bump = jest.spyOn(WorkflowModel, 'updateOne').mockResolvedValue({ matchedCount: failure === 'changed definition' ? 0 : 1 } as any);
      const publish = jest.spyOn(WorkflowRunModel, 'findOneAndUpdate').mockReturnValue({
        lean: async () => {
          if (failure === 'lost publish reply') throw storageError;
          return null;
        },
      } as any);
      const cleanup = jest.spyOn(WorkflowRunModel, 'deleteOne').mockResolvedValue({ deletedCount: 0 } as any);
      const attempt = mongooseWorkflowRunRepository.create({ ...data, status: 'queued' });
      if (failure.startsWith('lost')) await expect(attempt).rejects.toBe(storageError);
      else await expect(attempt).rejects.toMatchObject({ code: 'WORKFLOW_RUN_CONFLICT', statusCode: 409 });
      const id = (create.mock.calls[0][0] as any)._id;
      expect(cleanup).toHaveBeenCalledWith({ _id: id, ownerId, workflowId: data.workflowId, status: 'queued', admissionPending: true });
      if (failure === 'lost insert reply') expect(bump).not.toHaveBeenCalled();
      if (failure === 'changed definition' || failure === 'lost insert reply') expect(publish).not.toHaveBeenCalled();
    }
  );

  it('preserves ambiguous duplicate errors when another unique index shares the owner key', async () => {
    const { indexes, create } = setup();
    indexes.mockResolvedValue([index, activeOwnerIndex, {
      ...activeOwnerIndex, name: 'other_owner_constraint', partialFilterExpression: { status: 'failed' },
    }]);
    const duplicate = { code: 11000, keyPattern: { ownerId: 1 } };
    create.mockRejectedValueOnce(duplicate);
    await expect(mongooseWorkflowRunRepository.create(data)).rejects.toEqual(duplicate);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    [index],
    [index, { ...activeOwnerIndex, unique: false }],
    [index, { ...activeOwnerIndex, key: { ownerId: 1, workflowId: 1 } }],
    [index, { ...activeOwnerIndex, partialFilterExpression: { status: { $in: ['queued', 'running'] } } }],
  ])('refuses insertion without the exact active owner constraint', async (...supplied) => {
    const { indexes, create } = setup();
    indexes.mockResolvedValue(supplied);
    await expect(mongooseWorkflowRunRepository.create(data)).rejects.toThrow('active owner index');
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    { code: 11000, keyPattern: { ownerId: 1, documentId: 1 } },
    { code: 11000 }, new Error('ambiguous write failure'),
  ])('does not retry document uniqueness or ambiguous writes', async error => {
    const { create } = setup(); create.mockRejectedValueOnce(error);
    await expect(mongooseWorkflowRunRepository.create(data)).rejects.toEqual(error);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([{ supplied: [] }, { supplied: [{ ...index, unique: false }] }, { supplied: [{ ...index, partialFilterExpression: { quotaSlot: { $type: 'number' }, status: 'ready' } }] }])(
    'fails closed without the exact enforcing index', async ({ supplied }) => {
    const { indexes, create } = setup(); indexes.mockResolvedValue(supplied);
    await expect(mongooseWorkflowRunRepository.create(data)).rejects.toThrow('quota index');
    expect(create).not.toHaveBeenCalled();
  });

  it('validates private immutable integer slots', () => {
    expect(WorkflowRunModel.schema.path('quotaSlot').options).toMatchObject({ select: false, immutable: true });
    for (const quotaSlot of [-1, 500, 0.5]) {
      expect(new WorkflowRunModel({ ...data, quotaSlot }).validateSync()?.errors.quotaSlot).toBeDefined();
    }
    expect(new WorkflowRunModel({ ...data, quotaSlot: 499 }).validateSync()).toBeUndefined();
  });
});
