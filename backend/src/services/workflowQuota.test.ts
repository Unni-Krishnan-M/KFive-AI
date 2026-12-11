import { WorkflowModel, WORKFLOW_QUOTA_INDEX_NAME } from '@/models/Workflow';
import { mongooseWorkflowRepository, WorkflowCreateData } from './workflowService';

const ownerId = '64b000000000000000000001';
const data: WorkflowCreateData = {
  ownerId, name: 'Quota fixture', description: '', schemaVersion: 1, revision: 1,
  definition: {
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
};
const index = { name: WORKFLOW_QUOTA_INDEX_NAME, unique: true, key: { ownerId: 1, quotaSlot: 1 },
  partialFilterExpression: { quotaSlot: { $type: 'number' } } };

describe('atomic workflow quota admission', () => {
  afterEach(() => jest.restoreAllMocks());
  function setup(legacy = 0, slots: number[] = []) {
    jest.spyOn(WorkflowModel, 'init').mockResolvedValue(undefined as any);
    const indexes = jest.spyOn(WorkflowModel.collection, 'indexes').mockResolvedValue([index]);
    const find = jest.spyOn(WorkflowModel, 'find').mockImplementation((filter?: any) => ({
      select: () => ({ limit: () => ({ lean: async () => filter.quotaSlot.$exists
        ? slots.map(quotaSlot => ({ quotaSlot })) : Array.from({ length: legacy }, () => ({ _id: 'legacy' })) }) }),
    }) as any);
    const create = jest.spyOn(WorkflowModel, 'create').mockImplementation(async (row: any) => row);
    return { indexes, find, create };
  }

  it('reserves legacy capacity and retries only slot contention', async () => {
    const { create } = setup(97, [97]);
    create.mockRejectedValueOnce({ code: 11000, keyPattern: { ownerId: 1, quotaSlot: 1 } });
    await expect(mongooseWorkflowRepository.create(data)).resolves.toMatchObject({ quotaSlot: 99 });
    expect(create.mock.calls.map(args => (args[0] as any).quotaSlot)).toEqual([98, 99]);
  });

  it.each([100, 101])('preserves %i legacy workflows and rejects new admissions', async legacy => {
    const { create } = setup(legacy);
    await expect(mongooseWorkflowRepository.create(data)).rejects.toMatchObject({ code: 'WORKFLOW_LIMIT_REACHED', statusCode: 409 });
    expect(create).not.toHaveBeenCalled();
  });

  it('counts slots across every project and status and rejects a full owner', async () => {
    const { create, find } = setup(0, Array.from({ length: 100 }, (_, i) => i));
    await expect(mongooseWorkflowRepository.create(data)).rejects.toMatchObject({ code: 'WORKFLOW_LIMIT_REACHED' });
    expect(create).not.toHaveBeenCalled();
    expect(find).toHaveBeenCalledWith({ ownerId, quotaSlot: { $exists: true } });
  });

  it.each([
    { code: 11000, keyPattern: { ownerId: 1, documentId: 1 } },
    { code: 11000 }, new Error('ambiguous write failure'),
  ])('does not retry document uniqueness or ambiguous writes', async error => {
    const { create } = setup(); create.mockRejectedValueOnce(error);
    await expect(mongooseWorkflowRepository.create(data)).rejects.toEqual(error);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([{ supplied: [] }, { supplied: [{ ...index, unique: false }] }, { supplied: [{ ...index, partialFilterExpression: { quotaSlot: { $type: 'number' }, status: 'ready' } }] }])(
    'fails closed without the exact enforcing index', async ({ supplied }) => {
    const { indexes, create } = setup(); indexes.mockResolvedValue(supplied);
    await expect(mongooseWorkflowRepository.create(data)).rejects.toThrow('quota index');
    expect(create).not.toHaveBeenCalled();
  });

  it('validates private immutable integer slots', () => {
    expect(WorkflowModel.schema.path('quotaSlot').options).toMatchObject({ select: false, immutable: true });
    for (const quotaSlot of [-1, 100, 0.5]) {
      expect(new WorkflowModel({ ...data, quotaSlot }).validateSync()?.errors.quotaSlot).toBeDefined();
    }
    expect(new WorkflowModel({ ...data, quotaSlot: 99 }).validateSync()).toBeUndefined();
  });
});
