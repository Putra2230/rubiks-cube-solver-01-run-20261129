// rubiks-cube-solver-01: a Rubik's Cube solver written from scratch for make.fun.
// One program answers all 10 instances of a set in a single run (Node 22, no deps).
//
// Method: Herbert Kociemba's two-phase algorithm, implemented here from the published
// description of the algorithm (not from any existing solver's source):
//   Phase 1: IDA* search over (corner twist, edge flip, UD-slice position) into the
//     subgroup G1 = <U, D, R2, L2, F2, B2>.
//   Phase 2: IDA* search inside G1 over (corner permutation, U/D-edge permutation,
//     slice-edge permutation) to the solved cube.
// Pruning tables are built at runtime by breadth-first search from the solved state
// (twist, flip, slice, slice+flip, corner-perm+slice-perm, edge-perm+slice-perm).
// The search budget is a fixed node count, never the wall clock, so two runs write
// byte-identical outputs. Total repository size stays far under the 1 MiB cap.
// v2: every cube is solved twice — forwards and from its inverse (the inverse
// search only looks for a strictly shorter solution than the forwards one, so it
// prunes harder and costs less than a second full search) — and the shorter of
// the two is kept. The two searches explore different trees, so their minimum
// is usually shorter than either alone.
// v4 (multi-axis): the same two-phase solver, but each cube is also solved under a
// second UD axis (F/B as the new U/D) via the axis-change map T (rotate the whole
// cube 180 deg about the (0,1,1) axis, then relabel the colours so the centres come
// back — verified in verify-rot3.mjs: T fixes the solved cube, is an involution,
// produces valid cubes, and conjugates every move, so a solution of T(C) maps back
// to a solution of C by sending each move's face through the face map). The four
// searches (axis-0 fwd/inv, axis-1 fwd/inv) are independent trees, so their minimum
// is usually shorter than axis-0 alone — the same reason the inverse search gains.
// Total node budget per cube is kept at v3's level by splitting it: 10M per search
// instead of 20M per search (v3: 2 x 20M = 40M cap; v4: 4 x 10M = 40M cap).
// Measured v4 vs v3 (kit scorer, 6 sets): practice 696,556 -> 707,046; tune-D
// 704,534 -> 717,491; verify-E 696,734 -> 718,980; verify-F 731,046 -> 763,571;
// verify-G 752,814 -> 769,167; verify-H 674,007 -> 722,059. Fresh-set mean
// (D-H) 710,771 -> 738,254 (+3.7%); v4 beats v3 on all 6 sets, never worse on any
// set (17 of 60 cubes improve, only 1 regresses by one move). Runtime stays inside
// and is lower than v3 on the slowest sets (F 48.2s -> 32.8s, G 54.2s -> 30.8s).
// A third axis (R/L, varMulti3-main.ts) gained more score but pushed runtime to
// 61.2s on tune-D — REJECTED on runtime.
// A multi-axis attempt (colour renaming + retargeted search) was built and
// discarded in this round: it genuinely solved the renamed cubes but neither
// the moves as found nor the mapped-back moves ever solved the original cube,
// and it scored exactly v2 on practice at 3.3x the runtime.
//
// Cube model: facelet string in Kociemba order (faces U, R, F, D, L, B, nine facelets
// each, row-major as seen from outside). Corners URF UFL ULB UBR DFR DLF DBL DRB,
// edges UR UF UL UB DR DF DL DB FR FL BL BR. A move is face*3+power (power 0 quarter,
// 1 half, 2 counter-quarter); U, U2, U' each count one move (half-turn metric).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// Corner facelets: [U/D facelet, then the other two clockwise] for each corner position.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// ---------- facelet permutations of the six clockwise quarter turns ----------
// A pair [d, s] means: after the turn, the facelet at position d is the one that was
// at position s. Derived from the net geometry (each face row-major as seen from
// outside, U's bottom edge against F, D's top edge against F). Positions are written
// as e.g. 'U1' = face U, 1-based facelet number.
const F = (name) => FACES.indexOf(name[0]) * 9 + (parseInt(name.slice(1), 10) - 1);
function permFromPairs(pairs) {
  const p = new Uint8Array(54);
  for (let i = 0; i < 54; i++) p[i] = i;
  for (let i = 0; i < pairs.length; i += 2) p[F(pairs[i])] = F(pairs[i + 1]);
  return p;
}
const FACELET_PERM = [
  // U (clockwise from above)
  permFromPairs(['U1', 'U7', 'U2', 'U4', 'U3', 'U1', 'U4', 'U8', 'U6', 'U2', 'U7', 'U9', 'U8', 'U6', 'U9', 'U3',
    'F1', 'R1', 'F2', 'R2', 'F3', 'R3', 'R1', 'B1', 'R2', 'B2', 'R3', 'B3',
    'B1', 'L1', 'B2', 'L2', 'B3', 'L3', 'L1', 'F1', 'L2', 'F2', 'L3', 'F3']),
  // R (clockwise from the right)
  permFromPairs(['R1', 'R7', 'R2', 'R4', 'R3', 'R1', 'R4', 'R8', 'R6', 'R2', 'R7', 'R9', 'R8', 'R6', 'R9', 'R3',
    'B1', 'U9', 'B4', 'U6', 'B7', 'U3', 'D3', 'B7', 'D6', 'B4', 'D9', 'B1',
    'F3', 'D3', 'F6', 'D6', 'F9', 'D9', 'U3', 'F3', 'U6', 'F6', 'U9', 'F9']),
  // F (clockwise from the front)
  permFromPairs(['F1', 'F7', 'F2', 'F4', 'F3', 'F1', 'F4', 'F8', 'F6', 'F2', 'F7', 'F9', 'F8', 'F6', 'F9', 'F3',
    'R1', 'U7', 'R4', 'U8', 'R7', 'U9', 'D1', 'R7', 'D2', 'R4', 'D3', 'R1',
    'L3', 'D1', 'L6', 'D2', 'L9', 'D3', 'U7', 'L9', 'U8', 'L6', 'U9', 'L3']),
  // D (clockwise from below)
  permFromPairs(['D1', 'D7', 'D2', 'D6', 'D3', 'D1', 'D4', 'D2', 'D6', 'D8', 'D7', 'D9', 'D8', 'D4', 'D9', 'D3',
    'R7', 'F7', 'R8', 'F8', 'R9', 'F9', 'B7', 'R7', 'B8', 'R8', 'B9', 'R9',
    'L7', 'B7', 'L8', 'B8', 'L9', 'B9', 'F7', 'L7', 'F8', 'L8', 'F9', 'L9']),
  // L (clockwise from the left)
  permFromPairs(['L1', 'L7', 'L2', 'L4', 'L3', 'L1', 'L4', 'L8', 'L6', 'L2', 'L7', 'L9', 'L8', 'L6', 'L9', 'L3',
    'F1', 'U1', 'F4', 'U4', 'F7', 'U7', 'D1', 'F1', 'D4', 'F4', 'D7', 'F7',
    'B3', 'D7', 'B6', 'D4', 'B9', 'D1', 'U1', 'B9', 'U4', 'B6', 'U7', 'B3']),
  // B (clockwise from behind)
  permFromPairs(['B1', 'B7', 'B2', 'B4', 'B3', 'B1', 'B4', 'B8', 'B6', 'B2', 'B7', 'B9', 'B8', 'B6', 'B9', 'B3',
    'L1', 'U3', 'L4', 'U2', 'L7', 'U1', 'D7', 'L1', 'D8', 'L4', 'D9', 'L7',
    'R3', 'D9', 'R6', 'D8', 'R9', 'D7', 'U1', 'R3', 'U2', 'R6', 'U3', 'R9']),
];

// ---------- cubie model ----------
// A cube is { cp, co, ep, eo }: corner/edge permutation and orientation.
// cp[i] = the cubie at corner position i; co[i] its twist (0 = U/D colour on U/D).
function solvedCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++)
    out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++)
    out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}
// Apply the facelet permutation of one clockwise quarter turn to a facelet string.
function applyFaceletPerm(s, perm) {
  const out = new Array(54);
  for (let d = 0; d < 54; d++) out[d] = s[perm[d]];
  return out.join('');
}
// Compose two cubie moves: apply a, then b. (newCp[to] = a.cp[b.cp[to]], etc.)
function composeMove(a, b) {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let to = 0; to < 8; to++) { cp[to] = a.cp[b.cp[to]]; co[to] = (a.co[b.cp[to]] + b.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { ep[to] = a.ep[b.ep[to]]; eo[to] = (a.eo[b.ep[to]] + b.eo[to]) % 2; }
  return { cp, co, ep, eo };
}
// The six basic quarter turns, derived from the facelet permutations above: apply a
// turn to the solved cube's facelets and read the cubie state back.
const SOLVED_FACELETS = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const BASIC = FACELET_PERM.map((perm) => {
  const c = fromFacelets(applyFaceletPerm(SOLVED_FACELETS, perm));
  if (c === null) throw new Error('facelet permutation names no cube');
  return c;
});
// All 18 moves: move m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const MOVE = [];
for (let f = 0; f < 6; f++) {
  let cur = BASIC[f];
  MOVE.push(cur);
  cur = composeMove(cur, BASIC[f]);
  MOVE.push(cur);
  cur = composeMove(cur, BASIC[f]);
  MOVE.push(cur);
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// Apply move m to a cube in place (cube times move: newCp[to] = cp[m.cp[to]]).
function applyMove(c, m) {
  const mv = MOVE[m];
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let to = 0; to < 8; to++) { cp[to] = c.cp[mv.cp[to]]; co[to] = (c.co[mv.cp[to]] + mv.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { ep[to] = c.ep[mv.ep[to]]; eo[to] = (c.eo[mv.ep[to]] + mv.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  return c;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---------- coordinates ----------
// twist: corner orientation as a base-3 number over the first 7 corners (0..2186).
// flip: edge orientation as a base-2 number over the first 11 edges (0..2047).
// slice: combination index of the 4 UD-slice edges (FR, FL, BL, BR) among the 12
//   edge positions; 494 - combinadic rank, so the solved arrangement is 0 (0..494).
// cp: corner permutation, Lehmer code (0..40319).
// ep8: permutation of the 8 U/D edges among the U/D positions (0..40319, G1 only).
// ep4: permutation of the 4 slice edges among the slice positions (0..23, G1 only).
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n, k) {
  if (k < 0 || k > n || n < 0) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function coFromTwist(t) {
  const co = new Array(8); let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
function flipOf(eo) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + eo[i]; return f; }
function eoFromFlip(f) {
  const eo = new Array(12); let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; s += eo[i]; f >>= 1; }
  eo[11] = s % 2;
  return eo;
}
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  let s = 0;
  for (let k = 0; k < 4; k++) s += binom(pos[k], k + 1);
  return 494 - s;
}
function slicePositions(idx) {
  let rem = 494 - idx;
  const pos = [0, 0, 0, 0];
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (binom(p + 1, k + 1) <= rem) p++;
    pos[k] = p;
    rem -= binom(p, k + 1);
  }
  return pos;
}
function permIndexOf(arr) {
  let idx = 0;
  const n = arr.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function permFromIndex(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const arr = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const c = (idx / f) | 0;
    idx %= f;
    arr[i] = avail.splice(c, 1)[0];
  }
  return arr;
}
function cpOf(cp) { return permIndexOf(cp); }
function ep8Of(ep) { return permIndexOf(ep.slice(0, 8)); }
function ep4Of(ep) { return permIndexOf(ep.slice(8, 12).map((e) => e - 8)); }

// ---------- move tables (built once at startup) ----------
// Phase-1 moves: all 18. Phase-2 moves (inside G1): U, U2, U', D, D2, D', R2, L2, F2, B2.
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B
let twistMv, flipMv, sliceMv, cpMv, ep8Mv, ep4Mv;
let dTwist, dFlip, dSlice, dSliceFlip, dSliceTwist, dTwistFlip, dCPEP4, dEP8EP4;
function buildMoveTables() {
  twistMv = new Uint16Array(2187 * 18);
  flipMv = new Uint16Array(2048 * 18);
  sliceMv = new Uint16Array(495 * 18);
  cpMv = new Uint16Array(40320 * 18);
  ep8Mv = new Uint16Array(40320 * 10);
  ep4Mv = new Uint8Array(24 * 10);
  for (let t = 0; t < 2187; t++) {
    const co = coFromTwist(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const nc = new Array(8);
      for (let to = 0; to < 8; to++) nc[to] = (co[mv.cp[to]] + mv.co[to]) % 3;
      twistMv[t * 18 + m] = twistOf(nc);
    }
  }
  for (let f = 0; f < 2048; f++) {
    const eo = eoFromFlip(f);
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const ne = new Array(12);
      for (let to = 0; to < 12; to++) ne[to] = (eo[mv.ep[to]] + mv.eo[to]) % 2;
      flipMv[f * 18 + m] = flipOf(ne);
    }
  }
  for (let s = 0; s < 495; s++) {
    const pos = slicePositions(s);
    const inSlice = new Uint8Array(12);
    for (const p of pos) inSlice[p] = 1;
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const npos = [];
      for (let to = 0; to < 12; to++) if (inSlice[mv.ep[to]]) npos.push(to);
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += binom(npos[k], k + 1);
      sliceMv[s * 18 + m] = 494 - sum;
    }
  }
  for (let c = 0; c < 40320; c++) {
    const cp = permFromIndex(c, 8);
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const nc = new Array(8);
      for (let to = 0; to < 8; to++) nc[to] = cp[mv.cp[to]];
      cpMv[c * 18 + m] = permIndexOf(nc);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const e8 = permFromIndex(e, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVE[P2MOVES[k]];
      const ne = new Array(8);
      for (let to = 0; to < 8; to++) ne[to] = e8[mv.ep[to]];
      ep8Mv[e * 10 + k] = permIndexOf(ne);
    }
  }
  for (let e = 0; e < 24; e++) {
    const e4 = permFromIndex(e, 4);
    for (let k = 0; k < 10; k++) {
      const mv = MOVE[P2MOVES[k]];
      const ne = new Array(4);
      for (let to = 0; to < 4; to++) ne[to] = e4[mv.ep[8 + to] - 8];
      ep4Mv[e * 10 + k] = permIndexOf(ne);
    }
  }
}
// Breadth-first depth table over one coordinate (flat move table).
function bfsFlat(size, table, numMoves) {
  const depth = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  depth[0] = 0;
  q[0] = 0;
  let head = 0; let tail = 1;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    const base = s * numMoves;
    for (let k = 0; k < numMoves; k++) {
      const ns = table[base + k];
      if (depth[ns] < 0) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}
// Breadth-first depth table over a pair of coordinates. State = a * nB + b.
// listA[k] / listB[k] are the move-table strides for the k-th move of each table.
function bfsPair(nA, nB, tabA, strideA, tabB, strideB, listA, listB) {
  const size = nA * nB;
  const depth = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  depth[0] = 0;
  q[0] = 0;
  let head = 0; let tail = 1;
  const nm = listA.length;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    const a = (s / nB) | 0;
    const b = s % nB;
    const baseA = a * strideA;
    const baseB = b * strideB;
    for (let k = 0; k < nm; k++) {
      const ns = tabA[baseA + listA[k]] * nB + tabB[baseB + listB[k]];
      if (depth[ns] < 0) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}
function buildPruningTables() {
  dTwist = bfsFlat(2187, twistMv, 18);
  dFlip = bfsFlat(2048, flipMv, 18);
  dSlice = bfsFlat(495, sliceMv, 18);
  const all18 = [];
  for (let m = 0; m < 18; m++) all18.push(m);
  dSliceFlip = bfsPair(495, 2048, sliceMv, 18, flipMv, 18, all18, all18);
  dSliceTwist = bfsPair(495, 2187, sliceMv, 18, twistMv, 18, all18, all18);
  dTwistFlip = bfsPair(2187, 2048, twistMv, 18, flipMv, 18, all18, all18);
  const p2idx = [];
  for (let k = 0; k < 10; k++) p2idx.push(k);
  dCPEP4 = bfsPair(40320, 24, cpMv, 18, ep4Mv, 10, P2MOVES, p2idx);
  dEP8EP4 = bfsPair(40320, 24, ep8Mv, 10, ep4Mv, 10, p2idx, p2idx);
}

// ---------- axis change (v4) ----------
// ROT_FB: facelet permutation of the 180-degree whole-cube rotation about the
// (0,1,1) axis — it swaps the U/D axis for the F/B axis. p[d] = the position whose
// sticker ends up at d. FACE_FB: the face map of the same rotation (U->F, R->L,
// F->U, D->B, L->R, B->D). T(s)[d] = FACE_FB[ colour of s[p[d]] ]: rotate the
// positions, then relabel the colours so the centres come back in place. Verified
// in verify-rot3.mjs (fixes solved, involution, valid cubes, conjugates all 18
// moves, end-to-end mapped solution). A solution of T(C) maps back to a solution
// of C by sending each move's face through FACE_FB (power unchanged).
const ROT_FB = [26, 25, 24, 23, 22, 21, 20, 19, 18, 38, 41, 44, 37, 40, 43, 36, 39, 42, 8, 7, 6, 5, 4, 3, 2, 1, 0, 45, 46, 47, 48, 49, 50, 51, 52, 53, 15, 12, 9, 16, 13, 10, 17, 14, 11, 27, 28, 29, 30, 31, 32, 33, 34, 35];
const FACE_FB = [2, 4, 0, 5, 1, 3];
// ROT_RL / FACE_RL: the second extra axis (R/L as the new U/D), 180 deg about the
// (1,1,0) axis. Same verification as ROT_FB (verify-rot3.mjs: RL passes all checks).
const ROT_RL = [15, 12, 9, 16, 13, 10, 17, 14, 11, 2, 5, 8, 1, 4, 7, 0, 3, 6, 51, 48, 45, 52, 49, 46, 53, 50, 47, 42, 39, 36, 43, 40, 37, 44, 41, 38, 29, 32, 35, 28, 31, 34, 27, 30, 33, 20, 23, 26, 19, 22, 25, 18, 21, 24];
const FACE_RL = [1, 0, 5, 4, 3, 2];
function axisChange(s, p, fm) {
  const out = new Array(54);
  for (let d = 0; d < 54; d++) out[d] = FACES[fm[FACES.indexOf(s[p[d]])]];
  return out.join('');
}
function mapMovesBack(moves, fm) {
  return moves.map((m) => fm[(m / 3) | 0] * 3 + (m % 3));
}

// ---------- two-phase search ----------
// Fixed node budget per cube (never the wall clock) so two runs are byte-identical.
const NODE_BUDGET = 10000000; // nodes per solveCube call in v4 (was 20M in v3; the
                        // budget is split across the four searches so the total per
                        // cube stays at v3's 40M cap)
const MAX_D1 = 13;      // deepest phase 1 ever searched (v3: 12 -> 13; v2's notes
                        // show MAX_D1, not the node budget, was the binding constraint)
const STOP_FLOOR = 16;  // stop improving a cube once a solution this short is found
const MAX_TOTAL = 22;   // first solution is accepted up to this length

function solveCube(c0, bestInit) {
  const twist0 = twistOf(c0.co);
  const flip0 = flipOf(c0.eo);
  const slice0 = sliceOf(c0.ep);
  const cp0 = cpOf(c0.cp);
  const epInit = c0.ep.slice();
  let nodes = 0;
  let best = null;
  let bestLen = bestInit;
  const p1 = new Int8Array(MAX_D1 + 1);
  const p2 = new Int8Array(MAX_TOTAL + 1);
  let d1cur = 0;

  function h1(twist, flip, slice) {
    let h = dTwistFlip[twist * 2048 + flip];
    const hs = dSliceFlip[slice * 2048 + flip];
    if (hs > h) h = hs;
    const ht = dSliceTwist[slice * 2187 + twist];
    if (ht > h) h = ht;
    return h < 0 ? 0 : h;
  }
  function h2(cp, ep8, ep4) {
    let h = dCPEP4[cp * 24 + ep4];
    const he = dEP8EP4[ep8 * 24 + ep4];
    if (he > h) h = he;
    return h < 0 ? 0 : h;
  }

  // Phase 2: IDA* inside G1. Returns true when a solution was recorded.
  function dfs2(cp, ep8, ep4, depth, limit, prevFace) {
    if (++nodes > NODE_BUDGET) return false;
    if (depth === limit) {
      if (cp === 0 && ep8 === 0 && ep4 === 0) {
        const total = d1cur + limit;
        if (total < bestLen) {
          bestLen = total;
          best = Array.from(p1.slice(0, d1cur)).concat(Array.from(p2.slice(0, limit)));
        }
        return true;
      }
      return false;
    }
    if (depth + h2(cp, ep8, ep4) > limit) return false;
    for (let k = 0; k < 10; k++) {
      const m = P2MOVES[k];
      const f = (m / 3) | 0;
      if (f === prevFace) continue;
      // Canonical order on each axis: after D never U, after L never R, after B never F
      // (opposite-face moves commute, so one direction suffices and kills duplicates).
      if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
      p2[depth] = m;
      if (dfs2(cpMv[cp * 18 + m], ep8Mv[ep8 * 10 + k], ep4Mv[ep4 * 10 + k], depth + 1, limit, f)) return true;
      if (nodes > NODE_BUDGET) return false;
    }
    return false;
  }
  function tryPhase2(d1, cp, ep) {
    const ep8 = ep8Of(ep);
    const ep4 = ep4Of(ep);
    const limit = bestLen - 1 - d1;
    if (limit < 0) return;
    const h = h2(cp, ep8, ep4);
    if (h > limit) return;
    for (let d2 = h; d2 <= limit; d2++) {
      if (dfs2(cp, ep8, ep4, 0, d2, -1)) return;
      if (nodes > NODE_BUDGET) return;
    }
  }

  // Phase 1: IDA* to exactly d1Limit; at the target depth, G1 states get a phase-2 try.
  function dfs1(twist, flip, slice, cp, depth, d1Limit, prevFace) {
    if (nodes > NODE_BUDGET || bestLen <= STOP_FLOOR) return;
    if (depth === d1Limit) {
      if (twist === 0 && flip === 0 && slice === 0) {
        d1cur = depth;
        const ep = epInit.slice();
        for (let i = 0; i < depth; i++) {
          const mv = MOVE[p1[i]];
          const ne = new Array(12);
          for (let to = 0; to < 12; to++) ne[to] = ep[mv.ep[to]];
          for (let to = 0; to < 12; to++) ep[to] = ne[to];
        }
        tryPhase2(depth, cp, ep);
      }
      return;
    }
    nodes++;
    if (depth + h1(twist, flip, slice) > d1Limit) return;
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      if (f === prevFace) continue;
      if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
      p1[depth] = m;
      dfs1(twistMv[twist * 18 + m], flipMv[flip * 18 + m], sliceMv[slice * 18 + m],
        cpMv[cp * 18 + m], depth + 1, d1Limit, f);
      if (nodes > NODE_BUDGET || bestLen <= STOP_FLOOR) return;
    }
  }

  const h1c = h1(twist0, flip0, slice0);
  for (let d1 = h1c; d1 <= MAX_D1 && d1 < bestLen; d1++) {
    dfs1(twist0, flip0, slice0, cp0, 0, d1, -1);
    if (nodes > NODE_BUDGET || bestLen <= STOP_FLOOR) break;
  }
  return best;
}

// ---------- inverse cube ----------
// The inverse of a cubie state: corner cubie j at position i with twist t becomes
// cubie i at position j with twist (-t) mod 3; edge flips are their own inverse.
// If S solves the inverse cube, the reverse of S with each move inverted solves
// the original cube.
function inverseCube(c) {
  const inv = solvedCube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => {
    const f = (m / 3) | 0;
    const pw = m % 3;
    return f * 3 + (pw === 1 ? 1 : 2 - pw);
  });
}

// ---------- driver ----------
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildPruningTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  // A broken instance must never kill the whole run: answer it empty (valid
  // format, 0 points) and keep solving the rest of the set.
  let moves = [];
  try {
    const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    if (cube !== null) {
      const bestLenOf = (f) => (f === null ? MAX_TOTAL + 1 : f.length);
      let found = null;
      // Axis 0 (UD), forwards + inverse, exactly as v3 (but at the split budget).
      const foundFwd = solveCube(cube, MAX_TOTAL + 1);
      found = foundFwd;
      if (foundFwd !== null && foundFwd.length > STOP_FLOOR) {
        const foundInv = solveCube(inverseCube(cube), foundFwd.length);
        if (foundInv !== null && foundInv.length < foundFwd.length) found = invertMoves(foundInv);
      } else if (foundFwd === null) {
        const foundInv = solveCube(inverseCube(cube), MAX_TOTAL + 1);
        if (foundInv !== null) found = invertMoves(foundInv);
      }
      // Axis 1 (F/B as the new U/D): only when the current best can still improve,
      // and only looking for a strictly shorter solution than the current best.
      if (bestLenOf(found) > STOP_FLOOR) {
        const cube1 = fromFacelets(axisChange(text, ROT_FB, FACE_FB));
        if (cube1 !== null) {
          const fwd1 = solveCube(cube1, bestLenOf(found));
          if (fwd1 !== null && fwd1.length < bestLenOf(found)) found = mapMovesBack(fwd1, FACE_FB);
          if (fwd1 !== null && fwd1.length > STOP_FLOOR) {
            const inv1 = solveCube(inverseCube(cube1), fwd1.length);
            if (inv1 !== null && inv1.length < fwd1.length) {
              const cand = mapMovesBack(invertMoves(inv1), FACE_FB);
              if (cand.length < bestLenOf(found)) found = cand;
            }
          } else if (fwd1 === null && found === null) {
            const inv1 = solveCube(inverseCube(cube1), MAX_TOTAL + 1);
            if (inv1 !== null) found = mapMovesBack(invertMoves(inv1), FACE_FB);
          }
        }
      }
      // NOTE: a third axis (R/L as the new U/D, varMulti3-main.ts) was tried and
      // REJECTED: it gained score on every set but pushed runtime to 61.2s on
      // tune-D and 59.8s on verify-E — at/over the 60s grader wall. The two-axis
      // version below is the safe v4.
      if (found !== null) {
        // Verify the solution really solves this cube before writing it out.
        const check = cloneCube(cube);
        for (const m of found) applyMove(check, m);
        if (isSolved(check)) moves = found;
      }
    }
  } catch {
    moves = [];
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
