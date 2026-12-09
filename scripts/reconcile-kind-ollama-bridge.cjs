#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { validateConsumers, recover } = require('./recover-kind-ollama-socket.cjs');
const { prepareSocketDirectory, verifySocket } = require('./kind-ollama-socket.cjs');
const DIRECTORY = '/tmp/kfive-kind-ollama';
function selectOwnedBridge(containers) {
  const node = validateConsumers(containers, true);
  const bridge = containers.find(c => c.Name === '/kfive-kind-ollama-bridge');
  assert.ok(bridge, 'existing bridge required; reconciler never creates containers');
  assert.equal(bridge.Config.Labels['com.kfive.kind.cluster'], 'kfive');
  assert.equal(bridge.Config.Labels['com.kfive.role'], 'ollama-bridge');
  assert.equal(bridge.Config.User, '1000:1000');
  assert.equal(bridge.HostConfig.NetworkMode, 'host');
  assert.equal(bridge.HostConfig.ReadonlyRootfs, true);
  assert.equal(bridge.HostConfig.Privileged, false);
  assert.equal((bridge.HostConfig.CapAdd || []).length, 0);
  assert.deepEqual(bridge.HostConfig.CapDrop, ['ALL']);
  assert.ok(bridge.HostConfig.SecurityOpt.includes('no-new-privileges'));
  assert.equal(bridge.Mounts.length, 1);
  assert.deepEqual([bridge.Mounts[0].Type, bridge.Mounts[0].Source, bridge.Mounts[0].Destination, bridge.Mounts[0].RW],
    ['bind', DIRECTORY, '/run/ollama-bridge', true]);
  assert.ok(['running', 'exited'].includes(bridge.State.Status));
  return { node, bridge };
}
function reconcile(apply) {
  assert.equal(process.getuid(), 1000);
  const docker = args => execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim();
  const inspect = () => selectOwnedBridge(JSON.parse(docker(['inspect', ...docker(['ps', '-aq']).split(/\s+/).filter(Boolean)])));
  const { node, bridge } = inspect();
  const stat = fs.lstatSync(DIRECTORY);
  const inode = `${stat.dev}:${stat.ino}`;
  assert.equal(docker(['exec', node.Id, 'stat', '-c', '%d:%i', '/run/kfive-host-ollama']), inode);
  const result = { mode: apply ? 'apply' : 'inspect', nodeId: node.Id, bridgeId: bridge.Id, inode, recovered: false, started: false };
  if (stat.uid === 0) {
    // Recovery independently validates emptiness, ownership, all consumers and stopped state.
    const recovery = recover(apply); result.recovered = !!recovery.recovered;
    if (!apply) return { ...result, action: 'recover-and-start' };
  } else {
    // Existing directories are validated, never deleted or replaced.
    prepareSocketDirectory(DIRECTORY, 1000);
  }
  const marker = fs.readFileSync(`${DIRECTORY}/.kfive-owned`, 'utf8').trim();
  assert.equal(docker(['exec', node.Id, 'cat', '/run/kfive-host-ollama/.kfive-owned']), marker);
  if (!apply) return { ...result, action: bridge.State.Status === 'running' ? 'verify-health' : 'start' };
  const current = inspect();
  assert.equal(current.node.Id, node.Id); assert.equal(current.bridge.Id, bridge.Id);
  if (current.bridge.State.Status === 'exited') { docker(['start', bridge.Id]); result.started = true; }
  execFileSync('curl', ['--retry', '10', '--retry-all-errors', '--retry-delay', '1', '-fsS', '--max-time', '2',
    '--unix-socket', `${DIRECTORY}/ollama.sock`, 'http://localhost/health'], { timeout: 35000, stdio: 'pipe' });
  verifySocket(DIRECTORY, 1000);
  assert.equal(`${fs.lstatSync(DIRECTORY).dev}:${fs.lstatSync(DIRECTORY).ino}`, inode);
  return { ...result, healthy: true };
}
if (require.main === module) {
  assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--apply'));
  console.log(JSON.stringify(reconcile(process.argv[2] === '--apply'), null, 2));
}
module.exports = { selectOwnedBridge, reconcile };
