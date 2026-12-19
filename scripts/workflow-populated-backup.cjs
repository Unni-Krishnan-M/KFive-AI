'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { Types, mongo } = require('mongoose');
const { WorkflowModel, WORKFLOW_QUOTA_INDEX_NAME } = require('../backend/dist/models/Workflow');
const { WorkflowRunModel, WORKFLOW_RUN_QUOTA_INDEX_NAME, WORKFLOW_RUN_ACTIVE_OWNER_INDEX_NAME } = require('../backend/dist/models/WorkflowRun');

async function fixtureCollections() {
  const ownerId = new Types.ObjectId(), otherOwner = new Types.ObjectId(), projectId = new Types.ObjectId();
  const at = new Date('2026-01-12T08:30:00Z');
  const definition = {
    nodes: [
      { id: 'input', type: 'input', label: 'Input', position: { x: 0, y: 0 }, config: {} },
      { id: 'prompt', type: 'prompt', label: 'Prompt', position: { x: 320, y: 0 }, config: { template: 'Summarize {{input}}', systemPrompt: 'Be concise.' } },
      { id: 'llm', type: 'llm', label: 'LLM', position: { x: 640, y: 0 }, config: { model: 'restore-fixture', temperature: 0.25 } },
      { id: 'output', type: 'output', label: 'Output', position: { x: 960, y: 0 }, config: {} },
    ],
    edges: [
      { id: 'input-to-prompt', source: 'input', target: 'prompt' },
      { id: 'prompt-to-llm', source: 'prompt', target: 'llm' },
      { id: 'llm-to-output', source: 'llm', target: 'output' },
    ],
  };
  const definitionData = { ownerId, name: 'Project review', definition, schemaVersion: 1,
    revision: 2, createdAt: at, updatedAt: at, quotaSlot: 0 };
  const scoped = new WorkflowModel({ ...definitionData, projectId });
  const workspace = new WorkflowModel({ ...definitionData, ownerId: otherOwner, name: 'Workspace review', revision: 1 });
  const legacy = new WorkflowModel({ ...definitionData, name: 'Legacy unslotted definition', quotaSlot: undefined });
  const pastDefinition = structuredClone(definition);
  pastDefinition.nodes[1].config.template = 'Translate {{input}}';
  const prior = { name: 'Earlier project revision', definition: pastDefinition, schemaVersion: 1, revision: 1 };
  const output = 'தமிழ் · café · 🌱';
  const baseRun = { ownerId, projectId, workflowId: scoped._id, workflowSnapshot: prior,
    input: 'Review résumé', queuedAt: at, createdAt: at, updatedAt: at, outputTruncated: false };
  const created = { sequence: 1, type: 'created', timestamp: at };
  const startedAt = new Date(at.getTime() + 1000), completedAt = new Date(at.getTime() + 2000);
  const history = new WorkflowRunModel({ ...baseRun, quotaSlot: 0, status: 'succeeded',
    provider: 'fixture', model: 'restore-fixture', startedAt, completedAt, updatedAt: completedAt,
    output, outputBytes: Buffer.byteLength(output), finishReason: 'stop', usage: { inputTokens: 3, outputTokens: 5, totalTokens: 8 },
    timeline: [created, { sequence: 2, type: 'started', timestamp: startedAt },
      { sequence: 3, type: 'provider_selected', timestamp: startedAt, provider: 'fixture', model: 'restore-fixture' },
      { sequence: 4, type: 'completed', timestamp: completedAt }] });
  const queued = new WorkflowRunModel({ ...baseRun, quotaSlot: 1, status: 'queued', timeline: [created],
    workflowSnapshot: { ...prior, name: scoped.name, revision: scoped.revision, definition } });
  scoped.set('admissionVersion', queued._id);
  const cancelled = new WorkflowRunModel({ ...baseRun, ownerId: otherOwner, projectId: undefined, workflowId: workspace._id,
    workflowSnapshot: { ...prior, name: workspace.name, definition }, status: 'cancelled', completedAt, updatedAt: completedAt,
    cancelRequestedAt: startedAt, timeline: [created, { sequence: 49, type: 'cancel_requested', timestamp: startedAt },
      { sequence: 50, type: 'cancelled', timestamp: completedAt }] });
  async function collection(model, docs) {
    for (const doc of docs) await doc.validate();
    return { rows: docs.map(doc => doc.toObject({ minimize: false })), indexes: model.schema.indexes() };
  }
  return { workflows: await collection(WorkflowModel, [scoped, workspace, legacy]),
    workflowruns: await collection(WorkflowRunModel, [history, queued, cancelled]) };
}

// These functions execute inside mongosh against the container's loopback-only MongoDB.
function seed(database, collections) {
  for (const [name, fixture] of Object.entries(collections)) {
    database.createCollection(name);
    const collection = database.getCollection(name);
    for (const [key, options] of fixture.indexes) collection.createIndex(key, options);
    collection.insertMany(fixture.rows);
  }
}

function inventory(database) {
  const hashes = database.runCommand({ dbHash: 1 });
  if (hashes.ok !== 1) throw Error('dbHash failed');
  const result = {};
  for (const name of database.getCollectionNames().sort()) {
    const collection = database.getCollection(name);
    const validation = database.runCommand({ validate: name, full: true });
    if (!validation.ok || !validation.valid) throw Error('Invalid collection');
    result[name] = { count: collection.countDocuments({}), bsonHash: hashes.collections[name],
      indexes: collection.getIndexes().sort((a, b) => a.name.localeCompare(b.name)) };
  }
  return result;
}

function checkConstraints(database, names) {
  const runs = database.workflowruns, workflows = database.workflows;
  const queued = runs.findOne({ status: 'queued' });
  const history = runs.findOne({ ownerId: queued.ownerId, status: 'succeeded' });
  const workflow = workflows.findOne({ _id: history.workflowId });
  if (!queued._id.equals(workflow.admissionVersion)) throw Error('Restored admission version differs from the admitted run ID');
  function expectDuplicate(collection, document, expectedIndex) {
    try { collection.insertOne(document); }
    catch (error) {
      if (error.code === 11000 && error.message.includes(expectedIndex)) return;
      throw error;
    }
    throw Error('Restored index accepted a duplicate');
  }
  expectDuplicate(workflows, { ...workflow, _id: new ObjectId() }, names.definitions);
  expectDuplicate(runs, { ...history, _id: new ObjectId() }, names.runs);
  const contender = { ...queued, _id: new ObjectId(), quotaSlot: 2 };
  expectDuplicate(runs, contender, names.active);
  runs.updateOne({ _id: queued._id }, { $set: { status: 'cancel-requested' } });
  expectDuplicate(runs, contender, names.active);
  runs.updateOne({ _id: queued._id }, { $set: { status: 'cancelled' } });
  if (!runs.insertOne(contender).acknowledged) throw Error('Released owner could not start another run');
  if (runs.deleteOne({ _id: contender._id }).deletedCount !== 1) throw Error('Could not remove probe');
  if (runs.updateOne({ _id: queued._id, status: 'cancelled' }, { $set: { status: 'queued' } }).modifiedCount !== 1) {
    throw Error('Could not restore queued fixture');
  }
}

const boot = 'mongod --bind_ip 127.0.0.1 --wiredTigerCacheSizeGB 0.25 --fork --logpath /tmp/mongod.log </dev/null >/dev/null || exit 20';
const shell = 'mongosh --quiet --norc --host 127.0.0.1';
const dump = `${boot}
  ${shell} --eval "$1" || exit 23
  mongodump --host 127.0.0.1 --db workflow_source --archive=/tmp/workflows.gz --gzip --quiet || exit 24
  base64 -w0 /tmp/workflows.gz || exit 25`;
const restore = `${boot}
  ${shell} --eval 'if (db.getSiblingDB("workflow_restored").getCollectionNames().length) quit(1)' || exit 26
  mongorestore --host 127.0.0.1 --archive --gzip --nsInclude 'workflow_source.*' --nsFrom 'workflow_source.*' --nsTo 'workflow_restored.*' --stopOnError --quiet || exit 21
  ${shell} --eval "$1" || exit 22`;

exports.verifyPopulatedWorkflowBackup = async function verifyPopulatedWorkflowBackup(report, disposableMongo) {
  report.stage = 'prepare synthetic documents using compiled Workflow schemas';
  const collections = await fixtureCollections();
  const names = { definitions: WORKFLOW_QUOTA_INDEX_NAME, runs: WORKFLOW_RUN_QUOTA_INDEX_NAME, active: WORKFLOW_RUN_ACTIVE_OWNER_INDEX_NAME };
  assert.ok(Object.values(names).every(name => typeof name === 'string' && name.length > 0));
  const source = `const source = db.getSiblingDB('workflow_source');
    (${seed})(source, EJSON.parse(${JSON.stringify(mongo.BSON.EJSON.stringify(collections, { relaxed: false }))}, { relaxed: false }));
    print(JSON.stringify((${inventory})(source)));`;
  report.stage = 'dump synthetic source';
  const [inventoryLine, archiveLine, ...unexpected] = disposableMongo(dump, [source]).split('\n');
  report.sourceContainerRemoved = true;
  assert.equal(unexpected.length, 0);
  const original = JSON.parse(inventoryLine);
  assert.deepEqual(Object.keys(original).sort(), Object.keys(collections).sort());
  for (const [name, fixture] of Object.entries(collections)) {
    assert.equal(original[name].count, fixture.rows.length);
    assert.equal(original[name].indexes.length, fixture.indexes.length + 1);
    assert.match(original[name].bsonHash, /^[a-f0-9]{32}$/);
  }
  assert.match(archiveLine, /^[A-Za-z0-9+/]+=*$/);
  const archive = Buffer.from(archiveLine, 'base64');
  assert.ok(archive.length > 0 && archive.length < 1024 * 1024);
  report.archive = { bytes: archive.length, sha256: createHash('sha256').update(archive).digest('hex') };
  report.stage = 'restore into clean target and test restored indexes';
  try {
    const target = `const target = db.getSiblingDB('workflow_restored');
      const before = (${inventory})(target);
      (${checkConstraints})(target, ${JSON.stringify(names)});
      print(JSON.stringify({ before, after: (${inventory})(target) }));`;
    const { before, after } = JSON.parse(disposableMongo(restore, [target], archive));
    report.targetContainerRemoved = true;
    report.stage = 'compare restored BSON hashes and full index specifications';
    assert.deepEqual(before, original);
    assert.deepEqual(after, original);
    report.restored = Object.fromEntries(Object.entries(original).map(([name, entry]) => [name,
      { documents: entry.count, matchedBsonHash: entry.bsonHash, indexesMatched: entry.indexes.map(index => index.name) }]));
    report.checks = [
      'Restored both owners, project and workspace references, legacy slotless records, immutable prior revision, Unicode output and ordered run history.',
      'The restored project definition retained the admitted run ID as its private admission version.',
      'Both owner/quota-slot indexes rejected duplicates. The active owner index blocked a second run while queued and cancel-requested, then admitted it after terminalization.',
      'Removing the exact probe and restoring the queued fixture reproduced both original collection BSON hashes and full index inventories.',
    ];
  } finally { archive.fill(0); }
};
