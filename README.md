# Test Web Push (Firefox / Push API + Obtainium APK)

Implementation de test du fonctionnement de **Web Push** decrit dans la documentation Mozilla :
- Demande d'autorisation (`Notification.requestPermission()`)
- Creation d'un abonnement Push chiffre aupres du service Push du navigateur (`updates.push.services.mozilla.com` sur Firefox) avec cles VAPID
- Reception des notifications en arriere-plan via un Service Worker (`public/sw.js`), y compris lorsque l'onglet est ferme
- Gestion du clic sur la notification (`notificationclick`) et desabonnement

## Installation sur GrapheneOS avec Obtainium

1. Dans **Obtainium**, ajoutez l'URL du depot :
   `https://github.com/matcha-0x2A/webpush`
2. Obtainium recupere automatiquement l'APK `webpush-test.apk` depuis **GitHub Releases** (compile par GitHub Actions).
3. Dans l'application, entrez l'URL de votre serveur Web Push (ex: `http://192.168.x.x:3000` ou votre URL `https://...`).
   - L'APK inclut un bridge natif `AndroidWebPush` pour tester les notifications Android dans la WebView.
   - Le bouton **Browser** ouvre l'URL dans **Firefox** pour tester le vrai `PushManager` + Service Worker.

## Lancement du serveur

```bash
npm ci
HOST=0.0.0.0 PORT=3000 npm start
```

## Tests automatises

```bash
npm test
```
