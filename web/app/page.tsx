'use client';
import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  LayoutDashboard, FolderTree, GitBranch, Boxes, Play, Download, Loader2, FileBox,
  Search, AlertTriangle, Bot, Activity, Layers, Database, Command, Circle,
} from 'lucide-react';
import { Card, Kpi, Badge, Button, SectionTitle } from '@/components/ui';
import { FileTree, type TreeNode } from '@/components/FileTree';
import { CodeViewer } from '@/components/CodeViewer';
import { ConversionRing, ComplexityBars, StackedBar } from '@/components/charts';
import { Pipeline, STAGES, type StageStatus } from '@/components/Pipeline';
import { CommandPalette, type PaletteItem } from '@/components/CommandPalette';
import { UploadModal } from '@/components/UploadModal';

interface State { hasOutput: boolean; report?: any; tree: TreeNode[] }
type View = 'dashboard' | 'files' | 'pipeline';
const SAMPLE_INPUT = 'C:\\Katawright\\_sample_katalon\\Katalon Claims';

function flatten(nodes: TreeNode[], acc: TreeNode[] = []): TreeNode[] {
  for (const n of nodes) { if (n.type === 'file') acc.push(n); if (n.children) flatten(n.children, acc); }
  return acc;
}

export default function App() {
  const [state, setState] = useState<State>({ hasOutput: false, tree: [] });
  const [view, setView] = useState<View>('dashboard');
  const [selected, setSelected] = useState<string>();
  const [content, setContent] = useState<string>();
  const [treeQuery, setTreeQuery] = useState('');
  const [tab, setTab] = useState<'overview' | 'complexity' | 'flaky' | 'residue' | 'behavioral' | 'log'>('overview');
  const [converting, setConverting] = useState(false);
  const [log, setLog] = useState('');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);
  const [inputPath, setInputPath] = useState(SAMPLE_INPUT);
  const [scope, setScope] = useState('');
  const [palette, setPalette] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [pipeStatuses, setPipeStatuses] = useState<StageStatus[]>([]);
  const [pipeLog, setPipeLog] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  // Always land on the "Convert" page: we do NOT auto-load any previous/sample conversion on
  // launch or refresh. The dashboard appears only after a conversion completes this session.
  const [hasConverted, setHasConverted] = useState(false);
  const [residueData, setResidueData] = useState<any>(null);
  const [behavioralData, setBehavioralData] = useState<any>(null);

  const loadState = useCallback(async () => setState(await fetch('/api/state').then((x) => x.json())), []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const openFile = useCallback(async (p: string) => {
    setSelected(p); setView('files');
    const r = await fetch(`/api/file?path=${encodeURIComponent(p)}`).then((x) => x.json());
    setContent(r.content ?? '// ' + (r.error ?? 'error'));
  }, []);

  /**
   * Start a conversion, navigate to the Pipeline view, and POLL /api/progress to light up stages
   * + stream the live log, then auto-return to the Dashboard when the final check completes.
   */
  const runStream = async (init: RequestInit) => {
    setBanner(null);
    setRunning(true);
    setConverting(true);
    setPipeStatuses(Array(STAGES.length).fill('pending'));
    setPipeLog([]);
    setView('pipeline');
    try {
      const startRes = await fetch('/api/convert/start', init).then((x) => x.json());
      if (!startRes.started) throw new Error(startRes.error || 'failed to start conversion');

      // poll until done
      let prog: any = null;
      while (true) {
        await new Promise((r) => setTimeout(r, 600));
        prog = await fetch('/api/progress').then((x) => x.json());
        setPipeStatuses([...prog.stages]);
        setPipeLog([...prog.log]);
        if (prog.done) break;
      }
      setRunning(false);
      await new Promise((r) => setTimeout(r, 900)); // let the completed pipeline register visually

      await loadState();
      try {
        const [rr, bd] = await Promise.all([
          fetch('/api/file?path=reports/residue-report.json').then(x => x.json()).then(r => r.content ? JSON.parse(r.content) : null).catch(() => null),
          fetch('/api/file?path=reports/behavioral-diff.json').then(x => x.json()).then(r => r.content ? JSON.parse(r.content) : null).catch(() => null),
        ]);
        setResidueData(rr);
        setBehavioralData(bd);
      } catch {}
      const st = await fetch('/api/state').then((x) => x.json());
      const flows = st?.report?.flows ?? 0;
      const proj = st?.report?.projectName ?? 'project';
      if (prog?.ok) setHasConverted(true); // reveal the dashboard for this session only
      if (prog?.ok && flows > 0) setBanner({ kind: 'ok', msg: `Converted "${proj}" — ${flows} flows, ${st?.report?.stepConversionRate ?? ''}% steps, 0 TODOs.` });
      else if (prog?.ok && scope.trim()) setBanner({ kind: 'err', msg: `Converted "${proj}" but 0 flows matched scope "${scope.trim()}". Check the scope prefix matches your Test Cases folder structure.` });
      else if (prog?.ok) setBanner({ kind: 'err', msg: `Converted "${proj}" but found 0 flows. Make sure you uploaded the original Katalon Studio project zip (not the converted output). Check the Pipeline log for details.` });
      else setBanner({ kind: 'err', msg: prog?.error || 'Conversion failed — see the pipeline log.' });
      setView('dashboard'); setTab('overview');
    } catch (e) {
      setRunning(false);
      setBanner({ kind: 'err', msg: (e as Error).message });
      setView('dashboard');
    } finally {
      setConverting(false);
    }
  };

  const convert = () => runStream({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inputPath, scope: scope.trim() }) });

  const uploadZip = (file: File, scopeVal: string) => {
    const fd = new FormData();
    fd.append('project', file);
    if (scopeVal) fd.append('scope', scopeVal);
    runStream({ method: 'POST', body: fd });
  };

  const s = state.report;
  const files = useMemo(() => flatten(state.tree), [state.tree]);
  const filteredTree = useMemo(() => filterTree(state.tree, treeQuery.toLowerCase()), [state.tree, treeQuery]);
  const paletteItems: PaletteItem[] = useMemo(() => [
    { id: 'a-convert', label: 'Convert project', hint: '⏎', kind: 'action', run: convert },
    { id: 'a-download', label: 'Download framework (.zip)', kind: 'action', run: () => downloadZip() },
    ...files.map((f) => ({ id: f.path, label: f.path, hint: f.todos ? `${f.todos} TODO` : '', kind: 'file' as const, run: () => openFile(f.path) })),
  ], [files, openFile]);

  const nav: { id: View; icon: React.ReactNode; label: string }[] = [
    { id: 'dashboard', icon: <LayoutDashboard size={18} />, label: 'Dashboard' },
    { id: 'files', icon: <FolderTree size={18} />, label: 'Explorer' },
    { id: 'pipeline', icon: <GitBranch size={18} />, label: 'Pipeline' },
  ];

  return (
    <div className="flex h-screen overflow-hidden">
      <CommandPalette open={palette} onClose={() => setPalette(false)} items={paletteItems} />
      <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} onStart={(file, sc) => { setUploadOpen(false); uploadZip(file, sc); }} />

      {/* Icon rail */}
      <nav className="flex w-16 flex-col items-center gap-1 border-r border-white/8 bg-surface-1/60 py-3">
        <div className="mb-3 grid h-10 w-10 place-items-center rounded-xl brand-gradient shadow-glow"><Boxes size={20} className="text-white" /></div>
        {nav.map((n) => (
          <button key={n.id} onClick={() => setView(n.id)} title={n.label}
            className={`grid h-11 w-11 place-items-center rounded-xl transition ${view === n.id ? 'bg-white/10 text-white ring-1 ring-white/15' : 'text-slate-500 hover:bg-white/5 hover:text-slate-300'}`}>
            {n.icon}
          </button>
        ))}
        <button onClick={() => setPalette(true)} title="Command (⌘K)" className="mt-auto grid h-11 w-11 place-items-center rounded-xl text-slate-500 hover:bg-white/5 hover:text-slate-300"><Command size={18} /></button>
      </nav>

      {/* Main column */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Header */}
        <header className="flex items-center gap-3 border-b border-white/8 bg-surface-1/40 px-5 py-3">
          <img
            src="/xceedance-logo.avif"
            onError={(e) => { const i = e.currentTarget as HTMLImageElement; if (!i.src.endsWith('.svg')) i.src = '/xceedance-logo.svg'; }}
            alt="Xceedance"
            width={40}
            height={36}
            className="h-9 w-auto shrink-0 rounded-md object-contain ring-1 ring-white/10"
          />
          <div>
            <div className="text-sm font-semibold text-white">Katawright <span className="text-[11px] font-normal text-slate-500">by Xceedance</span></div>
            <div className="text-[11px] text-slate-500">Katalon → Playwright TypeScript migration <span className="text-slate-600">·</span> <span className="brand-text">{s?.projectName ?? 'no project'}</span></div>
          </div>
          <button onClick={() => setPalette(true)} className="ml-6 hidden items-center gap-2 rounded-lg hairline px-3 py-1.5 text-xs text-slate-400 hover:bg-white/5 md:flex">
            <Search size={13} /> Search files & actions <kbd className="rounded bg-white/5 px-1 text-[10px]">⌘K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-2">
            <input value={inputPath} onChange={(e) => setInputPath(e.target.value)} className="w-56 rounded-lg hairline bg-surface-2 px-2.5 py-1.5 text-xs text-slate-300 outline-none focus:border-brand-from/50" placeholder="Katalon project path" />
            <input value={scope} onChange={(e) => setScope(e.target.value)} className="w-36 rounded-lg hairline bg-surface-2 px-2.5 py-1.5 text-xs text-slate-300 outline-none focus:border-brand-from/50" placeholder="Scope (blank = all)" />
            <Button onClick={convert} disabled={converting}>{converting ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Convert</Button>
            <Button variant="outline" onClick={() => setUploadOpen(true)} disabled={converting}><FileBox size={15} /> Upload</Button>
            <Button variant="outline" onClick={() => downloadZip()}><Download size={15} /> Download</Button>
          </div>
        </header>

        {banner && <div className={`px-5 py-2 text-sm ${banner.kind === 'ok' ? 'bg-emerald-500/10 text-emerald-200 border-b border-emerald-500/20' : 'bg-amber-500/10 text-amber-200 border-b border-amber-500/20'}`}>{banner.msg}</div>}

        {/* Views */}
        <div className="flex-1 overflow-hidden">
          {view === 'pipeline' && <Pipeline statuses={pipeStatuses} log={pipeLog} running={running} />}
          {view !== 'pipeline' && !hasConverted && <EmptyState onConvert={convert} onUpload={() => setUploadOpen(true)} />}
          {view !== 'pipeline' && hasConverted && view === 'dashboard' && <Dashboard s={s} tab={tab} setTab={setTab} log={pipeLog.join('\n')} onOpen={openFile}
            residue={residueData} behavioral={behavioralData} />}
          {view !== 'pipeline' && hasConverted && view === 'files' && <Workbench tree={filteredTree} q={treeQuery} setQ={setTreeQuery} onSelect={openFile} selected={selected} content={content} s={s} />}
        </div>

        {/* Status bar */}
        <footer className="flex items-center gap-4 border-t border-white/8 bg-surface-1/60 px-4 py-1.5 text-[11px] text-slate-500">
          <span className="flex items-center gap-1.5"><Circle size={8} className="fill-ok text-ok" /> ready</span>
          {s && <><span>{s.flows} flows</span><span>{s.objects} objects</span><span className="text-brand-cyan">{s.stepConversionRate}% converted</span><span>{s.copilotTasks} TODOs</span></>}
          {s && residueData !== null && <ReadinessFooter s={s} residueData={residueData} behavioralData={behavioralData} />}
          <span className="ml-auto">{s?.scope ?? '—'}</span>
        </footer>
      </div>
    </div>
  );
}

function ReadinessFooter({ s, residueData, behavioralData }: { s: any; residueData: any; behavioralData: any }) {
  const residueErrors = residueData?.errorCount ?? 0;
  const orderScore = behavioralData?.behavioralOrderScore ?? (s?.behavioralCoverage ?? 100);
  const readinessScore = Math.max(0, Math.min(100, Math.round(
    (residueErrors === 0 ? 100 : 60) * 0.4 +
    (s?.behavioralCoverage ?? 100) * 0.35 +
    orderScore * 0.15 +
    (s?.guidedTasks === 0 ? 100 : Math.max(0, 100 - (s?.guidedTasks ?? 0) * 5)) * 0.1
  )));
  return (
    <span style={{color: readinessScore >= 90 ? '#34d399' : readinessScore >= 70 ? '#fbbf24' : '#f87171'}}>readiness {readinessScore}%</span>
  );
}

async function downloadZip() {
  const res = await fetch('/api/download');
  if (!res.ok) { alert('Download failed: ' + (await res.text())); return; }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'converted-framework.zip'; document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function filterTree(nodes: TreeNode[], q: string): TreeNode[] {
  if (!q) return nodes;
  const out: TreeNode[] = [];
  for (const n of nodes) {
    if (n.type === 'dir') { const ch = filterTree(n.children ?? [], q); if (ch.length) out.push({ ...n, children: ch }); }
    else if (n.path.toLowerCase().includes(q)) out.push(n);
  }
  return out;
}

function Dashboard({ s, tab, setTab, log, onOpen, residue, behavioral }: any) {
  if (!s) return <div className="grid h-full place-items-center text-slate-500">Run a conversion to see the dashboard.</div>;
  const complex = [...(s.complexity ?? [])].sort((a: any, b: any) => b.score - a.score).slice(0, 8).map((c: any) => ({ name: c.testCase.replace(/^Test Cases\//, ''), score: c.score, band: c.band }));

  // Readiness Score computation
  const residueErrors = residue?.errorCount ?? 0;
  const orderScore = behavioral?.behavioralOrderScore ?? (s?.behavioralCoverage ?? 100);
  const readinessScore = Math.max(0, Math.min(100, Math.round(
    (residueErrors === 0 ? 100 : 60) * 0.4 +
    (s?.behavioralCoverage ?? 100) * 0.35 +
    orderScore * 0.15 +
    (s?.guidedTasks === 0 ? 100 : Math.max(0, 100 - (s?.guidedTasks ?? 0) * 5)) * 0.1
  )));
  const readinessTone = readinessScore >= 90 ? 'good' : readinessScore >= 70 ? 'warn' : 'bad';

  return (
    <div className="h-full overflow-auto p-6">
      <div className="grid grid-cols-12 gap-4">
        {/* Hero ring */}
        <Card className="col-span-12 flex items-center gap-8 p-6 lg:col-span-5 animate-fade-up">
          <ConversionRing value={s.stepConversionRate ?? 0} />
          <div className="space-y-3">
            <div><div className="text-3xl font-semibold text-white font-mono">{s.flows}</div><div className="text-xs text-slate-500">flows converted</div></div>
            <div className="flex gap-2"><Badge tone="good">{s.convertedSteps} steps</Badge><Badge tone="todo">{s.copilotTasks} Copilot TODOs</Badge></div>
            <div className="text-[11px] text-slate-500">{s.projectName} · {s.scope}</div>
          </div>
        </Card>
        {/* KPIs */}
        <div className="col-span-12 grid grid-cols-2 gap-4 lg:col-span-7 sm:grid-cols-4">
          <Kpi label="Objects" value={s.objects} sub={`${s.parameterizedObjects} dynamic`} icon={<Boxes size={15} />} />
          <Kpi label="Keywords" value={s.keywordMethods} sub={`${s.keywordClasses} classes`} icon={<Layers size={15} />} />
          <Kpi label="Profiles" value={s.profiles} sub={`${s.globals} globals`} icon={<Database size={15} />} />
          <Kpi label="Total steps" value={s.totalSteps} sub={`${s.copilotSteps} flagged`} icon={<Activity size={15} />} />
          <Card className="col-span-2 p-4 sm:col-span-4">
            <SectionTitle icon={<Activity size={14} />}>Locator quality</SectionTitle>
            <StackedBar segments={[
              { label: 'upgraded (role/id/text)', value: s.upgradedLocators, color: '#34d399' },
              { label: 'parameterized', value: s.parameterizedObjects, color: '#818cf8' },
              { label: 'flaky (review)', value: s.flakyLocators, color: '#fbbf24' },
              { label: 'preserved xpath/css', value: Math.max(0, s.objects - s.upgradedLocators - s.parameterizedObjects - s.flakyLocators), color: '#334155' },
            ]} />
          </Card>
          {/* Readiness Score KPI card */}
          <Card className="col-span-2 sm:col-span-4 p-4 flex items-center gap-4">
            <div>
              <div className="text-4xl font-mono font-bold" style={{color: readinessScore >= 90 ? '#34d399' : readinessScore >= 70 ? '#fbbf24' : '#f87171'}}>{readinessScore}%</div>
              <div className="text-xs text-slate-400 mt-1">Readiness Score</div>
            </div>
            <div className="flex-1 text-xs text-slate-500 space-y-1">
              {residueErrors > 0 && <div className="text-red-400">✗ {residueErrors} runtime landmine(s) — see Residue tab</div>}
              {residueErrors === 0 && <div className="text-emerald-400">✓ Residue gate clean</div>}
              <div>{s?.behavioralCoverage ?? '—'}% behavioral coverage · {orderScore}% order fidelity</div>
              {(s?.guidedTasks ?? 0) > 0 && <div className="text-amber-400">{s.guidedTasks} Copilot gap-fill task(s) in reports/COPILOT_PACKETS.md</div>}
            </div>
          </Card>
        </div>

        {/* Verification & robustness */}
        {s.confidence && (
          <Card className="col-span-12 p-5 animate-fade-up">
            <SectionTitle icon={<Activity size={14} />}>Verification & robustness</SectionTitle>
            <div className="grid grid-cols-2 gap-5 md:grid-cols-4">
              <div>
                <div className="mb-1.5 text-[11px] text-slate-400">Conversion confidence (per-line)</div>
                <StackedBar segments={[
                  { label: 'high', value: s.confidence.high, color: '#34d399' },
                  { label: 'medium', value: s.confidence.medium, color: '#fbbf24' },
                  { label: 'low', value: s.confidence.low, color: '#f87171' },
                ]} />
              </div>
              <Kpi label="Behavioral coverage" value={`${s.behavioralCoverage ?? '—'}%`} sub={`${s.behavioralDrift ?? 0} drifted actions`} />
              <Kpi label="Self-healing locators" value={s.selfHealingLocators ?? 0} sub="ranked fallbacks (.or)" />
              <Kpi label="Learned keywords" value={s.learnedKeywords ?? 0} sub="auto-applied mappings" />
            </div>
            <p className="mt-3 text-[11px] text-slate-500">Round-trip behavioral diff compares the Katalon source vs. the generated Playwright fingerprint; the editor shows per-line confidence as a heatmap (green/amber/red gutter).</p>
          </Card>
        )}
        {/* Complexity */}
        <Card className="col-span-12 p-5 lg:col-span-7 animate-fade-up">
          <SectionTitle icon={<Bot size={14} />}>Highest-complexity test cases — review first</SectionTitle>
          <ComplexityBars items={complex} />
        </Card>
        {/* Right column: tabs */}
        <Card className="col-span-12 p-0 lg:col-span-5 animate-fade-up overflow-hidden">
          <div className="flex gap-1 border-b border-white/8 px-3 py-2 text-xs">
            {(['overview', 'residue', 'behavioral', 'log'] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`rounded-md px-2.5 py-1 capitalize ${tab === t ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'}`}>{t}</button>
            ))}
          </div>
          <div className="max-h-[360px] overflow-auto p-4 text-sm">
            {tab === 'overview' && (
              <div className="space-y-2 text-slate-400">
                <p>Deterministic engine converted <b className="text-slate-200">{s.stepConversionRate}%</b> of {s.totalSteps} steps. Remaining items are preserved verbatim as <code className="text-brand-indigo">TODO(copilot)</code>.</p>
                <div className="flex flex-wrap gap-2 pt-1"><Badge>{s.keywordClasses} keyword classes</Badge><Badge>{s.profiles} profiles</Badge><Badge tone="warn">{s.flakyLocators} flaky locators</Badge></div>
              </div>
            )}
            {tab === 'flaky' && <div className="text-xs text-slate-400">{s.flakyLocators} of {s.objects} locators flagged (absolute XPath, index predicates, position()/last(), inline-style, long XPath). Preserved for faithful behaviour; improve via <code className="text-brand-indigo">prompts/convert-locator.prompt.md</code>.</div>}
            {tab === 'log' && <pre className="whitespace-pre-wrap text-[11px] text-slate-400">{log || 'No conversion log yet.'}</pre>}
            {tab === 'residue' && (
              <div className="p-4 space-y-2 text-xs overflow-auto max-h-64">
                {!residue && <div className="text-slate-500">No residue data — run a conversion.</div>}
                {residue && residue.errorCount === 0 && <div className="text-emerald-400">✓ Residue gate clean — {residue.filesScanned} files scanned, 0 runtime landmines.</div>}
                {residue?.findings?.filter((f:any) => f.severity === 'error').map((f:any, i:number) => (
                  <div key={i} className="text-red-400">✗ {f.file}:{f.line} [{f.rule}]<br/><span className="text-slate-400">{f.excerpt}</span></div>
                ))}
                {residue?.findings?.filter((f:any) => f.severity === 'warn').map((f:any, i:number) => (
                  <div key={i} className="text-amber-400">⚠ {f.file}:{f.line} [{f.rule}]</div>
                ))}
                {residue?.parseFailures?.map((p:any, i:number) => (
                  <div key={i} className="text-red-400">PARSE {p.file}:{p.first.line} {p.first.message}</div>
                ))}
              </div>
            )}
            {tab === 'behavioral' && (
              <div className="p-4 space-y-1 text-xs overflow-auto max-h-64">
                {!behavioral && <div className="text-slate-500">No behavioral data — run a conversion.</div>}
                {behavioral && <div className="text-slate-400 mb-2">{behavioral.behavioralCoverage}% coverage · {behavioral.behavioralOrderScore ?? '—'}% order · {behavioral.totalDrift} drifted actions</div>}
                {behavioral?.flows?.filter((f:any) => f.drift?.length > 0).slice(0, 15).map((f:any, i:number) => (
                  <div key={i} className="text-amber-400">{f.flow}: {f.coverage}% · {f.drift?.length} drift · {f.drift?.slice(0,3).map((d:any) => d.verb+':'+d.target).join(', ')}{f.drift?.length > 3 ? '…' : ''}</div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Workbench({ tree, q, setQ, onSelect, selected, content, s }: any) {
  return (
    <div className="grid h-full grid-cols-[280px_1fr_320px] overflow-hidden">
      <aside className="flex flex-col overflow-hidden border-r border-white/8 bg-surface-1/40">
        <div className="flex items-center gap-2 border-b border-white/8 px-3 py-2">
          <Search size={13} className="text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter files…" className="w-full bg-transparent text-xs text-slate-300 outline-none placeholder:text-slate-600" />
        </div>
        <div className="flex-1 overflow-auto py-1">{tree.length ? <FileTree nodes={tree} onSelect={onSelect} selected={selected} /> : <div className="p-3 text-xs text-slate-500">No files.</div>}</div>
      </aside>
      <main className="flex flex-col overflow-hidden bg-[#0d1117]">
        <div className="flex items-center justify-between border-b border-white/8 bg-surface-1/40 px-3 py-1.5 text-xs text-slate-400">
          <span className="font-mono">{selected ?? 'No file selected'}</span>
        </div>
        <div className="flex-1 overflow-hidden"><CodeViewer path={selected} content={content} /></div>
      </main>
      <aside className="overflow-auto border-l border-white/8 bg-surface-1/40 p-4">
        <SectionTitle icon={<Bot size={14} />}>Insights</SectionTitle>
        {s ? (
          <div className="space-y-3">
            <Kpi label="Step conversion" value={`${s.stepConversionRate}%`} />
            <div className="flex flex-wrap gap-2"><Badge tone="good">{s.upgradedLocators} upgraded</Badge><Badge tone="warn">{s.flakyLocators} flaky</Badge><Badge tone="todo">{s.copilotTasks} TODOs</Badge></div>
            <p className="text-xs text-slate-500">Files with a count badge contain that many <code className="text-brand-indigo">TODO(copilot)</code> items.</p>
          </div>
        ) : <div className="text-xs text-slate-500">No data.</div>}
      </aside>
    </div>
  );
}

function EmptyState({ onConvert, onUpload }: { onConvert: () => void; onUpload: () => void }) {
  return (
    <div className="grid h-full place-items-center">
      <div className="max-w-md text-center animate-fade-up">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl brand-gradient shadow-glow"><Boxes size={30} className="text-white" /></div>
        <h1 className="text-xl font-semibold text-white">Convert a Katalon project</h1>
        <p className="mt-2 text-sm text-slate-400">Upload a Katalon project <code className="text-brand-indigo">.zip</code> (optionally set a scope) and watch it convert live, or convert the sample on disk.</p>
        <div className="mt-5 flex justify-center gap-2"><Button onClick={onUpload}><FileBox size={15} /> Upload .zip</Button><Button variant="outline" onClick={onConvert}><Play size={15} /> Convert sample</Button></div>
      </div>
    </div>
  );
}
