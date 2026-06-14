'use client';

/** Animated conversion ring (donut gauge) with gradient stroke. */
export function ConversionRing({ value, size = 168, label = 'auto-converted' }: { value: number; size?: number; label?: string }) {
  const stroke = 12;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  const dash = (pct / 100) * c;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#ringGrad)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
          style={{ transition: 'stroke-dasharray 1s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      <div className="absolute text-center">
        <div className="font-mono text-3xl font-semibold text-white">{pct.toFixed(1)}<span className="text-lg text-slate-400">%</span></div>
        <div className="mt-0.5 text-[11px] uppercase tracking-wider text-slate-500">{label}</div>
      </div>
    </div>
  );
}

/** Horizontal complexity bars (top-N). */
export function ComplexityBars({ items }: { items: { name: string; score: number; band: string }[] }) {
  const color = (b: string) => (b === 'high' ? '#f87171' : b === 'medium' ? '#fbbf24' : '#34d399');
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="group">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="truncate text-slate-300">{it.name}</span>
            <span className="font-mono text-slate-400">{it.score}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
            <div
              className="h-full rounded-full"
              style={{ width: `${it.score}%`, background: color(it.band), transition: 'width .8s ease' }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Stacked quality bar (upgraded / parameterized / flaky). */
export function StackedBar({ segments }: { segments: { label: string; value: number; color: string }[] }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-white/5">
        {segments.map((s, i) => (
          <div key={i} style={{ width: `${(s.value / total) * 100}%`, background: s.color, transition: 'width .8s ease' }} title={`${s.label}: ${s.value}`} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
        {segments.map((s, i) => (
          <span key={i} className="flex items-center gap-1.5 text-slate-400">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} /> {s.label}
            <span className="font-mono text-slate-300">{s.value}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
