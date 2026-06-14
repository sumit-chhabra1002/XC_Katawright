'use client';
import { Check, Loader2, AlertTriangle } from 'lucide-react';

export const STAGES = [
  { t: 'Scan', d: 'Classify & inventory every artifact' },
  { t: 'Parse', d: 'XML + Groovy → typed IR' },
  { t: 'Dependencies', d: 'callTestCase graph, object/global usage' },
  { t: 'Architecture', d: 'POM grouping, fixtures, globals shape' },
  { t: 'Locators', d: 'XPath/CSS → Playwright, upgrade & flag flaky' },
  { t: 'Keywords', d: 'WebUI table + custom keyword bodies' },
  { t: 'Tests', d: 'Scripts → flows; callTestCase → fn calls' },
  { t: 'Data & assets', d: 'Excel/.dat → JSON, profiles → config' },
  { t: 'Best practices', d: 'auto-wait, web-first assertions, fixtures' },
  { t: 'Final check', d: 'TypeScript compile gate' },
];

export type StageStatus = 'pending' | 'active' | 'done' | 'warn';

export function Pipeline({ statuses, log, running }: { statuses: StageStatus[]; log: string[]; running: boolean }) {
  const done = statuses.length === 0 && !running;
  const eff = (i: number): StageStatus => (done ? 'done' : statuses[i] ?? 'pending');
  return (
    <div className="grid h-full grid-cols-[1fr_minmax(320px,420px)] gap-6 overflow-hidden p-8">
      <div className="overflow-auto">
        <div className="mb-4 flex items-center gap-2">
          <h2 className="text-lg font-semibold text-white">Conversion pipeline</h2>
          {running && <span className="flex items-center gap-1.5 text-xs text-brand-cyan"><Loader2 size={13} className="animate-spin" /> running</span>}
        </div>
        <div className="relative pl-8">
          <div className="absolute left-[14px] top-2 bottom-2 w-px bg-gradient-to-b from-brand-from/60 to-brand-to/60" />
          {STAGES.map((s, i) => {
            const st = eff(i);
            return (
              <div key={i} className="relative mb-4 animate-fade-up" style={{ animationDelay: `${i * 30}ms` }}>
                <div className={`absolute -left-8 grid h-7 w-7 place-items-center rounded-full ring-4 ring-bg ${st === 'done' ? 'brand-gradient text-white' : st === 'active' ? 'bg-brand-from/30 text-brand-indigo' : st === 'warn' ? 'bg-amber-500/30 text-amber-300' : 'bg-surface-3 text-slate-500'}`}>
                  {st === 'done' ? <Check size={14} /> : st === 'active' ? <Loader2 size={13} className="animate-spin" /> : st === 'warn' ? <AlertTriangle size={13} /> : <span className="font-mono text-xs">{i + 1}</span>}
                </div>
                <div className={`rounded-xl px-4 py-2.5 transition ${st === 'active' ? 'glass ring-1 ring-brand-from/40' : 'glass'}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-100">{s.t}</span>
                    <span className={`text-[10px] uppercase tracking-wider ${st === 'done' ? 'text-ok' : st === 'active' ? 'text-brand-cyan' : st === 'warn' ? 'text-amber-300' : 'text-slate-500'}`}>{st}</span>
                  </div>
                  <div className="text-xs text-slate-500">{s.d}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* live log */}
      <div className="flex flex-col overflow-hidden rounded-xl glass">
        <div className="border-b border-white/8 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Live log</div>
        <div className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-400">
          {log.length === 0 ? <span className="text-slate-600">Waiting for backend…</span> : log.map((l, i) => (
            <div key={i} className={l.startsWith('✓') ? 'text-ok' : /error|fail/i.test(l) ? 'text-danger' : ''}>{l}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
