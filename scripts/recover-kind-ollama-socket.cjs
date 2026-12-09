#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { inspectDockerOrphan, prepareSocketDirectory } = require('./kind-ollama-socket.cjs');
const DIRECTORY = '/tmp/kfive-kind-ollama';
const NODE = 'kfive-control-plane';
const BRIDGE = 'kfive-kind-ollama-bridge';
const overlaps = (source) => source === DIRECTORY || source.startsWith(`${DIRECTORY}/`)
  || DIRECTORY.startsWith(`${source.replace(/\/$/, '')}/`);

function validateConsumers(containers, allowRunningBridge = false) {
  const node = containers.find((c) => c.Name === `/${NODE}`);
  assert.ok(node, 'owned node must exist');
  assert.equal(node.Config.Labels['io.x-k8s.kind.cluster'], 'kfive');
  assert.equal(node.Config.Labels['io.x-k8s.kind.role'], 'control-plane');
  assert.equal(node.State.Status, 'running');
  const matches = node.Mounts.filter((m) => m.Destination === '/run/kfive-host-ollama');
  assert.equal(matches.length, 1);
  assert.deepEqual([matches[0].Type, matches[0].Source, matches[0].RW], ['bind', DIRECTORY, false]);
  for (const container of containers) {
    for (const mount of container.Mounts) {
      if (mount.Type !== 'bind' || !overlaps(mount.Source)) continue;
      if (container === node && mount === matches[0]) continue;
      assert.equal(container.Name, `/${BRIDGE}`, 'unexpected socket directory consumer');
      assert.equal(container.Config.Labels['com.kfive.kind.cluster'], 'kfive');
      assert.equal(container.Config.Labels['com.kfive.role'], 'ollama-bridge');
      assert.ok(container.State.Status === 'exited' || (allowRunningBridge && container.State.Status === 'running'), 'bridge must be stopped before recovery');
      assert.deepEqual([mount.Source, mount.Destination, mount.RW], [DIRECTORY, '/run/ollama-bridge', true]);
    }
  }
  assert.match(node.Image, /^sha256:[0-9a-f]{64}$/);
  return node;
}

function recover(apply) {
  assert.equal(process.getuid(), 1000, 'run as the existing kind runtime UID 1000');
  const docker = (args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim();
  const inspect = () => {
    const ids = docker(['ps', '-aq']).split(/\s+/).filter(Boolean);
    return validateConsumers(JSON.parse(docker(['inspect', ...ids])));
  };
  inspectDockerOrphan(DIRECTORY, 0);
  const before = fs.lstatSync(DIRECTORY);
  const identity = `${before.dev}:${before.ino}`;
  const node = inspect();
  assert.equal(docker(['exec', node.Id, 'stat', '-c', '%d:%i', '/run/kfive-host-ollama']), identity,
    'node bind mount must refer to the exact host directory inode');
  const summary = { mode: apply ? 'apply' : 'inspect', nodeId: node.Id, directory: DIRECTORY, inode: identity };
  if (!apply) return summary;
  // Recheck immediately before the helper. The helper also checks the mounted
  // inode, root ownership, mode and emptiness before changing any bytes.
  assert.equal(inspect().Id, node.Id);
  inspectDockerOrphan(DIRECTORY, 0);
  const uuid = crypto.randomUUID();
  const helper = `set -eu
cd /socket
[ "$(stat -c '%d:%i' .)" = "$1" ]
[ "$(stat -c '%u:%g:%a' .)" = '0:0:755' ]
[ -z "$(find . -mindepth 1 -maxdepth 1 -print -quit)" ]
umask 077
set -C
printf '%s\\n' "$2" > .kfive-owned
chown 1000:1000 .kfive-owned
chmod 0700 .
chown 1000:1000 .`;
  docker(['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--user', '0:0',
    '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--security-opt', 'no-new-privileges',
    '--pids-limit', '16', '--memory', '32m', '--cpus', '0.1',
    '--mount', `type=bind,src=${DIRECTORY},dst=/socket`, '--entrypoint', '/bin/sh',
    node.Image, '-c', helper, 'recover', identity, uuid]);
  assert.equal(prepareSocketDirectory(DIRECTORY, 1000), uuid);
  assert.equal(docker(['exec', node.Id, 'cat', '/run/kfive-host-ollama/.kfive-owned']), uuid);
  assert.equal(`${fs.lstatSync(DIRECTORY).dev}:${fs.lstatSync(DIRECTORY).ino}`, identity);
  return { ...summary, recovered: true, clusterRecreated: false };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === '--apply'), 'Usage: recover-kind-ollama-socket.cjs [--apply]');
  console.log(JSON.stringify(recover(args[0] === '--apply'), null, 2));
}
module.exports = { validateConsumers, recover };
