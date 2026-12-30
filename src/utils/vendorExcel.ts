import type { VendorMasterData } from '../types';
import { saveBlob } from './serverApi';
import { vendorCodeOf } from './vendorMaster';
import { zipFiles } from './zip';

// An approved Vendor Master Request as a row of Accounting's supplier workbook
// (Database_Supplier_Customer, sheet "Supplier"), to be loaded into SunSystems.

/** The columns, in the workbook's order, with its widths. */
export const SUPPLIER_COLUMNS: { name: string; width: number }[] = [
  { name: 'Code', width: 12 },
  { name: 'Name/Add1', width: 43 },
  { name: 'Name/Add2', width: 20 },
  { name: 'ADD/Add3', width: 46 },
  { name: 'ADD/Add4', width: 46 },
  { name: 'ADD/Add5', width: 46 },
  { name: 'ShortHeading', width: 14 },
  { name: 'Lookup', width: 13 },
  { name: 'Tax ID', width: 16 },
  { name: 'Tax Branch/Area', width: 16 },
  { name: 'Payment Terms', width: 15 },
  { name: 'TB Grouping', width: 13 },
  { name: 'A1_FS', width: 13 },
];
/** The same for all 152 suppliers of the workbook of 25.12.2026. */
const TB_GROUPING = 21070101;
const A1_FS = 'BS160301';
/** No name or address field of the workbook is longer. */
const FIELD_LENGTH = 50;

/** `text` over `count` fields: cut at spaces, or inside a word that is too long. What is left over stays in the last one. */
export const splitLines = (text: string, count: number): string[] => {
  const lines: string[] = [];
  let rest = text.replace(/\s+/g, ' ').trim();
  while (lines.length < count - 1 && rest.length > FIELD_LENGTH) {
    let cut = rest.lastIndexOf(' ', FIELD_LENGTH);
    if (cut <= 0) {
      cut = FIELD_LENGTH;
      // Not between a letter and the vowel or tone mark on it
      while (cut > 1 && /\p{M}/u.test(rest[cut])) cut--;
    }
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  lines.push(rest);
  return [...lines, ...Array<string>(count - lines.length).fill('')];
};

/** "00000" for the head office, "00012" for a numbered branch, else as typed (as the register does, vendors.php). */
const branchCode = (branch: string): string => {
  const text = branch.trim();
  if (/สำนักงานใหญ่|head\s*office|^สนญ\.?$|^h\.?o\.?$/i.test(text)) return '00000';
  const number = text.match(/^(?:สาขา(?:ที่)?\s*)?(\d{1,5})$/)?.[1];
  return number ? number.padStart(5, '0') : text;
};

/** "30", "30 วัน" and "30 days" as "30 DAYS"; anything else as typed. */
const paymentTerms = (term: string): string => {
  const days = term.trim().match(/^(\d+)\s*(?:วัน|days?)?$/i)?.[1];
  return days ? `${days} DAYS` : term.trim();
};

export const supplierRow = (v: VendorMasterData): (string | number)[] => {
  const code = vendorCodeOf(v);
  return [
    code,
    ...splitLines(v.nameTh || v.nameEn, 2),
    ...splitLines(v.address, 3),
    code,
    code,
    v.taxId,
    branchCode(v.branch),
    paymentTerms(v.review?.setup.paymentTerm || v.paymentTerm),
    TB_GROUPING,
    A1_FS,
  ];
};

const escapeXml = (text: string) =>
  text
    // Characters XML cannot hold (pasted text sometimes has them)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';

/** The .xlsx file: the header row and these rows. Codes and tax ids are text, so a leading 0 stays. */
export const supplierWorkbook = (rows: (string | number)[][]): Uint8Array<ArrayBuffer> => {
  const cell = (value: string | number, col: number, row: number, style: number) => {
    const at = `r="${String.fromCharCode(65 + col)}${row}" s="${style}"`;
    if (typeof value === 'number') return `<c ${at}><v>${value}</v></c>`;
    return value ? `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>` : `<c ${at}/>`;
  };
  const line = (values: (string | number)[], row: number, style: number) =>
    `<row r="${row}">${values.map((value, col) => cell(value, col, row, style)).join('')}</row>`;
  const sheet =
    `${XML}<worksheet xmlns="${MAIN}"><cols>` +
    SUPPLIER_COLUMNS.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('') +
    `</cols><sheetData>${line(SUPPLIER_COLUMNS.map(c => c.name), 1, 1)}${rows.map((r, i) => line(r, i + 2, 0)).join('')}</sheetData></worksheet>`;
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zipFiles({
    '[Content_Types].xml':
      `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="Supplier" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':
      `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml':
      `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Tahoma"/></font><font><b/><sz val="11"/><name val="Tahoma"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>` +
      `<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': sheet,
  });
};

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Saves the vendor as Supplier_<code>.xlsx on this computer. */
export const downloadSupplierExcel = (v: VendorMasterData): void =>
  saveBlob(
    new Blob([supplierWorkbook([supplierRow(v)])], { type: XLSX_TYPE }),
    // Not every character a code may hold is allowed in a file name
    `Supplier_${vendorCodeOf(v).replace(/[^\w.-]+/g, '-') || 'vendor'}.xlsx`
  );
