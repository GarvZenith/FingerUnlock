// Automated Integration Test Suite for FingerUnlock Relay Server (relay/server.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const WebSocket = require(path.join(__dirname, '..', 'relay', 'node_modules', 'ws'));
const { createRelayServer } = require(path.join(__dirname, '..', 'relay', 'server.js'));

function httpRequest(port, method, reqPath, bodyObj = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const body = bodyObj !== null ? (typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj)) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: {
          ...(body !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(data); } catch {}
          resolve({ status: res.statusCode, text: data, json });
        });
      }
    );
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

async function startTestServer(opts = {}) {
  const ctx = createRelayServer({ quiet: true, requestTimeoutMs: 400, ...opts });
  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const port = ctx.server.address().port;
  const close = () =>
    new Promise((resolve) => {
      for (const client of ctx.wss.clients) {
        try { client.terminate(); } catch {}
      }
      if (typeof ctx.server.closeAllConnections === 'function') {
        ctx.server.closeAllConnections();
      }
      ctx.server.close(resolve);
    });
  return { ...ctx, port, close };
}

function connectWs(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/laptop`);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('GET / and GET /health return service metadata', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const root = await httpRequest(srv.port, 'GET', '/');
  assert.equal(root.status, 200);
  assert.equal(root.json.status, 'ok');
  assert.equal(root.json.activeLaptops, 0);

  const health = await httpRequest(srv.port, 'GET', '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.json, { status: 'ok', activeLaptops: 0 });
});

test('WebSocket laptop registration, heartbeat, and /status/:deviceId lifecycle', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const ws = await connectWs(srv.port);
  t.after(() => { try { ws.terminate(); } catch {} });

  const regAck = new Promise((resolve) => {
    ws.once('message', (msg) => resolve(JSON.parse(msg.toString())));
  });
  ws.send(JSON.stringify({
    type: 'register',
    deviceId: 'FU-LAPTOP-TEST01',
    token: 'secret-tok-123',
    machine: 'GARV-LAPTOP',
  }));
  const reg = await regAck;
  assert.equal(reg.type, 'registered');
  assert.equal(reg.status, 'online');

  const statusOnline = await httpRequest(srv.port, 'GET', '/status/FU-LAPTOP-TEST01');
  assert.equal(statusOnline.status, 200);
  assert.equal(statusOnline.json.online, true);
  assert.equal(statusOnline.json.machine, 'GARV-LAPTOP');

  const pongPromise = new Promise((resolve) => {
    ws.once('message', (msg) => resolve(JSON.parse(msg.toString())));
  });
  ws.send(JSON.stringify({ type: 'ping' }));
  const pong = await pongPromise;
  assert.equal(pong.type, 'pong');
  assert.equal(typeof pong.timestamp, 'number');
});

test('POST /unlock enforces strict token auth (rejects missing or wrong token with 403)', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const ws = await connectWs(srv.port);
  t.after(() => { try { ws.terminate(); } catch {} });

  await new Promise((resolve) => {
    ws.once('message', resolve);
    ws.send(JSON.stringify({ type: 'register', deviceId: 'FU-SEC-01', token: 'top-secret', machine: 'PC-SEC' }));
  });

  // Missing token must return 403 (regression check for auth bypass fix)
  const noTok = await httpRequest(srv.port, 'POST', '/unlock', { deviceId: 'FU-SEC-01' });
  assert.equal(noTok.status, 403);

  // Wrong token must return 403
  const badTok = await httpRequest(srv.port, 'POST', '/unlock', { deviceId: 'FU-SEC-01', token: 'wrong' });
  assert.equal(badTok.status, 403);
});

test('POST /unlock routes command to laptop and resolves 200 OK on ACK', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const ws = await connectWs(srv.port);
  t.after(() => { try { ws.terminate(); } catch {} });

  await new Promise((resolve) => {
    ws.once('message', resolve);
    ws.send(JSON.stringify({ type: 'register', deviceId: 'FU-E2E-01', token: 'valid-tok', machine: 'PC-E2E' }));
  });

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'unlock') {
      assert.equal(msg.deviceId, 'FU-E2E-01');
      assert.equal(msg.token, 'valid-tok');
      ws.send(JSON.stringify({ type: 'ack', requestId: msg.requestId, deviceId: msg.deviceId }));
    }
  });

  const unlockRes = await httpRequest(srv.port, 'POST', '/unlock', {
    deviceId: 'FU-E2E-01',
    token: 'valid-tok',
    requestId: 'req_test_001',
  });
  assert.equal(unlockRes.status, 200);
  assert.equal(unlockRes.json.status, 'OK');
  assert.equal(unlockRes.json.requestId, 'req_test_001');
});

test('POST /unlock returns 400 on missing deviceId, 503 when offline, and 504 on ACK timeout', async (t) => {
  const srv = await startTestServer({ requestTimeoutMs: 150 });
  t.after(() => srv.close());

  const missing = await httpRequest(srv.port, 'POST', '/unlock', {});
  assert.equal(missing.status, 400);

  const offline = await httpRequest(srv.port, 'POST', '/unlock', { deviceId: 'NOPE', token: 'x' });
  assert.equal(offline.status, 503);

  const ws = await connectWs(srv.port);
  t.after(() => { try { ws.terminate(); } catch {} });
  await new Promise((resolve) => {
    ws.once('message', resolve);
    ws.send(JSON.stringify({ type: 'register', deviceId: 'FU-TIMEOUT', token: 't1', machine: 'PC-TO' }));
  });
  // Laptop never sends ACK -> should return 504
  const timedOut = await httpRequest(srv.port, 'POST', '/unlock', { deviceId: 'FU-TIMEOUT', token: 't1' });
  assert.equal(timedOut.status, 504);
});
