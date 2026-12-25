// Turns Accounting's workbook (sheets Supplier and Customer) into the JSON that
// server-php/tools/import-vendors.php loads:
//   node scripts/vendors-from-xlsx.mjs <workbook.xlsx> <out.json>
// The output holds ID card numbers: write it outside the project (or in secrets/) and delete it after.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('usage: node scripts/vendors-from-xlsx.mjs <workbook.xlsx> <out.json>');
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, '..');
const inside = path.relative(root, path.resolve(output));
if (!inside.startsWith('..') && !path.isAbsolute(inside) && !inside.startsWith(`secrets${path.sep}`)) {
  console.error('Write the output outside the project: it holds ID card numbers and must not reach git.');
  process.exit(1);
}

const zip = await JSZip.loadAsync(readFileSync(input));
const read = async name => (zip.file(name) ? zip.file(name).async('string') : '');
const unescape = s =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const textOf = xml =>
  [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unescape(m[1])).join('');
const attr = (tag, name) => tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];

const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => textOf(m[1] ?? ''));
const links = [...(await read('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship [^>]*>/g)].map(m => m[0]);

/** The rows of a sheet, each { header: text }. */
const rowsOf = async sheet => {
  const link = links.find(l => attr(l, 'Id') === attr(sheet, 'r:id'));
  const target = attr(link, 'Target');
  const xml = await read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  const rows = [...xml.matchAll(/<row(?: [^>]*)?>([\s\S]*?)<\/row>/g)].map(row => {
    const cells = {};
    for (const [, head, body = ''] of row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const type = attr(head, 't');
      const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = type === 's' ? shared[Number(raw)] : type === 'inlineStr' ? textOf(body) : unescape(raw ?? '');
      // A tax id kept as a number has lost its leading 0
      if ((!type || type === 'n') && /^\d{12}$/.test(value)) value = `0${value}`;
      cells[attr(head, 'r').replace(/\d+$/, '')] = (value ?? '').trim();
    }
    return cells;
  });
  const [header = {}, ...data] = rows;
  return data.map(cells => Object.fromEntries(Object.entries(header).map(([col, name]) => [name.replace(/[\s_]/g, '').toLowerCase(), cells[col] ?? ''])));
};

const items = [];
const problems = [];
for (const [sheet] of (await read('xl/workbook.xml')).matchAll(/<sheet [^>]*>/g)) {
  const source = { supplier: 'supplier', customer: 'customer' }[unescape(attr(sheet, 'name')).trim().toLowerCase()];
  if (!source) continue;
  let count = 0;
  for (const row of await rowsOf(sheet)) {
    const code = row.code || row.coacode || '';
    const name = [row['name/add1'], row['name/add2']].filter(Boolean).join(' ');
    if (!code && !name) continue;
    const typed = row.taxid ?? '';
    const taxId = typed.replace(/[-\s]/g, '');
    if (typed && !/^\d{13}$/.test(taxId)) problems.push(`${code}: tax id is not 13 digits`);
    if (items.some(i => i.source === source && i.code.toUpperCase() === code.toUpperCase()))
      problems.push(`${code}: the code is there twice, the later row wins`);
    items.push({
      source,
      code,
      name,
      taxId,
      branch: row['taxbranch/area'] ?? '',
      address: [row['add/add3'], row['add/add4'], row['add/add5']].filter(Boolean).join(' '),
      paymentTerm: row.paymentterms ?? '',
    });
    count++;
  }
  console.log(`${source}: ${count}`);
}
if (!items.length) {
  console.error('No Supplier or Customer sheet with data was found.');
  process.exit(1);
}
writeFileSync(output, JSON.stringify(items));
console.log(`without a tax id: ${items.filter(i => !i.taxId).length}`);
problems.forEach(p => console.log(p));
