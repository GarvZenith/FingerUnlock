// Automated End-to-End Test for the Interactive Viva Demo Simulator
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { createDemoApp } = require(path.join(__dirname, '..', 'demo', 'demo_server.js'));

function req(port, method, reqPath, body = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
      },
      (res) => {
        let out = '';
        res.on('data', (c) => { out += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(out); } catch {}
          resolve({ status: res.statusCode, text: out, json });
        });
      }
    );
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

test('Viva demo server serves UI and completes Pair -> Lock -> Approve -> Tamper -> Relay Unlock', async (t) => {
  const app = createDemoApp();
  const { demoPort } = await app.start(0);
  t.after(() => app.stop());

  // Wait briefly for internal WebSocket agent to connect to relay
  await new Promise((r) => setTimeout(r, 150));

  const html = await req(demoPort, 'GET', '/');
  assert.equal(html.status, 200);
  assert.ok(html.text.includes('FingerUnlock'));

  const pair = await req(demoPort, 'POST', '/api/demo/pair');
  assert.equal(pair.status, 200);
  assert.equal(pair.json.ok, true);

  const lock = await req(demoPort, 'POST', '/api/demo/lock');
  assert.equal(lock.status, 200);
  assert.ok(lock.json.nonce);

  const approve = await req(demoPort, 'POST', '/api/demo/approve', { password: 'TestPassword@123' });
  assert.equal(approve.status, 200);
  assert.equal(approve.json.status, 'UNLOCKED');
  assert.equal(approve.json.crypto.status, 'VERIFIED_AND_UNLOCKED');

  const tamper = await req(demoPort, 'POST', '/api/demo/tamper');
  assert.equal(tamper.status, 403);
  assert.equal(tamper.json.blocked, true);

  const relayUnlock = await req(demoPort, 'POST', '/api/demo/relay-unlock');
  assert.equal(relayUnlock.status, 200);
  assert.equal(relayUnlock.json.status, 'OK');
});
