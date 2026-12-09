'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { selectOwnedBridge } = require('./reconcile-kind-ollama-bridge.cjs');
function fixture() {
  return [
    { Name: '/kfive-control-plane', Image: `sha256:${'a'.repeat(64)}`, Config: { Labels: {
      'io.x-k8s.kind.cluster': 'kfive', 'io.x-k8s.kind.role': 'control-plane' } }, State: { Status: 'running' },
      Mounts: [{ Type: 'bind', Source: '/tmp/kfive-kind-ollama', Destination: '/run/kfive-host-ollama', RW: false }] },
    { Name: '/kfive-kind-ollama-bridge', Config: { User: '1000:1000', Labels: {
      'com.kfive.kind.cluster': 'kfive', 'com.kfive.role': 'ollama-bridge' } }, State: { Status: 'exited' },
      HostConfig: { NetworkMode: 'host', ReadonlyRootfs: true, Privileged: false, CapAdd: null, CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges'] },
      Mounts: [{ Type: 'bind', Source: '/tmp/kfive-kind-ollama', Destination: '/run/ollama-bridge', RW: true }] },
  ];
}
test('accepts the existing owned stopped or running bridge', () => {
  const c = fixture(); assert.equal(selectOwnedBridge(c).bridge, c[1]);
  c[1].State.Status = 'running'; assert.equal(selectOwnedBridge(c).bridge, c[1]);
});
test('rejects missing, foreign, privileged, mis-mounted and transitional bridges', () => {
  for (const change of [c => c.pop(), c => { c[1].Config.Labels['com.kfive.role'] = 'foreign'; },
    c => { c[1].Mounts = []; }, c => { c[1].Mounts[0].RW = false; },
    c => { c[1].Config.User = '0'; }, c => { c[1].HostConfig.Privileged = true; },
    c => { c[1].HostConfig.CapAdd = ['SYS_ADMIN']; }, c => { c[1].HostConfig.ReadonlyRootfs = false; },
    c => { c[1].HostConfig.CapDrop = []; }, c => { c[1].State.Status = 'restarting'; },
    c => { c[0].Mounts[0].RW = true; },
    c => c.push({ Name: '/foreign', Mounts: [{ Type: 'bind', Source: '/tmp' }] })]) {
    const c = fixture(); change(c); assert.throws(() => selectOwnedBridge(c));
  }
});
