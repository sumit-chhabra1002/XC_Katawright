'use client';
import { useRef, useState } from 'react';
import { UploadCloud, X, FileArchive, Play } from 'lucide-react';
import { Button } from './ui';

/** Upload dialog: browse a Katalon .zip, optionally set a scope, then start conversion. */
export function UploadModal({ open, onClose, onStart }: { open: boolean; onClose: () => void; onStart: (file: File, scope: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [scope, setScope] = useState('');
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  if (!open) return null;

  const pick = (f: File | null | undefined) => { if (f && /\.zip$/i.test(f.name)) setFile(f); };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-[520px] max-w-[92vw] overflow-hidden rounded-2xl glass shadow-glow animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white"><UploadCloud size={16} className="text-brand-cyan" /> Convert a Katalon project</div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={18} /></button>
        </div>

        <div className="space-y-4 p-5">
          {/* drop zone */}
          <div
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition ${drag ? 'border-brand-from bg-white/5' : 'border-white/15 hover:border-white/30'}`}
          >
            <input ref={inputRef} type="file" accept=".zip" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
            {file ? (
              <div className="flex items-center gap-2 text-sm text-slate-200"><FileArchive size={18} className="text-brand-cyan" /> {file.name} <span className="text-slate-500">({(file.size / 1048576).toFixed(1)} MB)</span></div>
            ) : (
              <>
                <UploadCloud size={26} className="text-slate-400" />
                <div className="text-sm text-slate-300">Drag a Katalon project <span className="text-brand-indigo">.zip</span> here, or click to browse</div>
                <div className="text-[11px] text-slate-500">The folder containing Object Repository / Test Cases / Profiles</div>
              </>
            )}
          </div>

          {/* scope */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">Scope <span className="text-slate-600">(optional)</span></label>
            <input
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="e.g. Test Cases/Smoke/   — leave blank to convert everything"
              className="w-full rounded-lg hairline bg-surface-2 px-3 py-2 text-sm text-slate-200 outline-none focus:border-brand-from/50"
            />
            <p className="mt-1 text-[11px] text-slate-500">Limit conversion to a subtree (a Test Cases folder path). Blank = full project.</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-3">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!file} onClick={() => file && onStart(file, scope.trim())}><Play size={15} /> Upload & Convert</Button>
        </div>
      </div>
    </div>
  );
}
