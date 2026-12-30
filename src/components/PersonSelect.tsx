import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { searchPeople, type SearchablePerson } from '../utils/personSearch';

const LIST_HEIGHT = 340;
/** Less room than this under the button: the list goes above it. */
const ROOM_BELOW = 240;
const MIN_WIDTH = 300;
const EDGE = 8;

/**
 * Picks one person from a long list by typing a part of the name, position, department or email.
 * The list is drawn on top of the page, so a scrolling table or a pop-up does not cut it off.
 */
export const PersonSelect = <P extends SearchablePerson & { id: string }>({
  people,
  value,
  onChange,
  emptyLabel,
  className,
  id,
  ariaLabel,
}: {
  people: P[];
  /** The id of the person picked, '' for nobody. */
  value: string;
  onChange: (id: string) => void;
  /** The choice of nobody. */
  emptyLabel: string;
  className: string;
  id?: string;
  ariaLabel?: string;
}) => {
  const listId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<React.CSSProperties>({});

  const picked = people.find(p => p.id === value);
  // The choice of nobody only while nothing is typed
  const choices: (P | null)[] = !open ? [] : query.trim() ? searchPeople(people, query) : [null, ...people];

  useLayoutEffect(() => {
    if (!open) return;
    // Under the button, or above it at the foot of the screen; follows it when the page scrolls
    const follow = () => {
      const at = button.current?.getBoundingClientRect();
      if (!at) return;
      const width = Math.min(Math.max(at.width, MIN_WIDTH), window.innerWidth - 2 * EDGE);
      const below = window.innerHeight - at.bottom - EDGE;
      const above = at.top - EDGE;
      const up = below < ROOM_BELOW && above > below;
      setPlace({
        width,
        left: Math.max(EDGE, Math.min(at.left, window.innerWidth - width - EDGE)),
        maxHeight: Math.min(LIST_HEIGHT, up ? above : below) - 4,
        // The typing box stays beside the button, so it does not move as the list gets shorter
        flexDirection: up ? 'column-reverse' : 'column',
        ...(up ? { bottom: window.innerHeight - at.top + 4 } : { top: at.bottom + 4 }),
      });
    };
    follow();
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const show = () => {
    setQuery('');
    setActive(picked ? people.indexOf(picked) + 1 : 0);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const pick = (person: P | null) => {
    close();
    const next = person?.id ?? '';
    if (next !== value) onChange(next);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Enter while a Thai or other input method is still composing a word is not a choice
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      if (choices.length) setActive((active + step + choices.length) % choices.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active < choices.length) pick(choices[active]);
    } else if (e.key === 'Escape') {
      // Closes this list, not the pop-up it is in
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      close();
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        id={id}
        aria-label={ariaLabel && `${ariaLabel}: ${picked?.name ?? emptyLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : show())}
        onKeyDown={e => {
          if (open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
          e.preventDefault();
          show();
        }}
        className={`${className} flex items-center justify-between gap-2 text-left cursor-pointer`}
      >
        <span className="truncate">{picked ? [picked.name, picked.position].filter(Boolean).join(' — ') : emptyLabel}</span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            style={place}
            className="fixed z-[70] flex bg-white border border-slate-300 rounded-xl shadow-xl overflow-hidden text-xs"
          >
            <div className="relative p-2 border-y border-slate-200 -my-px shrink-0">
              <Search className="w-3.5 h-3.5 absolute left-4.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={choices.length ? `${listId}-${active}` : undefined}
                aria-label="ค้นหาพนักงาน"
                autoComplete="off"
                value={query}
                onChange={e => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                placeholder="พิมพ์ชื่อ ตำแหน่ง หรือฝ่าย"
                className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-hidden focus:border-red-500"
              />
            </div>
            <ul id={listId} role="listbox" aria-label={ariaLabel ?? 'พนักงาน'} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-1">
              {choices.map((person, i) => (
                <li
                  key={person?.id ?? ''}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={(person?.id ?? '') === value}
                  // The typing box keeps the focus
                  onMouseDown={e => e.preventDefault()}
                  onMouseMove={() => active !== i && setActive(i)}
                  onClick={() => pick(person)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer ${i === active ? 'bg-red-50' : ''}`}
                >
                  {person ? (
                    <span className="min-w-0">
                      <span className="block text-sm text-slate-900 truncate">{person.name}</span>
                      <span className="block text-[11px] text-slate-500 truncate">
                        {[person.position, person.departmentName].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  ) : (
                    <span className="py-1 text-sm text-slate-600">{emptyLabel}</span>
                  )}
                  {(person?.id ?? '') === value && <Check className="w-4 h-4 text-red-600 shrink-0" />}
                </li>
              ))}
            </ul>
            {choices.length === 0 && (
              <p role="status" className="px-3 pb-4 pt-2 text-center text-slate-500">
                ไม่พบ "{query.trim()}"
              </p>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
