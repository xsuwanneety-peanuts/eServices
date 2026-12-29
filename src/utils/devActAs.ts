// "Test as another employee" for local development only: an admin signed in with OTP picks
// anyone in the dev Employee Directory and the app behaves as that person (department, role,
// approve buttons, the name that signs). The local server does too: every call says who, and the
// router of the local PHP server (not in this repository, never deployed) signs that person in.
// The deployed server knows nothing about it.
//
// Two locks, both needed: the Vite dev server (`npm run dev`; a build sets DEV to false and the
// switcher is left out of the bundle) and the development settings.
export const DEV_ACT_AS = import.meta.env.DEV && import.meta.env.VITE_APP_ENV === 'development';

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

/** Whom this page was loaded as: another tab may pick someone else meanwhile. */
const actingId = readDevActAs();

/** Goes with every call to the server ({} outside local dev). */
export const devActAsHeader = (): Record<string, string> => (DEV_ACT_AS && actingId ? { 'X-DeskOS-Act-As': actingId } : {});

export const writeDevActAs = (employeeId: string) => {
  if (!DEV_ACT_AS) return;
  try {
    if (employeeId) localStorage.setItem(STORAGE_KEY, employeeId);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode: the choice just lasts until the page reloads
  }
};
