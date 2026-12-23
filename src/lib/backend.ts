// Where the app's data, files and sign-in live, chosen when the web is built:
//   firebase (default): Firestore + Firebase Auth, as on GitHub Pages
//   server: the DeskOS PHP server (/api/data, /api/files, /api/auth, /api/me) on the company server
export const BACKEND: 'firebase' | 'server' = import.meta.env.VITE_BACKEND === 'server' ? 'server' : 'firebase';
export const ON_SERVER = BACKEND === 'server';
