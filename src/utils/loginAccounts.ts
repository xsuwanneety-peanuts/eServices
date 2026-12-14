import { deleteApp, initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, getAuth, signOut } from 'firebase/auth';
import { firebaseApp } from '../lib/firebase';

// Sign-in accounts for employees, made from the Employee Directory so an admin adds a person
// in one place. Employees sign in with the company OTP (otp-worker/), so an account only has to
// exist: it gets a long random password nobody knows or uses. Firebase signs in whoever creates
// an account, so accounts are created through a second, short-lived copy of the app: the admin
// stays signed in as themselves.

const randomPassword = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, b => b.toString(36).padStart(2, '0')).join('') + 'Aa1!';
};

export type AccountResult = { ok: true; created: boolean } | { ok: false; message: string };

const errorMessage = (error: unknown): string => {
  const code = (error as { code?: string })?.code ?? '';
  if (code === 'auth/invalid-email') return 'รูปแบบอีเมลไม่ถูกต้อง';
  if (code === 'auth/operation-not-allowed') {
    return 'โปรเจกต์ Firebase นี้ยังไม่ได้เปิดการเข้าสู่ระบบด้วยอีเมล/รหัสผ่าน';
  }
  if (code === 'auth/network-request-failed') return 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาลองใหม่';
  if (code === 'auth/too-many-requests') return 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่';
  return 'สร้างบัญชีเข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่';
};

/** Creates the sign-in account for `email`; one that already exists is left as it is. Sends nothing. */
export const createLoginAccount = async (email: string): Promise<AccountResult> => {
  const helper = initializeApp(firebaseApp.options, `account-maker-${Date.now()}`);
  const helperAuth = getAuth(helper);
  try {
    await createUserWithEmailAndPassword(helperAuth, email, randomPassword());
    await signOut(helperAuth);
    return { ok: true, created: true };
  } catch (error) {
    if ((error as { code?: string })?.code === 'auth/email-already-in-use') return { ok: true, created: false };
    return { ok: false, message: errorMessage(error) };
  } finally {
    await deleteApp(helper).catch(() => undefined);
  }
};
