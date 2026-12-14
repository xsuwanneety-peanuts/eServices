import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithCustomToken,
  signOut,
  User,
} from 'firebase/auth';
import { ADMIN_EMAILS, auth } from '../lib/firebase';
import { PendingOtp, RESEND_AFTER_MS, loadPending, requestOtp, savePending, verifyOtp } from '../utils/otpLogin';
import { AlertTriangle, ArrowLeft, KeyRound, Loader2, Mail, MailCheck, RotateCw } from 'lucide-react';

interface AuthContextType {
  user: User;
  /** Signed in with one of the admin accounts listed in ADMIN_EMAILS. */
  isAdminLogin: boolean;
  signOutUser: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthGate');
  return context;
};

/** Shows the sign-in screen until someone is signed in, then renders the app. */
export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // undefined: still checking the saved sign-in, null: signed out
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  if (user === undefined) return <FullScreenLoader message="กำลังตรวจสอบการเข้าสู่ระบบ..." />;
  if (user === null) return <SignInScreen />;

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdminLogin: ADMIN_EMAILS.includes(user.email?.toLowerCase() ?? ''),
        signOutUser: () => void signOut(auth),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const FullScreenLoader: React.FC<{ message: string }> = ({ message }) => (
  <div className="h-screen w-screen flex items-center justify-center bg-slate-50 text-slate-500">
    <div className="flex items-center gap-2 text-sm">
      <Loader2 className="w-5 h-5 animate-spin text-red-600" />
      {message}
    </div>
  </div>
);

// The email of the last remembered sign-in, filled in next time.
const REMEMBERED_EMAIL_KEY = 'signin:rememberedEmail';
const readRememberedEmail = () => {
  try {
    return localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
};
const saveRememberedEmail = (email: string) => {
  try {
    if (email) localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
    else localStorage.removeItem(REMEMBERED_EMAIL_KEY);
  } catch {
    // Storage blocked (private window): nothing to remember
  }
};

const BAD_EMAIL = 'กรุณาระบุอีเมลให้ถูกต้อง';
const BAD_OTP = 'กรุณาระบุรหัส OTP 6 หลัก';
const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Seconds until the resend button works again (0 when it does), ticking every second. */
const useResendWait = (sentAt: number | undefined) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!sentAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sentAt]);
  return sentAt ? Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000)) : 0;
};

/** Sign-in with the company OTP: email first, then the 6-digit code sent to it. */
const SignInScreen: React.FC = () => {
  const [email, setEmail] = useState(readRememberedEmail);
  // On by default: signing in once per computer, as before
  // A code on its way (kept through a refresh); null: asking for the email
  const [pending, setPending] = useState<PendingOtp | null>(loadPending);
  // Kept with the pending code, so a refresh on the code step does not tick it again
  const [remember, setRemember] = useState(() => pending?.remember ?? true);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const resendWait = useResendWait(pending?.sentAt);

  const keepPending = (next: PendingOtp | null) => {
    savePending(next);
    setPending(next);
  };

  const sendCode = async (address: string, resend: boolean) => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const { ref, proof } = await requestOtp(address, resend);
      keepPending({ email: address, ref, proof, sentAt: Date.now(), remember });
      setOtp('');
      setNotice(resend ? 'ส่งรหัส OTP ใหม่แล้ว' : '');
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const handleEmail = (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!looksLikeEmail(address)) {
      setError(BAD_EMAIL);
      return;
    }
    void sendCode(address, false);
  };

  const handleCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pending) return;
    setError('');
    setNotice('');
    if (!/^\d{6}$/.test(otp)) {
      setError(BAD_OTP);
      return;
    }
    setBusy(true);
    try {
      const token = await verifyOtp(pending.email, otp, pending.ref, pending.proof);
      // Remembered: stays signed in on this browser until signing out. Not remembered: only
      // until the tab or browser is closed (for shared computers)
      await setPersistence(auth, pending.remember ? browserLocalPersistence : browserSessionPersistence);
      saveRememberedEmail(pending.remember ? pending.email : '');
      await signInWithCustomToken(auth, token);
      savePending(null);
    } catch (err) {
      const message = (err as { code?: string; message?: string })?.code
        ? 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่'
        : (err as Error).message;
      setError(message);
      setBusy(false);
    }
  };

  const changeEmail = () => {
    keepPending(null);
    setOtp('');
    setError('');
    setNotice('');
  };

  const inputClass =
    'w-full px-3 py-2.5 border border-slate-300 rounded-xl bg-white text-sm text-slate-800 focus:outline-hidden focus:border-red-500';
  const primaryButton =
    'w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-bold shadow-xs transition-colors cursor-pointer';
  const errorLine = error && (
    <p role="alert" className="flex items-center gap-1.5 text-xs font-semibold text-rose-700">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      {error}
    </p>
  );

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="text-center text-3xl font-black tracking-tight text-red-700">JMI E-Service</p>
        <p className="text-center text-xs text-slate-500 mt-1">ระบบเอกสารภายในองค์กร</p>

        {pending ? (
          <form onSubmit={handleCode} className="mt-6 bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-1">
              <p className="flex items-center gap-1.5 font-bold">
                <MailCheck className="w-4 h-4 shrink-0" />
                ส่งรหัส OTP ไปที่
              </p>
              <p className="font-semibold break-all">{pending.email}</p>
              <p>
                รหัสอ้างอิง (Ref): <strong className="font-mono">{pending.ref}</strong>
              </p>
              <p className="text-emerald-700">ไม่พบอีเมล ลองดูในโฟลเดอร์ Junk / Spam</p>
            </div>

            <div>
              <label htmlFor="signin-otp" className="block text-xs font-semibold text-slate-700 mb-1">
                รหัส OTP 6 หลัก
              </label>
              <input
                id="signin-otp"
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className={`${inputClass} text-center font-mono text-lg tracking-[0.5em]`}
                autoFocus
              />
            </div>

            {notice && !error && (
              <p role="status" className="text-xs font-semibold text-emerald-700">
                {notice}
              </p>
            )}
            {errorLine}

            <button type="submit" disabled={busy} className={primaryButton}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              ยืนยัน
            </button>

            <div className="flex items-center justify-between text-xs font-semibold">
              <button
                type="button"
                onClick={() => void sendCode(pending.email, true)}
                disabled={busy || resendWait > 0}
                className="inline-flex items-center gap-1.5 text-red-700 hover:text-red-800 disabled:text-slate-400 disabled:cursor-default cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                {resendWait > 0 ? `ส่งรหัสอีกครั้ง (${resendWait} วิ)` : 'ส่งรหัสอีกครั้ง'}
              </button>
              <button
                type="button"
                onClick={changeEmail}
                disabled={busy}
                className="inline-flex items-center gap-1.5 text-slate-600 hover:text-red-700 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                เปลี่ยนอีเมล
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleEmail} className="mt-6 bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div>
              <label htmlFor="signin-email" className="block text-xs font-semibold text-slate-700 mb-1">
                อีเมล
              </label>
              <input
                id="signin-email"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className={inputClass}
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={e => setRemember(e.target.checked)}
                className="mt-0.5 w-3.5 h-3.5 accent-red-600 cursor-pointer"
              />
              <span>
                <span className="font-semibold">จดจำการเข้าสู่ระบบในเครื่องนี้</span>
                <span className="block text-[11px] text-slate-400">
                  ไม่ต้องล็อกอินใหม่ทุกครั้ง และจำอีเมลไว้ · ไม่ควรเลือกบนเครื่องที่ใช้ร่วมกับคนอื่น
                </span>
              </span>
            </label>

            {errorLine}

            <button type="submit" disabled={busy} className={primaryButton}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              ขอรหัส OTP
            </button>

            <p className="text-[11px] text-slate-400 text-center">ขอบัญชีเข้าใช้งานได้จากฝ่าย Information Technology</p>
          </form>
        )}
      </div>
    </div>
  );
};
