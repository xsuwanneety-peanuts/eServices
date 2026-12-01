// Ticket categories, worked out from an email's subject (used by the email-to-ticket Worker in
// bot/src/emailTicket.ts). Confirmed with the user on 2026-11-30.

/** Categories worked out from the subject. Time limits in hours. */
export const EMAIL_TICKET_CATEGORIES: { key: string; label: string; words: string[]; slaHours: number }[] = [
  { key: 'claim', label: 'เคลม', words: ['เคลม', 'claim', 'สินไหม', 'อุบัติเหตุ', 'รถชน'], slaHours: 8 },
  { key: 'renewal', label: 'ต่ออายุ', words: ['ต่ออายุ', 'renew'], slaHours: 24 },
  { key: 'quotation', label: 'ใบเสนอราคา', words: ['ใบเสนอราคา', 'quotation', 'เสนอราคา'], slaHours: 24 },
  { key: 'change', label: 'แก้ไขข้อมูล', words: ['แก้ไข', 'เปลี่ยน', 'endorse'], slaHours: 48 },
  { key: 'other', label: 'อื่นๆ', words: [], slaHours: 48 },
];

const categoryOf = (key: string) =>
  EMAIL_TICKET_CATEGORIES.find(c => c.key === key) ?? EMAIL_TICKET_CATEGORIES[EMAIL_TICKET_CATEGORIES.length - 1];

export const categoryLabel = (key: string) => categoryOf(key).label;

/** The category whose words appear first in the subject; "other" when none do. */
export const categoryFromSubject = (subject: string): string => {
  const text = subject.toLowerCase();
  return EMAIL_TICKET_CATEGORIES.find(c => c.words.some(w => text.includes(w.toLowerCase())))?.key ?? 'other';
};
