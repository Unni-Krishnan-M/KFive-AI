'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
assert.ok(process.argv.includes('--allow-live-test'), 'Requires --allow-live-test for the local kind test account');
assert.ok(process.env.KFIVE_PLAYWRIGHT_MODULE, 'Set KFIVE_PLAYWRIGHT_MODULE');
const { chromium } = require(process.env.KFIVE_PLAYWRIGHT_MODULE);
const root = path.resolve(__dirname, '..');
const baseUrl = process.env.KFIVE_KIND_BROWSER_ORIGIN || 'https://kfive.local:8088';
assert.ok(['http://kfive.local:8088', 'https://kfive.local:8088'].includes(baseUrl));
const tls = baseUrl.startsWith('https:');
const ca = tls ? fs.readFileSync(process.env.KFIVE_KIND_TLS_CERT_FILE) : undefined;
const nonce = crypto.randomBytes(8).toString('hex');
const email = `kind-ui-${nonce}@example.invalid`;
const password = `Kf!${crypto.randomBytes(24).toString('base64url')}`;
const report = { status: 'RUNNING', startedAt: new Date().toISOString(), origin: baseUrl,
  certificateFingerprint: tls ? new crypto.X509Certificate(ca).fingerprint256 : undefined,
  checks: [], visualBaseline: 'INCONCLUSIVE: no committed baseline for this deployment', accessibility: 'Not audited; no accessibility conformance claim' };
let userId, browser, page;
function kube(...args) { return execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', ...args], { encoding: 'utf8', timeout: 30000 }); }
function database(action) {
  const script = `const m=require('mongoose');(async()=>{await m.connect(process.env.MONGODB_URL);const db=m.connection.db,id=new m.Types.ObjectId(${JSON.stringify(userId)});if(!await db.collection('users').findOne({_id:id,email:${JSON.stringify(email)}}))throw Error('identity guard');${action};await m.disconnect();console.log('OK');})().catch(()=>{console.error('Guarded fixture operation failed');process.exit(1)});`;
  assert.equal(kube('exec', 'deployment/backend', '--', 'node', '-e', script).trim(), 'OK');
}
async function register() {
  const bytes = Buffer.from(JSON.stringify({ email, password, username: `ui_${nonce}`, firstName: 'QA', lastName: 'Fixture' }));
  return new Promise((resolve, reject) => {
    const req = (tls ? https : http).request({ ...(tls ? { ca, servername: 'kfive.local' } : {}), hostname: '127.0.0.1', port: 8088, path: '/api/v1/auth/register', method: 'POST', timeout: 15000,
      headers: { Host: 'kfive.local', 'Content-Type': 'application/json', 'Content-Length': bytes.length } }, res => {
      let text = ''; res.on('data', chunk => text += chunk); res.on('end', () => {
        try { assert.equal(res.statusCode, 201); resolve(JSON.parse(text).data.user._id); } catch (error) { reject(error); }
      });
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Registration timeout'))); req.end(bytes);
  });
}
(async () => {
  let failure;
  try {
    report.frontendImage = JSON.parse(kube('get', 'pods', '-l', 'app.kubernetes.io/name=frontend', '-o', 'json')).items
      .filter(p => !p.metadata.deletionTimestamp).map(p => p.status.containerStatuses[0].imageID);
    userId = await register(); assert.match(userId, /^[a-f\d]{24}$/);
    database(`await db.collection('ragsources').insertMany(Array.from({length:51},(_,i)=>({ownerId:id,quotaSlot:i,name:'QA source '+i,sourceKind:'text',mediaType:'text/plain',status:'failed',characterCount:5,byteCount:5,chunkCount:0,chunkingVersion:1,contentHash:'a'.repeat(64),createdAt:new Date(),updatedAt:new Date()})))`);
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--host-resolver-rules=MAP kfive.local 127.0.0.1', '--no-proxy-server'] });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${baseUrl}/login`);
    if (tls) assert.equal(await page.evaluate(() => isSecureContext && typeof crypto.randomUUID === 'function' && typeof navigator.locks === 'object'), true);
    await page.locator('input[type=email]').fill(email); await page.locator('input[type=password]').fill(password);
    await page.getByRole('button', { name: /sign in/i }).click(); await page.waitForURL('**/app/**');
    report.checks.push('Real browser login with disposable credentials');
    for (const width of [1440, 768, 375]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`${baseUrl}/app/knowledge`);
      await page.getByRole('heading', { name: 'Knowledge / RAG', exact: true }).waitFor();
      const count = n => page.waitForFunction(n => document.querySelectorAll('button[aria-label^="Delete QA source "]').length === n, n);
      await count(50);
      const nav = page.getByRole('navigation', { name: 'Knowledge history pages' });
      assert.equal(await nav.getByRole('button', { name: 'Previous', exact: true }).isDisabled(), true);
      await nav.getByRole('button', { name: 'Next', exact: true }).click(); await count(1);
      assert.equal(await nav.getByRole('button', { name: 'Next', exact: true }).isDisabled(), true);
      await nav.getByRole('button', { name: 'Previous', exact: true }).click(); await count(50);
      await page.screenshot({ path: path.join(root, `output/verification/kind-knowledge-${width}.png`) });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Knowledge overflow at ${width}`);
      await page.goto(`${baseUrl}/app/benchmarks`);
      await page.getByRole('heading', { name: 'Model Benchmarks', exact: true }).waitFor();
      await page.screenshot({ path: path.join(root, `output/verification/kind-benchmarks-${width}.png`) });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Benchmark overflow at ${width}`);
      report.checks.push(`Knowledge 50+1 pagination/back navigation and Knowledge/Benchmark viewport bounds at ${width}px`);
    }
    await page.reload(); await page.getByRole('heading', { name: 'Model Benchmarks', exact: true }).waitFor();
    assert.deepEqual(errors, []); report.checks.push('Authenticated reload and no page runtime errors');
  } catch (error) {
    failure = error;
    if (page) {
      report.browserContext = await page.evaluate(() => ({ secureContext: isSecureContext,
        randomUUID: typeof crypto.randomUUID, webLocks: typeof navigator.locks,
        path: location.pathname, alerts: [...document.querySelectorAll('[role=alert]')].map(e => e.textContent) })).catch(() => undefined);
      await page.screenshot({ path: path.join(root, 'output/verification/kind-frontend-failure.png'),
        mask: [page.locator('input')] }).catch(() => undefined);
    }
  }
  finally {
    if (browser) await browser.close();
    try {
      if (userId) {
        database(`await db.collection('ragsources').deleteMany({ownerId:id});await db.collection('users').deleteOne({_id:id,email:${JSON.stringify(email)}});if(await db.collection('ragsources').countDocuments({ownerId:id})||await db.collection('users').countDocuments({_id:id}))throw Error('cleanup incomplete')`);
        report.checks.push('Exact fixture account and 51 metadata-only sources removed; absence verified');
      }
    } catch (error) { failure ??= error; }
    report.status = failure ? 'FAIL' : 'PASS';
    if (failure) report.failure = failure.message;
    fs.writeFileSync(path.join(root, 'output/verification/kind-frontend-live.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2)); if (failure) process.exitCode = 1;
  }
})();
