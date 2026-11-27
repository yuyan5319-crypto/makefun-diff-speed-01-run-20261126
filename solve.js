// A faster drop-in for makefun-diff 1.0.0: run(input) returns exactly the
// patch makefun-diff returns for { old, new }, as one JSON string.
//
// How it works, in the spec's own terms. A text is cut after every "\n"
// (the only separator; a "\r" stays part of its line) and a last line with
// no "\n" is a line too. Two lines are equal only when they are the same
// code units, newline or its absence included. The edit script keeps the
// common prefix of lines, then the common suffix of the lines left; between
// them Myers's greedy search runs from the first lines, keeping on each
// diagonal the path reaching furthest into the old text and, when a deletion
// and an insertion reach the same point, the deletion's, never moving past
// either text's end, pruning no edge diagonal, and following every run of
// lines equal in both as far as it goes; the first path to reach both ends
// is the script. The patch then lists hunks of up to 3 kept lines around
// each run of changes, runs at most 6 kept lines apart sharing a hunk.
//
// Speed comes from doing the search over small integers instead of strings:
// every distinct line is interned once to an id, so line equality is one
// integer compare, and the search keeps only the furthest-x trace of each
// d in typed arrays (no object per path, no linked list), walking the trace
// back to rebuild the script.

/** The op of a kept, a deleted and an inserted line. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** The patch's first word, and the kept lines a hunk shows around a change. */
const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

/**
 * Split a text into its lines (each with its "\n", the last one without when
 * the text does not end in one) and intern every line to an id through the
 * shared map, so equal lines in either text share one id.
 */
function splitLines(text, idsByLine, nextId) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = last + (parts[last] !== '' ? 1 : 0);
  const lines = new Array(count);
  const ids = new Int32Array(count);
  for (let i = 0; i < last; i++) {
    const line = parts[i] + '\n';
    lines[i] = line;
    let id = idsByLine.get(line);
    if (id === undefined) {
      id = nextId.value++;
      idsByLine.set(line, id);
    }
    ids[i] = id;
  }
  if (parts[last] !== '') {
    const line = parts[last];
    lines[last] = line;
    let id = idsByLine.get(line);
    if (id === undefined) {
      id = nextId.value++;
      idsByLine.set(line, id);
    }
    ids[last] = id;
  }
  return { lines, ids };
}

/**
 * The edit script of the middle slices a (old ids) into b (new ids) as runs
 * of { kind, count } in order, by the spec's Myers search: for d = 0, 1, ...
 * and each diagonal k = x - y from -d to d in steps of 2, the furthest x a
 * path of d edits reaches on k is one old line past the (d-1)-point on k - 1
 * (a deletion) or one new line past the (d-1)-point on k + 1 (an insertion),
 * whichever lies further into the old text, the deletion when both reach one
 * point; a move past the end of either text is no candidate; from that point
 * the path follows every line equal in both as far as it goes. The first
 * path to reach both ends is the script.
 *
 * The forward pass keeps, for every d, the furthest x per diagonal in a
 * typed array (trace[d][k + d], -1 for a dead diagonal); the backtrack then
 * walks the trace from the terminating (d, k) back to (0, 0), re-deciding
 * each step with the same rule, which rebuilds the same script.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0) return m === 0 ? [] : [{ kind: INSERT, count: m }];
  if (m === 0) return [{ kind: DELETE, count: n }];

  // Forward pass: trace[d] is the furthest x per diagonal k of d edits.
  const trace = [];
  const v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  v0[0] = x;
  trace.push(v0);
  let D = 0;
  let kEnd = 0;
  if (x < n || y < m) {
    let done = false;
    for (let d = 1; d <= n + m && !done; d++) {
      const vd = new Int32Array(2 * d + 1);
      vd.fill(-1);
      const prev = trace[d - 1];
      const prevLen = 2 * d - 1;
      for (let k = -d; k <= d; k += 2) {
        // prev index of diagonal k - 1 is k + d - 2 (valid when >= 0),
        // of diagonal k + 1 is k + d (valid when < prevLen).
        const pj = k + d - 2;
        const pk = k + d;
        const xDel = pj >= 0 ? prev[pj] : -1;
        const xIns = pk < prevLen ? prev[pk] : -1;
        const canDel = xDel >= 0 && xDel < n;
        const canIns = xIns >= 0 && xIns - (k + 1) < m;
        if (!canDel && !canIns) continue;
        let xx;
        if (canDel && (!canIns || xDel + 1 >= xIns)) xx = xDel + 1;
        else xx = xIns;
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) {
          xx++;
          yy++;
        }
        vd[k + d] = xx;
        if (xx >= n && yy >= m) {
          D = d;
          kEnd = k;
          done = true;
          break;
        }
      }
      trace.push(vd);
    }
  }

  // Backtrack: from the terminating point (n, m) on diagonal kEnd back to
  // (0, 0), collecting runs in reverse order, merging runs of one kind.
  const rev = [];
  const pushRun = (kind, count) => {
    const top = rev[rev.length - 1];
    if (top !== undefined && top.kind === kind) top.count += count;
    else rev.push({ kind, count });
  };
  let k = kEnd;
  let cx = n;
  let cy = m;
  for (let d = D; d >= 1; d--) {
    const prev = trace[d - 1];
    const prevLen = 2 * d - 1;
    const pj = k + d - 2;
    const pk = k + d;
    const xDel = pj >= 0 ? prev[pj] : -1;
    const xIns = pk < prevLen ? prev[pk] : -1;
    const canDel = xDel >= 0 && xDel < n;
    const canIns = xIns >= 0 && xIns - (k + 1) < m;
    let px;
    let py;
    let kind;
    let nx;
    let ny;
    let nk;
    if (canDel && (!canIns || xDel + 1 >= xIns)) {
      // Deletion: from (xDel, xDel - (k - 1)) on diagonal k - 1, one old
      // line on, landing at (px, py) on diagonal k.
      px = xDel + 1;
      py = px - k;
      kind = DELETE;
      nx = xDel;
      ny = xDel - (k - 1);
      nk = k - 1;
    } else {
      // Insertion: from (xIns, xIns - (k + 1)) on diagonal k + 1, one new
      // line on, landing at (px, py) on diagonal k.
      px = xIns;
      py = px - k;
      kind = INSERT;
      nx = xIns;
      ny = xIns - (k + 1);
      nk = k + 1;
    }
    // The snake from the step's landing point (px, py) to this d's point
    // (cx, cy): kept lines.
    const snake = cx - px;
    if (snake > 0) pushRun(KEEP, snake);
    pushRun(kind, 1);
    cx = nx;
    cy = ny;
    k = nk;
  }
  // The d = 0 snake, from (0, 0) to (cx, cy) on diagonal 0.
  if (cx > 0) pushRun(KEEP, cx);
  rev.reverse();
  return rev;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const idsByLine = new Map();
  const nextId = { value: 0 };
  const { lines: a, ids: ai } = splitLines(input.old, idsByLine, nextId);
  const { lines: b, ids: bi } = splitLines(input.new, idsByLine, nextId);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(ai.subarray(prefix, n - suffix), bi.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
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

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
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
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
