/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'development', 'uat' or 'production'; anything but production shows a badge. */
  readonly VITE_APP_ENV: string;
  /** 'true' to fill empty data with sample employees and requests. */
  readonly VITE_SEED_SAMPLE_DATA: string;
  /** Comma-separated admin sign-in emails. */
  readonly VITE_ADMIN_EMAILS: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
