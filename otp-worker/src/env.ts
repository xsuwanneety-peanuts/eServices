/** Settings of the Worker: vars in wrangler.toml, the secret set with `wrangler secret put`. */
export interface Env {
  /** Backoffice OTP API (sends and checks the codes). */
  OTP_API_URL: string;
  /** Web pages allowed to call this Worker, comma-separated (e.g. "http://localhost:3000"). */
  ALLOWED_ORIGINS: string;
  /** Secret: the Firebase service-account key file, as JSON. */
  FIREBASE_SERVICE_ACCOUNT: string;
}
