import { expect, it } from 'vitest';
import type { DashboardRequest } from '../types';
import { bottleneckStats, UNKNOWN_DEPT } from './dashboardStats';

const now = new Date(2026, 11, 28, 9, 0);
const row = (id: string, more: Partial<DashboardRequest>): DashboardRequest => ({
  id,
  code: `REQ-2026-${id}`,
  title: 'ขอเอกสาร',
  status: 'in_review',
  step: 'ตรวจ',
  departmentId: 'accounting_tax',
  createdAt: '28.12.2026 08:00',
  stepSince: '28.12.2026 08:00',
  ticketCategory: null,
  ...more,
});

it('counts open requests by the department the server names, overdue ones first', () => {
  const stats = bottleneckStats(
    [
      row('1', {}),
      row('2', { createdAt: '01.12.2026 08:00', stepSince: '26.12.2026 09:00' }),
      row('3', { departmentId: null }),
    ],
    [],
    now
  );
  expect(stats.total).toBe(3);
  expect(stats.overdue).toBe(1);
  expect(stats.rows.map(r => [r.deptId, r.open, r.overdue])).toEqual([
    ['accounting_tax', 2, 1],
    [UNKNOWN_DEPT, 1, 0],
  ]);
  expect(stats.rows[0].requests.map(r => [r.id, r.days])).toEqual([
    ['2', 2],
    ['1', 1 / 24],
  ]);
});
