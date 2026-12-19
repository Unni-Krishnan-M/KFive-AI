import { monitorWorkflowExecution, WORKFLOW_EXECUTION_LEASE_MS } from './workflowExecutionMonitor';

describe('Workflow execution lease monitor', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('rejects a delayed initial claim before any provider event can be accepted', () => {
    const abort = jest.fn();
    const renew = jest.fn();
    const monitor = monitorWorkflowExecution(0, renew, abort, () => WORKFLOW_EXECUTION_LEASE_MS);
    expect(monitor.valid()).toBe(false);
    jest.advanceTimersByTime(500);
    expect(abort).toHaveBeenCalledTimes(1);
    expect(renew).not.toHaveBeenCalled();
  });

  it('aborts at the original deadline while renewal is pending and ignores its late success', async () => {
    let time = 500;
    let acknowledge!: (renewed: boolean) => void;
    const renew = jest.fn(() => new Promise<boolean>(resolve => { acknowledge = resolve; }));
    const abort = jest.fn();
    const monitor = monitorWorkflowExecution(0, renew, abort, () => time);
    jest.advanceTimersByTime(1000);
    expect(renew).toHaveBeenCalledTimes(1);
    time = WORKFLOW_EXECUTION_LEASE_MS;
    jest.advanceTimersByTime(500);
    expect(abort).toHaveBeenCalledTimes(1);
    acknowledge(true);
    await jest.advanceTimersByTimeAsync(500);
    expect(monitor.valid()).toBe(false);
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it('uses the renewal send time as its deadline when the event loop resumes', async () => {
    let time = 500;
    const abort = jest.fn();
    const monitor = monitorWorkflowExecution(0, async () => {
      time = 1_000;
      return true;
    }, abort, () => time);
    await jest.advanceTimersByTimeAsync(500);
    time = 499 + WORKFLOW_EXECUTION_LEASE_MS;
    expect(monitor.valid()).toBe(true);
    time++;
    expect(monitor.valid()).toBe(false);
    expect(abort).toHaveBeenCalledTimes(1);
  });

  it.each([async () => false, async () => { throw new Error('MongoDB unavailable'); }])(
    'aborts exactly once when renewal is denied or unavailable', async renewOnce => {
      const abort = jest.fn();
      const renew = jest.fn(renewOnce);
      const monitor = monitorWorkflowExecution(0, renew, abort, () => 500);
      await jest.advanceTimersByTimeAsync(1000);
      expect(monitor.valid()).toBe(false);
      expect(renew).toHaveBeenCalledTimes(1);
      expect(abort).toHaveBeenCalledTimes(1);
    }
  );
});
