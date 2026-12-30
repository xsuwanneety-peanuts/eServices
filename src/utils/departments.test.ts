import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CORPORATE_DEPARTMENTS } from '../data/mockData';
import type { DepartmentId, MenuItemPermission, UserPersona } from '../types';
import { currentDepartmentName, departmentLabel, withSplitAccess } from './departments';

const person = (departmentId: DepartmentId, departmentName: string) => ({ id: 'e1', departmentId, departmentName }) as UserPersona;
const access = (allowed: Partial<Record<DepartmentId, boolean>>) =>
  withSplitAccess({ id: 'f1', allowedDepartments: allowed } as MenuItemPermission).allowedDepartments;

it('has the departments of the HR list', () => {
  expect(CORPORATE_DEPARTMENTS.map(d => d.nameTh).sort()).toEqual(
    [
      'ผู้บริหาร', // ประจำบริษัท in the list
      'New Venture & BD', 'ฝ่ายกฎหมาย', 'ฝ่ายการเงินและการลงทุน', 'ฝ่ายทรัพยากรบุคคล', 'ฝ่ายเทคโนโลยีสารสนเทศ', 'ฝ่ายธุรการ',
      'ฝ่ายบัญชี', 'ฝ่ายพาณิชย์และพันธมิตรธุรกิจ', 'ฝ่ายรับประกันภัยทั่วไป', 'ฝ่ายสินไหมทั่วไป', 'ฝ่ายสินไหมรถยนต์',
      'สำนักกรรมการผู้จัดการ', 'สำนักตรวจสอบภายใน',
    ].sort()
  );
});

it('the server writes the same Thai names', () => {
  const php = readFileSync('server-php/lib/request_flow.php', 'utf8');
  CORPORATE_DEPARTMENTS.forEach(d => expect(php).toContain(`'${d.id}' => '${d.nameTh}'`));
});

it('shows the name of today for a person saved under an old name', () => {
  const old = person('accounting_tax', 'Accounting, Taxation, FP&A and Actuary (บัญชีและภาษี)');
  expect(currentDepartmentName(old).departmentName).toBe('Accounting (ฝ่ายบัญชี)');
  const today = person('it', departmentLabel('it'));
  expect(currentDepartmentName(today)).toBe(today);
});

it('lets a new department use what the one it came from may use, until it has its own setting', () => {
  expect(access({ claims: true, compliance_legal: false })).toMatchObject({ claims_general: true, legal: false, internal_audit: false, executive: false });
  expect(access({ claims: true, claims_general: false }).claims_general).toBe(false);
});

it('leaves only the executives out of the department menu', () => {
  expect(CORPORATE_DEPARTMENTS.filter(d => d.hiddenInMenu).map(d => d.id)).toEqual(['executive']);
});
