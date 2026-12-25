import React, { useState } from 'react';
import { FileText, Loader2, Paperclip, Trash2 } from 'lucide-react';
import { MAX_REQUEST_FILE_BYTES, RequestFile, deleteRequestFile, uploadRequestFile } from '../utils/requestFiles';

/** A file in a "แนบไฟล์" field: saved as soon as it is picked. */
export type PickedFile = RequestFile;

/**
 * "แนบไฟล์" field: pick one or more files (each saved at once), see them listed, remove any.
 * `onBusyChange` tells the form while files are still being saved, so it can wait before sending.
 */
export const FilePicker: React.FC<{
  id: string;
  files: PickedFile[];
  onChange: (files: PickedFile[]) => void;
  onBusyChange?: (busy: boolean) => void;
  /** A small "แนบไฟล์" button instead of the big drop box, for one slot among many. */
  compact?: boolean;
  /** Files of a request already sent: taking one off the form keeps its stored copy. */
  keepStored?: string[];
}> = ({ id, files, onChange, onBusyChange, compact, keepStored }) => {
  const [saving, setSaving] = useState<string[]>([]);
  const [error, setError] = useState('');

  const pick = async (picked: File[]) => {
    setError('');
    const tooBig = picked.filter(f => f.size > MAX_REQUEST_FILE_BYTES);
    const fresh = picked.filter(
      f => f.size <= MAX_REQUEST_FILE_BYTES && !files.some(x => x.name === f.name) && !saving.includes(f.name)
    );
    if (tooBig.length) setError(`ไฟล์ใหญ่เกิน 5 MB: ${tooBig.map(f => f.name).join(', ')}`);
    if (fresh.length === 0) return;
    const names = fresh.map(f => f.name);
    setSaving(prev => [...prev, ...names]);
    onBusyChange?.(true);
    const results = await Promise.allSettled(fresh.map(uploadRequestFile));
    const saved = results.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
    const failed = fresh.filter((_, i) => results[i].status === 'rejected').map(f => f.name);
    if (failed.length) setError(`บันทึกไฟล์ไม่สำเร็จ: ${failed.join(', ')} ลองเลือกใหม่อีกครั้ง`);
    onChange([...files, ...saved]);
    setSaving(prev => {
      const left = prev.filter(n => !names.includes(n));
      if (left.length === 0) onBusyChange?.(false);
      return left;
    });
  };

  const remove = (file: PickedFile) => {
    onChange(files.filter(f => f.name !== file.name));
    if (file.id && keepStored?.includes(file.id)) return;
    // Not part of a sent request yet: its stored copy can go
    void deleteRequestFile(file).catch(() => undefined);
  };

  return (
    <div className="space-y-1.5">
      {compact ? (
        <label
          htmlFor={id}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-dashed border-slate-300 rounded-lg bg-slate-50 text-slate-600 hover:border-red-400 hover:bg-red-50/40 hover:text-red-700 cursor-pointer transition-colors"
        >
          <Paperclip className="w-3.5 h-3.5" />
          <span className="font-semibold">แนบไฟล์</span>
        </label>
      ) : (
        <label
          htmlFor={id}
          className="flex items-center justify-center gap-2 px-3 py-3 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 text-slate-600 hover:border-red-400 hover:bg-red-50/40 hover:text-red-700 cursor-pointer transition-colors"
        >
          <Paperclip className="w-4 h-4" />
          <span className="font-semibold">เลือกไฟล์แนบ</span>
          <span className="text-slate-400">(หลายไฟล์ได้ ไฟล์ละไม่เกิน 5 MB)</span>
        </label>
      )}
      <input
        id={id}
        type="file"
        multiple
        className="sr-only"
        onChange={e => {
          void pick(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {error && <p className="text-[11px] font-semibold text-rose-600">{error}</p>}
      {(files.length > 0 || saving.length > 0) && (
        <ul className="space-y-1">
          {files.map(file => (
            <li
              key={file.id ?? file.name}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200"
            >
              <span className="flex items-center gap-2 min-w-0">
                <FileText className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span className="font-medium text-slate-800 truncate">{file.name}</span>
                <span className="text-[11px] text-slate-400 shrink-0">{file.size}</span>
                {!file.id && <span className="text-[11px] text-amber-700 shrink-0">ไม่มีไฟล์ เลือกใหม่อีกครั้ง</span>}
              </span>
              <button
                type="button"
                onClick={() => remove(file)}
                aria-label={`เอา ${file.name} ออก`}
                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
          {saving.map(name => (
            <li key={`saving-${name}`} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span className="truncate">{name}</span>
              <span className="text-[11px] shrink-0">กำลังบันทึก…</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
