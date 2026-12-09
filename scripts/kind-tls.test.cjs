const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const yaml = require('js-yaml');
const { secureRoutes, validateIdentity } = require('./kind-tls.cjs');
const input = yaml.dump({ http: { routers: {
  'kfive-api': { entryPoints: ['web'], rule: 'Host(`kfive.local`) && PathPrefix(`/api`)', service: 'backend' },
  'kfive-frontend': { entryPoints: ['web'], rule: 'Host(`kfive.local`)', service: 'frontend' },
}, services: { backend: { loadBalancer: { servers: [{ url: 'http://backend:5000' }] } } } } });
test('TLS routes preserve upstreams, enforce SNI/TLS12, and redirect plain HTTP to the fixed origin', () => {
  const config = yaml.load(secureRoutes(input));
  assert.deepEqual(config.http.services, yaml.load(input).http.services);
  assert.deepEqual(config.http.routers['kfive-api'].tls, {});
  assert.deepEqual(config.http.routers['kfive-frontend'].tls, {});
  assert.equal(config.http.routers['kfive-http-redirect'].tls, undefined);
  assert.deepEqual(config.http.middlewares['kfive-https'].redirectScheme, { scheme: 'https', port: '8088', permanent: false });
  assert.deepEqual(config.tls.options.default, { minVersion: 'VersionTLS12', sniStrict: true });
  assert.throws(() => secureRoutes(secureRoutes(input)), /already configured/);
  assert.throws(() => secureRoutes(input.replaceAll('kfive.local', 'foreign.test')), /Unexpected/);
});
test('certificate validation rejects mismatched keys, broad key access, symlinks and wrong SAN', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kfive-tls-contract-'));
  try {
    const cert = path.join(dir, 'cert.pem'), key = path.join(dir, 'key.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=kfive.local', '-addext', 'subjectAltName=DNS:kfive.local', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    fs.chmodSync(key, 0o600); assert.match(validateIdentity(cert, key).fingerprint, /^[A-F0-9:]+$/);
    fs.chmodSync(key, 0o640); assert.throws(() => validateIdentity(cert, key), /owner-only/); fs.chmodSync(key, 0o600);
    fs.symlinkSync(cert, path.join(dir, 'link')); assert.throws(() => validateIdentity(path.join(dir, 'link'), key), /regular files/);
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=foreign.test', '-addext', 'subjectAltName=DNS:foreign.test', '-keyout', path.join(dir, 'other.key'), '-out', path.join(dir, 'other.crt')], { stdio: 'ignore' });
    assert.throws(() => validateIdentity(cert, path.join(dir, 'other.key')), /match certificate/);
    assert.throws(() => validateIdentity(path.join(dir, 'other.crt'), path.join(dir, 'other.key')), /SAN/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('declarative TLS overlay matches validated routes and preserves data resources', () => {
  const render = target => yaml.loadAll(execFileSync('kubectl', ['kustomize', target], { encoding: 'utf8' }));
  const base = render('k8s/base'), secure = render('k8s/local-tls');
  const find = (resources, kind, name) => resources.find(r => r.kind === kind && r.metadata.name === name);
  assert.equal(find(secure, 'Secret', 'kfive-local-tls'), undefined, 'TLS identity must never be generated into tracked manifests');
  const config = find(secure, 'ConfigMap', 'kfive-config');
  assert.equal(config.data.PUBLIC_BASE_URL, 'https://kfive.local:8088');
  assert.equal(config.data.CORS_ORIGIN, config.data.PUBLIC_BASE_URL);
  assert.deepEqual(yaml.load(find(secure, 'ConfigMap', 'traefik-dynamic').data['core.yaml']),
    yaml.load(secureRoutes(find(base, 'ConfigMap', 'traefik-dynamic').data['core.yaml'])));
  const pod = find(secure, 'Deployment', 'traefik').spec.template.spec;
  assert.equal(pod.securityContext.fsGroup, 65532);
  assert.deepEqual(pod.volumes.find(v => v.name === 'local-tls').secret,
    { secretName: 'kfive-local-tls', defaultMode: 0o440 });
  assert.equal(pod.containers[0].volumeMounts.find(v => v.name === 'local-tls').readOnly, true);
  for (const resource of base.filter(r => ['PersistentVolumeClaim', 'StatefulSet', 'NetworkPolicy'].includes(r.kind))) {
    assert.deepEqual(find(secure, resource.kind, resource.metadata.name), resource);
  }
});

test('setup refuses an HTTP downgrade before any Docker mutation', () => {
  const { spawnSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kfive-tls-guard-'));
  try {
    const stub = (name, script) => fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${script}\n`, { mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'env'), '');
    stub('id', 'echo 1000');
    stub('kind', 'echo kfive');
    stub('systemctl', 'exit 1');
    stub('kubectl', 'case "$*" in *benchmark-worker*) exit 0;; *secret*) echo kubernetes.io/tls;; *RAG_BACKGROUND*) echo "${KFIVE_TEST_RAG:-false}";; *) echo https://kfive.local:8088;; esac');
    stub('docker', `touch '${dir}/docker-called'; exit 42`);
    const result = spawnSync('bash', ['scripts/kfive-kind-up.sh'], { encoding: 'utf8', timeout: 10000,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, KFIVE_ENV_FILE: path.join(dir, 'env') } });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Refusing to downgrade existing TLS/);
    assert.equal(fs.existsSync(path.join(dir, 'docker-called')), false);
    const active = spawnSync('bash', ['scripts/kfive-kind-up.sh', '--with-local-tls'], { encoding: 'utf8', timeout: 10000,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, KFIVE_ENV_FILE: path.join(dir, 'env'), KFIVE_TEST_RAG: 'true' } });
    assert.equal(active.status, 1, active.stderr);
    assert.match(active.stderr, /Refusing to disable the active RAG worker/);
    assert.equal(fs.existsSync(path.join(dir, 'docker-called')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('RAG profile enables the installed embedding model and durable worker without changing TLS or storage', () => {
  const render = dir => yaml.loadAll(execFileSync('kubectl', ['kustomize', dir], { encoding: 'utf8' }));
  const base = render('k8s/local-tls'), rag = render('k8s/local-rag');
  for (const resource of base) {
    const current = rag.find(r => r.kind === resource.kind && r.metadata.name === resource.metadata.name);
    if (resource.kind === 'ConfigMap' && resource.metadata.name === 'kfive-config') {
      assert.equal(current.data.AI_EMBEDDING_MODEL, 'all-minilm:22m');
      assert.equal(current.data.RAG_BACKGROUND_INDEXING_ENABLED, 'true');
      assert.equal(current.data.RAG_VECTOR_CLEANUP_ENABLED, 'false');
      delete current.data.AI_EMBEDDING_MODEL;
      current.data.RAG_BACKGROUND_INDEXING_ENABLED = 'false';
    }
    assert.deepEqual(current, resource);
  }
});
