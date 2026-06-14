'use client';
import { useState } from 'react';
import { ChevronRight, ChevronDown, FileCode, Folder, FolderOpen } from 'lucide-react';
import clsx from 'clsx';

export interface TreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  children?: TreeNode[];
  todos?: number;
}

export function FileTree({ nodes, onSelect, selected }: { nodes: TreeNode[]; onSelect: (p: string) => void; selected?: string }) {
  return (
    <div className="text-sm">
      {nodes.map((n) => (
        <TreeItem key={n.path} node={n} depth={0} onSelect={onSelect} selected={selected} />
      ))}
    </div>
  );
}

function TreeItem({ node, depth, onSelect, selected }: { node: TreeNode; depth: number; onSelect: (p: string) => void; selected?: string }) {
  const [open, setOpen] = useState(depth < 1);
  const pad = { paddingLeft: `${depth * 12 + 8}px` };

  if (node.type === 'dir') {
    return (
      <div>
        <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-1 py-1 text-slate-300 hover:bg-white/5" style={pad}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {open ? <FolderOpen size={14} className="text-amber-400/80" /> : <Folder size={14} className="text-amber-400/80" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open && node.children?.map((c) => <TreeItem key={c.path} node={c} depth={depth + 1} onSelect={onSelect} selected={selected} />)}
      </div>
    );
  }
  return (
    <button
      onClick={() => onSelect(node.path)}
      className={clsx('flex w-full items-center gap-1.5 py-1 hover:bg-white/5', selected === node.path ? 'bg-white/10 text-white' : 'text-slate-400')}
      style={pad}
    >
      <FileCode size={14} className="text-slate-500" />
      <span className="truncate">{node.name}</span>
      {!!node.todos && <span className="ml-auto mr-2 rounded bg-indigo-400/15 px-1 text-[10px] text-indigo-300">{node.todos}</span>}
    </button>
  );
}
