import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BenchmarkHealth, checkBenchmarkHealth } from './benchmarkHealth';

describe('pod-local benchmark readiness', () => {
  let directory: string;
  let file: string;
  beforeEach(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kfive-health-')); file = path.join(directory, 'health'); });
  afterEach(() => { jest.restoreAllMocks(); fs.rmSync(directory, { recursive: true, force: true }); });
  it('removes a previous process heartbeat before startup', () => {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() }));
    new BenchmarkHealth(file);
    expect(() => checkBenchmarkHealth(file)).toThrow();
  });
  it('publishes a live local process and invalidates it permanently on shutdown', () => {
    const health = new BenchmarkHealth(file); health.ready();
    expect(() => checkBenchmarkHealth(file)).not.toThrow();
    health.stop(); health.ready();
    expect(() => checkBenchmarkHealth(file)).toThrow();
  });
  it.each([16_000, -1])('rejects heartbeat age %s', age => {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: 100_000 - age }));
    expect(() => checkBenchmarkHealth(file, 100_000)).toThrow();
  });
  it('rejects a heartbeat whose owning process is gone', () => {
    const health = new BenchmarkHealth(file); health.ready();
    jest.spyOn(process, 'kill').mockImplementation(() => { throw new Error('ESRCH'); });
    expect(() => checkBenchmarkHealth(file)).toThrow('ESRCH');
  });
});
