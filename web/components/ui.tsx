import clsx from 'clsx';

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={clsx('rounded-xl glass shadow-card', className)}>{children}</div>;
}

export function Kpi({ label, value, sub, icon, trend }: { label: string; value: string | number; sub?: string; icon?: React.ReactNode; trend?: 'up' | 'down' | 'flat' }) {
  return (
    <Card className="glass-hover px-4 py-3.5 transition">
      <div className="flex items-start justify-between">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{label}</div>
        {icon && <div className="text-slate-500">{icon}</div>}
      </div>
      <div className="mt-1.5 font-mono text-2xl font-semibold text-white">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </Card>
  );
}

export function Badge({ children, tone = 'default' }: { children: React.ReactNode; tone?: 'default' | 'warn' | 'good' | 'todo' | 'danger' }) {
  const tones: Record<string, string> = {
    default: 'bg-white/5 text-slate-300 border border-white/10',
    warn: 'bg-amber-400/10 text-amber-300 border border-amber-400/20',
    good: 'bg-emerald-400/10 text-emerald-300 border border-emerald-400/20',
    todo: 'bg-indigo-400/10 text-indigo-300 border border-indigo-400/20',
    danger: 'bg-rose-400/10 text-rose-300 border border-rose-400/20',
  };
  return <span className={clsx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium', tones[tone])}>{children}</span>;
}

export function Button({
  children, onClick, disabled, variant = 'primary', size = 'md',
}: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; variant?: 'primary' | 'ghost' | 'outline'; size?: 'sm' | 'md';
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'inline-flex items-center gap-2 rounded-lg font-medium transition disabled:opacity-40 disabled:pointer-events-none',
        size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm',
        variant === 'primary' && 'brand-gradient text-white shadow-glow hover:brightness-110',
        variant === 'outline' && 'hairline text-slate-200 hover:bg-white/5',
        variant === 'ghost' && 'text-slate-300 hover:bg-white/5',
      )}
    >
      {children}
    </button>
  );
}

export function SectionTitle({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
      {icon}
      {children}
    </div>
  );
}
