'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const webpush = require('web-push');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || 'localhost';
const PUBLIC_DIR = path.join(__dirname, 'public');
const VAPID_FILE = process.env.VAPID_FILE || path.join(__dirname, 'vapid.json');
const MAX_BODY_BYTES = 64 * 1024;
const MAX_DELAY_MS = 30_000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/**
 * Load existing VAPID keys from disk or generate and persist a new pair.
 * Persisting ensures browser subscriptions stay valid across server restarts.
 */
function loadOrCreateVapidKeys(filePath = VAPID_FILE) {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    };
  }
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.publicKey && parsed.privateKey) {
      return parsed;
    }
  }
  const keys = webpush.generateVAPIDKeys();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(keys, null, 2) + '\n', 'utf8');
  return keys;
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });

    req.on('error', reject);
  });
}

function hasValidKeys(keys) {
  return Boolean(
    keys &&
      typeof keys.p256dh === 'string' &&
      keys.p256dh.length > 0 &&
      typeof keys.auth === 'string' &&
      keys.auth.length > 0
  );
}

function isValidSubscription(sub) {
  if (!sub || typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://')) {
    return false;
  }
  if (sub.keys !== undefined) {
    return hasValidKeys(sub.keys);
  }
  return sub.unifiedPush === true;
}

function serveStatic(reqPath, res) {
  const relative = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relative);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    const ext = path.extname(resolved);
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': content.length,
    };
    if (relative === 'sw.js') {
      headers['Cache-Control'] = 'no-cache';
      headers['Service-Worker-Allowed'] = '/';
    }
    res.writeHead(200, headers);
    res.end(content);
  });
}

/**
 * Create an HTTP server configured for Web Push testing.
 * Accepts optional overrides for dependency injection in automated tests.
 */
function createApp(options = {}) {
  const vapidKeys = options.vapidKeys || loadOrCreateVapidKeys(options.vapidFile);
  const pushClient = options.pushClient || webpush;
  const fetchImpl = options.fetchImpl || fetch;
  const subscriptions = new Map();

  pushClient.setVapidDetails(
    options.subject || process.env.VAPID_SUBJECT || 'mailto:webpush-test@localhost',
    vapidKeys.publicKey,
    vapidKeys.privateKey
  );

  async function dispatchNotification(targets, payload) {
    const results = [];
    const serialized = JSON.stringify(payload);
    for (const sub of targets) {
      try {
        let statusCode = 201;
        if (hasValidKeys(sub.keys)) {
          const response = await pushClient.sendNotification(sub, serialized);
          statusCode = response && response.statusCode ? response.statusCode : 201;
        } else {
          const response = await fetchImpl(sub.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: serialized,
          });
          statusCode = response.status;
          if (!response.ok) {
            const err = new Error(`UnifiedPush delivery failed (${statusCode})`);
            err.statusCode = statusCode;
            throw err;
          }
        }
        results.push({
          endpoint: sub.endpoint,
          status: 'sent',
          statusCode,
        });
      } catch (err) {
        const statusCode = err && err.statusCode ? err.statusCode : 500;
        if (statusCode === 404 || statusCode === 410) {
          subscriptions.delete(sub.endpoint);
        }
        results.push({
          endpoint: sub.endpoint,
          status: 'failed',
          statusCode,
          error: err.message || 'Push delivery failed',
        });
      }
    }
    return results;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    try {
      if (req.method === 'GET' && url.pathname === '/healthz') {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/vapid-public-key') {
        sendJson(res, 200, { publicKey: vapidKeys.publicKey });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/subscriptions') {
        sendJson(res, 200, {
          count: subscriptions.size,
          endpoints: Array.from(subscriptions.keys()),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/subscribe') {
        const sub = await readJsonBody(req);
        if (!isValidSubscription(sub)) {
          sendJson(res, 400, { error: 'Invalid PushSubscription object' });
          return;
        }
        subscriptions.set(sub.endpoint, sub);
        sendJson(res, 201, { ok: true, count: subscriptions.size });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/unsubscribe') {
        const body = await readJsonBody(req);
        if (!body || typeof body.endpoint !== 'string') {
          sendJson(res, 400, { error: 'Missing endpoint' });
          return;
        }
        const removed = subscriptions.delete(body.endpoint);
        sendJson(res, 200, { ok: true, removed, count: subscriptions.size });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/send-notification') {
        const body = await readJsonBody(req);
        if (subscriptions.size === 0) {
          sendJson(res, 400, { error: 'No active subscriptions registered' });
          return;
        }

        const targets = body.endpoint && subscriptions.has(body.endpoint)
          ? [subscriptions.get(body.endpoint)]
          : Array.from(subscriptions.values());

        const payload = {
          title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Test Web Push',
          body:
            typeof body.body === 'string' && body.body.trim()
              ? body.body.trim()
              : 'Notification recue via le Service Worker et le serveur Push.',
          url: typeof body.url === 'string' && body.url.trim() ? body.url.trim() : '/',
          timestamp: new Date().toISOString(),
        };

        const delayMs = Math.min(Math.max(Number(body.delayMs) || 0, 0), MAX_DELAY_MS);
        if (delayMs > 0) {
          setTimeout(() => {
            dispatchNotification(targets, payload).catch((err) => {
              console.error('Delayed push dispatch error:', err);
            });
          }, delayMs);
          sendJson(res, 202, {
            scheduled: true,
            delayMs,
            targetCount: targets.length,
          });
          return;
        }

        const results = await dispatchNotification(targets, payload);
        const sent = results.filter((r) => r.status === 'sent').length;
        const failed = results.length - sent;
        sendJson(res, 200, { sent, failed, results });
        return;
      }

      if (req.method === 'GET') {
        serveStatic(url.pathname, res);
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      const status = err.message === 'Invalid JSON' ? 400 : 500;
      sendJson(res, status, { error: err.message });
    }
  });

  return { server, subscriptions, vapidKeys };
}

if (require.main === module) {
  const { server } = createApp();
  server.listen(PORT, HOST, () => {
    console.log(`Web Push test server listening on http://${HOST}:${PORT}`);
  });
}

module.exports = {
  createApp,
  isValidSubscription,
  loadOrCreateVapidKeys,
};
