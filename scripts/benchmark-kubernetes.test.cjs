const { test } = require('node:test');
const a = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const yaml = require('js-yaml');
const render = dir => yaml.loadAll(execFileSync('kubectl', ['kustomize', dir], {encoding:'utf8'})).filter(Boolean);
test('benchmark worker remains opt-in and has only local provider and datastore access', () => {
  a.ok(!render('k8s/base').some(r => r.metadata.name === 'benchmark-worker'));
  const all = render('k8s/local-benchmark');
  const d = all.find(r => r.kind === 'Deployment' && r.metadata.name === 'benchmark-worker');
  const p = d.spec.template.spec, c = p.containers[0];
  a.equal(d.spec.replicas,1); a.equal(p.automountServiceAccountToken,false);
  a.equal(p.securityContext.runAsNonRoot,true); a.equal(c.securityContext.readOnlyRootFilesystem,true);
  a.deepEqual(c.command,['node','backend/dist/benchmarkWorkerMain.js']);
  a.equal(c.ports,undefined); a.ok(!all.some(r => r.kind === 'Service' && r.metadata.name === 'benchmark-worker'));
  a.ok(c.envFrom.every(e => !e.secretRef));
  a.deepEqual(c.env.filter(e => e.valueFrom).map(e => e.valueFrom.secretKeyRef.key).sort(),['MONGODB_URL','REDIS_URL']);
  a.equal(c.env.find(e => e.name === 'BENCHMARK_LOCAL_HEALTH').value,'true');
  a.deepEqual(c.readinessProbe.exec.command,['node','backend/dist/workers/benchmarkHealth.js']);
  a.equal(p.volumes.some(v => v.persistentVolumeClaim),false);
  a.deepEqual(p.volumes.filter(v => v.hostPath).map(v => v.hostPath.path),['/run/kfive-host-ollama']);
  a.ok(c.volumeMounts.find(v => v.name === 'ollama-socket').readOnly);
  const policy = all.find(r => r.kind === 'NetworkPolicy' && r.metadata.name === 'allow-benchmark-worker');
  a.deepEqual(policy.spec.ingress,[]);
  a.deepEqual(policy.spec.egress.map(r => r.to[0].podSelector.matchLabels['app.kubernetes.io/name']).sort(),['mongodb','redis']);
  for (const [name,port] of [['mongodb',27017],['redis',6379]]) {
    const rule = all.find(r => r.kind === 'NetworkPolicy' && r.metadata.name === 'allow-benchmark-to-'+name);
    a.equal(rule.spec.ingress[0].from[0].podSelector.matchLabels['app.kubernetes.io/name'],'benchmark-worker');
    a.equal(rule.spec.ingress[0].ports[0].port,port);
  }
});
