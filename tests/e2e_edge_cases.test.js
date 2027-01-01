// Comprehensive Edge-Case & Resilience Test Suite
// Tests remote Relay E2E (/info, /pair2, /challenge, /approve), multi-phone switching,
// [M] trigger single-consume delivery, stale session pruning, disconnect cleanup, and QR rendering.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const WebSocket = require(path.join(__dirname, '..', 'relay', 'node_modules', 'ws'));
const { createRelayServer } = require(path.join(__dirname, '..', 'relay', 'server.js'));
const QRCode = require(path.join(__dirname, '..', 'windows', 'FingerUnlockDesktop', 'qr'));
const QRErrorCorrectLevel = require(path.join(__dirname, '..', 'windows', 'FingerUnlockDesktop', 'qr', 'QRErrorCorrectLevel'));

const INFO = Buffer.from('FingerUnlock-v1', 'utf8');

function httpReq(port, method, reqPath, bodyObj = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const body = bodyObj !== null ? JSON.stringify(bodyObj) : null;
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
        res.on('data', (c) => { data += c; });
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

async function startSrv(opts = {}) {
  const ctx = createRelayServer({ quiet: true, requestTimeoutMs: 600, ...opts });
  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const port = ctx.server.address().port;
  const close = () => new Promise((resolve) => {
    for (const c of ctx.wss.clients) { try { c.terminate(); } catch {} }
    if (typeof ctx.server.closeAllConnections === 'function') ctx.server.closeAllConnections();
    ctx.server.close(resolve);
  });
  return { ...ctx, port, close };
}

function genKeyPair() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { ecdh, pubHex: ecdh.getPublicKey('hex', 'uncompressed') };
}

function encryptWithEcdh(pcPubHex, phoneEcdh, nonce, pw) {
  const sharedX = phoneEcdh.computeSecret(Buffer.from(pcPubHex, 'hex'));
  const nonceBuf = Buffer.from(nonce, 'utf8');
  const key = Buffer.from(crypto.hkdfSync('sha256', sharedX, nonceBuf, INFO, 32));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(nonceBuf);
  const ct = Buffer.concat([cipher.update(pw, 'utf8'), cipher.final()]);
  return { ivHex: iv.toString('hex'), ctHex: Buffer.concat([ct, cipher.getAuthTag()]).toString('hex') };
}

function decryptWithEcdh(pcEcdh, phonePubHex, nonce, ivHex, ctHex) {
  const sharedX = pcEcdh.computeSecret(Buffer.from(phonePubHex, 'hex'));
  const nonceBuf = Buffer.from(nonce, 'utf8');
  const key = Buffer.from(crypto.hkdfSync('sha256', sharedX, nonceBuf, INFO, 32));
  const blob = Buffer.from(ctHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAAD(nonceBuf);
  decipher.setAuthTag(blob.subarray(blob.length - 16));
  return Buffer.concat([decipher.update(blob.subarray(0, blob.length - 16)), decipher.final()]).toString('utf8');
}

test('Relay POST /info enforces token auth and tracks live state updates', async (t) => {
  const srv = await startSrv();
  t.after(() => srv.close());

  const offline = await httpReq(srv.port, 'POST', '/info', { deviceId: 'FU-INFO-1', token: 'tok1' });
  assert.equal(offline.status, 503);

  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/laptop`);
  t.after(() => { try { ws.terminate(); } catch {} });
  await new Promise((r) => ws.once('open', r));
  await new Promise((r) => {
    ws.once('message', r);
    ws.send(JSON.stringify({ type: 'register', deviceId: 'FU-INFO-1', token: 'tok1', machine: 'PC1', user: 'Garv', locked: false }));
  });

  const badTok = await httpReq(srv.port, 'POST', '/info', { deviceId: 'FU-INFO-1', token: 'wrong' });
  assert.equal(badTok.status, 403);

  ws.send(JSON.stringify({ type: 'state', locked: true, user: 'Garv' }));
  await new Promise((r) => setTimeout(r, 30));

  const info = await httpReq(srv.port, 'POST', '/info', { deviceId: 'FU-INFO-1', token: 'tok1' });
  assert.equal(info.status, 200);
  assert.equal(info.json.online, true);
  assert.equal(info.json.locked, true);
  assert.equal(info.json.user, 'Garv');
});

test('Relay E2E proxy supports multi-phone /pair2 -> /challenge -> /approve without restart', async (t) => {
  const srv = await startSrv();
  t.after(() => srv.close());

  const pc = genKeyPair();
  const phoneA = genKeyPair();
  const phoneB = genKeyPair();
  let activePhonePub = '';
  let activeNonce = '';
  let unlockedCount = 0;

  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/laptop`);
  t.after(() => { try { ws.terminate(); } catch {} });
  await new Promise((r) => ws.once('open', r));
  await new Promise((r) => {
    ws.once('message', r);
    ws.send(JSON.stringify({ type: 'register', deviceId: 'FU-MP-1', token: 'tok-mp', machine: 'GARV-PC' }));
  });

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type !== 'http_proxy') return;
    if (msg.path === '/pair2') {
      activePhonePub = msg.body.phonePub;
      ws.send(JSON.stringify({ type: 'http_proxy_res', proxyId: msg.proxyId, status: 200, body: JSON.stringify({ pcPub: pc.pubHex }) }));
    } else if (msg.path === '/challenge') {
      activeNonce = crypto.randomBytes(16).toString('hex');
      ws.send(JSON.stringify({ type: 'http_proxy_res', proxyId: msg.proxyId, status: 200, body: JSON.stringify({ nonce: activeNonce }) }));
    } else if (msg.path === '/approve') {
      assert.equal(msg.body.nonce, activeNonce);
      const plain = decryptWithEcdh(pc.ecdh, activePhonePub, msg.body.nonce, msg.body.iv, msg.body.ct);
      assert.equal(plain, 'GarvSecret#1');
      unlockedCount++;
      ws.send(JSON.stringify({ type: 'http_proxy_res', proxyId: msg.proxyId, status: 200, body: 'OK' }));
    }
  });

  for (const phone of [phoneA, phoneB, phoneA]) {
    const p2 = await httpReq(srv.port, 'POST', '/pair2', { deviceId: 'FU-MP-1', token: 'tok-mp', phonePub: phone.pubHex });
    assert.equal(p2.status, 200);
    const ch = await httpReq(srv.port, 'POST', '/challenge', { deviceId: 'FU-MP-1', token: 'tok-mp' });
    assert.equal(ch.status, 200);
    const { ivHex, ctHex } = encryptWithEcdh(p2.json.pcPub, phone.ecdh, ch.json.nonce, 'GarvSecret#1');
    const ap = await httpReq(srv.port, 'POST', '/approve', { deviceId: 'FU-MP-1', token: 'tok-mp', nonce: ch.json.nonce, iv: ivHex, ct: ctHex });
    assert.equal(ap.status, 200);
  }
  assert.equal(unlockedCount, 3);
});

test('Relay [M] /trigger delivers once via /trigger-check and protects auth', async (t) => {
  const srv = await startSrv();
  t.after(() => srv.close());

  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/laptop`);
  t.after(() => { try { ws.terminate(); } catch {} });
  await new Promise((r) => ws.once('open', r));
  await new Promise((r) => {
    ws.once('message', r);
    ws.send(JSON.stringify({ type: 'register', deviceId: 'FU-M-1', token: 'tok-m', machine: 'LAPTOP-M' }));
  });

  const denied = await httpReq(srv.port, 'POST', '/trigger', { deviceId: 'FU-M-1', token: 'wrong' });
  assert.equal(denied.status, 403);

  const trig = await httpReq(srv.port, 'POST', '/trigger', { deviceId: 'FU-M-1', token: 'tok-m' });
  assert.equal(trig.status, 200);
  assert.equal(trig.json.ok, true);

  const first = await httpReq(srv.port, 'POST', '/trigger-check', { deviceId: 'FU-M-1', token: 'tok-m' });
  assert.equal(first.status, 200);
  assert.equal(first.json.triggered, true);
  assert.equal(first.json.machine, 'LAPTOP-M');

  const second = await httpReq(srv.port, 'POST', '/trigger-check', { deviceId: 'FU-M-1', token: 'tok-m' });
  assert.equal(second.status, 200);
  assert.equal(second.json.triggered, false);
});

test('Relay prunes stale laptop sessions and rejects pending proxies cleanly on disconnect', async (t) => {
  const srv = await startSrv({ staleSessionMs: 80, cleanupIntervalMs: 30, requestTimeoutMs: 2000 });
  t.after(() => srv.close());

  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/laptop`);
  t.after(() => { try { ws.terminate(); } catch {} });
  await new Promise((r) => ws.once('open', r));
  await new Promise((r) => {
    ws.once('message', r);
    ws.send(JSON.stringify({ type: 'register', deviceId: 'FU-PRUNE', token: 't', machine: 'PC' }));
  });

  // Start proxy request that laptop never answers, then disconnect laptop -> immediate 503 (not hang)
  const pendingProxy = httpReq(srv.port, 'POST', '/challenge', { deviceId: 'FU-PRUNE', token: 't' });
  await new Promise((r) => setTimeout(r, 25));
  ws.terminate();
  const res = await pendingProxy;
  assert.equal(res.status, 503);

  // Register a silent socket and verify cleanupInterval prunes it after staleSessionMs
  const ws2 = new WebSocket(`ws://127.0.0.1:${srv.port}/laptop`);
  t.after(() => { try { ws2.terminate(); } catch {} });
  await new Promise((r) => ws2.once('open', r));
  await new Promise((r) => {
    ws2.once('message', r);
    ws2.send(JSON.stringify({ type: 'register', deviceId: 'FU-STALE', token: 't', machine: 'PC2' }));
  });
  await new Promise((r) => setTimeout(r, 150));
  const st = await httpReq(srv.port, 'GET', '/status/FU-STALE');
  assert.equal(st.json.online, false);
});

test('Offline QR generator creates compact scannable Version 9 matrix for Windows pairing JSON', () => {
  const payload = JSON.stringify({
    deviceId: 'FU-LAPTOP-GARV',
    name: 'DESKTOP-1T0HST1',
    ip: '192.168.29.163',
    tailscaleIp: '100.126.1.43',
    port: 5599,
    token: 'a'.repeat(64),
    relayUrl: 'https://relay-production-c3358010.up.railway.app',
  });
  const qr = new QRCode(-1, QRErrorCorrectLevel.L);
  qr.addData(payload);
  qr.make();
  assert.ok(qr.getModuleCount() <= 57, `Expected compact QR <= 57 modules, got ${qr.getModuleCount()}`);
});
