'use client';
import dynamic from 'next/dynamic';
import { useRef } from 'react';

const Monaco = dynamic(() => import('@monaco-editor/react'), { ssr: false });

function langFor(path: string): string {
  if (path.endsWith('.ts') || path.endsWith('.tsx')) return 'typescript';
  if (path.endsWith('.json')) return 'json';
  if (path.endsWith('.md')) return 'markdown';
  return 'plaintext';
}

/**
 * Read-only code viewer with a **confidence heatmap**: lines carrying a Katawright provenance
 * marker (`// ⟵ source:line ·high|medium|low`) get a colored gutter + line tint, so reviewers
 * instantly see which converted statements are high-confidence vs. worth a look.
 */
export function CodeViewer({ path, content }: { path?: string; content?: string }) {
  const styleRef = useRef(false);

  if (!path) {
    return <div className="flex h-full items-center justify-center text-sm text-slate-500">Select a file from the explorer to view the converted code.</div>;
  }

  const onMount = (editor: any, monaco: any) => {
    if (!styleRef.current) {
      const css = document.createElement('style');
      css.textContent = `
        .kw-conf-high { background: rgba(52,211,153,0.06); }
        .kw-conf-medium { background: rgba(251,191,36,0.07); }
        .kw-conf-low { background: rgba(248,113,113,0.10); }
        .kw-g-high { background: #34d399; width: 3px !important; margin-left: 3px; }
        .kw-g-medium { background: #fbbf24; width: 3px !important; margin-left: 3px; }
        .kw-g-low { background: #f87171; width: 3px !important; margin-left: 3px; }
      `;
      document.head.appendChild(css);
      styleRef.current = true;
    }
    applyDecorations(editor, monaco, content ?? '');
  };

  return (
    <Monaco
      key={path}
      height="100%"
      theme="vs-dark"
      language={langFor(path)}
      value={content ?? ''}
      onMount={onMount}
      options={{ readOnly: true, minimap: { enabled: true }, fontSize: 13, scrollBeyondLastLine: false, wordWrap: 'on', glyphMargin: true }}
    />
  );
}

function applyDecorations(editor: any, monaco: any, content: string) {
  const lines = content.split('\n');
  const decos: any[] = [];
  lines.forEach((l, i) => {
    const m = l.match(/·(high|medium|low)\s*$/);
    if (!m) return;
    const conf = m[1];
    decos.push({
      range: new monaco.Range(i + 1, 1, i + 1, 1),
      options: { isWholeLine: true, className: `kw-conf-${conf}`, linesDecorationsClassName: `kw-g-${conf}` },
    });
  });
  editor.deltaDecorations([], decos);
}
