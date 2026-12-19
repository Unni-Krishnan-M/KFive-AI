'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');

// Runs in the deployed backend container so Mongo credentials stay there.
async function editFixtures({ action, owner, workflowId, definitionIds, runIds, marker }) {
  const assert = require('node:assert/strict');
  const mongoose = require('mongoose');
  const oid = value => new mongoose.Types.ObjectId(value);
  await mongoose.connect(process.env.MONGODB_URL, { autoIndex: false, serverSelectionTimeoutMS: 5000 });
  try {
    const db = mongoose.connection.db;
    assert.equal(db.databaseName, 'kfive_ai');
    const ownerId = oid(owner.id);
    const anchorId = oid(workflowId);
    assert.equal(await db.collection('users').countDocuments({ _id: ownerId, email: owner.email }), 1);
    const workflows = db.collection('workflows');
    const runs = db.collection('workflowruns');
    const workflowFilter = { ownerId, description: marker, _id: { $in: definitionIds.map(oid) } };
    const runFilter = { ownerId, workflowId: anchorId, input: marker, _id: { $in: runIds.map(oid) } };
    if (action === 'cleanup') {
      await runs.deleteMany(runFilter);
      await workflows.deleteMany(workflowFilter);
      assert.equal(await runs.countDocuments(runFilter), 0);
      assert.equal(await workflows.countDocuments(workflowFilter), 0);
      return;
    }
    assert.equal(action, 'seed');
    assert.equal(await workflows.countDocuments({ ownerId }), 1, 'Expected one new fixture workflow');
    assert.equal(await runs.countDocuments({ ownerId }), 0, 'Expected empty fixture history');
    const anchor = await workflows.findOne({ _id: anchorId, ownerId, quotaSlot: 0, projectId: null });
    assert.ok(anchor, 'Expected the workspace fixture workflow in slot zero');
    const { name, schemaVersion, revision, definition } = anchor;
    const now = new Date();
    await workflows.insertMany(definitionIds.map((id, index) => ({
      _id: oid(id), ownerId, quotaSlot: index + 1, name: 'Workflow quota fixture ' + (index + 1),
      description: marker, schemaVersion, revision, definition, createdAt: now, updatedAt: now,
    })));
    await runs.insertMany(runIds.map((id, quotaSlot) => ({
      _id: oid(id), ownerId, workflowId: anchorId, quotaSlot, workflowSnapshot: { name, schemaVersion, revision, definition },
      status: 'cancelled', input: marker, output: '', outputBytes: 0, outputTruncated: false,
      queuedAt: now, cancelRequestedAt: now, completedAt: now, createdAt: now, updatedAt: now,
      timeline: ['created', 'cancel_requested', 'cancelled'].map((type, index) => ({ sequence: index + 1, type, timestamp: now })),
    })));
    assert.equal(await workflows.countDocuments(workflowFilter), definitionIds.length);
    assert.equal(await runs.countDocuments(runFilter), runIds.length);
  } finally { await mongoose.disconnect(); }
}

function runInBackend(action, fixture) {
  const program = `
    const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    (${editFixtures.toString()})(input).catch(error => {
      console.error('Fixture operation failed:', error.name, error.code || '');
      process.exitCode = 1;
    });
  `;
  execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', 'exec', '-i', 'deployment/backend', '--', 'node', '-e', program],
    { input: JSON.stringify({ action, ...fixture }), timeout: 60000, stdio: ['pipe', 'pipe', 'pipe'] });
}

async function withQuotaFixtures({ owner, workflowId }, callback) {
  assert.match(owner.email, /^kind-workflow-owner-[a-f0-9]{16}@example\.invalid$/);
  assert.match(owner.id, /^[a-f0-9]{24}$/);
  assert.match(workflowId, /^[a-f0-9]{24}$/);
  const makeIds = count => Array.from({ length: count }, () => randomBytes(12).toString('hex'));
  const fixture = {
    owner: { id: owner.id, email: owner.email }, workflowId,
    definitionIds: makeIds(98), runIds: makeIds(499), marker: 'workflow-quota-' + randomBytes(16).toString('hex'),
  };
  try {
    runInBackend('seed', fixture);
    return await callback({ seededRunIds: [...fixture.runIds] });
  } finally { runInBackend('cleanup', fixture); }
}

module.exports = { withQuotaFixtures };
