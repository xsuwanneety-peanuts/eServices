// Settings baked into the web when it is built (.env.development for `npm run dev`, .env.production
// and the Docker build arguments for the image). None of them is a secret.
const env = import.meta.env;

/** 'development', 'uat' or 'production'. Anything but production shows an environment badge. */
export const APP_ENV = env.VITE_APP_ENV || 'development';
export const IS_PRODUCTION = APP_ENV === 'production';
/** Short badge text, e.g. DEV or UAT. */
export const ENV_BADGE = APP_ENV === 'development' ? 'DEV' : APP_ENV.toUpperCase();

/** Whether empty data is filled with sample employees and requests (development only). */
export const SEED_SAMPLE_DATA = env.VITE_SEED_SAMPLE_DATA === 'true';

/**
 * Accounts that may open system settings (Employee Directory, access permissions, approval flows)
 * before anyone is in the directory. The server's ADMIN_EMAILS is what actually enforces it.
 */
export const ADMIN_EMAILS = (env.VITE_ADMIN_EMAILS ?? '')
  .split(',')
  .map(email => email.trim().toLowerCase())
  .filter(Boolean);
