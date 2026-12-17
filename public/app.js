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
const pushTargetSelect = document.getElementById('push-target');
const pushTitleInput = document.getElementById('push-title');
const pushBodyInput = document.getElementById('push-body');
const subDetails = document.getElementById('subscription-details');
const subJson = document.getElementById('subscription-json');
const eventLog = document.getElementById('event-log');

let swRegistration = null;
let currentSubscription = null;
const hasAndroidBridge = Boolean(
  window.AndroidWebPush && typeof window.AndroidWebPush.subscribeUnifiedPush === 'function'
);

function getSubscriptionData(sub) {
  if (!sub) return null;
  return typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
}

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

function updateSendButtons(hasSub) {
  const canSend = pushTargetSelect.value === 'all' || hasSub;
  btnSendNow.disabled = !canSend;
  btnSendDelayed.disabled = !canSend;
}

function updateUI() {
  if (hasAndroidBridge) {
    setBadge(permissionBadge, 'Geree par Android', 'ok');
    const hasSub = Boolean(currentSubscription);
    setBadge(subBadge, hasSub ? 'Actif (UnifiedPush)' : 'Aucun', hasSub ? 'ok' : 'warn');
    btnSubscribe.disabled = hasSub;
    btnUnsubscribe.disabled = !hasSub;
    updateSendButtons(hasSub);
    if (hasSub) {
      subDetails.hidden = false;
      subJson.textContent = JSON.stringify(getSubscriptionData(currentSubscription), null, 2);
    } else {
      subDetails.hidden = true;
      subJson.textContent = '';
    }
    return;
  }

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
  setBadge(subBadge, hasSub ? 'Actif' : 'Aucun', hasSub ? 'ok' : 'warn');

  btnSubscribe.disabled = !swRegistration || permission === 'denied' || hasSub;
  btnUnsubscribe.disabled = !hasSub;
  updateSendButtons(hasSub);

  if (hasSub) {
    subDetails.hidden = false;
    subJson.textContent = JSON.stringify(getSubscriptionData(currentSubscription), null, 2);
  } else {
    subDetails.hidden = true;
    subJson.textContent = '';
  }
}

async function syncSubscriptionWithServer(subscription) {
  const res = await fetch('/api/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(getSubscriptionData(subscription)),
  });
  if (!res.ok) {
    throw new Error(`Erreur serveur /api/subscribe (${res.status})`);
  }
}

async function init() {
  if (hasAndroidBridge) {
    setBadge(supportBadge, 'APK UnifiedPush', 'ok');
    setBadge(swBadge, 'Sunup / Distributeur natif', 'ok');
    log('Mode APK Android detecte : UnifiedPush (Sunup) actif.');

    window.onUnifiedPushEvent = async (event) => {
      if (!event || !event.type) return;
      if (event.type === 'SUBSCRIBED' && event.subscription) {
        try {
          currentSubscription = event.subscription;
          await syncSubscriptionWithServer(currentSubscription);
          const host = new URL(currentSubscription.endpoint).host;
          log(`Abonnement UnifiedPush cree (${host}) et enregistre sur le serveur.`);
        } catch (err) {
          log(`Erreur synchro serveur : ${err.message}`);
        }
        updateUI();
      } else if (event.type === 'UNSUBSCRIBED') {
        currentSubscription = null;
        log('Desabonnement UnifiedPush effectue.');
        updateUI();
      } else if (event.type === 'PUSH_RECEIVED' && event.payload) {
        log(`Push recu via UnifiedPush : "${event.payload.title}"`);
      } else if (event.type === 'ERROR') {
        log(`Erreur UnifiedPush : ${event.message || 'inconnue'}`);
      }
    };

    try {
      const existingRaw = window.AndroidWebPush.getSubscriptionJson();
      if (existingRaw) {
        currentSubscription = JSON.parse(existingRaw);
        await syncSubscriptionWithServer(currentSubscription);
        log(`Abonnement UnifiedPush existant synchronise (${new URL(currentSubscription.endpoint).host}).`);
      }
    } catch (err) {
      log(`Erreur lecture abonnement UnifiedPush : ${err.message}`);
    }

    updateUI();
    return;
  }

  const supported =
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  if (!supported) {
    setBadge(supportBadge, 'Incompatible', 'err');
    log('Ce navigateur ne supporte pas ServiceWorker + PushManager + Notification.');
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
    if (hasAndroidBridge) {
      const keyRes = await fetch('/api/vapid-public-key');
      const { publicKey } = await keyRes.json();
      log('Demande d\'abonnement UnifiedPush (Sunup)...');
      window.AndroidWebPush.subscribeUnifiedPush(publicKey);
      return;
    }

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
    const endpoint = getSubscriptionData(currentSubscription).endpoint;
    if (hasAndroidBridge) {
      window.AndroidWebPush.unsubscribeUnifiedPush();
    } else {
      await currentSubscription.unsubscribe();
    }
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
  const targetMode = pushTargetSelect.value;
  if (targetMode === 'local' && !currentSubscription) {
    return;
  }
  const body = {
    title: pushTitleInput.value,
    body: pushBodyInput.value,
    url: '/',
    delayMs,
  };
  if (targetMode === 'local') {
    body.endpoint = getSubscriptionData(currentSubscription).endpoint;
  }
  try {
    const res = await fetch('/api/send-notification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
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

pushTargetSelect.addEventListener('change', updateUI);
btnSubscribe.addEventListener('click', subscribe);
btnUnsubscribe.addEventListener('click', unsubscribe);
pushForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sendNotification(0);
});
btnSendDelayed.addEventListener('click', () => sendNotification(5000));

init();
