import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const PAGE_SIZE = 5;

/** The items on page `page` (1-based), PAGE_SIZE (5) at a time. */
export const pageItems = <T,>(items: T[], page: number): T[] => items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

/** The number of pages for `count` items (at least 1). */
export const pageCount = (count: number) => Math.max(1, Math.ceil(count / PAGE_SIZE));

/** Page numbers to show: all when few, otherwise the first, the last and those around the current one. */
const pageNumbers = (page: number, pages: number): (number | '…')[] => {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const around = [page - 1, page, page + 1].filter(n => n > 1 && n < pages);
  return [1, ...(around[0] > 2 ? ['…' as const] : []), ...around, ...(around[around.length - 1] < pages - 1 ? ['…' as const] : []), pages];
};

/** "แสดง 1–5 จาก 23" with previous / next and page buttons; nothing when everything fits on one page. */
export const Pagination: React.FC<{ page: number; count: number; onChange: (page: number) => void }> = ({
  page,
  count,
  onChange,
}) => {
  const pages = pageCount(count);
  if (pages <= 1) return null;
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, count);
  const arrow =
    'p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-default cursor-pointer';

  return (
    <nav aria-label="เลือกหน้า" className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
      <p className="text-slate-500">
        แสดง {from}–{to} จาก {count}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => onChange(page - 1)} disabled={page === 1} aria-label="หน้าก่อน" className={arrow}>
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        {pageNumbers(page, pages).map((n, i) =>
          n === '…' ? (
            <span key={`gap-${i}`} className="px-1 text-slate-400">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              aria-current={n === page ? 'page' : undefined}
              className={`min-w-[1.75rem] px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                n === page ? 'bg-red-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {n}
            </button>
          )
        )}
        <button
          type="button"
          onClick={() => onChange(page + 1)}
          disabled={page === pages}
          aria-label="หน้าถัดไป"
          className={arrow}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </nav>
  );
};
