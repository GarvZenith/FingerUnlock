// FingerUnlock Self-Hosted Secure Relay Server
// Routes unlock commands from Phone to Laptop Agent via persistent WebSocket session.
// Supports device identity, strict token authentication, heartbeats, and online presence tracking.

const http = require('http');
const WebSocket = require('ws');

const DEFAULT_PORT = Number(process.env.PORT) || 5590;
const MAX_BODY_BYTES = 64 * 1024; // 64 KB payload guard
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_STALE_SESSION_MS = 45000;
const DEFAULT_CLEANUP_INTERVAL_MS = 30000;

function safeSend(sock, payloadObj) {
  try {
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify(payloadObj));
      return true;
    }
  } catch {}
  return false;
}

/**
 * Creates a configured FingerUnlock HTTP + WebSocket relay server instance.
 * Exported as a factory so automated tests can spin up isolated ephemeral servers.
 */
function createRelayServer(options = {}) {
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const staleSessionMs = options.staleSessionMs ?? DEFAULT_STALE_SESSION_MS;
  const cleanupIntervalMs = options.cleanupIntervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS;
  const quiet = options.quiet ?? false;

  const log = (...args) => {
    if (!quiet) console.log(...args);
  };
  const logErr = (...args) => {
    if (!quiet) console.error(...args);
  };

  // Active laptop WebSocket connections keyed by deviceId
  const laptopSessions = new Map(); // deviceId -> { ws, token, lastPing, machine }
  // Pending HTTP unlock requests waiting for laptop ACK keyed by requestId
  const pendingRequests = new Map(); // requestId -> { res, timeout, deviceId }
  // Pending proxied HTTP (/challenge, /approve) requests waiting for laptop response
  const pendingHttpProxies = new Map(); // proxyId -> { res, timeout, deviceId }
  // Pending [M] lock-screen mobile trigger flags keyed by deviceId
  const pendingTriggers = new Map(); // deviceId -> { id, expiresAt, machine }

  function readJsonBody(req, res, onJson) {
    let body = '';
    let bodyBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      bodyBytes += chunk.length;
      if (bodyBytes > MAX_BODY_BYTES) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payload too large' }));
        req.destroy();
        return;
      }
      body += chunk.toString('utf8');
    });

    req.on('end', () => {
      if (aborted) return;
      try {
        const json = JSON.parse(body || '{}');
        if (!json || typeof json !== 'object' || Array.isArray(json)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'JSON object body required' }));
          return;
        }
        onJson(json);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
      }
    });
  }

  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    // Root summary endpoint for browser / viva inspection
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        service: 'FingerUnlock Secure Relay Server',
        status: 'ok',
        activeLaptops: laptopSessions.size,
        endpoints: ['/health', '/status/:deviceId', '/unlock', 'ws://.../laptop'],
      }));
      return;
    }

    // Health check endpoint
    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', activeLaptops: laptopSessions.size }));
      return;
    }

    // Device status / reachability check endpoint
    if (req.method === 'GET' && url.pathname.startsWith('/status/')) {
      const deviceId = decodeURIComponent(url.pathname.slice('/status/'.length)).trim();
      if (!deviceId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing deviceId' }));
        return;
      }
      const session = laptopSessions.get(deviceId);
      const isOnline = !!(session && session.ws.readyState === WebSocket.OPEN);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        deviceId,
        online: isOnline,
        machine: session ? session.machine : null,
        lastPing: session ? session.lastPing : null,
        locked: session ? !!session.locked : false,
        user: session ? (session.user || null) : null,
      }));
      return;
    }

    // Authenticated remote status / lock state endpoint (POST /info)
    if (req.method === 'POST' && url.pathname === '/info') {
      readJsonBody(req, res, (json) => {
        const deviceId = typeof json.deviceId === 'string' ? json.deviceId.trim() : '';
        const headerToken = typeof req.headers['x-token'] === 'string' ? req.headers['x-token'] : '';
        const token = (typeof json.token === 'string' ? json.token : '') || headerToken;
        if (!deviceId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing deviceId' }));
          return;
        }
        const session = laptopSessions.get(deviceId);
        if (!session || session.ws.readyState !== WebSocket.OPEN) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Laptop is offline / not connected to relay', online: false }));
          return;
        }
        if (session.token && session.token !== token) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Authentication token mismatch' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          online: true,
          deviceId,
          machine: session.machine,
          user: session.user || 'Windows',
          locked: !!session.locked,
          paired: true,
        }));
      });
      return;
    }

    // Phone unlock request endpoint (POST /unlock)
    if (req.method === 'POST' && url.pathname === '/unlock') {
      readJsonBody(req, res, (json) => {
        const deviceId = typeof json.deviceId === 'string' ? json.deviceId.trim() : '';
        const headerToken = typeof req.headers['x-token'] === 'string' ? req.headers['x-token'] : '';
        const token = (typeof json.token === 'string' ? json.token : '') || headerToken;
        const requestId = (typeof json.requestId === 'string' && json.requestId.trim())
          ? json.requestId.trim()
          : `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        if (!deviceId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing deviceId' }));
          return;
        }

        const session = laptopSessions.get(deviceId);
        if (!session || session.ws.readyState !== WebSocket.OPEN) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Laptop is offline / not connected to relay', online: false }));
          return;
        }

        // Strict token check: whenever a laptop session registered a token,
        // the caller MUST supply the exact matching token (empty/missing tokens are rejected).
        if (session.token && session.token !== token) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Authentication token mismatch' }));
          return;
        }

        // Set timeout waiting for laptop WebSocket acknowledgment
        const timeout = setTimeout(() => {
          if (pendingRequests.has(requestId)) {
            pendingRequests.delete(requestId);
            if (!res.writableEnded) {
              res.writeHead(504, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Laptop acknowledgment timeout', requestId }));
            }
          }
        }, requestTimeoutMs);

        pendingRequests.set(requestId, { res, timeout, deviceId });

        // Forward unlock command to laptop WebSocket agent
        if (!safeSend(session.ws, {
          type: 'unlock',
          deviceId,
          requestId,
          token,
          extra: json.extra || {},
        })) {
          clearTimeout(timeout);
          pendingRequests.delete(requestId);
          if (!res.writableEnded) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Laptop socket unavailable', online: false }));
          }
          return;
        }

        log(`[Relay] Routed unlock command for device ${deviceId} (req: ${requestId})`);
      });
      return;
    }

    // E2E encrypted challenge / approve / pair2 proxy over laptop WebSocket
    if (req.method === 'POST' && (url.pathname === '/challenge' || url.pathname === '/approve' || url.pathname === '/pair2')) {
      readJsonBody(req, res, (json) => {
        const deviceId = typeof json.deviceId === 'string' ? json.deviceId.trim() : '';
        const headerToken = typeof req.headers['x-token'] === 'string' ? req.headers['x-token'] : '';
        const token = (typeof json.token === 'string' ? json.token : '') || headerToken;
        if (!deviceId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing deviceId' }));
          return;
        }
        const session = laptopSessions.get(deviceId);
        if (!session || session.ws.readyState !== WebSocket.OPEN) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Laptop is offline / not connected to relay', online: false }));
          return;
        }
        if (session.token && session.token !== token) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Authentication token mismatch' }));
          return;
        }
        const proxyId = `px_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const timeout = setTimeout(() => {
          if (pendingHttpProxies.has(proxyId)) {
            pendingHttpProxies.delete(proxyId);
            if (!res.writableEnded) {
              res.writeHead(504, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Laptop proxy timeout' }));
            }
          }
        }, requestTimeoutMs);
        pendingHttpProxies.set(proxyId, { res, timeout, deviceId });
        if (!safeSend(session.ws, {
          type: 'http_proxy',
          proxyId,
          path: url.pathname,
          token,
          body: json,
        })) {
          clearTimeout(timeout);
          pendingHttpProxies.delete(proxyId);
          if (!res.writableEnded) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Laptop socket unavailable', online: false }));
          }
        }
      });
      return;
    }

    // Laptop Companion -> Relay [M] trigger publish (POST /trigger)
    if (req.method === 'POST' && url.pathname === '/trigger') {
      readJsonBody(req, res, (json) => {
        const deviceId = typeof json.deviceId === 'string' ? json.deviceId.trim() : '';
        const headerToken = typeof req.headers['x-token'] === 'string' ? req.headers['x-token'] : '';
        const token = (typeof json.token === 'string' ? json.token : '') || headerToken;
        if (!deviceId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing deviceId' }));
          return;
        }
        const session = laptopSessions.get(deviceId);
        if (!session || session.ws.readyState !== WebSocket.OPEN) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Laptop session offline' }));
          return;
        }
        if (session.token && session.token !== token) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Authentication token mismatch' }));
          return;
        }
        const triggerId = `trig_${Date.now()}`;
        pendingTriggers.set(deviceId, { id: triggerId, expiresAt: Date.now() + 20000, machine: session.machine });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, triggerId }));
      });
      return;
    }

    // Phone background TriggerMonitor -> Relay [M] trigger check (POST /trigger-check)
    if (req.method === 'POST' && url.pathname === '/trigger-check') {
      readJsonBody(req, res, (json) => {
        const deviceId = typeof json.deviceId === 'string' ? json.deviceId.trim() : '';
        const headerToken = typeof req.headers['x-token'] === 'string' ? req.headers['x-token'] : '';
        const token = (typeof json.token === 'string' ? json.token : '') || headerToken;
        if (!deviceId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing deviceId' }));
          return;
        }
        const session = laptopSessions.get(deviceId);
        if (session && session.token && session.token !== token) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Authentication token mismatch' }));
          return;
        }
        const trig = pendingTriggers.get(deviceId);
        if (trig && Date.now() < trig.expiresAt && session && session.ws.readyState === WebSocket.OPEN) {
          pendingTriggers.delete(deviceId);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ triggered: true, triggerId: trig.id, machine: trig.machine }));
          return;
        }
        pendingTriggers.delete(deviceId);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ triggered: false }));
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  // WebSocket Server for persistent Laptop Agent connections
  const wss = new WebSocket.Server({ server, path: '/laptop' });

  function rejectPendingForDevice(deviceId) {
    for (const [requestId, pending] of pendingRequests.entries()) {
      if (pending.deviceId === deviceId) {
        clearTimeout(pending.timeout);
        pendingRequests.delete(requestId);
        if (!pending.res.writableEnded) {
          pending.res.writeHead(503, { 'Content-Type': 'application/json' });
          pending.res.end(JSON.stringify({
            error: 'Laptop disconnected before acknowledging unlock',
            requestId,
          }));
        }
      }
    }
    for (const [proxyId, pending] of pendingHttpProxies.entries()) {
      if (pending.deviceId === deviceId) {
        clearTimeout(pending.timeout);
        pendingHttpProxies.delete(proxyId);
        if (!pending.res.writableEnded) {
          pending.res.writeHead(503, { 'Content-Type': 'application/json' });
          pending.res.end(JSON.stringify({ error: 'Laptop disconnected during request' }));
        }
      }
    }
  }

  wss.on('connection', (ws, req) => {
    let registeredDeviceId = null;

    log('[Relay] New laptop connection attempt from', req.socket.remoteAddress);

    ws.on('message', (message) => {
      try {
        const data = JSON.parse(message.toString());

        // 1. Laptop Agent Registration (type: 'register')
        if (data.type === 'register') {
          const deviceId = (typeof data.deviceId === 'string' ? data.deviceId : '').trim();
          const token = (typeof data.token === 'string' ? data.token : '').trim();
          const machine = (typeof data.machine === 'string' && data.machine.trim()) ? data.machine.trim() : 'PC';

          if (!deviceId) {
            safeSend(ws, { type: 'error', message: 'deviceId is required' });
            return;
          }

          // Replace an older connection for the same deviceId cleanly
          const existing = laptopSessions.get(deviceId);
          if (existing && existing.ws !== ws && existing.ws.readyState === WebSocket.OPEN) {
            try { existing.ws.close(1000, 'Replaced by newer session'); } catch {}
          }

          registeredDeviceId = deviceId;
          laptopSessions.set(deviceId, {
            ws,
            token,
            machine,
            user: typeof data.user === 'string' ? data.user : '',
            locked: !!data.locked,
            lastPing: Date.now(),
          });

          log(`[Relay] Laptop registered: ${machine} (${deviceId})`);
          safeSend(ws, { type: 'registered', deviceId, status: 'online' });
          return;
        }

        // 2. Heartbeat Ping / State Sync (type: 'ping' | 'state')
        if (data.type === 'ping' || data.type === 'state') {
          if (registeredDeviceId && laptopSessions.has(registeredDeviceId)) {
            const sess = laptopSessions.get(registeredDeviceId);
            sess.lastPing = Date.now();
            if (typeof data.locked === 'boolean') sess.locked = data.locked;
            if (typeof data.user === 'string' && data.user) sess.user = data.user;
          }
          if (data.type === 'ping') {
            safeSend(ws, { type: 'pong', timestamp: Date.now() });
          }
          return;
        }

        // 3. Unlock Acknowledgment from Laptop Agent (type: 'ack')
        if (data.type === 'ack') {
          const requestId = data.requestId;
          const pending = pendingRequests.get(requestId);
          if (pending) {
            clearTimeout(pending.timeout);
            pendingRequests.delete(requestId);
            if (!pending.res.writableEnded) {
              pending.res.writeHead(200, { 'Content-Type': 'application/json' });
              pending.res.end(JSON.stringify({
                status: 'OK',
                message: 'Laptop unlocked successfully',
                requestId,
              }));
            }
            log(`[Relay] ACK received for request ${requestId} -> Phone notified SUCCESS`);
          }
          return;
        }

        // 4. Proxied HTTP Response from Laptop Companion (type: 'http_proxy_res')
        if (data.type === 'http_proxy_res') {
          const proxyId = data.proxyId;
          const pending = pendingHttpProxies.get(proxyId);
          if (pending) {
            clearTimeout(pending.timeout);
            pendingHttpProxies.delete(proxyId);
            if (!pending.res.writableEnded) {
              const status = Number(data.status) || 200;
              const respBody = typeof data.body === 'string' ? data.body : JSON.stringify(data.body || {});
              pending.res.writeHead(status, { 'Content-Type': 'application/json' });
              pending.res.end(respBody);
            }
          }
        }
      } catch (e) {
        logErr('[Relay] Error handling message:', e.message);
      }
    });

    ws.on('close', () => {
      if (registeredDeviceId) {
        const current = laptopSessions.get(registeredDeviceId);
        if (current && current.ws === ws) {
          log(`[Relay] Laptop disconnected: ${registeredDeviceId}`);
          laptopSessions.delete(registeredDeviceId);
          rejectPendingForDevice(registeredDeviceId);
        }
      }
    });

    ws.on('error', (err) => {
      logErr('[Relay] Socket error:', err.message);
    });
  });

  // Periodic cleanup of stale sessions & dead ping timers
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [deviceId, session] of laptopSessions.entries()) {
      if (now - session.lastPing > staleSessionMs) {
        log(`[Relay] Pruning inactive laptop session: ${deviceId}`);
        try { session.ws.terminate(); } catch {}
        laptopSessions.delete(deviceId);
        rejectPendingForDevice(deviceId);
      }
    }
  }, cleanupIntervalMs);

  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  server.on('close', () => {
    clearInterval(cleanupInterval);
    for (const [, pending] of pendingRequests.entries()) {
      clearTimeout(pending.timeout);
    }
    pendingRequests.clear();
    for (const [, pending] of pendingHttpProxies.entries()) {
      clearTimeout(pending.timeout);
    }
    pendingHttpProxies.clear();
    wss.close();
  });

  return { server, wss, laptopSessions, pendingRequests };
}

if (require.main === module) {
  const { server } = createRelayServer();
  server.listen(DEFAULT_PORT, () => {
    console.log(`[FingerUnlock Relay] Listening on port ${DEFAULT_PORT} (HTTP + WebSocket)`);
  });
}

module.exports = { createRelayServer };
