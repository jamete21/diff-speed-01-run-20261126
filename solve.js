// A faster drop-in for makefun-diff 1.0.0, written from the rule in its header:
// the same patch of { old, new }, as one JSON string, for every input.
//
// How it works, in three passes over the lines:
//   1. Cut each text into lines (after every "\n"; a last line with no "\n"
//      is a line too) and intern every distinct line to a small integer id,
//      so the search below compares integers instead of strings.
//   2. Keep the common prefix of lines, then the common suffix of what is
//      left, and run Myers's greedy search on the middle only. The search
//      keeps, for each edit count d and each diagonal k, the furthest point
//      into the old text in one flat Int32Array (level d starts at index
//      d*d, diagonal k at d*d + k + d), with -1 for a diagonal no path
//      reached. A step is a deletion when it reaches at least as far into
//      the old text as the insertion, an insertion otherwise, never past
//      either text's end, and every step is followed along its run of equal
//      lines as far as it goes. The first step to reach both ends ends the
//      search. The edit script is then read back from the stored levels.
//   3. Group the script's runs into change runs and hunks (up to 3 kept
//      lines before and after each run; runs at most 6 kept lines apart
//      share a hunk) and render the patch.
//
// No dependency, no allocation per diagonal: the search writes plain
// integers into one array that grows by doubling, and that array is kept
// between cases, so its large zero-filled backing store is paid for once.

// The search's scratch trace, kept between cases so its large zero-filled
// array is allocated once, not once per case. Every slot the search reads
// was written by that same case's forward pass first, so no case's answer
// can depend on another case.
let scratch = null;
let scratchCap = 0;
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * Cut a text into lines and intern them. Each line keeps its "\n", except a
 * last line with no "\n". The empty text has no lines; "\n" has one, an
 * empty line. Lines equal as code units share one id, so the ids compare
 * exactly like the lines do. Interning keys on the line's content without
 * its "\n"; a last line with no "\n" takes its content's id plus a large
 * offset, so it never equals a line that ends with one.
 */
const BARE_OFFSET = 1 << 26;
function tokenize(text, ids, lines, lineIds) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) {
    const content = parts[i];
    let id = ids.get(content);
    if (id === undefined) {
      id = ids.size;
      ids.set(content, id);
    }
    lines.push(content + '\n');
    lineIds.push(id);
  }
  if (parts[last] !== '') {
    const content = parts[last];
    let id = ids.get(content);
    if (id === undefined) {
      id = ids.size;
      ids.set(content, id);
    }
    lines.push(content);
    lineIds.push(id + BARE_OFFSET);
  }
}

/**
 * The edit script of the middle lines, as runs of [kind, count] in order,
 * found by Myers's greedy search with make.fun's tie-break (a deletion when
 * it reaches at least as far into the old text as the insertion). aIds and
 * bIds hold the interned ids; the middle is aIds[a0 .. a0 + n) into
 * bIds[b0 .. b0 + m).
 */
function editRuns(aIds, a0, n, bIds, b0, m) {
  // The lines as integer arrays over the middle only, so the search below
  // indexes them straight from 0.
  const A = aIds.subarray(a0, a0 + n);
  const B = bIds.subarray(b0, b0 + m);
  // One flat trace: level d lives at [d*d, d*d + 2d], diagonal k at d*d + k + d.
  // The scratch array is reused between cases and grown by doubling.
  if (scratch === null || scratchCap < 2048) {
    scratchCap = 2048;
    scratch = new Int32Array(scratchCap * scratchCap);
  }
  let T = scratch;
  let cap = scratchCap;

  // d = 0: the run of equal lines from the very first lines.
  let x = 0;
  let y = 0;
  while (x < n && y < m && A[x] === B[y]) {
    x++;
    y++;
  }
  T[0] = x;
  let dFound = 0;
  if (x < n || y < m) {
    let found = false;
    for (let d = 1; !found; d++) {
      if ((d + 1) * (d + 1) > T.length) {
        // Grow by doubling the level capacity (the array quadruples).
        cap *= 2;
        const grown = new Int32Array(cap * cap);
        grown.set(T);
        T = grown;
        scratch = T;
        scratchCap = cap;
      }
      const base = d * d;
      const prevBase = (d - 1) * (d - 1);
      const at = base + d; // index of diagonal k, stepped by 2 with k
      // The diagonals, j = 0..d with k = -d + 2j. The deletion's level d-1
      // index is prevBase + 2j - 2, the insertion's prevBase + 2j. The two
      // edge diagonals have one candidate only, so they are peeled off and
      // the middle loop takes both candidates every time.
      {
        // j = 0, k = -d: insertion only.
        const v2 = T[prevBase];
        if (v2 === -1 || v2 + d - 1 >= m) T[at - d] = -1;
        else {
          let xx = v2;
          let yy = xx + d;
          while (xx < n && yy < m && A[xx] === B[yy]) {
            xx++;
            yy++;
          }
          T[at - d] = xx;
          if (xx >= n && yy >= m) {
            dFound = d;
            found = true;
          }
        }
      }
      if (!found) {
        let i1 = prevBase;
        let i2 = prevBase + 2;
        for (let j = 1, k = -d + 2; j < d; j++, k += 2, i1 += 2, i2 += 2) {
          const v1 = T[i1];
          const v2 = T[i2];
          let xx;
          if (v1 === -1 || v2 === -1 || v1 >= n || v2 - k - 1 >= m) {
            // An edge of the search: one or both candidates are missing or
            // past an end; fall back to the rule as written.
            const byDel = v1 !== -1 && v1 < n ? v1 + 1 : -2;
            const byIns = v2 !== -1 && v2 - k - 1 < m ? v2 : -2;
            if (byDel === -2) {
              if (byIns === -2) {
                T[at + k] = -1;
                continue;
              }
              xx = v2;
            } else if (byIns === -2 || byDel >= byIns) {
              xx = v1 + 1;
            } else {
              xx = v2;
            }
          } else {
            // Both candidates reach: the deletion when it reaches at least
            // as far into the old text as the insertion.
            xx = v1 + 1 >= v2 ? v1 + 1 : v2;
          }
          let yy = xx - k;
          while (xx < n && yy < m && A[xx] === B[yy]) {
            xx++;
            yy++;
          }
          T[at + k] = xx;
          if (xx >= n && yy >= m) {
            dFound = d;
            found = true;
            break;
          }
        }
      }
      if (!found) {
        // j = d, k = d: deletion only.
        const v1 = T[prevBase + 2 * d - 2];
        if (v1 === -1 || v1 >= n) T[at + d] = -1;
        else {
          let xx = v1 + 1;
          let yy = xx - d;
          while (xx < n && yy < m && A[xx] === B[yy]) {
            xx++;
            yy++;
          }
          T[at + d] = xx;
          if (xx >= n && yy >= m) {
            dFound = d;
            found = true;
          }
        }
      }
    }
  }

  // Read the script back from the trace, last edit first, merging runs of
  // one kind as they are collected.
  const kinds = [];
  const counts = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = kinds.length - 1;
    if (last >= 0 && kinds[last] === kind) counts[last] += count;
    else {
      kinds.push(kind);
      counts.push(count);
    }
  };
  let cx = n;
  let cy = m;
  for (let d = dFound; d >= 1; d--) {
    const k = cx - cy;
    const prevBase = (d - 1) * (d - 1);
    const prevEnd = prevBase + 2 * d - 2;
    const i1 = prevBase + k + d - 2;
    const i2 = prevBase + k + d;
    let byDel = -2;
    let byIns = -2;
    let v1 = -1;
    let v2 = -1;
    if (i1 >= prevBase && i1 <= prevEnd) {
      v1 = T[i1];
      if (v1 !== -1 && v1 < n) byDel = v1 + 1;
    }
    if (i2 >= prevBase && i2 <= prevEnd) {
      v2 = T[i2];
      if (v2 !== -1 && v2 - k - 1 < m) byIns = v2;
    }
    if (byDel >= byIns) {
      pushRun(KEEP, cx - (v1 + 1));
      pushRun(DELETE, 1);
      cx = v1;
      cy = v1 - (k - 1);
    } else {
      pushRun(KEEP, cx - v2);
      pushRun(INSERT, 1);
      cx = v2;
      cy = v2 - (k + 1);
    }
  }
  pushRun(KEEP, cx); // the run of equal lines the search started with

  // Reverse into forward order.
  const outKinds = new Array(kinds.length);
  const outCounts = new Array(counts.length);
  for (let i = 0, j = kinds.length - 1; j >= 0; i++, j--) {
    outKinds[i] = kinds[j];
    outCounts[i] = counts[j];
  }
  return [outKinds, outCounts];
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const ids = new Map();
  const aLines = [];
  const aIds = [];
  const bLines = [];
  const bIds = [];
  tokenize(input.old, ids, aLines, aIds);
  tokenize(input.new, ids, bLines, bIds);
  // Plain arrays become typed ones, so the search indexes integers tightly.
  const aIdArr = Int32Array.from(aIds);
  const bIdArr = Int32Array.from(bIds);
  const n = aIdArr.length;
  const m = bIdArr.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIdArr[prefix] === bIdArr[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIdArr[n - 1 - suffix] === bIdArr[m - 1 - suffix]) suffix++;

  // The script's runs: the prefix, the middle's, then the suffix, merged.
  const runKinds = [];
  const runCounts = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runKinds.length - 1;
    if (last >= 0 && runKinds[last] === kind) runCounts[last] += count;
    else {
      runKinds.push(kind);
      runCounts.push(count);
    }
  };
  pushRun(KEEP, prefix);
  if (prefix < n - suffix || prefix < m - suffix) {
    const [midKinds, midCounts] = editRuns(aIdArr, prefix, n - suffix - prefix, bIdArr, prefix, m - suffix - prefix);
    for (let i = 0; i < midKinds.length; i++) pushRun(midKinds[i], midCounts[i]);
  }
  pushRun(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changeO = [];
  const changeP = [];
  const changeDels = [];
  const changeIns = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let r = 0; r < runKinds.length; r++) {
    const kind = runKinds[r];
    const count = runCounts[r];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    const last = changeO.length - 1;
    if (last < 0 || changeO[last] + changeDels[last] !== o || changeP[last] + changeIns[last] !== p) {
      changeO.push(o);
      changeP.push(p);
      changeDels.push(0);
      changeIns.push(0);
    }
    const c = changeO.length - 1;
    if (kind === DELETE) {
      changeDels[c] += count;
      o += count;
      deleted += count;
    } else {
      changeIns[c] += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunkFirst = [];
  const hunkLast = [];
  for (let c = 0; c < changeO.length; c++) {
    const last = hunkLast.length - 1;
    if (last >= 0 && changeO[c] - (changeO[hunkLast[last]] + changeDels[hunkLast[last]]) <= 6) {
      hunkLast[last] = c;
    } else {
      hunkFirst.push(c);
      hunkLast.push(c);
    }
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunkFirst.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let h = 0; h < hunkFirst.length; h++) {
    const first = hunkFirst[h];
    const last = hunkLast[h];
    const oldStart = Math.max(0, changeO[first] - 3);
    const newStart = changeP[first] - (changeO[first] - oldStart);
    const after = Math.min(3, n - (changeO[last] + changeDels[last]));
    const oldEnd = changeO[last] + changeDels[last] + after;
    const newEnd = changeP[last] + changeIns[last] + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let c = first; c <= last; c++) {
      for (; at < changeO[c]; at++) {
        const line = aLines[at];
        if (line.charCodeAt(line.length - 1) === 10) out.push('=', line);
        else out.push('=', line, '\n%\n');
      }
      for (let i = 0; i < changeDels[c]; i++) {
        const line = aLines[changeO[c] + i];
        if (line.charCodeAt(line.length - 1) === 10) out.push('-', line);
        else out.push('-', line, '\n%\n');
      }
      for (let i = 0; i < changeIns[c]; i++) {
        const line = bLines[changeP[c] + i];
        if (line.charCodeAt(line.length - 1) === 10) out.push('+', line);
        else out.push('+', line, '\n%\n');
      }
      at = changeO[c] + changeDels[c];
    }
    for (; at < oldEnd; at++) {
      const line = aLines[at];
      if (line.charCodeAt(line.length - 1) === 10) out.push('=', line);
      else out.push('=', line, '\n%\n');
    }
  }
  return out.join('');
}
