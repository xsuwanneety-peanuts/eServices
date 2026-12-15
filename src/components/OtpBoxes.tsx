import React, { useRef } from 'react';

const LENGTH = 6;
const digitsOf = (text: string) => text.replace(/\D/g, '').slice(0, LENGTH);

/**
 * The 6-digit sign-in code as six boxes. Typing moves to the next box, Backspace on an empty
 * box goes back, and a pasted or autofilled code (from the phone's SMS/mail suggestion) fills
 * every box at once.
 */
export const OtpBoxes: React.FC<{
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  id?: string;
}> = ({ value, onChange, disabled, id }) => {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const focusBox = (index: number) => boxes.current[Math.max(0, Math.min(LENGTH - 1, index))]?.focus();

  const fillFrom = (text: string) => {
    const code = digitsOf(text);
    onChange(code);
    focusBox(code.length);
  };

  const handleInput = (index: number, raw: string) => {
    const typed = raw.replace(/\D/g, '');
    // A letter or symbol: keep the box as it was
    if (raw && !typed) return;
    if (typed.length > 1) {
      // Autofill or a paste the browser delivered as input: the whole code
      fillFrom(typed);
      return;
    }
    const chars = value.padEnd(LENGTH, ' ').split('');
    chars[index] = typed || ' ';
    onChange(chars.join('').replace(/\s+$/, '').replace(/\s/g, ''));
    if (typed) focusBox(index + 1);
  };

  const handleKey = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !value[index] && index > 0) {
      event.preventDefault();
      onChange(value.slice(0, index - 1));
      focusBox(index - 1);
    } else if (event.key === 'ArrowLeft') {
      focusBox(index - 1);
    } else if (event.key === 'ArrowRight') {
      focusBox(index + 1);
    }
  };

  return (
    <div className="flex justify-center gap-2" role="group" aria-label="รหัส OTP 6 หลัก">
      {Array.from({ length: LENGTH }, (_, index) => (
        <input
          key={index}
          ref={el => {
            boxes.current[index] = el;
          }}
          id={index === 0 ? id : undefined}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`หลักที่ ${index + 1}`}
          // A box can take a whole code so autofill and paste land in one go
          maxLength={index === 0 ? LENGTH : 1}
          value={value[index] ?? ''}
          disabled={disabled}
          autoFocus={index === Math.min(value.length, LENGTH - 1)}
          onChange={e => handleInput(index, e.target.value)}
          onKeyDown={e => handleKey(index, e)}
          onPaste={e => {
            e.preventDefault();
            fillFrom(e.clipboardData.getData('text'));
          }}
          onFocus={e => e.target.select()}
          className="w-11 h-13 sm:w-12 sm:h-14 rounded-xl border border-slate-300 bg-white text-center font-mono text-xl font-bold text-slate-900 focus:outline-hidden focus:border-red-600 focus:ring-2 focus:ring-red-100 disabled:opacity-60 transition-colors"
        />
      ))}
    </div>
  );
};
