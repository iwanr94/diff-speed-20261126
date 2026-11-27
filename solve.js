// solve.js — a faster drop-in for makefun-diff 1.0.0.
//
// Returns exactly makefun-diff 1.0.0's answer for every input { old, new }:
// make.fun's own patch of the two texts, as one JSON string. The speed comes
// from running the same search with far less work per step: lines are interned
// to integer ids once, the common prefix and suffix are trimmed, and Myers's
// greedy search runs on flat Int32Array diagonals under the baseline's exact
// rule — on each diagonal the path reaching furthest into the old text, the
// deletion when a deletion and an insertion reach the same point, no diagonal
// pruned, no move past either text's end — and the first path to reach both
// ends is the script. The path is recovered by walking the stored diagonals
// back, and the patch is written with the same hunk rule (3 kept lines of
// context, runs at most 6 kept lines apart share a hunk).

/** The run kinds: a kept, a deleted and an inserted line. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** The line ids of a text, interned through `intern` (id -> line in `lines`). */
function tokenize(text, intern, lines) {
  const idOf = (line) => {
    let id = intern.get(line);
    if (id === undefined) {
      id = lines.length;
      intern.set(line, id);
      lines.push(line);
    }
    return id;
  };
  const ids = [];
  let start = 0;
  for (;;) {
    const at = text.indexOf('\n', start);
    if (at === -1) break;
    ids.push(idOf(text.slice(start, at + 1)));
    start = at + 1;
  }
  if (start < text.length) ids.push(idOf(text.slice(start)));
  return Int32Array.from(ids);
}

/**
 * Myers's greedy search on the interned middle lines a into b. Returns the
 * edit distance and the flat diagonals: the furthest old position reached on
 * diagonal k at depth d sits at V[d*d + k + d] (-1 when no path reached it).
 */
function search(a, b) {
  const n = a.length;
  const m = b.length;
  let cap = 1024;
  let V = new Int32Array(cap * cap);
  const ensure = (d) => {
    if ((d + 1) * (d + 1) <= V.length) return;
    let next = cap;
    while ((d + 1) * (d + 1) > next * next) next *= 2;
    const grown = new Int32Array(next * next);
    grown.set(V.subarray(0, cap * cap));
    V = grown;
    cap = next;
  };
  // Depth 0: the common run from the first lines.
  ensure(0);
  let x = 0;
  const lim0 = n < m ? n : m;
  while (x < lim0 && a[x] === b[x]) x++;
  V[0] = x;
  if (x === n && x === m) return { d: 0, V };
  for (let d = 1; d <= n + m; d++) {
    ensure(d);
    const off = d * d + d;
    const poff = (d - 1) * (d - 1) + (d - 1);
    const pd = d - 1;
    // One diagonal's insertion candidate is the next diagonal's deletion
    // candidate (V_{d-1}[k+1] for k is V_{d-1}[(k+2)-1]), so the pair is
    // carried along instead of read twice; the first is always in range.
    let xd = -1; // V_{d-1}[-d-1]: no path reaches past the edge
    let xi = V[poff + (1 - d)]; // V_{d-1}[-d+1]
    for (let k = -d; k <= d; k += 2) {
      const canRemove = xd >= 0 && xd < n;
      const canAdd = xi >= 0 && xi - k <= m;
      let xx = -1;
      if (canRemove && (!canAdd || xd + 1 >= xi)) xx = xd + 1;
      else if (canAdd) xx = xi;
      if (xx >= 0) {
        // The snake: y is x - k all along it, so it runs while x stays short
        // of both texts' ends, and the new position follows from x alone.
        const lim = n < m + k ? n : m + k;
        while (xx < lim && a[xx] === b[xx - k]) xx++;
        const y = xx - k;
        V[off + k] = xx;
        if (xx === n && y === m) return { d, V };
      } else {
        V[off + k] = -1;
      }
      xd = xi;
      const nk = k + 3;
      xi = nk <= pd ? V[poff + nk] : -1;
    }
  }
  throw new Error('diff-speed: the search ended without reaching both ends');
}

/**
 * The edit runs of the search's path, from the stored diagonals: for each
 * depth, the run of kept lines the path's snake covered, then its one edit.
 */
function backtrack(V, dFinal, n, m) {
  const runs = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  let x = n;
  let y = m;
  for (let d = dFinal; d >= 1; d--) {
    const k = x - y;
    const poff = (d - 1) * (d - 1) + (d - 1);
    const pd = d - 1;
    const kd = k - 1;
    const ki = k + 1;
    const xd = kd >= -pd && kd <= pd ? V[poff + kd] : -1;
    const xi = ki >= -pd && ki <= pd ? V[poff + ki] : -1;
    const canRemove = xd >= 0 && xd < n;
    const canAdd = xi >= 0 && xi - k <= m;
    // The deletion when both reach one point, as the search chose it.
    let del;
    if (canRemove && (!canAdd || xd + 1 >= xi)) del = true;
    else if (canAdd) del = false;
    else del = xd >= 0; // unreachable for a real path; stay total
    const xEdit = del ? xd + 1 : xi;
    push(KEEP, x - xEdit);
    push(del ? DELETE : INSERT, 1);
    if (del) {
      x = xd;
      y = xEdit - k;
    } else {
      x = xi;
      y = xEdit - k - 1;
    }
  }
  push(KEEP, x);
  runs.reverse();
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** The patch of the two texts, from their line ids, the interned lines and the runs. */
function patch(lines, a, b, runs, n, m) {
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', lines[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', lines[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', lines[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', lines[a[at]]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const intern = new Map();
  const lines = [];
  const a = tokenize(input.old, intern, lines);
  const b = tokenize(input.new, intern, lines);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const aMid = a.subarray(prefix, n - suffix);
  const bMid = b.subarray(prefix, m - suffix);
  let midRuns = [];
  if (aMid.length !== 0 || bMid.length !== 0) {
    const { d, V } = search(aMid, bMid);
    midRuns = backtrack(V, d, aMid.length, bMid.length);
  }
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  for (const r of midRuns) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });
  return patch(lines, a, b, runs, n, m);
}
