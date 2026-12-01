'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const https = require('node:https');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
assert.ok(process.argv.includes('--allow-live-test'), 'Explicit live-test flag required');
const ca = fs.readFileSync(process.env.KFIVE_KIND_TLS_CERT_FILE);
const users = [], sources = [];
const browserMode = process.argv.includes('--browser');
const reportPath = browserMode ? 'output/verification/kind-rag-browser-live.json' : 'output/verification/kind-rag-live.json';
let browser, page;
const browserErrors = [];
const report = { status: 'RUNNING', startedAt: new Date().toISOString(), origin: 'https://kfive.local:8088', checks: [] };
function checkpoint() {
  report.fixtures = users.map(u => ({ id: u.id, email: u.email }));
  report.sourceIds = sources.map(s => s.id);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
}
const kube = (...args) => execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', ...args], { encoding: 'utf8', timeout: 150000 }).trim();
function objects() { return Object.fromEntries(['pvc', 'secret'].map(k => [k, JSON.parse(kube('get', k, '-o', 'json')).items.map(r => [r.metadata.name, r.metadata.uid]).sort()])); }
function request(method, route, user, body, expected = 200) {
  return new Promise((resolve, reject) => {
    const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = https.request({ hostname: '127.0.0.1', port: 8088, servername: 'kfive.local', ca,
      path: '/api/v1' + route, method, timeout: 90000, headers: { Host: 'kfive.local',
        ...(user ? { authorization: 'Bearer ' + user.token } : {}),
        ...(bytes ? { 'content-type': 'application/json', 'content-length': bytes.length } : {}) } }, res => {
      let text = ''; res.on('data', chunk => { text += chunk; if (text.length > 1024 * 1024) req.destroy(new Error('Response exceeds bound')); });
      res.on('end', () => { try { const json = JSON.parse(text); assert.equal(res.statusCode, expected, `${method} ${route}: ${json.error?.code || res.statusCode}`); resolve(json.data || json); } catch (e) { reject(e); } });
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Request timeout'))); req.end(bytes);
  });
}
async function register() {
  const nonce = crypto.randomBytes(8).toString('hex'), email = `kind-rag-${nonce}@example.invalid`;
  const password = `Kf!${crypto.randomBytes(24).toString('hex')}`;
  const data = await request('POST', '/auth/register', null, { email, username: `rag_${nonce}`, password }, 201);
  const user = { id: data.user._id, email, password, token: data.accessToken }; assert.match(user.id, /^[a-f\d]{24}$/); users.push(user); checkpoint(); return user;
}
async function ready(user, id) {
  for (let i = 0; i < 90; i++) {
    const list = await request('GET', '/knowledge/sources', user);
    const source = list.sources.find(s => s.id === id);
    if (source?.status === 'ready') return source;
    assert.notEqual(source?.status, 'failed', 'Indexing failed');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw Error('Indexing timeout');
}
async function browserUpload(user, content) {
  assert.ok(process.env.KFIVE_PLAYWRIGHT_MODULE, 'Set KFIVE_PLAYWRIGHT_MODULE for browser acceptance');
  const { chromium } = require(process.env.KFIVE_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--host-resolver-rules=MAP kfive.local 127.0.0.1', '--no-proxy-server'] });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => browserErrors.push(error.message));
  await page.goto(report.origin + '/login');
  assert.equal(await page.evaluate(() => isSecureContext && typeof crypto.randomUUID === 'function'), true);
  await page.locator('input[type=email]').fill(user.email);
  await page.locator('input[type=password]').fill(user.password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL('**/app/**');
  await page.goto(report.origin + '/app/knowledge');
  await page.getByRole('heading', { name: 'Knowledge / RAG', exact: true }).waitFor();
  const upload = page.locator('input[type=file]');
  await upload.setInputFiles({ name: 'kind-rag-browser.txt', mimeType: 'text/plain', buffer: Buffer.from('   ') });
  await page.getByRole('button', { name: 'Index kind-rag-browser.txt', exact: true }).click();
  await page.getByText('The source file contains no readable text.', { exact: true }).waitFor();
  assert.equal((await request('GET', '/knowledge/sources', user)).sources.length, 0);
  await upload.setInputFiles({ name: 'kind-rag-browser.txt', mimeType: 'text/plain', buffer: Buffer.from(content) });
  const response = page.waitForResponse(r => r.url().endsWith('/api/v1/knowledge/sources') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Index kind-rag-browser.txt', exact: true }).click();
  const created = await response;
  assert.equal(created.status(), 201);
  report.checks.push('Real Chrome login; empty upload rejected without persistence; valid text uploaded through UI');
  return (await created.json()).data.source;
}
async function browserQuery() {
  const card = page.locator('article').filter({ has: page.getByRole('button', { name: 'Delete kind-rag-browser.txt', exact: true }) });
  await card.getByText('ready', { exact: true }).waitFor({ timeout: 90000 });
  await page.getByPlaceholder('Ask a question about ready sources…').fill('What color is the observatory roof? Answer in one short sentence.');
  const queryResponse = page.waitForResponse(r => r.url().endsWith('/api/v1/knowledge/query') && r.request().method() === 'POST', { timeout: 90000 });
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const response = await queryResponse;
  assert.equal(response.status(), 200);
  const answer = (await response.json()).data.answer;
  assert.ok(typeof answer === 'string' && answer.trim().length > 0);
  await page.getByText(answer, { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Retrieved sources', exact: true }).waitFor({ timeout: 90000 });
  await page.getByText('[S1] kind-rag-browser.txt · chunk 1', { exact: true }).waitFor();
  await page.getByText('The verification observatory has a cobalt blue roof. Its telescope is named Juniper.', { exact: true }).waitFor();
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    // The sidebar animates across the desktop breakpoint. Check its settled
    // geometry, not a frame captured while the off-canvas panel is moving.
    if (width < 1024) await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().right <= 1);
    await page.evaluate(() => { document.querySelector('main > div:last-child').scrollTo(0, 0); });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `RAG overflow at ${width}`);
    assert.ok(await page.evaluate(() => {
      const content = document.querySelector('main > div:last-child');
      return content.scrollWidth <= content.clientWidth;
    }), `RAG content scroller overflow at ${width}`);
    await page.screenshot({ path: `output/verification/kind-rag-top-${width}.png`, animations: 'disabled' });
    await page.getByRole('heading', { name: 'Retrieved sources', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `output/verification/kind-rag-answer-${width}.png`, animations: 'disabled' });
  }
  report.checks.push('Browser automatic ready-state refresh, question submission, answer/reference rendering and three viewport bounds');
}
function cleanupIdentity(user) {
  // Exact newly registered identity, deterministic owner collection name,
  // registry namespace and empty vector count must all agree before cleanup.
  const script = `const assert=require('node:assert/strict'),m=require('mongoose'),crypto=require('node:crypto');
(async()=>{await m.connect(process.env.MONGODB_URL);const db=m.connection.db,id=new m.Types.ObjectId(${JSON.stringify(user.id)});
assert.ok(await db.collection('users').findOne({_id:id,email:${JSON.stringify(user.email)}}));
assert.equal(await db.collection('ragsources').countDocuments({ownerId:id}),0);
const {ChromaClient}=require('./backend/dist/services/chromaClient');const client=new ChromaClient({baseUrl:process.env.CHROMA_URL,timeoutMs:5000});
const regs=await db.collection('ragvectorregistries').find({ownerId:id}).toArray();assert.ok(regs.length<=1);
for(const r of regs){assert.equal(r.namespaceId,client.namespaceId);
const name='kfive-rag-v1-'+crypto.createHash('sha256').update([${JSON.stringify(user.id)},'ollama','all-minilm:22m','384','1'].join(String.fromCharCode(0))).digest('hex').slice(0,32);
assert.equal(r.name,name);const c=await client.getCollection(name);assert.equal(c.id,r.collectionId);
const count=await fetch(process.env.CHROMA_URL+'/api/v1/collections/'+encodeURIComponent(c.id)+'/count');assert.ok(count.ok);assert.equal(await count.json(),0);
const res=await fetch(process.env.CHROMA_URL+'/api/v1/collections/'+encodeURIComponent(name)+'?tenant=default_tenant&database=default_database',{method:'DELETE'});assert.ok(res.ok);
await db.collection('ragvectorregistries').deleteOne({_id:r._id,ownerId:id});}
await db.collection('users').deleteOne({_id:id,email:${JSON.stringify(user.email)}});
assert.equal(await db.collection('users').countDocuments({_id:id}),0);await m.disconnect();console.log('OK');})().catch(()=>{console.error('Exact fixture cleanup failed');process.exit(1)});`;
  assert.equal(kube('exec', 'deployment/backend', '--', 'node', '-e', script), 'OK');
}
(async () => {
  const before = objects(); let failure;
  try {
    if (browserMode) report.frontendImages = JSON.parse(kube('get', 'pods', '-l', 'app.kubernetes.io/name=frontend', '-o', 'json')).items
      .filter(p => !p.metadata.deletionTimestamp).flatMap(p => (p.status.containerStatuses || []).map(c => c.imageID));
    const a = await register(), b = await register();
    const status = await request('GET', '/knowledge/status', a); assert.equal(status.canIngest, true);
    const content = 'The verification observatory has a cobalt blue roof. Its telescope is named Juniper.';
    const source = browserMode ? await browserUpload(a, content)
      : (await request('POST', '/knowledge/sources', a, { name: 'Kind RAG acceptance', mediaType: 'text/plain', content }, 201)).source;
    sources.push({ user: a, id: source.id }); checkpoint(); assert.equal(source.status, 'queued');
    const indexed = await ready(a, source.id); assert.equal(indexed.embedding.model, 'all-minilm:22m');
    report.checks.push('HTTPS ingestion returns queued; production worker publishes ready using real local embeddings');
    if (browserMode) await browserQuery();
    assert.equal((await request('GET', '/knowledge/sources', b)).sources.length, 0);
    await request('DELETE', '/knowledge/sources/' + source.id, b, undefined, 404);
    await request('POST', '/knowledge/query', b, { question: 'What color is the observatory roof?', topK: 1 }, 409);
    const query = () => request('POST', '/knowledge/query', a, { question: 'What color is the observatory roof? Answer in one short sentence.', topK: 1 });
    const result = await query(); assert.ok(result.answer.length > 0); assert.equal(result.references.length, 1);
    assert.equal(result.references[0].sourceId, source.id); assert.match(result.references[0].snippet, /cobalt blue/);
    report.checks.push('Real Phi3 answer with owned source reference; second owner cannot list, delete or query the source');
    kube('rollout', 'restart', 'deployment/backend'); kube('rollout', 'status', 'deployment/backend', '--timeout=120s');
    assert.deepEqual(await ready(a, source.id), indexed);
    const after = await query(); assert.equal(after.references[0].sourceId, source.id);
    report.checks.push('Backend restart preserves exact published source and retrieves its reference again');
    if (browserMode) {
      await page.reload();
      const button = page.getByRole('button', { name: 'Delete kind-rag-browser.txt', exact: true });
      await button.waitFor();
      assert.equal(await button.isEnabled(), true);
      page.once('dialog', dialog => dialog.accept());
      const deleted = page.waitForResponse(r => r.request().method() === 'DELETE' && r.url().endsWith('/knowledge/sources/' + source.id));
      await button.click(); assert.equal((await deleted).status(), 200);
      await page.getByText('No knowledge sources in this scope.', { exact: true }).waitFor();
      assert.deepEqual(browserErrors, []);
      report.checks.push('Authenticated reload after backend restart; confirmed browser deletion; no page runtime errors');
      report.visualBaseline = 'INCONCLUSIVE: no committed visual baseline';
      report.accessibility = 'Not audited; no conformance claim';
    }
  } catch (error) { failure = error; }
  finally {
    if (browser) await browser.close();
    try {
      for (const source of sources) {
        const row = (await request('GET', '/knowledge/sources', source.user)).sources.find(s => s.id === source.id);
        if (row && !['ready', 'failed'].includes(row.status)) await ready(source.user, source.id);
        if (row) await request('DELETE', '/knowledge/sources/' + source.id, source.user);
      }
      for (const user of users) cleanupIdentity(user);
      assert.deepEqual(objects(), before);
      report.checks.push('Exact accounts, source, vectors and empty owned collection removed; PVC/Secret identities unchanged');
    } catch (error) { failure ||= error; report.cleanupFailed = true; }
    report.status = failure ? 'FAIL' : 'PASS'; report.finishedAt = new Date().toISOString();
    if (failure) report.error = failure.message;
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2)); if (failure) process.exitCode = 1;
  }
})();
