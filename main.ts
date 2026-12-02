// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129 (v2).
// One program answers all 10 instances of a set in a single run (Node 22,
// no network, deterministic: every search is node-budgeted, never clocked).
//
// Method (Kociemba two-phase, 3 axes x normal/inverse, exact phase 2):
//  1. Build the classic coordinate tables once (corner/edge orientation,
//     slice edges, corner/edge permutation, parity) with BFS pruning tables.
//  2. Build a "tail map": every G1 state within 7 phase-2 moves of solved,
//     with the move that steps toward solved (BFS, so distances are exact).
//  3. For every cube, in 3 whole-cube axes and in both the normal and the
//     inverse (NISS) direction, enumerate phase-1 prefixes to depth 12 and
//     solve phase 2 exactly for each G1 prefix: a short forward enumeration
//     (at most 5 moves) meeting the tail map.  Depth-12 leaves one or two
//     moves from G1 are extended for free to depth 13 and 14 prefixes.
//  4. Keep the shortest verified solution.  Every candidate is replayed on
//     the original cube before it is accepted.
//
// The cubie model and the six face-turn permutations follow the kit's
// cube.mjs (Kociemba order U,R,F,D,L,B); the coordinates, tables and
// searches are original work written for this entry.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// Corner slots: URF UFL ULB UBR DFR DLF DBL DRB.  Edge slots: UR UF UL UB
// DR DF DL DB FR FL BL BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7,
  FR = 8, FL = 9, BL = 10, BR = 11;
// The six quarter turns, as cubie permutations with orientation deltas.
const QT = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invMove = (m) => { const f = (m / 3) | 0, p = m % 3; return f * 3 + (p === 1 ? 1 : 2 - p); };

class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7]; this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  turn(m) {
    const q = QT[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) {
      const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
      for (let t = 0; t < 8; t++) { const f = q.cp[t]; cp[t] = this.cp[f]; co[t] = (this.co[f] + q.co[t]) % 3; }
      for (let t = 0; t < 12; t++) { const f = q.ep[t]; ep[t] = this.ep[f]; eo[t] = (this.eo[f] + q.eo[t]) % 2; }
      this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    }
    return this;
  }
  apply(moves) { for (const m of moves) this.turn(m); return this; }
  solved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  invert() {
    const r = new Cube();
    for (let i = 0; i < 8; i++) { const j = this.cp[i]; r.cp[j] = i; r.co[j] = (3 - this.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { const j = this.ep[i]; r.ep[j] = i; r.eo[j] = this.eo[i]; }
    return r;
  }
}

const fi = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [[fi('U', 9), fi('R', 1), fi('F', 3)], [fi('U', 7), fi('F', 1), fi('L', 3)],
  [fi('U', 1), fi('L', 1), fi('B', 3)], [fi('U', 3), fi('B', 1), fi('R', 3)],
  [fi('D', 3), fi('F', 9), fi('R', 7)], [fi('D', 1), fi('L', 9), fi('F', 7)],
  [fi('D', 7), fi('B', 9), fi('L', 7)], [fi('D', 9), fi('R', 9), fi('B', 7)]];
const EDGE_FACELET = [[fi('U', 6), fi('R', 2)], [fi('U', 8), fi('F', 2)], [fi('U', 4), fi('L', 2)],
  [fi('U', 2), fi('B', 2)], [fi('D', 6), fi('R', 8)], [fi('D', 2), fi('F', 8)],
  [fi('D', 4), fi('L', 8)], [fi('D', 8), fi('B', 8)], [fi('F', 6), fi('R', 4)],
  [fi('F', 4), fi('L', 6)], [fi('B', 6), fi('L', 4)], [fi('B', 4), fi('R', 6)]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = new Cube(); const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]], col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(cc => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex(ec => ec[0] === a && ec[1] === b); let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex(ec => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    const cc = CORNER_COLOR[c.cp[i]];
    for (let k = 0; k < 3; k++) out[CORNER_FACELET[i][(c.co[i] + k) % 3]] = cc[k];
  }
  for (let i = 0; i < 12; i++) {
    const ec = EDGE_COLOR[c.ep[i]];
    out[EDGE_FACELET[i][0]] = c.eo[i] ? ec[1] : ec[0];
    out[EDGE_FACELET[i][1]] = c.eo[i] ? ec[0] : ec[1];
  }
  return out.join('');
}

// ---------------------------------------------------------------- coordinates
// A partial-permutation coordinate: the positions and order of the cubies
// start..end among all corners (8) or edges (12).  Index = combination
// rank * (k+1)! + permutation rank, where k = end-start.  fromEnd ranks
// the combination from the far end of the position list.
const cnk = (n, k) => {
  if (n < k || k < 0) return 0; if (k > n / 2) k = n - k;
  let s = 1; for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; } return s;
};
const fact = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };

function permCoord(corners, start, end, fromEnd) {
  const k = end - start, nFac = fact(k + 1), nPos = corners ? 8 : 12, key = corners ? 'cp' : 'ep';
  const size = cnk(nPos, k + 1) * nFac;
  return {
    size,
    set(cube, idx) {
      const perm = cube[key];
      for (let i = 0; i < nPos; i++) perm[i] = -1;
      let b = idx % nFac, a = (idx / nFac) | 0;
      // Unrank the permutation part (factorial number system).
      const vals = [];
      for (let i = 0; i <= k; i++) vals.push(start + i);
      const order = [];
      for (let i = 0; i <= k; i++) {
        const f = fact(k - i);
        const pick = (b / f) | 0; b %= f;
        order.push(vals.splice(pick, 1)[0]);
      }
      // Unrank the combination part: positions of the distinguished cubies.
      const slots = [];
      let x = k;
      if (fromEnd) {
        for (let j = 0; j < nPos && x >= 0; j++) {
          const c = cnk(nPos - 1 - j, x + 1);
          if (a - c >= 0) { slots.push(j); a -= c; x--; }
        }
        for (let i = 0; i < slots.length; i++) perm[slots[i]] = order[i];
      } else {
        for (let j = nPos - 1; j >= 0 && x >= 0; j--) {
          const c = cnk(j, x + 1);
          if (a - c >= 0) { slots.push(j); a -= c; x--; }
        }
        for (let i = 0; i < slots.length; i++) perm[slots[i]] = order[k - i];
      }
      return cube;
    },
    get(cube) {
      const perm = cube[key];
      let a = 0, x = 0; const our = [];
      if (fromEnd) {
        for (let j = nPos - 1; j >= 0; j--) if (perm[j] >= start && perm[j] <= end) {
          a += cnk(nPos - 1 - j, x + 1); our.unshift(perm[j]); x++;
        }
      } else {
        for (let j = 0; j < nPos; j++) if (perm[j] >= start && perm[j] <= end) {
          a += cnk(j, x + 1); our.push(perm[j]); x++;
        }
      }
      let b = 0;
      const vals = [];
      for (let i = 0; i <= k; i++) vals.push(start + i);
      for (let i = 0; i <= k; i++) {
        const pos = vals.indexOf(our[i]);
        b = b * (k + 1 - i) + pos;
        vals.splice(pos, 1);
      }
      return a * nFac + b;
    },
  };
}

const COORD = {
  twist: {
    size: 2187,
    set(cube, v) { let p = 0; for (let i = 6; i >= 0; i--) { const o = v % 3; v = (v / 3) | 0; cube.co[i] = o; p += o; } cube.co[7] = (3 - (p % 3)) % 3; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    size: 2048,
    set(cube, v) { let p = 0; for (let i = 10; i >= 0; i--) { const o = v % 2; v = (v / 2) | 0; cube.eo[i] = o; p += o; } cube.eo[11] = (2 - (p % 2)) % 2; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  URFtoDLF: permCoord(true, 0, 5),
  URtoUL: permCoord(false, 0, 2),
  UBtoDF: permCoord(false, 3, 5),
  URtoDF: permCoord(false, 0, 5),
  FRtoBR: permCoord(false, 8, 11, true),
};
const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE1 = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160;
const PARITY_MOVE = [[1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]];
// Phase-2 moves only: U U2 U' R2 F2 D D2 D' L2 B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
// Next-move lists: no two turns of the same face in a row, and opposite
// faces only in canonical order (U before D, R before L, F before B),
// which keeps every reachable state while cutting duplicate paths.
function nextList(moves) {
  const out = [];
  for (let last = 0; last <= 6; last++) {
    const arr = [];
    for (const m of moves) {
      const f = (m / 3) | 0;
      if (last === 6 || (f !== last && f !== last - 3)) arr.push(m);
    }
    out.push(Int8Array.from(arr));
  }
  return out;
}
const NEXT1 = nextList([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
const NEXT2 = nextList(MOVES2);

// ---------------------------------------------------------------- tables
const T = {};
function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      // One quarter turn at a time: after 1, 2, 3 turns the cube shows the
      // quarter, half and prime turns of this face; a fourth restores it.
      for (let k = 0; k < 3; k++) { cube.turn(j * 3); table[i * 18 + j * 3 + k] = COORD[coord].get(cube); }
      cube.turn(j * 3);
    }
  }
  return table;
}
function initTables() {
  if (T.ready) return T;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', 11880);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', 1320);
  T.UBtoDF = moveTable(false, 'UBtoDF', 1320);
  // Slice-combination transitions (495) and slice-permutation transitions (24)
  // derived once from the FRtoBR move table, so the pruning BFS stays tight.
  T.sliceCombMove = new Int32Array(N_SLICE1 * 18);
  for (let s = 0; s < N_SLICE1; s++) for (let m = 0; m < 18; m++)
    T.sliceCombMove[s * 18 + m] = (T.FRtoBR[s * 24 * 18 + m] / 24) | 0;
  T.slicePermMove = new Int32Array(N_SLICE2 * 18);
  for (let s = 0; s < N_SLICE2; s++) for (let m = 0; m < 18; m++)
    T.slicePermMove[s * 18 + m] = T.FRtoBR[s * 18 + m];
  // Merge (URtoUL, UBtoDF) -> URtoDF for states inside G1 (both < 336 there).
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) for (let y = 0; y < 336; y++) {
    COORD.URtoUL.set(a, x); COORD.UBtoDF.set(b, y);
    let bad = false;
    for (let i = 0; i < 8; i++) {
      if (a.ep[i] !== -1) { if (b.ep[i] !== -1) { bad = true; break; } b.ep[i] = a.ep[i]; }
    }
    T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b);
  }
  // Pruning tables by BFS.  Layouts: sliceFlip/sliceTwist indexed
  // [flip|twist * 495 + sliceComb]; the parity tables indexed
  // [((coord * 24 + slicePerm) * 2 + parity)].
  const bfs = (size, moves, stepFn) => {
    const tab = new Int8Array(size).fill(-1); tab[0] = 0;
    const q = new Int32Array(size); let qh = 0, qt = 0; q[qt++] = 0;
    while (qh < qt) {
      const i = q[qh++], d = tab[i] + 1;
      for (let k = 0; k < moves.length; k++) {
        const j = stepFn(i, moves[k]);
        if (tab[j] === -1) { tab[j] = d; q[qt++] = j; }
      }
    }
    return tab;
  };
  const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  T.sliceFlip = bfs(N_SLICE1 * N_FLIP, ALL18, (i, m) => {
    const slice = i % N_SLICE1, flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + T.sliceCombMove[slice * 18 + m];
  });
  T.sliceTwist = bfs(N_SLICE1 * N_TWIST, ALL18, (i, m) => {
    const slice = i % N_SLICE1, twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + T.sliceCombMove[slice * 18 + m];
  });
  T.sliceURFtoDLFParity = bfs(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.slicePermMove[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = bfs(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.slicePermMove[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true; return T;
}

// Distance to G1 (phase 1) and, inside G1, distance to solved (phase 2).
// Both are maxima of BFS pruning tables, hence admissible lower bounds.
const dist1 = (flip, twist, frtobr) => {
  const slice = (frtobr / 24) | 0;
  const a = T.sliceFlip[N_SLICE1 * flip + slice];
  const b = T.sliceTwist[N_SLICE1 * twist + slice];
  return a > b ? a : b;
};
const dist2 = (s) => {
  const urtodf = T.merge[s.urtoul * 336 + s.ubtodf];
  const a = T.sliceURtoDFParity[(N_SLICE2 * urtodf + s.frtobr) * 2 + s.parity];
  const b = T.sliceURFtoDLFParity[(N_SLICE2 * s.urftodlf + s.frtobr) * 2 + s.parity];
  return a > b ? a : b;
};


// ---------------------------------------------------------------- rotations
// Whole-cube rotations via 3D coordinates of the 54 facelets (x=R+, y=U+,
// z=F+).  Only three are used: the identity (UD axis) and the two rotations
// that aim the UD axis at F and at R, giving the three distinct G1 subgroups.
const facePos = (face, r, c) => {
  switch (face) {
    case 'U': return [c - 1, 1, r - 1];
    case 'D': return [c - 1, -1, 1 - r];
    case 'F': return [c - 1, 1 - r, 1];
    case 'B': return [1 - c, 1 - r, -1];
    case 'R': return [1, 1 - r, 1 - c];
    default: return [-1, 1 - r, c - 1];
  }
};
const faceNormal = (face) => ({ U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] }[face]);
const fidx = (face, r, c) => FACES.indexOf(face) * 9 + r * 3 + c;
function locate(normal, pos) {
  for (const f of FACES) {
    const n = faceNormal(f);
    if (n[0] !== normal[0] || n[1] !== normal[1] || n[2] !== normal[2]) continue;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const p = facePos(f, r, c);
      if (p[0] === pos[0] && p[1] === pos[1] && p[2] === pos[2]) return fidx(f, r, c);
    }
  }
  throw new Error('locate failed');
}
function makeRotation(ax, sg) {
  const rot = (v) => [v[ax[0]] * sg[0], v[ax[1]] * sg[1], v[ax[2]] * sg[2]];
  const perm = new Array(54);
  const faceMap = {};
  const normalToFace = { '1,0,0': 'R', '-1,0,0': 'L', '0,1,0': 'U', '0,-1,0': 'D', '0,0,1': 'F', '0,0,-1': 'B' };
  for (const f of FACES) faceMap[f] = normalToFace[rot(faceNormal(f)).join(',')];
  for (let fi2 = 0; fi2 < 6; fi2++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const f = FACES[fi2];
    perm[locate(rot(faceNormal(f)), rot(facePos(f, r, c)))] = fidx(f, r, c);
  }
  return { perm, faceMap };
}
function threeRotations() {
  const out = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const sgns = [[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]];
  const all = [];
  for (const ax of perms) for (const sg of sgns) {
    const inv = (ax[0] > ax[1] ? 1 : 0) + (ax[0] > ax[2] ? 1 : 0) + (ax[1] > ax[2] ? 1 : 0);
    if (((inv % 2 === 0) ? 1 : -1) * sg[0] * sg[1] * sg[2] === 1) all.push(makeRotation(ax, sg));
  }
  out.push(all[0]);
  out.push(all.find(r => r.faceMap.U === 'F'));
  out.push(all.find(r => r.faceMap.U === 'R'));
  return out;
}
function transformString(s, rot) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = rot.faceMap[s[rot.perm[i]]];
  return out.join('');
}
function untransformMove(m, rot) {
  const face = FACES[(m / 3) | 0];
  const origFace = Object.keys(rot.faceMap).find(k => rot.faceMap[k] === face);
  return FACES.indexOf(origFace) * 3 + (m % 3);
}

// ---------------------------------------------------------------- flat search state
// Seven parallel stacks (one entry per DFS depth) hold the coordinates of
// the current state; stepping writes the next depth without allocating.
const DEPTH_MAX = 40;
const S = {
  flip: new Int32Array(DEPTH_MAX), twist: new Int32Array(DEPTH_MAX),
  fr: new Int32Array(DEPTH_MAX), urf: new Int32Array(DEPTH_MAX),
  utu: new Int32Array(DEPTH_MAX), ubd: new Int32Array(DEPTH_MAX),
  par: new Int32Array(DEPTH_MAX),
};
const PATH = new Int8Array(DEPTH_MAX);
function stateOf(cube) {
  return {
    flip: COORD.flip.get(cube), twist: COORD.twist.get(cube),
    fr: COORD.FRtoBR.get(cube), urf: COORD.URFtoDLF.get(cube),
    utu: COORD.URtoUL.get(cube), ubd: COORD.UBtoDF.get(cube),
    par: cornerParity(cube),
  };
}
function loadState(d, s) {
  S.flip[d] = s.flip; S.twist[d] = s.twist; S.fr[d] = s.fr; S.urf[d] = s.urf;
  S.utu[d] = s.utu; S.ubd[d] = s.ubd; S.par[d] = s.par;
}
// Step the flat state from depth d to d+1 with move m (inlined for speed).
function stepTo(d, m) {
  S.flip[d + 1] = T.flip[S.flip[d] * 18 + m];
  S.twist[d + 1] = T.twist[S.twist[d] * 18 + m];
  S.fr[d + 1] = T.FRtoBR[S.fr[d] * 18 + m];
  S.urf[d + 1] = T.URFtoDLF[S.urf[d] * 18 + m];
  S.utu[d + 1] = T.URtoUL[S.utu[d] * 18 + m];
  S.ubd[d + 1] = T.UBtoDF[S.ubd[d] * 18 + m];
  S.par[d + 1] = PARITY_MOVE[S.par[d]][m];
}
const d1At = (d) => {
  const slice = (S.fr[d] / 24) | 0;
  const a = T.sliceFlip[N_SLICE1 * S.flip[d] + slice];
  const b = T.sliceTwist[N_SLICE1 * S.twist[d] + slice];
  return a > b ? a : b;
};
const d2At = (d) => {
  const urtodf = T.merge[S.utu[d] * 336 + S.ubd[d]];
  const a = T.sliceURtoDFParity[(N_SLICE2 * urtodf + S.fr[d]) * 2 + S.par[d]];
  const b = T.sliceURFtoDLFParity[(N_SLICE2 * S.urf[d] + S.fr[d]) * 2 + S.par[d]];
  return a > b ? a : b;
};
const inG1At = (d) => S.flip[d] === 0 && S.twist[d] === 0 && S.fr[d] < 24;
const solvedAt = (d) => S.flip[d] === 0 && S.twist[d] === 0 && S.fr[d] === 0 && S.urf[d] === 0 &&
  S.par[d] === 0 && T.merge[S.utu[d] * 336 + S.ubd[d]] === 0;

// ---------------------------------------------------------------- tail map
// All G1 states within TAIL_K phase-2 moves of solved, by BFS.  Stored in
// an open-addressing hash table (typed arrays) for fast lookup in the hot
// loops: packed = dist * 32 + (moveTowardSolved + 1).
const TAIL_K = 8;
const tailKey = (u, e, f, pa) => ((u * 20160 + e) * 24 + f) * 2 + pa;
const TAIL_CAP = 1 << 24, TAIL_MASK = TAIL_CAP - 1;
const TAIL_KEYS = new Float64Array(TAIL_CAP);
const TAIL_VALS = new Int32Array(TAIL_CAP).fill(-1);
let TAIL_BUILT = false;
function tailSlot(key) {
  let h = (Math.imul(key, 2654435761) >>> 0) & TAIL_MASK;
  while (TAIL_VALS[h] !== -1 && TAIL_KEYS[h] !== key) h = (h + 1) & TAIL_MASK;
  return h;
}
function buildTail() {
  if (TAIL_BUILT) return;
  TAIL_BUILT = true;
  const t0 = Date.now();
  TAIL_KEYS[tailSlot(0)] = 0; TAIL_VALS[tailSlot(0)] = 0;
  const qU = [0], qE = [0], qF = [0], qP = [0], qL = [6];
  for (let qh = 0; qh < qU.length; qh++) {
    const u = qU[qh], e = qE[qh], f = qF[qh], pa = qP[qh], last = qL[qh];
    const dist = TAIL_VALS[tailSlot(tailKey(u, e, f, pa))] >> 5;
    if (dist >= TAIL_K) continue;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const nu = T.URFtoDLF[u * 18 + m], ne = T.URtoDF[e * 18 + m],
        nf = T.FRtoBR[f * 18 + m], npa = PARITY_MOVE[pa][m];
      const key = tailKey(nu, ne, nf, npa);
      const slot = tailSlot(key);
      if (TAIL_VALS[slot] !== -1) continue;
      TAIL_KEYS[slot] = key;
      TAIL_VALS[slot] = (dist + 1) * 32 + (invMove(m) + 1);
      qU.push(nu); qE.push(ne); qF.push(nf); qP.push(npa); qL.push((m / 3) | 0);
    }
  }
  if (process.env.DEBUG) console.error(`tail states=${qU.length} buildMs=${Date.now() - t0}`);
}
function tailMoves(u, e, f, pa) {
  const out = [];
  let cu = u, ce = e, cf = f, cpa = pa;
  for (;;) {
    const packed = TAIL_VALS[tailSlot(tailKey(cu, ce, cf, cpa))];
    if (packed === -1) return null;
    const dist = packed >> 5, mv = (packed & 31) - 1;
    if (dist === 0) return out;
    out.push(mv);
    cu = T.URFtoDLF[cu * 18 + mv]; ce = T.URtoDF[ce * 18 + mv];
    cf = T.FRtoBR[cf * 18 + mv]; cpa = PARITY_MOVE[cpa][mv];
  }
}
function tailDist(u, e, f, pa) {
  const packed = TAIL_VALS[tailSlot(tailKey(u, e, f, pa))];
  return packed === -1 ? 99 : (packed >> 5);
}

// ---------------------------------------------------------------- node budget
// Deterministic: every search counts nodes, never the clock.  Two runs with
// the same inputs write the same bytes.
const BUDGET = { spent: 0, limit: 120000000, stop: false };
let GLOBAL_NODES = 0;
const STATS = { fwd: 0, cands: 0 };
// Deepest phase-1 level enumerated.  11 is ~15x cheaper per axis than 12
// and still reaches most tail hits; 12 does not finish inside the budget.
let D1_MAX = 11;
let MAX_CANDS = 80;
let FWD_CAP = 20000;
const NODES_PER_CUBE = 60000000;

// ---------------------------------------------------------------- phase 2
const d2From = (u, e, f, pa) => {
  const a = T.sliceURtoDFParity[(N_SLICE2 * e + f) * 2 + pa];
  const b = T.sliceURFtoDLFParity[(N_SLICE2 * u + f) * 2 + pa];
  return a > b ? a : b;
};
// Exact shortest phase-2 solution for a G1 state (u, e, f, pa), at most
// maxLen moves: tail-map lookup, else a forward enumeration (<=5 moves)
// meeting the tail map, pruned by the phase-2 lower bound.  Returns the
// move list, or null when nothing within maxLen exists (or budget ends).
function solvePhase2(u0, e0, f0, pa0, lastFace, maxLen) {
  let bestD = 99, bestMoves = null;
  const td0 = tailDist(u0, e0, f0, pa0);
  if (td0 <= maxLen) { bestD = td0; bestMoves = tailMoves(u0, e0, f0, pa0); }
  if (bestD === 0) return [];
  if (maxLen <= 0) return null;
  const fU = new Int32Array(6), fE = new Int32Array(6), fF = new Int32Array(6), fP = new Int32Array(6);
  const fPath = new Int8Array(6);
  fU[0] = u0; fE[0] = e0; fF[0] = f0; fP[0] = pa0;
  let stop = false;
  // Cap the forward search per candidate: a single candidate must never
  // eat the budget that the remaining enumeration and candidates need.
  let fwdHere = 0;
  const rec = (depth) => {
    if (stop || depth >= 5 || depth + 1 >= bestD) return;
    if (depth + d2From(fU[depth], fE[depth], fF[depth], fP[depth]) >= bestD) return;
    const next = NEXT2[depth === 0 ? lastFace : (fPath[depth - 1] / 3) | 0];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      BUDGET.spent++; STATS.fwd++; fwdHere++;
      if (BUDGET.spent > BUDGET.limit) { BUDGET.stop = true; stop = true; return; }
      if (fwdHere > FWD_CAP) { stop = true; return; }
      const nu = T.URFtoDLF[fU[depth] * 18 + m], ne = T.URtoDF[fE[depth] * 18 + m],
        nf = T.FRtoBR[fF[depth] * 18 + m], npa = PARITY_MOVE[fP[depth]][m];
      fPath[depth] = m;
      fU[depth + 1] = nu; fE[depth + 1] = ne; fF[depth + 1] = nf; fP[depth + 1] = npa;
      const td = tailDist(nu, ne, nf, npa);
      if (td !== 99 && depth + 1 + td < bestD) {
        const tm = tailMoves(nu, ne, nf, npa);
        if (tm) { bestD = depth + 1 + td; bestMoves = Array.from(fPath.subarray(0, depth + 1)).concat(tm); }
      }
      rec(depth + 1);
      if (stop) return;
    }
  };
  rec(0);
  return bestD <= maxLen ? bestMoves : null;
}

// ---------------------------------------------------------------- candidates
function newCandList() {
  const cap = 65536;
  return { n: 0, cap, d1: new Uint8Array(cap), d2: new Uint8Array(cap),
    u: new Int32Array(cap), e: new Int32Array(cap), f: new Int32Array(cap),
    pa: new Int32Array(cap), pref: new Uint8Array(cap * 14) };
}
function candGrow(c) {
  const nc = c.cap * 2;
  const nd1 = new Uint8Array(nc), nd2 = new Uint8Array(nc),
    nu = new Int32Array(nc), ne = new Int32Array(nc),
    nf = new Int32Array(nc), npa = new Int32Array(nc),
    npref = new Uint8Array(nc * 14);
  nd1.set(c.d1); nd2.set(c.d2); nu.set(c.u); ne.set(c.e); nf.set(c.f); npa.set(c.pa); npref.set(c.pref);
  c.cap = nc; c.d1 = nd1; c.d2 = nd2; c.u = nu; c.e = ne; c.f = nf; c.pa = npa; c.pref = npref;
}
function pushCand(c, d1, d2, u, e, f, pa, len) {
  if (c.n >= c.cap) candGrow(c);
  const i = c.n++;
  c.d1[i] = d1; c.d2[i] = d2; c.u[i] = u; c.e[i] = e; c.f[i] = f; c.pa[i] = pa;
  for (let k = 0; k < len; k++) c.pref[i * 14 + k] = PATH[k];
}
function prefOf(c, i) {
  const out = [];
  for (let k = 0; k < c.d1[i]; k++) out.push(c.pref[i * 14 + k]);
  return out;
}

// Record the current best solution (in the search frame) when it improves.
function considerMove(bestBox, rot, dir, totalLen, moves) {
  if (totalLen < bestBox.len) {
    bestBox.len = totalLen; bestBox.moves = moves.slice(); bestBox.rot = rot; bestBox.dir = dir;
  }
}
// Handle a G1 state reached at depth d (a phase-1 prefix of length d):
// tail lookup first, else store it for the exact forward phase-2 pass.
function handleG1(d, ctx) {
  const d2m = d2At(d);
  if (d + d2m >= ctx.bestBox.len) return;
  const u = S.urf[d], e = T.merge[S.utu[d] * 336 + S.ubd[d]], f = S.fr[d], pa = S.par[d];
  const td = tailDist(u, e, f, pa);
  if (d + td < ctx.bestBox.len) {
    const tm = tailMoves(u, e, f, pa);
    if (tm) considerMove(ctx.bestBox, ctx.rot, ctx.dir, d + tm.length, Array.from(PATH.subarray(0, d)).concat(tm));
  } else {
    pushCand(ctx.cands, d, d2m, u, e, f, pa, d);
  }
}
// Depth-12 leaves one or two moves from G1 extend to depth-13/14 prefixes.
function extendLeaf(depth, dv, last, ctx) {
  const tryDepth = (d) => {
    if (d1At(d) !== 0) return;
    handleG1(d, ctx);
  };
  if (dv === 1) {
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      BUDGET.spent++;
      if (BUDGET.spent > BUDGET.limit) { BUDGET.stop = true; return; }
      PATH[depth] = m; stepTo(depth, m);
      tryDepth(depth + 1);
      if (BUDGET.stop) return;
    }
  } else if (dv === 2 && ctx.bestBox.len > 16) {
    const next1 = NEXT1[last];
    for (let a = 0; a < next1.length; a++) {
      const m1 = next1[a];
      PATH[depth] = m1; stepTo(depth, m1);
      if (d1At(depth + 1) > 1) continue;
      const next2 = NEXT1[(m1 / 3) | 0];
      for (let b = 0; b < next2.length; b++) {
        const m2 = next2[b];
        BUDGET.spent++;
        if (BUDGET.spent > BUDGET.limit) { BUDGET.stop = true; return; }
        PATH[depth + 1] = m2; stepTo(depth + 1, m2);
        tryDepth(depth + 2);
        if (BUDGET.stop) return;
      }
      if (BUDGET.stop) return;
    }
  }
}
function enumPhase1(depth, togo, last, ctx) {
  BUDGET.spent++;
  if (BUDGET.spent > BUDGET.limit) { BUDGET.stop = true; return; }
  const dv = d1At(depth);
  if (togo === 0) {
    if (dv === 0) handleG1(depth, ctx);
    else if (ctx.d1Target === D1_MAX && (dv === 1 || dv === 2)) extendLeaf(depth, dv, last, ctx);
    return;
  }
  if (dv > togo) return;
  if (depth + dv >= ctx.bestBox.len) return;
  const next = NEXT1[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k]; PATH[depth] = m; stepTo(depth, m);
    enumPhase1(depth + 1, togo - 1, (m / 3) | 0, ctx);
    if (BUDGET.stop) return;
  }
}
function processCandidates(cands, bestBox, rot, dir) {
  const seen = new Map();
  for (let i = 0; i < cands.n; i++) {
    const key = tailKey(cands.u[i], cands.e[i], cands.f[i], cands.pa[i]);
    const prev = seen.get(key);
    if (prev === undefined || cands.d1[i] < cands.d1[prev]) seen.set(key, i);
  }
  const idxs = [];
  for (const i of seen.values()) if (cands.d1[i] + cands.d2[i] < bestBox.len) idxs.push(i);
  idxs.sort((a, b) => (cands.d1[a] + cands.d2[a]) - (cands.d1[b] + cands.d2[b]));
  // Only the best few by lower bound are worth an exact forward phase-2;
  // the rest almost never improve the incumbent and cost the most nodes.
  for (let ii = 0; ii < idxs.length && ii < MAX_CANDS; ii++) {
    const i = idxs[ii];
    if (BUDGET.stop || bestBox.len <= 15) break;
    if (cands.d1[i] + cands.d2[i] >= bestBox.len) break;
    const lastFace = cands.d1[i] === 0 ? 6 : (cands.pref[i * 14 + cands.d1[i] - 1] / 3) | 0;
    STATS.cands++;
    const moves = solvePhase2(cands.u[i], cands.e[i], cands.f[i], cands.pa[i], lastFace, bestBox.len - cands.d1[i] - 1);
    if (moves && cands.d1[i] + moves.length < bestBox.len) {
      considerMove(bestBox, rot, dir, cands.d1[i] + moves.length, prefOf(cands, i).concat(moves));
    }
  }
  cands.n = 0; // consumed: bestBox.len only ever decreases, so a candidate
  // that cannot improve now can never improve later.
}
function searchAxis(cube, rot, dir, bestBox) {
  loadState(0, stateOf(cube));
  const cands = newCandList();
  // Ascending d1: the cheap low levels establish a good bestLen first, and
  // that prunes the expensive d1=12 level hard.  Processing candidates
  // after each level feeds forward phase-2 finds back into the prune.
  for (let d1 = 0; d1 <= D1_MAX; d1++) {
    if (BUDGET.stop || bestBox.len <= 15) break;
    if (d1 >= bestBox.len) continue; // total >= d1 already, cannot improve
    enumPhase1(0, d1, 6, { bestBox, cands, rot, dir, d1Target: d1 });
    processCandidates(cands, bestBox, rot, dir);
  }
}

// ---------------------------------------------------------------- per-cube solver
function runSearches(orig, bestBox, perSearch) {
  let nodes = 0;
  const rots = threeRotations();
  for (let dir = 0; dir < 2; dir++) {
    const target = dir === 0 ? orig : orig.invert();
    const targetFl = toFacelets(target);
    for (const rot of rots) {
      if (bestBox.len <= 15) break;
      BUDGET.spent = 0; BUDGET.stop = false; BUDGET.limit = perSearch;
      const cube = fromFacelets(transformString(targetFl, rot));
      searchAxis(cube, rot, dir, bestBox);
      nodes += BUDGET.spent;
    }
    if (dir === 0 && bestBox.len <= 16) break; // normal already excellent; skip inverse
    if (bestBox.len <= 15) break;
  }
  return nodes;
}
function solveCube(facelets) {
  const orig = fromFacelets(facelets);
  if (!orig) return [];
  if (orig.solved()) return [];
  const bestBox = { len: 99, moves: null, rot: null, dir: 0 };
  D1_MAX = 11; MAX_CANDS = 120; FWD_CAP = 25000;
  let cubeNodes = runSearches(orig, bestBox, 8000000);
  if (bestBox.len >= 18 && GLOBAL_NODES < 620000000) {
    D1_MAX = 12; MAX_CANDS = 600; FWD_CAP = 40000;
    cubeNodes += runSearches(orig, bestBox, 18000000);
  }
  GLOBAL_NODES += cubeNodes;
  if (!bestBox.moves) return [];
  if (process.env.DEBUG) console.error(`nodes=${cubeNodes} best=${bestBox.len}`);
  let moves = bestBox.moves.map(m => untransformMove(m, bestBox.rot));
  if (bestBox.dir === 1) moves = moves.reverse().map(invMove);
  const check = fromFacelets(facelets);
  check.apply(moves);
  if (!check.solved()) { console.error('VERIFY FAIL: solution does not solve the cube'); return []; }
  return moves;
}

// ---------------------------------------------------------------- driver
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
buildTail();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(facelets);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
