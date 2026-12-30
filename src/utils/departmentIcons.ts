import React from 'react';
import {
  Crown,
  Landmark,
  SearchCheck,
  Scale,
  Rocket,
  Laptop,
  TrendingUp,
  FileCheck,
  Car,
  Umbrella,
  DollarSign,
  Calculator,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { DepartmentId } from '../types';

/** Icon for each of the corporate departments. */
export const DEPT_ICONS: Record<DepartmentId, React.ElementType> = {
  executive: Crown,
  compliance_legal: Landmark,
  internal_audit: SearchCheck,
  legal: Scale,
  new_venture: Rocket,
  it: Laptop,
  sales: TrendingUp,
  underwriting: FileCheck,
  claims: Car,
  claims_general: Umbrella,
  finance_invest: DollarSign,
  accounting_tax: Calculator,
  admin_procure: ShoppingBag,
  hr: Users,
};

/** Background and text colour for a department's icon tile (full class names, so Tailwind keeps them). */
export const DEPT_TONES: Record<DepartmentId, string> = {
  executive: 'bg-yellow-50 text-yellow-700',
  compliance_legal: 'bg-slate-100 text-slate-700',
  internal_audit: 'bg-cyan-50 text-cyan-600',
  legal: 'bg-indigo-50 text-indigo-600',
  new_venture: 'bg-fuchsia-50 text-fuchsia-600',
  it: 'bg-sky-50 text-sky-600',
  sales: 'bg-orange-50 text-orange-600',
  underwriting: 'bg-emerald-50 text-emerald-600',
  claims: 'bg-rose-50 text-rose-600',
  claims_general: 'bg-red-50 text-red-600',
  finance_invest: 'bg-amber-50 text-amber-600',
  accounting_tax: 'bg-teal-50 text-teal-600',
  admin_procure: 'bg-violet-50 text-violet-600',
  hr: 'bg-pink-50 text-pink-600',
};
