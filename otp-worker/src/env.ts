/** Settings of the Worker: vars in wrangler.toml, the secret set with `wrangler secret put`. */
export interface Env {
  /** Backoffice OTP API (sends and checks the codes). */
  OTP_API_URL: string;
  /** Web pages allowed to call this Worker, comma-separated (e.g. "http://localhost:3000"). */
  ALLOWED_ORIGINS: string;
  /** Secret: the Firebase service-account key file, as JSON. */
  FIREBASE_SERVICE_ACCOUNT: string;
  /** Rate limits per email (wrangler.toml [[ratelimits]]); skipped when not bound. */
  REQUEST_LIMITER?: RateLimiter;
  VERIFY_LIMITER?: RateLimiter;
}

/** Cloudflare's rate-limiting binding. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
