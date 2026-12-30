import React from 'react';
import { DepartmentId } from '../types';
import { DEPT_ICONS } from '../utils/departmentIcons';
import { Laptop } from 'lucide-react';
import complianceLegal from '../assets/dept3d/compliance_legal.png';
import executive from '../assets/dept3d/executive.svg';
import president from '../assets/dept3d/president.svg';
import internalAudit from '../assets/dept3d/internal_audit.svg';
import claimsGeneral from '../assets/dept3d/claims_general.svg';
import newVenture from '../assets/dept3d/new_venture.png';
import it from '../assets/dept3d/it.png';
import sales from '../assets/dept3d/sales.png';
import underwriting from '../assets/dept3d/underwriting.png';
import claims from '../assets/dept3d/claims.png';
import financeInvest from '../assets/dept3d/finance_invest.png';
import accountingTax from '../assets/dept3d/accounting_tax.png';
import adminProcure from '../assets/dept3d/admin_procure.png';
import hr from '../assets/dept3d/hr.svg';

// A department's 3D picture (Microsoft Fluent Emoji 3D, MIT licence: see src/assets/dept3d/README.md).
// Departments without a picture fall back to their line icon.

const DEPT_3D: Record<DepartmentId, string> = {
  executive,
  compliance_legal: president,
  internal_audit: internalAudit,
  legal: complianceLegal, // the scales
  new_venture: newVenture,
  it,
  sales,
  underwriting,
  claims,
  claims_general: claimsGeneral,
  finance_invest: financeInvest,
  accounting_tax: accountingTax,
  admin_procure: adminProcure,
  hr,
};

export const DeptIcon: React.FC<{ id?: DepartmentId | string; className?: string }> = ({ id, className = 'w-10 h-10' }) => {
  const src = id ? DEPT_3D[id as DepartmentId] : undefined;
  if (!src) {
    const Line = (id && DEPT_ICONS[id as DepartmentId]) || Laptop;
    return (
      <span className={`${className} shrink-0 rounded-xl bg-red-50 text-red-600 flex items-center justify-center`}>
        <Line className="w-1/2 h-1/2" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      aria-hidden
      draggable={false}
      className={`${className} shrink-0 object-contain drop-shadow-[0_4px_6px_rgba(15,23,42,0.18)]`}
    />
  );
};
