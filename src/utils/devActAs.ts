// "Test as another employee" for local development only: an admin signed in with OTP picks
// anyone in the dev Employee Directory and the app behaves as that person (department, role,
// approve buttons, the name that signs). Firebase still sees the admin's own account.
//
// Three locks, all needed: the Vite dev server (`npm run dev`; a build sets DEV to false and the
// switcher is left out of the bundle), the development settings, and the dev Firebase project.
export const DEV_ACT_AS =
  import.meta.env.DEV &&
  import.meta.env.VITE_APP_ENV === 'development' &&
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'e-service-mockup';

const STORAGE_KEY = 'deskos:devActAs';

/** The employee id picked last time in this browser, or '' (always '' outside local dev). */
export const readDevActAs = (): string => {
  if (!DEV_ACT_AS) return '';
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
};

export const writeDevActAs = (employeeId: string) => {
  if (!DEV_ACT_AS) return;
  try {
    if (employeeId) localStorage.setItem(STORAGE_KEY, employeeId);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode: the choice just lasts until the page reloads
  }
};
