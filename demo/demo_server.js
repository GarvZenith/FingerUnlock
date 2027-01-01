// FingerUnlock Interactive Viva Demo & Cryptographic Simulator
// Runs the real Relay Server + simulated Windows Service (ECDH/HKDF/AES-GCM) + Web UI
// Safe for college lab / projector demonstrations without modifying host LogonUI.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const WebSocket = require(path.join(__dirname, '..', 'relay', 'node_modules', 'ws'));
const { createRelayServer } = require(path.join(__dirname, '..', 'relay', 'server.js'));

const DEMO_PORT = Number(process.env.DEMO_PORT) || 5595;
const INFO = Buffer.from('FingerUnlock-v1', 'utf8');

function createDemoApp() {
  const relayCtx = createRelayServer({ quiet: true });

  // Simulated Windows Service & Phone Vault cryptographic state
  const pcEcdh = crypto.createECDH('prime256v1');
  pcEcdh.generateKeys();
  const phoneEcdh = crypto.createECDH('prime256v1');
  phoneEcdh.generateKeys();

  const state = {
    deviceId: 'FU-LAPTOP-MCA2026',
    machine: process.env.COMPUTERNAME || 'GARV-WORKSTATION',
    user: process.env.USERNAME || 'Garv',
    token: 'fu_tok_' + crypto.randomBytes(8).toString('hex'),
    locked: false,
    paired: false,
    pendingNonce: null,
    pcPub: pcEcdh.getPublicKey('hex', 'uncompressed'),
    phonePub: phoneEcdh.getPublicKey('hex', 'uncompressed'),
    lastCrypto: null,
    relayOnline: false,
    logs: [
      `[${ts()}] FingerUnlockSvc initialized (P-256 ECDH keypair loaded)`,
      `[${ts()}] FingerUnlockCP.dll registered in LogonUI watcher mode`,
    ],
  };

  function ts() {
    return new Date().toTimeString().slice(0, 8);
  }

  function addLog(msg) {
    state.logs.unshift(`[${ts()}] ${msg}`);
    if (state.logs.length > 40) state.logs.pop();
  }

  function encryptWithPhone(nonce, password) {
    const sharedX = phoneEcdh.computeSecret(Buffer.from(state.pcPub, 'hex'));
    const nonceBuf = Buffer.from(nonce, 'utf8');
    const aesKey = Buffer.from(crypto.hkdfSync('sha256', sharedX, nonceBuf, INFO, 32));
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
    cipher.setAAD(nonceBuf);
    const ct = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      ivHex: iv.toString('hex'),
      ctHex: Buffer.concat([ct, tag]).toString('hex'),
      sharedPrefix: sharedX.toString('hex').slice(0, 16) + '...',
      keyPrefix: aesKey.toString('hex').slice(0, 16) + '...',
    };
  }

  function decryptWithPc(nonce, ivHex, ctHex) {
    const sharedX = pcEcdh.computeSecret(Buffer.from(state.phonePub, 'hex'));
    const nonceBuf = Buffer.from(nonce, 'utf8');
    const aesKey = Buffer.from(crypto.hkdfSync('sha256', sharedX, nonceBuf, INFO, 32));
    const iv = Buffer.from(ivHex, 'hex');
    const blob = Buffer.from(ctHex, 'hex');
    if (blob.length < 16) throw new Error('Invalid GCM payload');
    const ct = blob.subarray(0, blob.length - 16);
    const tag = blob.subarray(blob.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
    decipher.setAAD(nonceBuf);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  }

  let relayPort = 0;
  let laptopWs = null;

  function connectRelayAgent() {
    if (!relayPort) return;
    laptopWs = new WebSocket(`ws://127.0.0.1:${relayPort}/laptop`);
    laptopWs.on('open', () => {
      laptopWs.send(JSON.stringify({
        type: 'register',
        deviceId: state.deviceId,
        token: state.token,
        machine: state.machine,
      }));
    });
    laptopWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'registered') {
        state.relayOnline = true;
        addLog(`Relay WebSocket connected (${state.deviceId} -> ONLINE)`);
      } else if (msg.type === 'unlock') {
        state.locked = false;
        state.pendingNonce = null;
        addLog(`Relay remote unlock command verified (req: ${msg.requestId}) -> UNLOCKED`);
        laptopWs.send(JSON.stringify({ type: 'ack', requestId: msg.requestId, deviceId: state.deviceId }));
      }
    });
    laptopWs.on('close', () => { state.relayOnline = false; });
  }

  const indexHtml = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');

  const demoServer = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/demo/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ...state,
        relayPort,
        pcPubShort: state.pcPub.slice(0, 26) + '...' + state.pcPub.slice(-12),
        phonePubShort: state.phonePub.slice(0, 26) + '...' + state.phonePub.slice(-12),
      }));
      return;
    }

    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c.toString('utf8'); });
      req.on('end', () => {
        let json = {};
        try { json = JSON.parse(body || '{}'); } catch {}

        if (url.pathname === '/api/demo/pair') {
          state.paired = true;
          addLog(`POST /pair2: Pinned phonePub (${state.phonePub.slice(0, 18)}...) & issued pcPub`);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, deviceId: state.deviceId, pcPub: state.pcPub }));
          return;
        }

        if (url.pathname === '/api/demo/lock') {
          state.locked = true;
          state.pendingNonce = crypto.randomBytes(16).toString('hex');
          addLog(`SessionSwitch(SessionLock): PC LOCKED -> Push sent (nonce ${state.pendingNonce.slice(0, 8)}...)`);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, nonce: state.pendingNonce }));
          return;
        }

        if (url.pathname === '/api/demo/approve') {
          if (!state.paired) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Pair phone and laptop first.' }));
            return;
          }
          const password = json.password || 'WinDemo@2026';
          const nonce = state.pendingNonce || crypto.randomBytes(16).toString('hex');
          state.pendingNonce = nonce;
          const enc = encryptWithPhone(nonce, password);

          try {
            const decrypted = decryptWithPc(nonce, enc.ivHex, enc.ctHex);
            state.lastCrypto = {
              nonce,
              ivHex: enc.ivHex,
              ctHex: enc.ctHex,
              sharedPrefix: enc.sharedPrefix,
              keyPrefix: enc.keyPrefix,
              status: 'VERIFIED_AND_UNLOCKED',
              credStatus: 'DPAPI cred.bin written -> consumed by LogonUI -> RAM wiped',
              decryptedLength: decrypted.length,
            };
            state.locked = false;
            state.pendingNonce = null;
            addLog(`POST /approve: ECDH+HKDF+AES-256-GCM verified -> cred.bin -> unlock.flag -> UNLOCKED`);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, status: 'UNLOCKED', crypto: state.lastCrypto }));
          } catch (err) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
          return;
        }

        if (url.pathname === '/api/demo/tamper') {
          const nonce = state.pendingNonce || crypto.randomBytes(16).toString('hex');
          const enc = encryptWithPhone(nonce, 'WinDemo@2026');
          const buf = Buffer.from(enc.ctHex, 'hex');
          buf[0] ^= 0xff; // Flip first byte to simulate MITM tampering
          const tamperedCt = buf.toString('hex');
          try {
            decryptWithPc(nonce, enc.ivHex, tamperedCt);
          } catch (err) {
            state.lastCrypto = {
              nonce,
              ivHex: enc.ivHex,
              ctHex: tamperedCt,
              sharedPrefix: enc.sharedPrefix,
              keyPrefix: enc.keyPrefix,
              status: 'REJECTED_GCM_TAG_MISMATCH',
              credStatus: 'BLOCKED: No credential written; workstation remains locked',
            };
            addLog(`SECURITY BLOCK: Tampered ciphertext rejected by AES-256-GCM tag check (403 DENIED)`);
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, blocked: true, reason: err.message, crypto: state.lastCrypto }));
            return;
          }
        }

        if (url.pathname === '/api/demo/deny') {
          state.pendingNonce = null;
          addLog('POST /deny: User declined unlock on phone -> Nonce burned');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
          return;
        }

        if (url.pathname === '/api/demo/relay-unlock') {
          const reqId = 'req_demo_' + Date.now();
          const postData = JSON.stringify({ deviceId: state.deviceId, token: state.token, requestId: reqId });
          const rReq = http.request({
            hostname: '127.0.0.1',
            port: relayPort,
            path: '/unlock',
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) },
          }, (rRes) => {
            let d = '';
            rRes.on('data', (c) => { d += c; });
            rRes.on('end', () => {
              res.writeHead(rRes.statusCode, { 'Content-Type': 'application/json' });
              res.end(d);
            });
          });
          rReq.write(postData);
          rReq.end();
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unknown action' }));
      });
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  async function start(port = DEMO_PORT) {
    await new Promise((resolve) => relayCtx.server.listen(0, '127.0.0.1', resolve));
    relayPort = relayCtx.server.address().port;
    connectRelayAgent();
    await new Promise((resolve) => demoServer.listen(port, '127.0.0.1', resolve));
    return { demoPort: demoServer.address().port, relayPort };
  }

  async function stop() {
    if (laptopWs) { try { laptopWs.terminate(); } catch {} }
    for (const c of relayCtx.wss.clients) { try { c.terminate(); } catch {} }
    relayCtx.server.closeAllConnections?.();
    demoServer.closeAllConnections?.();
    await Promise.all([
      new Promise((r) => relayCtx.server.close(r)),
      new Promise((r) => demoServer.close(r)),
    ]);
  }

  return { start, stop, state };
}

if (require.main === module) {
  const app = createDemoApp();
  app.start(DEMO_PORT).then(({ demoPort, relayPort }) => {
    console.log(`\n[FingerUnlock Viva Demo] UI running at http://127.0.0.1:${demoPort}`);
    console.log(`[FingerUnlock Relay]   Internal Relay on http://127.0.0.1:${relayPort}\n`);
  });
}

module.exports = { createDemoApp };
