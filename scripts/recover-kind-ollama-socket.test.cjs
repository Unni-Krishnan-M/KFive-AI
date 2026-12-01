'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateConsumers } = require('./recover-kind-ollama-socket.cjs');
function fixture() {
  return [{ Name: '/kfive-control-plane', Image: `sha256:${'a'.repeat(64)}`,
    Config: { Labels: { 'io.x-k8s.kind.cluster': 'kfive', 'io.x-k8s.kind.role': 'control-plane' } },
    State: { Status: 'running' }, Mounts: [{ Type: 'bind', Source: '/tmp/kfive-kind-ollama',
      Destination: '/run/kfive-host-ollama', RW: false }] },
  { Name: '/kfive-kind-ollama-bridge', Config: { Labels: { 'com.kfive.kind.cluster': 'kfive',
    'com.kfive.role': 'ollama-bridge' } }, State: { Status: 'exited' },
    Mounts: [{ Type: 'bind', Source: '/tmp/kfive-kind-ollama', Destination: '/run/ollama-bridge', RW: true }] }];
}
test('recovery accepts only the owned running node and stopped bridge', () => {
  const containers = fixture();
  assert.equal(validateConsumers(containers), containers[0]);
  containers[1].State.Status = 'running';
  assert.throws(() => validateConsumers(containers), /stopped/);
});
test('recovery refuses wrong labels, writable node mounts and unexpected consumers', () => {
  for (const mutate of [
    (c) => { c[0].Config.Labels['io.x-k8s.kind.cluster'] = 'foreign'; },
    (c) => { c[0].Mounts[0].RW = true; },
    (c) => { c[1].Config.Labels['com.kfive.kind.cluster'] = 'foreign'; },
    (c) => { c.push({ Name: '/foreign', Mounts: [{ Type: 'bind', Source: '/tmp' }] }); },
    (c) => { c.push({ Name: '/foreign', Mounts: [{ Type: 'bind', Source: '/tmp/kfive-kind-ollama/child' }] }); },
    (c) => { c[0].Mounts[0].Source = '/tmp/other'; },
  ]) {
    const containers = fixture(); mutate(containers);
    assert.throws(() => validateConsumers(containers));
  }
});
