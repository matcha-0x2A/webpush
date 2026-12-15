'use strict';

const supportBadge = document.getElementById('support-status');
const permissionBadge = document.getElementById('permission-status');
const swBadge = document.getElementById('sw-status');
const subBadge = document.getElementById('sub-status');
const btnSubscribe = document.getElementById('btn-subscribe');
const btnUnsubscribe = document.getElementById('btn-unsubscribe');
const btnSendNow = document.getElementById('btn-send-now');
const btnSendDelayed = document.getElementById('btn-send-delayed');
const pushForm = document.getElementById('push-form');
const pushTitleInput = document.getElementById('push-title');
const pushBodyInput = document.getElementById('push-body');
const subDetails = document.getElementById('subscription-details');
const subJson = document.getElementById('subscription-json');
const eventLog = document.getElementById('event-log');

let swRegistration = null;
let currentSubscription = null;
const hasAndroidBridge = Boolean(
  window.AndroidWebPush && typeof window.AndroidWebPush.showNotification === 'function'
);

function log(message) {
  const time = new Date().toLocaleTimeString('fr-FR');
  eventLog.textContent += `[${time}] ${message}\n`;
  eventLog.scrollTop = eventLog.scrollHeight;
}

function setBadge(el, text, level) {
  el.textContent = text;
  el.className = `badge ${level || ''}`.trim();
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function updateUI() {
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  if (permission === 'granted') {
    setBadge(permissionBadge, 'Accordee (granted)', 'ok');
  } else if (permission === 'denied') {
    setBadge(permissionBadge, 'Refusee (denied)', 'err');
  } else if (permission === 'default') {
    setBadge(permissionBadge, 'Non demandee (default)', 'warn');
  } else {
    setBadge(permissionBadge, 'Non supportee', 'err');
  }

  const hasSub = Boolean(currentSubscription);
  setBadge(subBadge, hasSub ? 'Actif' : hasAndroidBridge ? 'Bridge APK' : 'Aucun', hasSub || hasAndroidBridge ? 'ok' : 'warn');

  btnSubscribe.disabled = !swRegistration || permission === 'denied' || hasSub;
  btnUnsubscribe.disabled = !hasSub;
  btnSendNow.disabled = !hasSub && !hasAndroidBridge;
  btnSendDelayed.disabled = !hasSub && !hasAndroidBridge;

  if (hasSub) {
    subDetails.hidden = false;
    subJson.textContent = JSON.stringify(currentSubscription.toJSON(), null, 2);
  } else {
    subDetails.hidden = true;
    subJson.textContent = '';
  }
}

async function syncSubscriptionWithServer(subscription) {
  const res = await fetch('/api/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!res.ok) {
    throw new Error(`Erreur serveur /api/subscribe (${res.status})`);
  }
}

async function init() {
  const supported =
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  if (!supported) {
    if (hasAndroidBridge) {
      setBadge(supportBadge, 'APK Bridge', 'ok');
      setBadge(swBadge, 'WebView (utiliser Browser pour Firefox)', 'warn');
      log('Mode APK Android detecte : notifications locales via AndroidWebPush actives.');
      log('Pour tester le vrai Service Worker + PushManager, cliquez sur "Browser" (Firefox).');
    } else {
      setBadge(supportBadge, 'Incompatible', 'err');
      log('Ce navigateur ne supporte pas ServiceWorker + PushManager + Notification.');
    }
    updateUI();
    return;
  }

  setBadge(supportBadge, 'Compatible', 'ok');

  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    setBadge(swBadge, 'Actif', 'ok');
    log('Service Worker enregistre et pret.');

    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'PUSH_RECEIVED') {
        log(`Push recu par le Service Worker : "${event.data.payload.title}"`);
      }
    });

    currentSubscription = await swRegistration.pushManager.getSubscription();
    if (currentSubscription) {
      await syncSubscriptionWithServer(currentSubscription);
      log(`Abonnement existant synchronise (${new URL(currentSubscription.endpoint).host}).`);
    }
  } catch (err) {
    setBadge(swBadge, 'Erreur', 'err');
    log(`Erreur Service Worker : ${err.message}`);
  }

  updateUI();
}

async function subscribe() {
  try {
    const permission = await Notification.requestPermission();
    updateUI();
    if (permission !== 'granted') {
      log(`Permission refusee ou ignoree (${permission}).`);
      return;
    }

    const keyRes = await fetch('/api/vapid-public-key');
    const { publicKey } = await keyRes.json();

    currentSubscription = await swRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });

    await syncSubscriptionWithServer(currentSubscription);
    const host = new URL(currentSubscription.endpoint).host;
    log(`Abonnement Push cree aupres de ${host} et enregistre sur le serveur.`);
    updateUI();
  } catch (err) {
    log(`Echec de l'abonnement : ${err.message}`);
  }
}

async function unsubscribe() {
  if (!currentSubscription) {
    return;
  }
  try {
    const endpoint = currentSubscription.endpoint;
    await currentSubscription.unsubscribe();
    await fetch('/api/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    });
    currentSubscription = null;
    log('Desabonnement effectue.');
    updateUI();
  } catch (err) {
    log(`Erreur lors du desabonnement : ${err.message}`);
  }
}

async function sendNotification(delayMs = 0) {
  if (!currentSubscription && hasAndroidBridge) {
    const title = pushTitleInput.value;
    const body = pushBodyInput.value;
    if (delayMs > 0) {
      log(`Notification APK programmee dans ${delayMs / 1000}s...`);
      setTimeout(() => {
        window.AndroidWebPush.showNotification(title, body);
        log(`Notification APK envoyee : "${title}"`);
      }, delayMs);
    } else {
      window.AndroidWebPush.showNotification(title, body);
      log(`Notification APK envoyee : "${title}"`);
    }
    return;
  }
  if (!currentSubscription) {
    return;
  }
  try {
    const res = await fetch('/api/send-notification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: currentSubscription.endpoint,
        title: pushTitleInput.value,
        body: pushBodyInput.value,
        url: '/',
        delayMs,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (data.scheduled) {
      log(`Notification programmee dans ${data.delayMs / 1000}s. Vous pouvez fermer l'onglet.`);
    } else {
      log(`Serveur Push contacte : ${data.sent} envoyee(s), ${data.failed} echec(s).`);
    }
  } catch (err) {
    log(`Erreur d'envoi : ${err.message}`);
  }
}

btnSubscribe.addEventListener('click', subscribe);
btnUnsubscribe.addEventListener('click', unsubscribe);
pushForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sendNotification(0);
});
btnSendDelayed.addEventListener('click', () => sendNotification(5000));

init();
