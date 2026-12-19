'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseDataset, analyzeDataset, deriveDataset, DATASET_LIMITS } = require(path.resolve('backend/dist/services/datasetAnalysis'));

function fixture(bytes, newline) {
  const records = Array.from({ length: 1024 }, (_, id) => ({ id, text: 'é', enabled: id % 2 === 0 }));
  const extra = bytes - Buffer.byteLength(JSON.stringify(records)) - Number(newline);
  records.forEach((record, i) => { record.text += 'x'.repeat(Math.floor(extra / records.length) + Number(i < extra % records.length)); });
  const input = Buffer.from(JSON.stringify(records) + (newline ? '\n' : ''));
  assert.equal(input.length, bytes);
  return input;
}

const memoryLimitBytes = Number(fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8'));
const [quota, period] = fs.readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/).map(Number);
assert.equal(memoryLimitBytes, 512 * 1024 * 1024);
assert.equal(quota / period, 1);
const start = performance.now();
const upload = fixture(DATASET_LIMITS.uploadBytes, true);
const summary = analyzeDataset(parseDataset(upload, 'json'));
assert.equal(summary.rowCount, 1024);
assert.equal(summary.previewTruncatedCellCount, 50);
const tooLarge = error => error.statusCode === 413 && error.code === 'DATASET_TOO_LARGE';
assert.throws(() => parseDataset(Buffer.concat([upload, Buffer.from(' ')]), 'json'), tooLarge);

const limit = DATASET_LIMITS.derivedBytes;
const source = fixture(limit, true);
const transform = { trimStrings: true, dropDuplicateRows: false, dropRowsWithMissingValues: false, escapeSpreadsheetFormulas: false };
const derive = input => deriveDataset(parseDataset(input, 'json', limit), transform);
assert.ok(derive(source).buffer.equals(source));
assert.throws(() => derive(Buffer.concat([source, Buffer.from(' ')])), tooLarge);
// A valid source exactly at the cap would gain one trailing newline on serialization.
assert.throws(() => derive(fixture(limit, false)), error => error.code === 'DATASET_LIMIT_EXCEEDED' && error.statusCode === 413);
console.log(JSON.stringify({ status: 'PASS', finishedAt: new Date().toISOString(), node: process.version,
  uploadBytes: upload.length, derivedBytes: source.length, rows: summary.rowCount, previewTruncatedCells: summary.previewTruncatedCellCount,
  byteExactDerivedRoundTrip: true, uploadOverflowRejected: true, derivedInputOverflowRejected: true, derivedOutputOverflowRejected: true,
  elapsedMs: Math.round(performance.now() - start), maxProcessRssKiB: process.resourceUsage().maxRSS, cpuLimit: 1, memoryLimitBytes }, null, 2));
