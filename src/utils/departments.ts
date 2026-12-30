import { CORPORATE_DEPARTMENTS } from '../data/mockData';
import type { DepartmentId, MenuItemPermission, UserPersona } from '../types';

/** A department as written on documents: English name (Thai name). The server's flow_department_label(). */
export const departmentLabel = (id: DepartmentId): string => {
  const dept = CORPORATE_DEPARTMENTS.find(d => d.id === id);
  return dept ? `${dept.nameEn} (${dept.nameTh})` : id;
};

// The two functions below read what was saved before the departments followed the HR list (30 Dec 2026).
// Nothing saved is changed.

/** A person keeps the department name of the day they were added; the screens show the name of today. */
export const currentDepartmentName = (person: UserPersona): UserPersona => {
  const departmentName = departmentLabel(person.departmentId);
  return departmentName === person.departmentName ? person : { ...person, departmentName };
};

/** New departments and the one each was part of. */
const SPLIT_FROM: Partial<Record<DepartmentId, DepartmentId>> = {
  executive: 'compliance_legal',
  internal_audit: 'compliance_legal',
  legal: 'compliance_legal',
  claims_general: 'claims',
};

/** Until a form has a setting of its own for a new department, it follows the one it was part of. */
export const withSplitAccess = (form: MenuItemPermission): MenuItemPermission => {
  const allowed = { ...form.allowedDepartments };
  const missing = (Object.keys(SPLIT_FROM) as DepartmentId[]).filter(id => allowed[id] === undefined);
  if (missing.length === 0) return form;
  missing.forEach(id => (allowed[id] = allowed[SPLIT_FROM[id]!] ?? false));
  return { ...form, allowedDepartments: allowed };
};
