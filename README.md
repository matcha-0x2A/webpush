# Test Web Push (Firefox / Push API + Obtainium APK)

Implementation de test du fonctionnement de **Web Push** decrit dans la documentation Mozilla :
- Demande d'autorisation (`Notification.requestPermission()`)
- Creation d'un abonnement Push chiffre aupres du service Push du navigateur (`updates.push.services.mozilla.com` sur Firefox) avec cles VAPID
- Reception des notifications en arriere-plan via un Service Worker (`public/sw.js`), y compris lorsque l'onglet est ferme
- Gestion du clic sur la notification (`notificationclick`) et desabonnement

## Installation sur Android avec Obtainium

1. Dans **Obtainium**, ajoutez l'URL du depot :
   `https://github.com/matcha-0x2A/webpush`
2. Obtainium recupere automatiquement l'APK `webpush-test.apk` depuis **GitHub Releases** (compile par GitHub Actions).
3. Dans l'application, entrez l'URL de votre serveur Web Push (ex: `https://push.offtheframe.art` ou `http://192.168.x.x:3000`).
   - **Mode APK (UnifiedPush / Sunup)** : si un distributeur UnifiedPush (ex: **Sunup** sur GrapheneOS) est installe, l'APK s'y enregistre sans Google Play Services et recoit les push meme ferme.
   - **Mode Navigateur** : le bouton **Browser** ouvre l'URL dans le navigateur pour tester le `PushManager` + Service Worker standard.

## Deploiement conteneur (GHCR + Traefik)

L'image multi-arch (`linux/amd64`, `linux/arm64`) est compilee par GitHub Actions (`.github/workflows/container.yml`) et publiee sur :
`ghcr.io/matcha-0x2a/webpush:latest`

### Variables d'environnement

- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` : cles VAPID (recommandees en secret d'environnement ; generables avec `npx web-push generate-vapid-keys`).
- `VAPID_SUBJECT` : identifiant contact VAPID (ex: `mailto:admin@offtheframe.art`).
- `VAPID_FILE` : chemin de fallback JSON si les variables `VAPID_*` ne sont pas definies (defaut `/data/vapid.json` dans le conteneur).
- `HOST` (defaut `0.0.0.0` dans le conteneur) et `PORT` (defaut `3000`).
- Healthcheck HTTP : `GET /healthz`.

### Exemple `docker-compose.yml` derriere Traefik

```yaml
services:
  webpush:
    image: ghcr.io/matcha-0x2a/webpush:latest
    restart: unless-stopped
    environment:
      VAPID_PUBLIC_KEY: ${VAPID_PUBLIC_KEY}
      VAPID_PRIVATE_KEY: ${VAPID_PRIVATE_KEY}
      VAPID_SUBJECT: mailto:admin@offtheframe.art
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.webpush.rule=Host(`push.offtheframe.art`)"
      - "traefik.http.routers.webpush.entrypoints=websecure"
      - "traefik.http.routers.webpush.tls=true"
      - "traefik.http.routers.webpush.tls.certresolver=letsencrypt"
      - "traefik.http.services.webpush.loadbalancer.server.port=3000"
```

## Lancement local du serveur

```bash
npm ci
HOST=0.0.0.0 PORT=3000 npm start
```

## Tests automatises

```bash
npm test
```
