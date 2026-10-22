import type { Id, TreeNode } from '@shared/types/domain';
import { ancestors } from '../collections/tree';

export interface SearchResult {
  node: TreeNode;
  /** Ancestor names, collection first ("User API", "Authentication"). */
  path: string[];
  score: number;
}

export interface SearchOptions {
  kinds?: TreeNode['kind'][];
  limit?: number;
}

/** Ancestor names for every node, computed once per tree. */
export function buildPaths(nodes: Map<Id, TreeNode>): Map<Id, string[]> {
  const paths = new Map<Id, string[]>();
  for (const n of nodes.values()) {
    paths.set(
      n.id,
      ancestors(nodes, n.id)
        .map((id) => nodes.get(id)?.name ?? '')
        .reverse(),
    );
  }
  return paths;
}

/** True when the letters of `needle` appear in order in `hay` ("gtusr" ⊂ "get user"). */
function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) if (ch === needle[i] && ++i === needle.length) return true;
  return needle.length === 0;
}

const KIND_BONUS: Record<TreeNode['kind'], number> = { request: 3, folder: 2, collection: 1 };

/**
 * Every query token must match the name, path or URL. Name matches rank highest (prefix > word start >
 * substring > subsequence), then URL, then path. Ties prefer requests and shorter names.
 */
export function searchNodes(nodes: Map<Id, TreeNode>, paths: Map<Id, string[]>, query: string, opts: SearchOptions = {}): SearchResult[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  // Compiled once per query, not per node.
  const wordStart = tokens.map((t) => new RegExp(`[\\s\\-_/.]${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const kinds = opts.kinds;
  const results: SearchResult[] = [];

  for (const node of nodes.values()) {
    if (kinds && !kinds.includes(node.kind)) continue;
    const path = paths.get(node.id) ?? [];
    if (!tokens.length) {
      results.push({ node, path, score: KIND_BONUS[node.kind] });
      continue;
    }
    const name = node.name.toLowerCase();
    const url = node.kind === 'request' ? node.url.toLowerCase() : '';
    const pathText = path.join(' ').toLowerCase();
    let score = 0;
    for (const [i, t] of tokens.entries()) {
      let s = 0;
      if (name.startsWith(t)) s = 100;
      else if (wordStart[i]?.test(name)) s = 60;
      else if (name.includes(t)) s = 40;
      else if (url.includes(t)) s = 20;
      else if (pathText.includes(t)) s = 10;
      else if (t.length > 1 && isSubsequence(t, name)) s = 5;
      if (!s) {
        score = 0;
        break;
      }
      score += s;
    }
    if (score) results.push({ node, path, score: score + KIND_BONUS[node.kind] });
  }

  results.sort((a, b) => b.score - a.score || a.node.name.length - b.node.name.length || a.node.name.localeCompare(b.node.name));
  return results.slice(0, opts.limit ?? 50);
}

/** Splits `text` into plain/highlighted parts for each occurrence of a query token. */
export function highlight(text: string, query: string): { text: string; hit: boolean }[] {
  const tokens = query.split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!tokens.length) return [{ text, hit: false }];
  // With one capturing group, split() puts the matches at odd indexes.
  return text
    .split(new RegExp(`(${tokens.join('|')})`, 'i'))
    .map((part, i) => ({ text: part, hit: i % 2 === 1 }))
    .filter((p) => p.text !== '');
}
