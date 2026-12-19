'use strict';

// Run inside the compiled backend image. See docs/DATASETS.md for the resource limits.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseDataset, analyzeDataset, DATASET_LIMITS } = require(path.resolve('backend/dist/services/datasetAnalysis'));

const rows = DATASET_LIMITS.rows;
const columns = DATASET_LIMITS.columns;
const header = Array.from({ length: columns }, (_, i) => 'c' + i).join(',');
const csv = [header];
for (let i = 0; i < rows; i++) csv.push(Array(columns).fill(String(i)).join(','));
const input = Buffer.from(csv.join('\n'));
csv.length = 0;
assert.ok(input.length <= DATASET_LIMITS.uploadBytes);
const start = performance.now();
const cpu = process.cpuUsage();
const analysis = analyzeDataset(parseDataset(input, 'csv'));
const elapsedMs = Math.round(performance.now() - start);
const cpuUsed = process.cpuUsage(cpu);
assert.equal(analysis.rowCount, rows);
assert.equal(analysis.columnCount, columns);
assert.equal(analysis.duplicateRowCount, 0);
assert.equal(analysis.preview.length, DATASET_LIMITS.previewRows);
const n = DATASET_LIMITS.correlationColumns;
assert.equal(analysis.correlations.length, n * (n - 1) / 2);
assert.ok(analysis.correlations.every(pair => pair.pairedRows === rows && pair.coefficient === 1));

const rejectLimit = buffer => assert.throws(() => parseDataset(buffer, 'csv'),
  error => error.code === 'DATASET_LIMIT_EXCEEDED' && error.statusCode === 413);
rejectLimit(Buffer.from('x\n' + '1\n'.repeat(rows + 1)));
rejectLimit(Buffer.from(header + ',extra\n'));
const memoryLimitBytes = Number(fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8'));
assert.equal(memoryLimitBytes, 512 * 1024 * 1024);
const cpuMax = fs.readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/).map(Number);
assert.equal(cpuMax[0] / cpuMax[1], 1);
console.log(JSON.stringify({ status: 'PASS', finishedAt: new Date().toISOString(), node: process.version,
  rows, columns, bytes: input.length, correlations: analysis.correlations.length,
  elapsedMs, cpuMs: Math.round((cpuUsed.user + cpuUsed.system) / 1000),
  maxProcessRssKiB: process.resourceUsage().maxRSS, memoryLimitBytes, cpuLimit: 1,
  excessRowRejected: true, excessColumnRejected: true }, null, 2));
