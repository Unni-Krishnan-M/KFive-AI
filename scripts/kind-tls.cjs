'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const yaml = require('js-yaml');
const { execFileSync } = require('node:child_process');
const origin = 'https://kfive.local:8088';
function validateIdentity(certPath, keyPath) {
  for (const file of [certPath, keyPath]) {
    const stat = fs.lstatSync(file); assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'TLS inputs must be regular files');
  }
  assert.equal(fs.statSync(keyPath).mode & 0o077, 0, 'Private key must be owner-only');
  const cert = fs.readFileSync(certPath, 'utf8'), key = fs.readFileSync(keyPath, 'utf8');
  const identity = new crypto.X509Certificate(cert);
  assert.equal(identity.checkHost('kfive.local', { subject: 'never' }), 'kfive.local', 'Certificate SAN must match kfive.local');
  assert.ok(Date.parse(identity.validFrom) <= Date.now() && Date.parse(identity.validTo) > Date.now() + 7 * 86400000, 'Certificate must be valid for at least seven more days');
  assert.ok(identity.checkPrivateKey(crypto.createPrivateKey(key)), 'Private key must match certificate');
  return { cert, key, fingerprint: identity.fingerprint256 };
}
function secureRoutes(input) {
  const config = yaml.load(input);
  for (const name of ['kfive-api', 'kfive-frontend']) {
    const router = config.http?.routers?.[name];
    assert.ok(router && router.rule.startsWith('Host(`kfive.local`)'), 'Unexpected local ingress route');
    assert.deepEqual(router.entryPoints, ['web']);
    router.tls = {};
  }
  assert.ok(!config.http.routers['kfive-http-redirect'] && !config.http.middlewares?.['kfive-https'], 'TLS routes already configured or conflicting');
  config.http.routers['kfive-http-redirect'] = { entryPoints: ['web'], rule: 'Host(`kfive.local`)', service: 'noop@internal', middlewares: ['kfive-https'] };
  config.http.middlewares = { ...config.http.middlewares, 'kfive-https': { redirectScheme: { scheme: 'https', port: '8088', permanent: false } } };
  assert.ok(!config.tls, 'Existing TLS configuration requires deliberate migration');
  config.tls = { certificates: [{ certFile: '/etc/kfive-tls/tls.crt', keyFile: '/etc/kfive-tls/tls.key' }], options: { default: { minVersion: 'VersionTLS12', sniStrict: true } } };
  return yaml.dump(config);
}
function kube(args, input) { return execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', ...args], { input, encoding: 'utf8', timeout: 180000, stdio: ['pipe', 'pipe', 'pipe'] }).trim(); }
function apply(certPath, keyPath, mutate = false) {
  const identity = validateIdentity(certPath, keyPath);
  const cm = JSON.parse(kube(['get', 'configmap', 'traefik-dynamic', '-o', 'json']));
  const routes = secureRoutes(cm.data['core.yaml']);
  assert.equal(kube(['get', 'secret', 'kfive-local-tls', '--ignore-not-found', '-o', 'name']), '', 'Refusing to overwrite existing TLS secret');
  const report = { origin, fingerprint: identity.fingerprint, mode: mutate ? 'apply' : 'inspect' };
  if (!mutate) return report;
  kube(['create', '-f', '-'], JSON.stringify({ apiVersion: 'v1', kind: 'Secret', metadata: { name: 'kfive-local-tls', namespace: 'kfive', labels: { 'app.kubernetes.io/part-of': 'kfive' } }, type: 'kubernetes.io/tls', data: { 'tls.crt': Buffer.from(identity.cert).toString('base64'), 'tls.key': Buffer.from(identity.key).toString('base64') } }));
  kube(['patch', 'deployment', 'traefik', '--type=strategic', '-p', JSON.stringify({ spec: { template: { spec: {
    securityContext: { fsGroup: 65532 }, volumes: [{ name: 'local-tls', secret: { secretName: 'kfive-local-tls', defaultMode: 288 } }],
    containers: [{ name: 'traefik', volumeMounts: [{ name: 'local-tls', mountPath: '/etc/kfive-tls', readOnly: true }] }],
  } } } })]);
  kube(['rollout', 'status', 'deployment/traefik', '--timeout=120s']);
  kube(['patch', 'configmap', 'traefik-dynamic', '--type=merge', '-p', JSON.stringify({ data: { 'core.yaml': routes } })]);
  kube(['patch', 'configmap', 'kfive-config', '--type=merge', '-p', JSON.stringify({ data: { PUBLIC_BASE_URL: origin, CORS_ORIGIN: origin } })]);
  kube(['rollout', 'restart', 'deployment/backend']);
  kube(['rollout', 'status', 'deployment/backend', '--timeout=120s']);
  return report;
}
module.exports = { validateIdentity, secureRoutes };
if (require.main === module) {
  try {
    const args = process.argv.slice(2); assert.ok(args.length === 2 || (args.length === 3 && args[2] === '--apply'), 'Usage: node scripts/kind-tls.cjs CERT KEY [--apply]');
    console.log(JSON.stringify(apply(args[0], args[1], args[2] === '--apply'), null, 2));
  } catch (error) { console.error(error instanceof assert.AssertionError ? error.message : 'Local kind TLS operation failed; inspect runtime state before retrying'); process.exitCode = 1; }
}
