# Test Web Push (Firefox / Push API)

Implementation de test du fonctionnement de **Web Push** decrit dans la documentation Mozilla :
- Demande d'autorisation (`Notification.requestPermission()`)
- Creation d'un abonnement Push chiffre aupres du service Push du navigateur (`updates.push.services.mozilla.com` sur Firefox) avec cles VAPID
- Reception des notifications en arriere-plan via un Service Worker (`public/sw.js`), y compris lorsque l'onglet est ferme
- Gestion du clic sur la notification (`notificationclick`) et desabonnement

## Lancement

```bash
cd /goinfre/mchambon/webpush
npm start
```

Ouvrez ensuite **http://localhost:3000** dans Firefox (`localhost` est considere comme un contexte securise, requis pour les Service Workers et l'API Push).

## Tests automatises

```bash
cd /goinfre/mchambon/webpush
npm test
```
