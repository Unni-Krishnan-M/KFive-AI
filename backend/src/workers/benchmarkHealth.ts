import fs from 'node:fs';

export const BENCHMARK_HEALTH_FILE = '/tmp/kfive-benchmark-worker-health.json';
export const BENCHMARK_HEALTH_MAX_AGE_MS = 15_000;

/** Pod-local evidence: never use another worker's shared Redis heartbeat for readiness. */
export class BenchmarkHealth {
  private stopped = false;
  constructor(private readonly file = BENCHMARK_HEALTH_FILE) {
    fs.rmSync(file, { force: true });
  }
  ready(): void {
    if (this.stopped) return;
    const temporary = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ pid: process.pid, at: Date.now() }), { mode: 0o600 });
    fs.renameSync(temporary, this.file);
  }
  stop(): void {
    this.stopped = true;
    fs.rmSync(this.file, { force: true });
  }
}

export function checkBenchmarkHealth(file = BENCHMARK_HEALTH_FILE, now = Date.now()): void {
  const value = JSON.parse(fs.readFileSync(file, 'utf8')) as { pid: number; at: number };
  if (!Number.isSafeInteger(value.pid) || value.pid <= 0 || !Number.isSafeInteger(value.at)
    || value.at > now || now - value.at > BENCHMARK_HEALTH_MAX_AGE_MS) {
    throw new Error('Benchmark worker readiness is stale or invalid');
  }
  process.kill(value.pid, 0);
}

if (require.main === module) {
  try { checkBenchmarkHealth(); } catch { process.exitCode = 1; }
}
