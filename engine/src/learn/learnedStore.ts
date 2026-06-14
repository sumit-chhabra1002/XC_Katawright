import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

/**
 * Learned keyword library — "correct a keyword once, auto-apply everywhere".
 *
 * When a human fixes a generated helper method, the corrected TypeScript body is recorded keyed
 * by a NORMALIZED hash of the original Katalon Groovy body. On future conversions (and for any
 * other keyword whose body hashes the same — i.e. duplicate/near-identical keywords anywhere in
 * the suite), the engine emits the learned body instead of the auto-conversion.
 *
 * The store is engine-level (shared across all projects) so knowledge compounds over time.
 */

export interface LearnedEntry {
  className: string;
  method: string;
  signature: string; // TS params
  ts: string; // the learned method body (statements, no signature/braces)
  note?: string;
  updatedAt: string;
}

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STORE_DIR = path.join(ENGINE_ROOT, '.katawright');
const STORE_FILE = path.join(STORE_DIR, 'learned-keywords.json');

/** Normalize a Groovy body (strip comments/whitespace) and hash it — robust to formatting noise. */
export function hashGroovyBody(body: string): string {
  const norm = body
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha1').update(norm).digest('hex').slice(0, 16);
}

export function loadLearned(): Record<string, LearnedEntry> {
  try {
    return JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

/** Look up a learned mapping for a keyword body (by hash) or by Class.method fallback. */
export function lookupLearned(store: Record<string, LearnedEntry>, className: string, method: string, body: string): LearnedEntry | null {
  const byHash = store[hashGroovyBody(body)];
  if (byHash) return byHash;
  const byName = store[`name:${className}.${method}`];
  return byName ?? null;
}

/** Record a corrected mapping (keyed by body hash AND by Class.method). */
export function recordLearned(entry: Omit<LearnedEntry, 'updatedAt'> & { body: string }): void {
  const store = loadLearned();
  const e: LearnedEntry = { className: entry.className, method: entry.method, signature: entry.signature, ts: entry.ts, note: entry.note, updatedAt: new Date().toISOString() };
  store[hashGroovyBody(entry.body)] = e;
  store[`name:${entry.className}.${entry.method}`] = e;
  fs.mkdirSync(STORE_DIR, { recursive: true });
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
}

export function storePath(): string {
  return STORE_FILE;
}
