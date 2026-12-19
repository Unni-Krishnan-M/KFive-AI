'use strict';

const assert = require('node:assert/strict');
const backend = require('node:module').createRequire('/app/backend/package.json');
const mongoose = backend('mongoose');
const { NotebookRunModel } = backend('./dist/models/NotebookRun');
const { mongooseNotebookRunRepository: api } = backend('./dist/services/notebookRunService');
const { mongooseNotebookWorkerRepository: worker } = backend('./dist/workers/notebookWorker');

async function main() {
  const id = () => new mongoose.Types.ObjectId();
  await mongoose.connect('mongodb://127.0.0.1:27017/notebook_heartbeat_' + id());
  try {
    const now = new Date();
    const cutoff = new Date(now.getTime() - 60000);
    const expired = new Date(cutoff.getTime() - 1000);
    const records = ['renewed', 'legacy', 'lost'].map(label => ({
      _id: id(), ownerId: id(), status: 'running', activeOwnerSlot: true, revision: 2, updatedAt: expired,
      execution: { workerId: label, ...(label === 'legacy' ? {} : { heartbeatAt: expired }) },
      timeline: ['created', 'started'].map((type, i) => ({ type, revision:i+1, sequence:i+1, timestamp:expired })),
    }));
    await NotebookRunModel.collection.insertMany(records);
    const update = NotebookRunModel.updateOne.bind(NotebookRunModel);
    let writes = 0;
    NotebookRunModel.updateOne = async (...args) => {
      if (++writes === 1) {
        // Recovery has already read all stale candidates. Neither heartbeat increments revision.
        for (const row of records.slice(0, 2)) {
          const fresh = await worker.heartbeat(String(row._id), row.execution.workerId, now);
          assert.equal(fresh.revision, 2);
        }
      }
      return update(...args);
    };
    assert.equal(await api.recoverStale(cutoff, now), 1);
    assert.equal(writes, 3);
    assert.equal(await api.recoverStale(cutoff, now), 0);
    for (const row of records.slice(0, 2)) {
      const saved = await worker.find(String(row._id));
      assert.equal(saved.status, 'running');
      assert.equal(saved.activeOwnerSlot, true);
      assert.equal(saved.revision, 2);
    }
    const lost = await worker.find(String(records[2]._id));
    assert.equal(lost.status, 'interrupted');
    assert.equal(lost.activeOwnerSlot, false);
    assert.equal(lost.timeline.filter(e => e.type === 'interrupted').length, 1);
    console.log(JSON.stringify({ status:'PASS', finishedAt:new Date().toISOString(), scanned:3,
      renewedWorkersPreserved:2, expiredWorkerInterrupted:1, repeatRecoveryCount:0 }));
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error); process.exitCode=1; });
