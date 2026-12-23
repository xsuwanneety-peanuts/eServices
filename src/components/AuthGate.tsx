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
import { ON_SERVER } from '../lib/backend';
import { SIGNED_OUT_EVENT, serverJson } from '../utils/serverApi';
import { resetServerData } from '../utils/serverCollection';
import {
  OTP_FLOW,
  OtpError,
  PendingOtp,
  RESEND_AFTER_MS,
  checkCode,
  checkCodeSession,
  loadPending,
  requestOtp,
  savePending,
  sendCode as sendCoreCode,
  verifyOtp,
} from '../utils/otpLogin';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  CircleCheck,
  ClipboardCheck,
  FileText,
  KeyRound,
  Loader2,
  Mail,
  MailCheck,
  MailOpen,
  PenLine,
  Receipt,
  RotateCw,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react';
import companyLogo from '../assets/company-logo.png';
import { OtpBoxes } from './OtpBoxes';

interface AuthContextType {
  user: User;
  /** Signed in with one of the admin accounts listed in ADMIN_EMAILS. */
  isAdminLogin: boolean;
  signOutUser: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Server build: the sign-in screen fires this once the session cookie is set. */
const SIGNED_IN_EVENT = 'deskos:signed-in';

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthGate');
  return context;
};

/** Shows the sign-in screen until someone is signed in, then renders the app. */
export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // undefined: still checking the saved sign-in, null: signed out
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    if (!ON_SERVER) return onAuthStateChanged(auth, setUser);
    // Server build: who is signed in comes from the session cookie (GET /api/me)
    const load = () =>
      serverJson<{ email: string; name: string }>('GET', '/api/me')
        .then(me => setUser({ email: me.email, uid: `session:${me.email}`, displayName: me.name } as unknown as User))
        .catch(() => setUser(null));
    // Signed out (here, or the server said the session is gone): forget the data before anyone else signs in
    const signedOut = () => {
      resetServerData();
      setUser(null);
    };
    void load();
    window.addEventListener(SIGNED_IN_EVENT, load);
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    return () => {
      window.removeEventListener(SIGNED_IN_EVENT, load);
      window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
    };
  }, []);

  if (user === undefined) return <FullScreenLoader message="กำลังตรวจสอบการเข้าสู่ระบบ..." />;
  if (user === null) return <SignInScreen />;

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdminLogin: ADMIN_EMAILS.includes(user.email?.toLowerCase() ?? ''),
        signOutUser: ON_SERVER
          ? () =>
              void serverJson('POST', '/api/auth/logout', {}).finally(() => {
                resetServerData();
                setUser(null);
              })
          : () => void signOut(auth),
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

// The four things the system offers, shown on the sign-in card
const FEATURES = [
  { Icon: FileText, label: 'เอกสารภายใน' },
  { Icon: CircleCheck, label: 'อนุมัติด้วยระบบ' },
  { Icon: BookOpen, label: 'คลังความรู้' },
  { Icon: Bot, label: 'ผู้ช่วย AI' },
];

// Decorative tiles around the sign-in card. Phones show only the ones clear of the card.
const BACKGROUND_TILES = [
  { Icon: Mail, className: 'hidden sm:flex w-16 h-16 left-[5%] top-[18%] -rotate-12' },
  { Icon: UserRound, className: 'hidden md:flex w-14 h-14 left-[18%] top-[4%] rotate-6' },
  { Icon: PenLine, className: 'flex w-12 h-12 left-[46%] -top-2 -rotate-6' },
  { Icon: MailOpen, className: 'hidden md:flex w-16 h-16 right-[17%] top-[3%] rotate-6' },
  { Icon: Receipt, className: 'hidden sm:flex w-16 h-16 right-[5%] top-[30%] rotate-12' },
  { Icon: Users, className: 'hidden sm:flex w-[72px] h-[72px] left-[4%] bottom-[8%] -rotate-6' },
  { Icon: Bot, className: 'hidden md:flex w-14 h-14 left-[24%] bottom-[2%] -rotate-12' },
  { Icon: ClipboardCheck, className: 'hidden md:flex w-14 h-14 right-[24%] bottom-[3%] rotate-6' },
  { Icon: BookOpen, className: 'hidden sm:flex w-[72px] h-[72px] right-[4%] bottom-[9%] rotate-12' },
  { Icon: FileText, className: 'flex w-12 h-12 left-[6%] -bottom-1 sm:hidden rotate-12' },
  { Icon: CircleCheck, className: 'flex w-12 h-12 right-[6%] -bottom-1 sm:hidden -rotate-12' },
];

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
      if (OTP_FLOW === 'core') {
        await sendCoreCode(address);
        keepPending({ email: address, sentAt: Date.now(), remember });
      } else {
        const { ref, proof } = await requestOtp(address, resend);
        keepPending({ email: address, ref, proof, sentAt: Date.now(), remember });
      }
      setOtp('');
      setNotice(resend ? 'ส่งรหัส OTP ใหม่แล้ว' : '');
    } catch (err) {
      // Asked again too soon: a code went out moments ago, so wait on the code step for the time the server gives
      if (err instanceof OtpError && err.secondsLeft !== undefined) {
        keepPending({ email: address, sentAt: Date.now() - (RESEND_AFTER_MS - err.secondsLeft * 1000), remember });
      }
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
      if (ON_SERVER) {
        // The server sets the session cookie; AuthGate then reads who is signed in from /api/me
        await checkCodeSession(pending.email, otp, pending.remember);
        saveRememberedEmail(pending.remember ? pending.email : '');
        savePending(null);
        window.dispatchEvent(new Event(SIGNED_IN_EVENT));
        return;
      }
      const token =
        OTP_FLOW === 'core'
          ? await checkCode(pending.email, otp)
          : await verifyOtp(pending.email, otp, pending.ref ?? '', pending.proof ?? '');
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
    'w-full pl-10 pr-3 py-3 border border-slate-300 rounded-xl bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:border-red-600 focus:ring-2 focus:ring-red-100 transition-colors';
  const primaryButton =
    'w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-sm font-bold shadow-sm shadow-red-900/10 transition-colors cursor-pointer';
  const errorLine = error && (
    <p role="alert" className="flex items-center gap-1.5 text-xs font-semibold text-rose-700">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      {error}
    </p>
  );

  return (
    <div
      className="relative min-h-screen w-full overflow-hidden bg-slate-100 flex items-center justify-center px-4 py-8"
      style={{ backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: '20px 20px' }}
    >
      {/* Decoration: icons on white tiles around the card */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {BACKGROUND_TILES.map(({ Icon, className }, index) => (
          <div
            key={index}
            className={`absolute flex items-center justify-center rounded-2xl bg-white border border-slate-200 shadow-sm text-red-700 ${className}`}
          >
            <Icon className="w-1/2 h-1/2" strokeWidth={1.75} />
          </div>
        ))}
      </div>

      <div className="relative w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-xl shadow-slate-300/40 px-6 py-8 sm:px-10 sm:py-10">
        <img src={companyLogo} alt="Jaymart Insurance" className="mx-auto w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full shadow-md shadow-red-900/20" />
        <h1 className="mt-3 text-center text-2xl sm:text-3xl font-black tracking-tight text-slate-900">DeskOS</h1>
        <p className="text-center text-sm text-slate-500 mt-0.5">ระบบเอกสารภายในองค์กร</p>
        <ul className="mt-4 grid grid-cols-2 gap-1.5">
          {FEATURES.map(({ Icon, label }) => (
            <li
              key={label}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700"
            >
              <Icon className="w-3.5 h-3.5 text-red-700" />
              {label}
            </li>
          ))}
        </ul>

        {pending ? (
          <form onSubmit={handleCode} className="mt-6 space-y-4">
            <div className="text-center">
              <p className="inline-flex items-center gap-1.5 text-lg font-bold text-slate-900">
                <ShieldCheck className="w-5 h-5 text-red-700" />
                ใส่รหัส OTP
              </p>
              {OTP_FLOW !== 'core' && <p className="text-xs text-slate-500">ส่งรหัส 6 หลักไปที่อีเมลของคุณแล้ว</p>}
            </div>

            {OTP_FLOW === 'core' ? (
              // Company manual 7: the same words whether or not the email has an account
              <div role="status" className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                <MailCheck className="inline w-4 h-4 mr-1 -mt-0.5 text-red-700" />
                ถ้าอีเมล <strong className="text-slate-900 break-all">{pending.email}</strong> อยู่ในระบบ จะได้รับรหัส 6 หลัก · รหัสหมดอายุใน 10 นาที · ไม่ได้รับให้ตรวจ junk แล้วกดส่งรหัสใหม่ หรือติดต่อผู้ดูแลระบบ
              </div>
            ) : (
              <div role="status" className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <p className="flex items-center gap-1.5 font-semibold text-slate-800 break-all">
                  <MailCheck className="w-4 h-4 shrink-0 text-red-700" />
                  {pending.email}
                </p>
                <p>
                  รหัสอ้างอิง (Ref): <strong className="font-mono text-slate-900">{pending.ref}</strong>
                </p>
              </div>
            )}

            <OtpBoxes id="signin-otp" value={otp} onChange={setOtp} disabled={busy} />

            {notice && !error && (
              <p role="status" className="text-center text-xs font-semibold text-emerald-700">
                {notice}
              </p>
            )}
            {errorLine}

            <button type="submit" disabled={busy || (OTP_FLOW === 'core' && !/^\d{6}$/.test(otp))} className={primaryButton}>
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
                {OTP_FLOW === 'core'
                  ? resendWait > 0
                    ? `ส่งรหัสใหม่ (${resendWait} วิ)`
                    : 'ส่งรหัสใหม่'
                  : resendWait > 0
                    ? `ส่งรหัสอีกครั้ง (${resendWait} วิ)`
                    : 'ส่งรหัสอีกครั้ง'}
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

            <p className="text-[11px] text-slate-400 text-center">ไม่พบอีเมล? ลองดูในโฟลเดอร์ Junk / Spam</p>
          </form>
        ) : (
          <form onSubmit={handleEmail} className="mt-6 space-y-4">
            <div>
              <label htmlFor="signin-email" className="block text-xs font-semibold text-slate-700 mb-1">
                อีเมลบริษัท
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-red-700" />
                <input
                  id="signin-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="name@jaymartinsurance.co.th"
                  className={inputClass}
                />
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={e => setRemember(e.target.checked)}
                className="mt-0.5 w-3.5 h-3.5 accent-red-700 cursor-pointer"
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
              {OTP_FLOW === 'core' ? 'รับรหัส OTP' : 'ขอรหัส OTP'}
            </button>

            <p className="text-[11px] text-slate-400 text-center">ขอบัญชีเข้าใช้งานได้จากฝ่าย Information Technology</p>
          </form>
        )}
      </div>
    </div>
  );
};
