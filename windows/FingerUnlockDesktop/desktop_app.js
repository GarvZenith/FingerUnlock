// FingerUnlock Windows Desktop Companion & 1-Click QR Control Center
// 100% offline QR generation + live Windows Service & Credential Provider diagnostics.

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync, spawn } = require('node:child_process');

const QRCode = require(path.join(__dirname, 'qr'));
const QRErrorCorrectLevel = require(path.join(__dirname, 'qr', 'QRErrorCorrectLevel'));

const PORT = Number(process.env.FU_DESKTOP_PORT) || 5598;
const INSTALL_DIR = 'C:\\FingerUnlock';
const TRIGGER_PATH = path.join(INSTALL_DIR, 'trigger.flag');
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const BRIDGE_LOG = path.join(os.tmpdir(), 'fingerunlock_relay_bridge.log');
function bridgeLog(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try {
    if (fs.existsSync(BRIDGE_LOG) && fs.statSync(BRIDGE_LOG).size > 512 * 1024) {
      fs.unlinkSync(BRIDGE_LOG);
    }
    fs.appendFileSync(BRIDGE_LOG, line + '\n');
  } catch {}
}

process.on('uncaughtException', (err) => {
  bridgeLog(`[FATAL_GUARD] uncaughtException: ${err && err.stack ? err.stack : err}`);
});
process.on('unhandledRejection', (reason) => {
  bridgeLog(`[FATAL_GUARD] unhandledRejection: ${reason}`);
});

let activeTrigger = null; // { id, expiresAt }
let relayBridgeConnected = false;

function normalizeRelayHttpUrl(raw) {
  const s = (raw || '').trim().replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '');
  return s || 'https://relay-production-c3358010.up.railway.app';
}

function forwardTriggerToRelay(svcIni) {
  const rawRelay = (svcIni.relayurl || '').trim();
  const baseUrl = normalizeRelayHttpUrl(rawRelay);
  if (/localhost|127\.0\.0\.1/i.test(baseUrl)) return;
  const deviceId = (svcIni.deviceid || `FU-LAPTOP-${os.hostname()}`).trim();
  const token = (svcIni.token || '').trim();
  if (!deviceId || !token) return;
  try {
    const u = new URL(`${baseUrl}/trigger`);
    const client = u.protocol === 'https:' ? https : http;
    const body = JSON.stringify({ deviceId, token });
    const req = client.request(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Token': token },
      timeout: 3000,
    }, (r) => { r.resume(); });
    req.on('error', () => {});
    req.on('timeout', () => { req.destroy(); });
    req.write(body);
    req.end();
  } catch {}
}

function sendExpoTriggerPush(svcIni) {
  const pushToken = (svcIni.pushtoken || '').trim();
  if (!pushToken) return;
  try {
    const body = JSON.stringify({
      to: pushToken,
      title: `Unlock ${os.hostname()}?`,
      body: '[M] Mobile Biometric Requested — Tap to scan fingerprint',
      priority: 'high',
      sound: 'default',
      categoryId: 'unlock',
      channelId: 'unlock_call_v3',
      data: { type: 'unlock', nonce: '', machine: os.hostname(), source: 'm_key' },
    });
    const req = https.request('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 3500,
    }, (r) => { r.resume(); });
    req.on('error', () => {});
    req.on('timeout', () => { req.destroy(); });
    req.write(body);
    req.end();
  } catch {}
}

// Watch C:\FingerUnlock\trigger.flag created when user presses [M] on Windows lock screen
const triggerTimer = setInterval(() => {
  try {
    if (fs.existsSync(TRIGGER_PATH)) {
      fs.unlinkSync(TRIGGER_PATH);
      activeTrigger = { id: 'trig_' + Date.now(), expiresAt: Date.now() + 20000 };
      console.log(`[FingerUnlock Desktop] [M] Mobile trigger detected -> ${activeTrigger.id}`);
      const svcIni = readIni(path.join(INSTALL_DIR, 'service.ini'));
      forwardTriggerToRelay(svcIni);
      sendExpoTriggerPush(svcIni);
    }
  } catch {}
}, 150);
if (typeof triggerTimer.unref === 'function') triggerTimer.unref();

function renderQrSvg(text) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.L);
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  const total = count + quiet * 2;
  let pathD = '';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        pathD += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="300" height="300" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${pathD}" fill="#000000"/></svg>`;
}

function getNetworkIPs() {
  const ifaces = os.networkInterfaces();
  let wifiIp = '';
  let ethIp = '';
  let fallbackIp = '';
  let tailscaleIp = '';
  for (const [name, list] of Object.entries(ifaces)) {
    const isVirtual = /virtual|vmware|vbox|hyper-v|vethernet|wsl|docker|loopback|bluetooth|vpn/i.test(name);
    for (const addr of list || []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('100.') || /tailscale/i.test(name)) {
        tailscaleIp = addr.address;
      } else if (addr.address.startsWith('169.254.') || addr.address.startsWith('192.168.56.')) {
        continue;
      } else if (/wi-?fi|wlan/i.test(name) && !isVirtual) {
        wifiIp = wifiIp || addr.address;
      } else if (/ethernet/i.test(name) && !isVirtual) {
        ethIp = ethIp || addr.address;
      } else if (!isVirtual) {
        fallbackIp = fallbackIp || addr.address;
      }
    }
  }
  return { lanIp: wifiIp || ethIp || fallbackIp || '127.0.0.1', tailscaleIp };
}

function readIni(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const raw of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('[') || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq > 0) out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

function checkWindowsStatus() {
  let serviceStatus = 'NOT_INSTALLED';
  let cpRegistered = false;
  try {
    const sc = execSync('sc query FingerUnlockSvc', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
    if (/RUNNING/i.test(sc)) serviceStatus = 'RUNNING';
    else if (/STOPPED/i.test(sc)) serviceStatus = 'STOPPED';
    else serviceStatus = 'INSTALLED';
  } catch {}
  try {
    execSync('reg query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\Credential Providers\\{2B5B8F1A-9C3D-4E7A-B12C-3D4E5F607182}"', { stdio: 'ignore' });
    cpRegistered = true;
  } catch {}
  return { serviceStatus, cpRegistered };
}

function fetchPcPubAndInfo(port, token) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ token });
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(port) || 5599,
        path: '/pair2',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        timeout: 1500,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          try { resolve(JSON.parse(data)); } catch { resolve(null); }
        });
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

async function getCompanionState() {
  const svcIni = readIni(path.join(INSTALL_DIR, 'service.ini'));
  const keysIni = readIni(path.join(INSTALL_DIR, 'keys.ini'));
  const { serviceStatus, cpRegistered } = checkWindowsStatus();
  const { lanIp, tailscaleIp } = getNetworkIPs();
  const port = Number(svcIni.port) || 5599;
  const token = svcIni.token || '';
  const deviceId = svcIni.deviceid || `FU-LAPTOP-${os.hostname()}`;
  const relayUrl = normalizeRelayHttpUrl(svcIni.relayurl);

  let pcPub = '';
  if (serviceStatus === 'RUNNING' && token) {
    const p2 = await fetchPcPubAndInfo(port, token);
    if (p2 && p2.pcPub) pcPub = p2.pcPub;
  }

  let logs = [];
  const logPath = path.join(INSTALL_DIR, 'service.log');
  if (fs.existsSync(logPath)) {
    const all = fs.readFileSync(logPath, 'utf8').trim().split(/\r?\n/);
    logs = all.slice(-20).reverse();
  }

  // Keep visual QR compact (~245 chars, Version 9) so phone cameras decode instantly;
  // pcPub is fetched automatically during POST /pair2 and kept in pairJson for manual copy.
  const qrPayload = {
    deviceId,
    name: os.hostname(),
    ip: lanIp,
    ...(tailscaleIp ? { tailscaleIp } : {}),
    port,
    token,
    relayUrl,
  };
  const pairPayload = {
    ...qrPayload,
    ...(pcPub ? { pcPub } : {}),
  };

  const pairJson = JSON.stringify(pairPayload);
  const qrSvg = token ? renderQrSvg(JSON.stringify(qrPayload)) : '';

  return {
    installed: fs.existsSync(path.join(INSTALL_DIR, 'FingerUnlockSvc.exe')),
    serviceStatus,
    cpRegistered,
    phonePaired: !!keysIni.phonepub,
    relayConnected: relayBridgeConnected,
    machine: os.hostname(),
    user: os.userInfo().username,
    lanIp,
    tailscaleIp,
    port,
    deviceId,
    token,
    pcPub,
    pairJson,
    qrSvg,
    logs,
  };
}

const indexHtml = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');

let phonePollSeen = false;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(indexHtml);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    const state = await getCompanionState();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(state));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/trigger-check') {
    let body = '';
    req.on('data', (c) => { body += c.toString('utf8'); });
    req.on('end', () => {
      let json = {};
      try { json = JSON.parse(body || '{}'); } catch {}
      const svcIni = readIni(path.join(INSTALL_DIR, 'service.ini'));
      const tok = typeof json.token === 'string' ? json.token : '';
      if (svcIni.token && tok !== svcIni.token) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid token' }));
        return;
      }
      if (!phonePollSeen) {
        phonePollSeen = true;
        console.log(`[FingerUnlock Desktop] Phone background trigger monitor connected from ${req.socket.remoteAddress}`);
      }
      if (activeTrigger && Date.now() < activeTrigger.expiresAt) {
        const fired = activeTrigger;
        activeTrigger = null; // consume once
        console.log(`[FingerUnlock Desktop] [M] Trigger delivered to phone (${fired.id})`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ triggered: true, triggerId: fired.id, machine: os.hostname() }));
        return;
      }
      activeTrigger = null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ triggered: false }));
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/install') {
    const setupBat = path.join(REPO_ROOT, 'windows', 'installer', 'setup.bat');
    if (!fs.existsSync(setupBat)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'setup.bat not found' }));
      return;
    }
    spawn('cmd.exe', ['/c', 'start', '""', setupBat], { detached: true, stdio: 'ignore' }).unref();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, message: 'Launched setup.bat UAC installer' }));
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

let WebSocketImpl = null;
let usingWsPkg = false;
try {
  WebSocketImpl = require(path.join(REPO_ROOT, 'relay', 'node_modules', 'ws'));
  usingWsPkg = true;
} catch {
  WebSocketImpl = globalThis.WebSocket || null;
}

const processedRelayReqs = new Set();

function forwardLocalServicePost(port, apiPath, payloadObj, token) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ ...(payloadObj || {}), token });
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(port) || 5599,
        path: apiPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'X-Token': token,
        },
        timeout: 6500,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => resolve({ status: res.statusCode || 200, body: data }));
      }
    );
    req.on('error', () => resolve({ status: 502, body: JSON.stringify({ error: 'Local service unreachable' }) }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 504, body: JSON.stringify({ error: 'Local service timeout' }) }); });
    req.write(body);
    req.end();
  });
}

function triggerLocalServiceUnlock(port, token, requestId) {
  return forwardLocalServicePost(port, '/unlock', { requestId }, token)
    .then((r) => r.status >= 200 && r.status < 300);
}

function fetchLocalInfo(port, token) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ token });
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(port) || 5599,
        path: '/info',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'X-Token': token,
        },
        timeout: 1500,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          try { resolve(JSON.parse(data)); } catch { resolve(null); }
        });
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

function startRelayBridge() {
  if (!WebSocketImpl) {
    console.warn('[FingerUnlock Relay Bridge] WebSocket implementation unavailable; remote relay disabled.');
    return;
  }

  let pingTimer = null;
  let stateTimer = null;
  let reconnectTimer = null;
  let activeWs = null;
  let lastPongAt = Date.now();
  let lastAttemptAt = Date.now();
  let isOpen = false;

  const clearTimers = () => {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (stateTimer) { clearInterval(stateTimer); stateTimer = null; }
  };

  const forceDestroySocket = (sock) => {
    if (!sock) return;
    try {
      if (typeof sock.terminate === 'function') sock.terminate();
      else sock.close();
    } catch {}
  };

  function scheduleReconnect(delayMs = 2000) {
    clearTimers();
    isOpen = false;
    relayBridgeConnected = false;
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectOnce();
    }, delayMs);
  }

  function connectOnce() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeWs) {
      forceDestroySocket(activeWs);
      activeWs = null;
    }
    clearTimers();
    isOpen = false;
    relayBridgeConnected = false;
    lastAttemptAt = Date.now();
    lastPongAt = Date.now();

    const svcIni = readIni(path.join(INSTALL_DIR, 'service.ini'));
    const httpRelay = normalizeRelayHttpUrl(svcIni.relayurl);
    const deviceId = (svcIni.deviceid || `FU-LAPTOP-${os.hostname()}`).trim();
    const token = (svcIni.token || '').trim();
    const localPort = Number(svcIni.port) || 5599;

    if (!token || /localhost|127\.0\.0\.1/i.test(httpRelay)) {
      scheduleReconnect(5000);
      return;
    }

    const wsUrl = httpRelay
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://') + '/laptop';

    let ws;
    try {
      ws = usingWsPkg
        ? new WebSocketImpl(wsUrl, { handshakeTimeout: 8000 })
        : new WebSocketImpl(wsUrl);
    } catch (err) {
      console.warn('[FingerUnlock Relay Bridge] Connect init error:', err.message);
      scheduleReconnect(4000);
      return;
    }
    activeWs = ws;

    let lastLocked = null;
    let lastUser = os.userInfo().username;
    let socketClosed = false;

    const closeAndReconnect = (delayMs = 2000) => {
      if (socketClosed || activeWs !== ws) return;
      socketClosed = true;
      activeWs = null;
      forceDestroySocket(ws);
      scheduleReconnect(delayMs);
    };

    const pushStateIfReady = async (force = false) => {
      if (activeWs !== ws || ws.readyState !== 1) return;
      const info = await fetchLocalInfo(localPort, token);
      if (!info) return;
      const locked = !!info.locked;
      const user = info.user || lastUser;
      if (force || locked !== lastLocked || user !== lastUser) {
        lastLocked = locked;
        lastUser = user;
        try {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'state', locked, user }));
          }
        } catch {}
      }
    };

    const onOpen = async () => {
      if (socketClosed || activeWs !== ws) return;
      isOpen = true;
      relayBridgeConnected = true;
      lastPongAt = Date.now();
      console.log(`[FingerUnlock Relay Bridge] Connected to ${wsUrl} as ${deviceId}`);
      const info = await fetchLocalInfo(localPort, token);
      lastLocked = info ? !!info.locked : false;
      lastUser = (info && info.user) || os.userInfo().username;
      try {
        ws.send(JSON.stringify({
          type: 'register',
          deviceId,
          token,
          machine: os.hostname(),
          user: lastUser,
          locked: lastLocked,
        }));
      } catch {}

      clearTimers();
      pingTimer = setInterval(() => {
        if (activeWs !== ws) return;
        if (Date.now() - lastPongAt > 18000) {
          console.warn('[FingerUnlock Relay Bridge] Pong timeout (sleep/network change) -> reconnecting');
          closeAndReconnect(1000);
          return;
        }
        try {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'ping', locked: !!lastLocked, user: lastUser }));
          } else {
            closeAndReconnect(1500);
          }
        } catch {
          closeAndReconnect(1500);
        }
      }, 8000);
      stateTimer = setInterval(() => { pushStateIfReady(false); }, 1500);
    };

    const onMessage = async (raw) => {
      try {
        if (activeWs === ws) lastPongAt = Date.now();
        const text = typeof raw === 'string'
          ? raw
          : (raw && raw.data !== undefined ? String(raw.data) : raw.toString('utf8'));
        const msg = JSON.parse(text);
        if (msg.type === 'pong' || msg.type === 'registered') return;
        if (msg.type === 'unlock') {
          const reqTok = typeof msg.token === 'string' ? msg.token : '';
          const reqId = typeof msg.requestId === 'string' ? msg.requestId : '';
          if (reqTok === token) {
            if (!reqId || !processedRelayReqs.has(reqId)) {
              if (reqId) {
                processedRelayReqs.add(reqId);
                if (processedRelayReqs.size > 300) processedRelayReqs.clear();
              }
              console.log(`[FingerUnlock Relay Bridge] Remote unlock received (${reqId || 'no-id'}) -> unlocking Windows`);
              await triggerLocalServiceUnlock(localPort, token, reqId);
            }
            try {
              ws.send(JSON.stringify({ type: 'ack', requestId: reqId, deviceId }));
            } catch {}
          }
        } else if (msg.type === 'http_proxy') {
          const reqTok = typeof msg.token === 'string' ? msg.token : '';
          const reqPath = (msg.path === '/challenge' || msg.path === '/approve' || msg.path === '/pair2') ? msg.path : '';
          if (reqTok === token && reqPath) {
            const localRes = await forwardLocalServicePost(localPort, reqPath, msg.body || {}, token);
            try {
              ws.send(JSON.stringify({
                type: 'http_proxy_res',
                proxyId: msg.proxyId,
                status: localRes.status,
                body: localRes.body,
              }));
            } catch {}
          } else {
            try {
              ws.send(JSON.stringify({
                type: 'http_proxy_res',
                proxyId: msg.proxyId,
                status: 403,
                body: JSON.stringify({ error: 'Forbidden proxy call' }),
              }));
            } catch {}
          }
        }
      } catch {}
    };

    if (typeof ws.on === 'function') {
      ws.on('open', onOpen);
      ws.on('message', onMessage);
      ws.on('unexpected-response', (_req, resp) => {
        bridgeLog(`[FingerUnlock Relay Bridge] Unexpected HTTP ${resp ? resp.statusCode : '?'} -> reconnecting`);
        closeAndReconnect(2500);
      });
      ws.on('close', () => closeAndReconnect(2000));
      ws.on('error', (err) => {
        bridgeLog(`[FingerUnlock Relay Bridge] Socket error: ${err.message}`);
        closeAndReconnect(2000);
      });
    } else {
      ws.onopen = onOpen;
      ws.onmessage = onMessage;
      ws.onclose = () => closeAndReconnect(2000);
      ws.onerror = () => closeAndReconnect(2000);
    }
  }

  // Outer watchdog (keep ref'd so --relay-only event loop never exits during reconnect pauses)
  const watchdog = setInterval(() => {
    const staleOpen = isOpen && (Date.now() - lastPongAt > 25000);
    const stuckConnecting = !isOpen && !reconnectTimer && (Date.now() - lastAttemptAt > 15000);
    if (staleOpen || stuckConnecting) {
      bridgeLog('[FingerUnlock Relay Bridge] Watchdog reset triggered -> reconnecting');
      connectOnce();
    }
  }, 10000);

  connectOnce();
}

function checkPrimaryRelayStatus() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${PORT}/api/status`, { timeout: 1500 }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const j = JSON.parse(data);
          resolve(!!j.relayConnected);
        } catch { resolve(false); }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function startFallbackRelayUntilPrimaryRecovers() {
  startRelayBridge();
  const handoffTimer = setInterval(async () => {
    if (await checkPrimaryRelayStatus()) {
      bridgeLog('[FingerUnlock Desktop] Primary boot bridge is now connected to Relay -> exiting fallback helper.');
      clearInterval(handoffTimer);
      process.exit(0);
    }
  }, 5000);
}

const isRelayOnlyArg = process.argv.includes('--relay-only');

if (isRelayOnlyArg) {
  console.log('[FingerUnlock Desktop] Starting Railway relay helper (--relay-only)...');
  startFallbackRelayUntilPrimaryRecovers();
} else {
  server.on('error', async (err) => {
    if (err && err.code === 'EADDRINUSE') {
      const primaryOk = await checkPrimaryRelayStatus();
      if (primaryOk) {
        console.log(`[FingerUnlock Desktop] Port ${PORT} and Relay Bridge already active. Exiting duplicate.`);
        process.exit(0);
      }
      console.warn(`[FingerUnlock Desktop] Port ${PORT} held by older/offline instance -> running Relay Bridge fallback until reboot/restart.`);
      startFallbackRelayUntilPrimaryRecovers();
      return;
    }
    console.error('[FingerUnlock Desktop] Server error:', err.message);
    process.exit(1);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[FingerUnlock Desktop] Running at http://127.0.0.1:${PORT} (listening on 0.0.0.0:${PORT})`);
    startRelayBridge();
  });
}
