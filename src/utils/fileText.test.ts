import { readFileSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import { extractFileText, MAX_FILE_TEXT_CHARS } from './fileText';

const fixture = (name: string, type: string) =>
  new File([readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url))], name, { type });

const pdf = (lines: string[]) => {
  const doc = new jsPDF();
  lines.forEach((line, i) => doc.text(line, 10, 20 + i * 10));
  return new File([doc.output('arraybuffer')], 'policy.pdf', { type: 'application/pdf' });
};

describe('extractFileText', () => {
  it('reads a .txt file', async () => {
    const file = new File(['ลาป่วยเกิน 3 วัน\r\nต้องมีใบรับรองแพทย์'], 'note.txt', { type: 'text/plain' });
    expect(await extractFileText(file)).toEqual({ status: 'ok', text: 'ลาป่วยเกิน 3 วัน\nต้องมีใบรับรองแพทย์', cut: false });
  });

  it('reads a Word .docx file, a blank line between paragraphs', async () => {
    const result = await extractFileText(fixture('sample.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
    expect(result).toEqual({ status: 'ok', text: 'ระเบียบการเบิกค่ากาแฟ\n\nเบิกได้วันละ 37 บาท แบบฟอร์ม CF-9182', cut: false });
  });

  it('reads the words of a PDF', async () => {
    const result = await extractFileText(pdf(['Coffee allowance 37 baht a day', 'Form CF-9182']));
    expect(result.status).toBe('ok');
    expect(result.text).toContain('Coffee allowance 37 baht a day');
    expect(result.text).toContain('Form CF-9182');
  });

  it('says a PDF without words (a scan) cannot be read', async () => {
    expect(await extractFileText(pdf([]))).toEqual({ status: 'empty', text: '', cut: false });
  });

  it('cuts text longer than the AI reads', async () => {
    const result = await extractFileText(new File(['ก'.repeat(MAX_FILE_TEXT_CHARS + 10)], 'long.txt'));
    expect(result).toEqual({ status: 'ok', text: 'ก'.repeat(MAX_FILE_TEXT_CHARS), cut: true });
  });

  it('does not read other kinds of file, old .doc included', async () => {
    for (const name of ['photo.png', 'old.doc', 'sheet.xlsx']) {
      expect(await extractFileText(new File(['x'], name)), name).toEqual({ status: 'unsupported', text: '', cut: false });
    }
  });

  it('says a broken file could not be read', async () => {
    expect(await extractFileText(new File(['not a pdf'], 'broken.pdf'))).toEqual({ status: 'error', text: '', cut: false });
    expect(await extractFileText(new File(['not a zip'], 'broken.docx'))).toEqual({ status: 'error', text: '', cut: false });
  });
});
