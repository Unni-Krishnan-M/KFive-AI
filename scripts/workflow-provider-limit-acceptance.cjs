'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

const limit = 256 * 1024;
const character = '🌍';
const exact = 'a'.repeat(limit - Buffer.byteLength(character)) + character;
const record = (content, done) => JSON.stringify({ model: 'fixture', message: { content }, done }) + '\n';

async function withLocalProvider(check) {
  const calls = [];
  const closed = new Set();
  let suspendedResponse;
  async function serve(req, res) {
    if (req.url !== '/api/chat' || req.method !== 'POST') { res.writeHead(404).end(); return; }
    let body = '';
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(body).messages.at(-1).content;
    calls.push(input);
    res.on('close', () => closed.add(input));
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    if (input === 'suspended-executor') {
      suspendedResponse = res;
      res.write(record('partial', false));
      return;
    }
    if (input === 'timeout' || input === 'race-a' || input === 'race-b') {
      res.write(record('partial', false));
      return; // Remain open until the client aborts the HTTP stream.
    }
    if (input === 'exact' || input === 'overflow') {
      const bytes = Buffer.from(record(exact, false));
      const split = bytes.indexOf(character) + 2;
      res.write(bytes.subarray(0, split));
      await delay(25);
      res.write(bytes.subarray(split));
      if (input === 'overflow') res.write(record('x', false));
      else res.end(record('', true));
      return;
    }
    res.end(record('ok', true));
  }
  const server = http.createServer((req, res) => { serve(req, res).catch(() => res.destroy()); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const previousUrl = process.env.OLLAMA_BASE_URL, previousTimeout = process.env.AI_TIMEOUT_MS;
  try {
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:' + server.address().port;
    process.env.AI_TIMEOUT_MS = '30000';
    function completeSuspendedRun(content) {
      assert.ok(suspendedResponse && !suspendedResponse.destroyed && !suspendedResponse.writableEnded);
      suspendedResponse.end(record(content, false) + record('', true));
    }
    await check({ calls, closed, completeSuspendedRun });
  } finally {
    if (previousUrl === undefined) delete process.env.OLLAMA_BASE_URL;
    else process.env.OLLAMA_BASE_URL = previousUrl;
    if (previousTimeout === undefined) delete process.env.AI_TIMEOUT_MS;
    else process.env.AI_TIMEOUT_MS = previousTimeout;
    const stopped = once(server, 'close');
    server.close(); server.closeAllConnections();
    await stopped;
  }
}

function parseFrames(body) {
  return body.trimEnd().split('\n\n').map(block => {
    const data = block.split('\n').find(line => line.startsWith('data: ')).slice(6);
    return data === '[DONE]' ? { type: 'done' } : {
      type: block.split('\n')[0].slice(7), value: JSON.parse(data),
    };
  });
}

async function exerciseLimits({ owner, value, request }, fixture, report) {
  const create = await request('/workflows', owner.token, 'POST', value);
  assert.equal(create.status, 201);
  const runs = '/workflows/' + create.body.data.workflow.id + '/runs';
  const cases = [
    ['exact', 'succeeded', exact],
    ['overflow', 'output_limit', exact, 'WORKFLOW_OUTPUT_LIMIT'],
    ['timeout', 'timed_out', 'partial', 'WORKFLOW_TIMEOUT'],
    ['recovery', 'succeeded', 'ok'],
  ];
  for (const [input, status, expected, error] of cases) {
    const started = performance.now();
    const response = await request(runs, owner.token, 'POST', { input }, 45000);
    const elapsedMs = Math.round(performance.now() - started);
    assert.equal(response.status, 200);
    assert.match(response.contentType, /text\/event-stream/);
    const frames = parseFrames(response.body);
    const run = frames.find(frame => frame.type === 'run').value.run;
    const detail = await request(runs + '/' + run.id, owner.token);
    assert.equal(detail.status, 200);
    const saved = detail.body.data.run;
    assert.equal(saved.status, status);
    assert.ok(saved.output === expected, 'Saved output mismatch for ' + input);
    assert.equal(saved.outputBytes, Buffer.byteLength(expected));
    assert.equal(saved.outputTruncated, input === 'overflow');
    const streamed = frames.filter(frame => frame.type === 'delta').map(frame => frame.value.content).join('');
    assert.ok(streamed === expected, 'Streamed output mismatch for ' + input);
    if (error) {
      assert.equal(frames.at(-1).type, 'error');
      assert.equal(frames.at(-1).value.code, error);
      assert.equal(saved.error.code, error);
      assert.ok(!frames.some(frame => frame.type === 'completed'));
      for (let i = 0; i < 40 && !fixture.closed.has(input); i++) await delay(50);
      assert.ok(fixture.closed.has(input), 'Upstream socket still open after ' + input);
    } else {
      assert.equal(frames.at(-1).type, 'done');
      assert.equal(frames.at(-2).type, 'completed');
    }
    if (input === 'timeout') assert.ok(elapsedMs >= 29500 && elapsedMs < 45000, 'Deadline outside expected window');
    report.checks.push({ input, status, bytes: saved.outputBytes, elapsedMs, ...(error && { error, upstreamClosed: true }) });
  }
  assert.deepEqual(fixture.calls, cases.map(([name]) => name));
}

module.exports = { withLocalProvider, exerciseLimits, parseFrames };
