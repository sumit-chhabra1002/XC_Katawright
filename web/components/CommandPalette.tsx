'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, FileCode, Play, Download, CornerDownLeft } from 'lucide-react';

export interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  kind: 'file' | 'action';
  run: () => void;
}

export function CommandPalette({ open, onClose, items }: { open: boolean; onClose: () => void; items: PaletteItem[] }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const s = q.toLowerCase().trim();
    const list = s ? items.filter((i) => i.label.toLowerCase().includes(s)) : items;
    return list.slice(0, 50);
  }, [q, items]);

  useEffect(() => {
    if (open) { setQ(''); setActive(0); setTimeout(() => inputRef.current?.focus(), 10); }
  }, [open]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, filtered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); filtered[active]?.run(); onClose(); }
    else if (e.key === 'Escape') onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm pt-[12vh]" onClick={onClose}>
      <div className="w-[640px] max-w-[92vw] overflow-hidden rounded-2xl glass shadow-glow animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <Search size={16} className="text-slate-400" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={onKey}
            placeholder="Search files and actions…"
            className="w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
          />
          <kbd className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-400">ESC</kbd>
        </div>
        <div className="max-h-[50vh] overflow-auto py-1">
          {filtered.length === 0 && <div className="px-4 py-6 text-center text-sm text-slate-500">No matches</div>}
          {filtered.map((it, i) => (
            <button
              key={it.id}
              onMouseEnter={() => setActive(i)}
              onClick={() => { it.run(); onClose(); }}
              className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${i === active ? 'bg-white/8 text-white' : 'text-slate-300'}`}
            >
              {it.kind === 'action' ? (it.label.includes('Download') ? <Download size={15} className="text-brand-cyan" /> : <Play size={15} className="text-brand-indigo" />) : <FileCode size={15} className="text-slate-500" />}
              <span className="flex-1 truncate">{it.label}</span>
              {it.hint && <span className="text-[11px] text-slate-500">{it.hint}</span>}
              {i === active && <CornerDownLeft size={13} className="text-slate-500" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
