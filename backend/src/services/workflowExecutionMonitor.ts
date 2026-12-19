// Mongo owns the lease deadline. Start each local deadline before issuing the
// corresponding database write, so a delayed response cannot grant extra time.
export const WORKFLOW_EXECUTION_LEASE_MS = 15_000;

export function monitorWorkflowExecution(
  sentAt: number,
  renew: () => Promise<boolean>,
  abort: () => void,
  now = () => performance.now()
) {
  let validUntil = sentAt + WORKFLOW_EXECUTION_LEASE_MS;
  let lost = false;
  let stopped = false;
  let pending = false;
  function valid(): boolean {
    if (!lost && !stopped && now() >= validUntil) lose();
    return !lost && !stopped;
  }
  function lose(): void {
    if (lost || stopped) return;
    lost = true;
    clearInterval(timer);
    abort();
  }
  const timer = setInterval(() => {
    if (!valid() || pending) return;
    const sent = now();
    pending = true;
    void renew().then(renewed => {
      if (!valid()) return;
      if (renewed) validUntil = sent + WORKFLOW_EXECUTION_LEASE_MS;
      else lose();
    }).catch(lose).finally(() => { pending = false; });
  }, 500);
  timer.unref();
  return { valid, stop() { stopped = true; clearInterval(timer); } };
}
