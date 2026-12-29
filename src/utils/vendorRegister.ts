import type { VendorAction, VendorMasterData } from '../types';
import { serverJson } from './serverApi';
import type { VendorKindType, VendorRequestFields } from './vendorMaster';

// The vendor register lives on the server (server-php/lib/vendors.php). The web only asks whether one
// vendor is already there (the reply has no tax id and no address), and for the entry the requester picks.

export interface VendorMatch {
  source: 'supplier' | 'customer';
  code: string;
  name: string;
  branch: string;
  /** e.g. Suspended, once a request has set it. */
  status: string;
  /** exact: same tax id and branch. possible: same tax id in another branch, or the same name. */
  level: 'exact' | 'possible';
  by: 'taxId' | 'name';
}

export type VendorQuery = Pick<VendorMasterData, 'taxId' | 'branch' | 'nameTh' | 'nameEn'>;

const TIMEOUT_MS = 5000;

/** Rejects when the server refuses, or has not answered in 5 seconds: the form must not wait on it. */
export const checkVendor = async ({ taxId, branch, nameTh, nameEn }: VendorQuery): Promise<VendorMatch[]> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('vendor check timed out')), TIMEOUT_MS);
  });
  try {
    const asked = serverJson<{ matches: VendorMatch[] }>('POST', '/api/vendors/check', { taxId, branch, nameTh, nameEn });
    return (await Promise.race([asked, late])).matches;
  } finally {
    clearTimeout(timer);
  }
};

/** One vendor of the register, as the form's fields ('' where it has nothing, or may not say). */
export interface VendorEntry {
  code: string;
  type: VendorKindType | '';
  nameTh: string;
  nameEn: string;
  taxId: string;
  branch: string;
  address: string;
  paymentTerm: string;
}

/** The entry behind a match, for who typed its number or name. */
export const vendorEntry = async ({ source, code }: Pick<VendorMatch, 'source' | 'code'>, { taxId, branch, nameTh, nameEn }: VendorQuery): Promise<VendorEntry> =>
  (await serverJson<{ vendor: VendorEntry }>('POST', '/api/vendors/entry', { source, code, taxId, branch, nameTh, nameEn })).vendor;

/** Whether the form offers this one's data: a customer only when no supplier was found the same way. */
export const usable = (match: VendorMatch, all: VendorMatch[]): boolean =>
  match.source === 'supplier' || !all.some(m => m.source === 'supplier' && m.by === match.by);

/** The form turned into a change of that vendor: the register's data, and what was typed where it has none. */
export const withEntry = (typed: VendorRequestFields, entry: VendorEntry): VendorRequestFields => {
  const { code, type, ...data } = entry;
  const known = Object.fromEntries(Object.entries(data).filter(([, value]) => value));
  return {
    ...typed,
    ...known,
    action: 'change',
    oldVendorCode: code,
    ...(type && type !== typed.vendorType ? { vendorType: type, vendorSubtype: undefined } : {}),
  };
};

/** A Thai tax id or ID card number while it is typed or pasted: digits only (๐-๙ too), 13 at most. */
export const taxIdDigits = (value: string): string =>
  value
    .replace(/[๐-๙]/g, d => String(d.charCodeAt(0) - 0x0e50))
    .replace(/\D/g, '')
    .slice(0, 13);

export const exactCodes = (matches: VendorMatch[]): string[] => matches.filter(m => m.level === 'exact').map(m => m.code);

/** The reason typed for creating the vendor anyway, if it was for these same vendors ('' otherwise). */
export const reasonFor = (written: VendorMasterData['duplicate'], matches: VendorMatch[]): string =>
  written && written.codes.join() === exactCodes(matches).join() ? written.reason : '';

/** Without the vendor a change / suspend request is about, which is there of course. */
export const otherMatches = (matches: VendorMatch[], ownCode: string): VendorMatch[] => {
  const own = ownCode.trim().toLowerCase();
  return own ? matches.filter(m => m.code.toLowerCase() !== own) : matches;
};

/** A new vendor that is already there may still be sent, with a reason ('' when it can be sent). */
export const duplicateError = (action: VendorAction, matches: VendorMatch[], reason: string): string =>
  action === 'create' && matches.some(m => m.level === 'exact') && !reason.trim()
    ? 'ผู้ขายรายนี้มีอยู่แล้ว กรุณาใช้ "เปลี่ยนแปลง" หรือระบุเหตุผลที่ต้องสร้างใหม่'
    : '';
