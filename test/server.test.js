'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const webpush = require('web-push');
const { createApp, loadOrCreateVapidKeys } = require('../server');

function createFakeSubscription() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);

  return {
    endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/test-token-123',
    keys: {
      p256dh: ecdh.getPublicKey().toString('base64url'),
      auth: auth.toString('base64url'),
    },
  };
}

async function startTestServer(options = {}) {
  const vapidKeys = options.vapidKeys || webpush.generateVAPIDKeys();
  const app = createApp({ ...options, vapidKeys });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    ...app,
    baseUrl,
    close: () => new Promise((resolve) => app.server.close(resolve)),
  };
}

test('GET /api/vapid-public-key returns the configured VAPID public key', async () => {
  const vapidKeys = webpush.generateVAPIDKeys();
  const srv = await startTestServer({ vapidKeys });

  try {
    const res = await fetch(`${srv.baseUrl}/api/vapid-public-key`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.publicKey, vapidKeys.publicKey);
  } finally {
    await srv.close();
  }
});

test('GET / and /sw.js serve static assets with Service Worker headers', async () => {
  const srv = await startTestServer();

  try {
    const htmlRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get('content-type'), /text\/html/);

    const swRes = await fetch(`${srv.baseUrl}/sw.js`);
    assert.equal(swRes.status, 200);
    assert.equal(swRes.headers.get('service-worker-allowed'), '/');
    assert.match(swRes.headers.get('content-type'), /application\/javascript/);
  } finally {
    await srv.close();
  }
});

test('Subscribe, send encrypted notification, and unsubscribe lifecycle', async () => {
  const sentCalls = [];
  const vapidKeys = webpush.generateVAPIDKeys();
  const fakePushClient = {
    setVapidDetails: (...args) => webpush.setVapidDetails(...args),
    sendNotification: async (sub, payload) => {
      // Verify real RFC 8291 encryption & VAPID signing succeed for this subscription.
      const details = webpush.generateRequestDetails(sub, payload, {
        vapidDetails: {
          subject: 'mailto:webpush-test@localhost',
          publicKey: vapidKeys.publicKey,
          privateKey: vapidKeys.privateKey,
        },
      });
      sentCalls.push({ sub, payload: JSON.parse(payload), details });
      return { statusCode: 201 };
    },
  };

  const srv = await startTestServer({ vapidKeys, pushClient: fakePushClient });

  try {
    const sub = createFakeSubscription();

    const badSubRes = await fetch(`${srv.baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: 'http://insecure.example' }),
    });
    assert.equal(badSubRes.status, 400);

    const subRes = await fetch(`${srv.baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub),
    });
    assert.equal(subRes.status, 201);
    assert.deepEqual(await subRes.json(), { ok: true, count: 1 });

    const sendRes = await fetch(`${srv.baseUrl}/api/send-notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Hello Firefox', body: 'Test payload' }),
    });
    assert.equal(sendRes.status, 200);
    const sendBody = await sendRes.json();
    assert.equal(sendBody.sent, 1);
    assert.equal(sendBody.failed, 0);

    assert.equal(sentCalls.length, 1);
    assert.equal(sentCalls[0].payload.title, 'Hello Firefox');
    assert.equal(sentCalls[0].details.headers['Content-Encoding'], 'aes128gcm');
    assert.match(sentCalls[0].details.headers.Authorization, /^vapid t=/);

    const unsubRes = await fetch(`${srv.baseUrl}/api/unsubscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    assert.equal(unsubRes.status, 200);
    assert.deepEqual(await unsubRes.json(), { ok: true, removed: true, count: 0 });
  } finally {
    await srv.close();
  }
});

test('Removes expired subscriptions when Push Service responds with 410 Gone', async () => {
  const fakePushClient = {
    setVapidDetails: () => {},
    sendNotification: async () => {
      const err = new Error('Gone');
      err.statusCode = 410;
      throw err;
    },
  };

  const srv = await startTestServer({ pushClient: fakePushClient });

  try {
    const sub = createFakeSubscription();
    await fetch(`${srv.baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub),
    });

    const sendRes = await fetch(`${srv.baseUrl}/api/send-notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Expired test' }),
    });
    assert.equal(sendRes.status, 200);
    const sendBody = await sendRes.json();
    assert.equal(sendBody.sent, 0);
    assert.equal(sendBody.failed, 1);

    const listRes = await fetch(`${srv.baseUrl}/api/subscriptions`);
    const listBody = await listRes.json();
    assert.equal(listBody.count, 0);
  } finally {
    await srv.close();
  }
});

test('Subscribe and send notification to keyless UnifiedPush endpoint', async () => {
  const posted = [];
  const fakeFetch = async (url, init) => {
    posted.push({ url, method: init.method, body: JSON.parse(init.body) });
    return { ok: true, status: 202 };
  };

  const srv = await startTestServer({ fetchImpl: fakeFetch });

  try {
    const upSub = {
      endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/unified-push-raw',
      unifiedPush: true,
    };

    const subRes = await fetch(`${srv.baseUrl}/api/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(upSub),
    });
    assert.equal(subRes.status, 201);

    const sendRes = await fetch(`${srv.baseUrl}/api/send-notification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Hello Sunup', body: 'UnifiedPush payload' }),
    });
    assert.equal(sendRes.status, 200);
    const sendBody = await sendRes.json();
    assert.equal(sendBody.sent, 1);
    assert.equal(sendBody.failed, 0);

    assert.equal(posted.length, 1);
    assert.equal(posted[0].url, upSub.endpoint);
    assert.equal(posted[0].method, 'POST');
    assert.equal(posted[0].body.title, 'Hello Sunup');
  } finally {
    await srv.close();
  }
});

test('GET /healthz returns ok and loadOrCreateVapidKeys honors env vars', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  } finally {
    await srv.close();
  }

  const prevPub = process.env.VAPID_PUBLIC_KEY;
  const prevPriv = process.env.VAPID_PRIVATE_KEY;
  try {
    process.env.VAPID_PUBLIC_KEY = 'env-pub-key';
    process.env.VAPID_PRIVATE_KEY = 'env-priv-key';
    const keys = loadOrCreateVapidKeys('/tmp/should-not-be-created-vapid.json');
    assert.deepEqual(keys, {
      publicKey: 'env-pub-key',
      privateKey: 'env-priv-key',
    });
  } finally {
    if (prevPub === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = prevPub;
    if (prevPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prevPriv;
  }
});
