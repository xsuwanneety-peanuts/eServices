# JMI E-Service OTP sign-in Worker

Employees sign in to JMI E-Service with their email and a 6-digit code sent by the company
Backoffice OTP API. This Cloudflare Worker sits between the web page and Backoffice:

1. `POST /otp/request` `{ email, resend? }` checks that the email has an active Firebase account,
   asks Backoffice to email a code, and returns Backoffice's reference with a proof `{ ref, proof }`. The proof (HMAC over email, ref
   and expiry) ties the ref to that email for 10 minutes.
2. `POST /otp/verify` `{ email, otp, ref, proof }` checks the proof, asks Backoffice to check the code and, if it is right,
   returns a Firebase custom token `{ token }` for the person's existing account. The page signs in
   with it, so rights, department and requests stay as they are.

Only the pages in `ALLOWED_ORIGINS` may call it. Per email: one code a minute and five tries a
minute (`[[ratelimits]]` in wrangler.toml); more gets 429. It never stores codes and never logs emails,
codes, refs or tokens. Firestore rules are unchanged.

## Before the first deploy

1. **Backoffice:** the owner of the Backoffice OTP API must agree that E-Service calls it from
   Cloudflare (it fails if Backoffice only accepts certain IP addresses).
2. **Service-account key**, once for dev (`e-service-mockup`) and once for UAT (`e-service-uat-e8402`):
   Firebase console → Project settings → Service accounts → Generate new private key. Keep the
   downloaded JSON file private; never put it in the repo.
3. **Store the key as a secret** (paste the whole JSON file when asked), then delete the download:

   ```
   cd otp-worker
   npm install
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --env dev
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --env uat
   ```

## Deploy

```
npx wrangler deploy --env dev   # jmi-eservice-otp-dev, allows http://localhost:3000
npx wrangler deploy --env uat   # jmi-eservice-otp-uat, allows https://xsuwanneety-peanuts.github.io
```

Put the printed `https://….workers.dev` address in the web app as `VITE_OTP_API_URL`:
`.env.development.local` for dev, `.env.production` for UAT.

## Develop

```
npm test           # unit tests (no network)
npm run typecheck
```

Keep the Email/Password sign-in provider enabled in Firebase: the Teams bot still signs in with it.
