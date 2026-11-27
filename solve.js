// Variant B: +1-encoded V trace (0 = dead diagonal, no fill), edge-split k
// loop, intern on the raw split part (newline flag folded into the id).
// Same spec, same outputs as variant A.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

// Split a text into its lines and intern every line to an id through the
// shared map, so equal lines in either text share one id. The raw split
// parts are kept, not the lines with "\n" re-attached: only the lines a
// hunk prints ever need their newline back, so the rest never pay for it.
// A line's id is its part's base id doubled, plus 1 when it is the last
// line of a text that ends with no newline (the only line without one), so
// two lines share an id exactly when they are the same code units,
// newline or its absence included.
function splitLines(text, idsByLine, nextId) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = last + (parts[last] !== '' ? 1 : 0);
  const ids = new Int32Array(count);
  for (let i = 0; i < last; i++) {
    const part = parts[i];
    let base = idsByLine.get(part);
    if (base === undefined) {
      base = nextId.value++;
      idsByLine.set(part, base);
    }
    ids[i] = base * 2;
  }
  if (parts[last] !== '') {
    const part = parts[last];
    let base = idsByLine.get(part);
    if (base === undefined) {
      base = nextId.value++;
      idsByLine.set(part, base);
    }
    ids[last] = base * 2 + 1;
  }
  return { parts, last, ids };
}

function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0) return m === 0 ? [] : [{ kind: INSERT, count: m }];
  if (m === 0) return [{ kind: DELETE, count: n }];

  // trace[d][k + d] holds furthest x + 1 (0 = dead diagonal, so a fresh
  // zero-filled typed array needs no fill).
  const trace = [];
  const v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  v0[0] = x + 1;
  trace.push(v0);
  let D = 0;
  let kEnd = 0;
  if (x < n || y < m) {
    let done = false;
    for (let d = 1; d <= n + m && !done; d++) {
      const vd = new Int32Array(2 * d + 1);
      const prev = trace[d - 1];
      const width = 2 * d + 1;
      // k = -d: only the insertion from diagonal k + 1 can reach it.
      {
        const k = -d;
        const sIns = prev[0];
        if (sIns !== 0 && sIns - 1 - (k + 1) < m) {
          let xx = sIns - 1;
          let yy = xx - k;
          while (xx < n && yy < m && a[xx] === b[yy]) {
            xx++;
            yy++;
          }
          vd[0] = xx + 1;
          if (xx >= n && yy >= m) {
            D = d;
            kEnd = k;
            done = true;
          }
        }
      }
      // Interior diagonals: both candidates in range.
      if (!done) {
        for (let k = -d + 2; k <= d - 2; k += 2) {
          const sDel = prev[k + d - 2];
          const sIns = prev[k + d];
          // canDel: xDel = sDel - 1 < n (sDel > 0 means a path exists).
          // canIns: yIns = sIns - 1 - (k + 1) < m.
          const canDel = sDel !== 0 && sDel - 1 < n;
          const canIns = sIns !== 0 && sIns - 1 - (k + 1) < m;
          if (!canDel && !canIns) continue;
          let xx;
          // Deletion when its x (sDel) reaches at least the insertion's x (sIns - 1).
          if (canDel && (!canIns || sDel >= sIns - 1)) xx = sDel;
          else xx = sIns - 1;
          let yy = xx - k;
          while (xx < n && yy < m && a[xx] === b[yy]) {
            xx++;
            yy++;
          }
          vd[k + d] = xx + 1;
          if (xx >= n && yy >= m) {
            D = d;
            kEnd = k;
            done = true;
            break;
          }
        }
      }
      // k = d: only the deletion from diagonal k - 1 can reach it.
      if (!done) {
        const k = d;
        const sDel = prev[width - 3];
        if (sDel !== 0 && sDel - 1 < n) {
          let xx = sDel;
          let yy = xx - k;
          while (xx < n && yy < m && a[xx] === b[yy]) {
            xx++;
            yy++;
          }
          vd[width - 1] = xx + 1;
          if (xx >= n && yy >= m) {
            D = d;
            kEnd = k;
          }
        }
      }
      trace.push(vd);
    }
  }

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
    // Diagonal k - 1 lives at index k + d - 2 (valid when k > -d),
    // diagonal k + 1 at index k + d (valid when k < d).
    const sDel = k > -d ? prev[k + d - 2] : 0;
    const sIns = k < d ? prev[k + d] : 0;
    const canDel = sDel !== 0 && sDel - 1 < n;
    const canIns = sIns !== 0 && sIns - 1 - (k + 1) < m;
    let px;
    let py;
    let kind;
    let nx;
    let ny;
    let nk;
    if (canDel && (!canIns || sDel >= sIns - 1)) {
      px = sDel;
      py = px - k;
      kind = DELETE;
      nx = sDel - 1;
      ny = nx - (k - 1);
      nk = k - 1;
    } else {
      px = sIns - 1;
      py = px - k;
      kind = INSERT;
      nx = sIns - 1;
      ny = nx - (k + 1);
      nk = k + 1;
    }
    const snake = cx - px;
    if (snake > 0) pushRun(KEEP, snake);
    pushRun(kind, 1);
    cx = nx;
    cy = ny;
    k = nk;
  }
  if (cx > 0) pushRun(KEEP, cx);
  rev.reverse();
  return rev;
}

// A line as the patch writes it: its op, the line, a newline, and "%" on a
// line of its own when it had none. part is the line without its newline;
// hasNL says whether the text gave it one (every line but a bare last line).
function written(op, part, hasNL) {
  return hasNL ? op + part + '\n' : op + part + '\n%\n';
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const idsByLine = new Map();
  const nextId = { value: 0 };
  const { parts: a, last: aLast, ids: ai } = splitLines(input.old, idsByLine, nextId);
  const { parts: b, last: bLast, ids: bi } = splitLines(input.new, idsByLine, nextId);
  const n = ai.length;
  const m = bi.length;

  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(ai.subarray(prefix, n - suffix), bi.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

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
      for (; at < c.o; at++) out.push(written('=', a[at], at < aLast));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i], c.o + i < aLast));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i], c.p + i < bLast));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at], at < aLast));
  }
  return out.join('');
}
