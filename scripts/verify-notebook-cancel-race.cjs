'use strict';

const assert = require('node:assert/strict');
const backend = require('node:module').createRequire('/app/backend/package.json');
const mongoose = backend('mongoose');
const { NotebookRunModel } = backend('./dist/models/NotebookRun');
const { mongooseNotebookRunRepository: api } = backend('./dist/services/notebookRunService');
const { mongooseNotebookWorkerRepository: worker } = backend('./dist/workers/notebookWorker');

async function main() {
  await mongoose.connect('mongodb://127.0.0.1:27017/notebook_cancel_' + new mongoose.Types.ObjectId());
  try {
    for (const action of ['complete', 'interrupt']) {
      const id = new mongoose.Types.ObjectId();
      const owner = new mongoose.Types.ObjectId();
      const notebook = new mongoose.Types.ObjectId();
      const now = new Date();
      await NotebookRunModel.collection.insertOne({ _id: id, ownerId: owner, notebookId: notebook, status: 'verifying',
        revision: 3, activeOwnerSlot: true, execution: { workerId: 'fixture-worker' },
        timeline: ['created','started','verification_started'].map((type, i) => ({ type, sequence: i+1, revision: i+1, timestamp: now })) });
      const interleaved = { ...worker, async find(runId) {
        const observed = await worker.find(runId);
        const cancelled = await api.requestCancel(String(owner), String(notebook), runId, now);
        assert.equal(cancelled.status, 'cancel-requested');
        return observed;
      } };
      if (action === 'complete') {
        const result = await interleaved.complete(String(id), 'fixture-worker', { status: 'succeeded', executedNotebookJson: '{}',
          metrics: [], artifacts: [], runtimeImageId: 'a'.repeat(64), verifierImageId: 'b'.repeat(64), durationMs: 10 }, now);
        assert.equal(result.status, 'cancelled');
      } else await interleaved.interrupt(String(id), 'fixture-worker', 'NOTEBOOK_WORKER_INTERRUPTED', now);
      const saved = await worker.find(String(id));
      assert.equal(saved.status, 'cancelled');
      assert.equal(saved.activeOwnerSlot, false);
      assert.equal(saved.executedNotebookJson, undefined);
      assert.equal(saved.error, undefined);
      assert.equal(saved.revision, 5);
      assert.deepEqual(saved.timeline.slice(-2).map(row => row.type), ['cancel_requested', 'cancelled']);
    }
    console.log(JSON.stringify({ status:'PASS', finishedAt:new Date().toISOString(),
      racedTransitions:['complete','interrupt'], finalStatus:'cancelled', outputPublished:false, activeSlotReleased:true }));
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
