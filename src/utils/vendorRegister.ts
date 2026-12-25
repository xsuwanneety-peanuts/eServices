import type { VendorAction, VendorMasterData } from '../types';
import { serverJson } from './serverApi';

// The vendor register lives on the server (server-php/lib/vendors.php). The web only asks whether one
// vendor is already there; the reply has no tax id and no address.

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

export const checkVendor = async ({ taxId, branch, nameTh, nameEn }: VendorQuery): Promise<VendorMatch[]> =>
  (await serverJson<{ matches: VendorMatch[] }>('POST', '/api/vendors/check', { taxId, branch, nameTh, nameEn })).matches;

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
