# Hostinger Domain Pull & Publish Guide (`retalview-rgm.store`)

This repository (`https://github.com/mokhatab/rgm_command-deck.git`, branch `main`) powers the **RGM Command Deck SaaS** with Super Admin `khatab@retalview-rgm.store` and Hostinger official mail defaults (`smtp.hostinger.com:465` / `imap.hostinger.com:993`).

---

## Option A (Recommended): Connect `retalview-rgm.store` DNS on Hostinger to Cloud Run

Shared Hostinger web plans run static HTML/PHP natively, while this Next.js 15 + Express SSR + Firebase Admin application runs production-grade on Cloud Run (`rgm-command-deck`, region `europe-west2`, service URL `https://rgm-hospitality-deck.cloud.run`).

1. **Map Custom Domain on Google Cloud Run:**
   - Open Google Cloud Console -> **Cloud Run** -> **Domain Mappings** (or `Integrations`) -> **Add Mapping**.
   - Select service `rgm-command-deck` (`europe-west2`) and enter:
     - `retalview-rgm.store`
     - `www.retalview-rgm.store`
2. **Update Hostinger hPanel DNS Zone (`retalview-rgm.store`):**
   - Go to **hPanel -> Domains -> retalview-rgm.store -> DNS / Nameservers**.
   - Set **A / AAAA** records on `@` to the Google IPv4/IPv6 addresses shown in Cloud Run Domain Mappings.
   - Set **CNAME** on `www` -> `ghs.googlehosted.com.`.
   - **Keep Hostinger Email Records intact** so `khatab@retalview-rgm.store` continues receiving/sending official notifications:
     - `MX`: `mx1.hostinger.com` (priority `5`), `mx2.hostinger.com` (priority `10`)
     - `TXT (SPF)`: `v=spf1 include:_spf.mail.hostinger.com ~all`
3. **Authorize Domain in Firebase Authentication:**
   - Go to **Firebase Console -> Authentication -> Settings -> Authorized domains** -> **Add domain**:
     - `retalview-rgm.store`
     - `www.retalview-rgm.store`

---

## Option B: Direct Git Pull & Node.js Publish on Hostinger VPS / Node.js Hosting

If running directly on Hostinger Cloud/VPS Node.js 22 (or hPanel Git / Node.js Web App):

1. **Pull latest `main`:**
   - Repository: `https://github.com/mokhatab/rgm_command-deck.git`
   - Branch: `main`
   - Or SSH into your Hostinger Node directory and run:
     ```bash
     bash deploy/hostinger/pull-and-build.sh
     ```
2. **Required Runtime Environment Variables:**
   - `NODE_ENV=production`
   - `PORT=8080` (or Hostinger-assigned port)
   - `FIREBASE_PROJECT_ID=alpine-odyssey-z3skh`
   - `MAIL_PASSWORD=<mailbox-password-for-khatab@retalview-rgm.store>`
   - `GOOGLE_APPLICATION_CREDENTIALS=/path/to/firebase-service-account.json`
3. **Start Command:**
   ```bash
   npm start
   ```
   Verify health endpoint returns `{ "ok": true }`:
   ```bash
   curl -fsS http://127.0.0.1:${PORT:-8080}/api/v1/health
   ```
