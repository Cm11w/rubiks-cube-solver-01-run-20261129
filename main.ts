// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129.
// One program answers all 10 instances of a set in a single run (Node 22,
// no network, deterministic: every search is node-budgeted, never clocked).
//
// Method (Kociemba two-phase, multi-axis, plus a targeted optimal polish):
//  1. Build the classic coordinate tables once (corner/edge orientation,
//     slice edges, corner/edge permutation, parity) with BFS pruning tables.
//  2. For every cube, run the two-phase search in all 24 whole-cube
//     orientations (each orientation is a different G1 subgroup, so a
//     different search tree) and keep the shortest solution found.
//  3. Try once more to shave a move with a heuristic-ordered IDA* targeted
//     at one move under the incumbent.
// The solver is written from scratch for this bounty. The cubie model and
// the six face-turn permutations follow the kit's cube.mjs (Kociemba order
// U,R,F,D,L,B); the coordinates, tables and searches are original work.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const URF=0,UFL=1,ULB=2,UBR=3,DFR=4,DLF=5,DBL=6,DRB=7;
const UR=0,UF=1,UL=2,UB=3,DR=4,DF=5,DL=6,DB=7,FR=8,FL=9,BL=10,BR=11;
// The six face turns: {cp, co, ep, eo} (the mathematical definition of a
// quarter turn of each face).
const BASIC = [
  { cp:[UBR,URF,UFL,ULB,DFR,DLF,DBL,DRB], co:[0,0,0,0,0,0,0,0], ep:[UB,UR,UF,UL,DR,DF,DL,DB,FR,FL,BL,BR], eo:[0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp:[DFR,UFL,ULB,URF,DRB,DLF,DBL,UBR], co:[2,0,0,1,1,0,0,2], ep:[FR,UF,UL,UB,BR,DF,DL,DB,DR,FL,BL,UR], eo:[0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp:[UFL,DLF,ULB,UBR,URF,DFR,DBL,DRB], co:[1,2,0,0,2,1,0,0], ep:[UR,FL,UL,UB,DR,FR,DL,DB,UF,DF,BL,BR], eo:[0,1,0,0,0,1,0,0,1,1,0,0] },
  { cp:[URF,UFL,ULB,UBR,DLF,DBL,DRB,DFR], co:[0,0,0,0,0,0,0,0], ep:[UR,UF,UL,UB,DF,DL,DB,DR,FR,FL,BL,BR], eo:[0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp:[URF,ULB,DBL,UBR,DFR,UFL,DLF,DRB], co:[0,1,2,0,0,2,1,0], ep:[UR,UF,BL,UB,DR,DF,FL,DB,FR,UL,DL,BR], eo:[0,0,0,0,0,0,0,0,0,0,0,0] },
  { cp:[URF,UFL,UBR,DRB,DFR,DLF,ULB,DBL], co:[0,0,1,2,0,0,2,1], ep:[UR,UF,UL,BR,DR,DF,DL,BL,FR,FL,UB,DB], eo:[0,0,0,1,0,0,0,1,0,0,1,1] },
];
const moveName = (m) => FACES[(m/3)|0] + ['', '2', "'"][m%3];

class Cube {
  constructor() {
    this.cp=[0,1,2,3,4,5,6,7]; this.co=[0,0,0,0,0,0,0,0];
    this.ep=[0,1,2,3,4,5,6,7,8,9,10,11]; this.eo=[0,0,0,0,0,0,0,0,0,0,0,0];
  }
  cornerMultiply(m){ const cp=new Array(8),co=new Array(8);
    for(let t=0;t<8;t++){ const f=m.cp[t]; cp[t]=this.cp[f]; co[t]=(this.co[f]+m.co[t])%3; }
    this.cp=cp; this.co=co; return this; }
  edgeMultiply(m){ const ep=new Array(12),eo=new Array(12);
    for(let t=0;t<12;t++){ const f=m.ep[t]; ep[t]=this.ep[f]; eo[t]=(this.eo[f]+m.eo[t])%2; }
    this.ep=ep; this.eo=eo; return this; }
  turn(m){ const face=BASIC[(m/3)|0];
    for(let k=0;k<=m%3;k++) this.cornerMultiply(face).edgeMultiply(face); return this; }
  apply(moves){ for(const m of moves) this.turn(m); return this; }
  isSolved(){ for(let i=0;i<8;i++) if(this.cp[i]!==i||this.co[i]!==0) return false;
    for(let i=0;i<12;i++) if(this.ep[i]!==i||this.eo[i]!==0) return false; return true; }
}

const f=(face,n)=>9*FACES.indexOf(face)+n-1;
const CORNER_FACELET=[[f('U',9),f('R',1),f('F',3)],[f('U',7),f('F',1),f('L',3)],[f('U',1),f('L',1),f('B',3)],[f('U',3),f('B',1),f('R',3)],[f('D',3),f('F',9),f('R',7)],[f('D',1),f('L',9),f('F',7)],[f('D',7),f('B',9),f('L',7)],[f('D',9),f('R',9),f('B',7)]];
const EDGE_FACELET=[[f('U',6),f('R',2)],[f('U',8),f('F',2)],[f('U',4),f('L',2)],[f('U',2),f('B',2)],[f('D',6),f('R',8)],[f('D',2),f('F',8)],[f('D',4),f('L',8)],[f('D',8),f('B',8)],[f('F',6),f('R',4)],[f('F',4),f('L',6)],[f('B',6),f('L',4)],[f('B',4),f('R',6)]];
const CORNER_COLOR=['URF','UFL','ULB','UBR','DFR','DLF','DBL','DRB'];
const EDGE_COLOR=['UR','UF','UL','UB','DR','DF','DL','DB','FR','FL','BL','BR'];

function fromFacelets(s){
  if(typeof s!=='string'||!/^[URFDLB]{54}$/.test(s)) return null;
  for(let i=0;i<6;i++) if(s[9*i+4]!==FACES[i]) return null;
  const c=new Cube(); const seenC=new Set();
  for(let i=0;i<8;i++){
    let ori=0; while(ori<3&&s[CORNER_FACELET[i][ori]]!=='U'&&s[CORNER_FACELET[i][ori]]!=='D') ori++;
    if(ori===3) return null;
    const col1=s[CORNER_FACELET[i][(ori+1)%3]], col2=s[CORNER_FACELET[i][(ori+2)%3]];
    const j=CORNER_COLOR.findIndex(cc=>cc[0]===s[CORNER_FACELET[i][ori]]&&cc[1]===col1&&cc[2]===col2);
    if(j<0||seenC.has(j)) return null; seenC.add(j); c.cp[i]=j; c.co[i]=ori;
  }
  const seenE=new Set();
  for(let i=0;i<12;i++){
    const a=s[EDGE_FACELET[i][0]], b=s[EDGE_FACELET[i][1]];
    let j=EDGE_COLOR.findIndex(ec=>ec[0]===a&&ec[1]===b); let o=0;
    if(j<0){ j=EDGE_COLOR.findIndex(ec=>ec[0]===b&&ec[1]===a); o=1; }
    if(j<0||seenE.has(j)) return null; seenE.add(j); c.ep[i]=j; c.eo[i]=o;
  }
  return c;
}

// ---------------------------------------------------------------- coordinates
const Cnk=(n,k)=>{ if(n<k) return 0; if(k>n/2) k=n-k; let s=1;
  for(let i=n,j=1;i!==n-k;i--,j++){ s*=i; s/=j; } return s; };
const factorial=(n)=>{ let r=1; for(let i=2;i<=n;i++) r*=i; return r; };
const rotateLeft=(a,l,r)=>{ const t=a[l]; for(let i=l;i<r;i++) a[i]=a[i+1]; a[r]=t; };
const rotateRight=(a,l,r)=>{ const t=a[r]; for(let i=r;i>l;i--) a[i]=a[i-1]; a[l]=t; };

// Partial-permutation index: the cubies start..end of the corners or edges;
// index = combination part * (maxOur+1)! + permutation part.
function permutationIndex(corners,start,end,fromEnd=false){
  const maxOur=end-start, maxB=factorial(maxOur+1), maxAll=corners?7:11;
  const name=corners?'cp':'ep'; const our=new Array(maxOur+1).fill(0);
  return {
    set(cube,index){
      for(let i=0;i<=maxOur;i++) our[i]=i+start;
      let b=index%maxB; let a=(index/maxB)|0;
      const perm=cube[name];
      for(let i=0;i<=maxAll;i++) perm[i]=-1;
      for(let j=1;j<=maxOur;j++){ let k=b%(j+1); b=(b/(j+1))|0;
        while(k>0){ rotateRight(our,0,j); k--; } }
      let x=maxOur;
      if(fromEnd){
        for(let j=0;j<=maxAll;j++){ const c=Cnk(maxAll-j,x+1);
          if(a-c>=0){ perm[j]=our[maxOur-x]; a-=c; x--; } }
      } else {
        for(let j=maxAll;j>=0;j--){ const c=Cnk(j,x+1);
          if(a-c>=0){ perm[j]=our[x]; a-=c; x--; } }
      }
      return cube;
    },
    get(cube){
      const perm=cube[name];
      for(let i=0;i<=maxOur;i++) our[i]=-1;
      let a=0,b=0,x=0;
      if(fromEnd){
        for(let j=maxAll;j>=0;j--) if(start<=perm[j]&&perm[j]<=end){
          a+=Cnk(maxAll-j,x+1); our[maxOur-x]=perm[j]; x++; }
      } else {
        for(let j=0;j<=maxAll;j++) if(start<=perm[j]&&perm[j]<=end){
          a+=Cnk(j,x+1); our[x]=perm[j]; x++; }
      }
      for(let j=maxOur;j>=0;j--){ let k=0;
        while(our[j]!==start+j){ rotateLeft(our,0,j); k++; }
        b=(j+1)*b+k; }
      return a*maxB+b;
    },
  };
}

const COORD={
  twist:{
    set(cube,v){ let p=0;
      for(let i=6;i>=0;i--){ const o=v%3; v=(v/3)|0; cube.co[i]=o; p+=o; }
      cube.co[7]=(3-(p%3))%3; return cube; },
    get(cube){ let v=0; for(let i=0;i<=6;i++) v=3*v+cube.co[i]; return v; },
  },
  flip:{
    set(cube,v){ let p=0;
      for(let i=10;i>=0;i--){ const o=v%2; v=(v/2)|0; cube.eo[i]=o; p+=o; }
      cube.eo[11]=(2-(p%2))%2; return cube; },
    get(cube){ let v=0; for(let i=0;i<=10;i++) v=2*v+cube.eo[i]; return v; },
  },
  URFtoDLF: permutationIndex(true,0,5),
  URtoUL: permutationIndex(false,0,2),
  UBtoDF: permutationIndex(false,3,5),
  URtoDF: permutationIndex(false,0,5),
  FRtoBR: permutationIndex(false,8,11,true),
};
const cornerParity=(cube)=>{ let s=0;
  for(let i=7;i>=1;i--) for(let j=i-1;j>=0;j--) if(cube.cp[j]>cube.cp[i]) s++;
  return s%2; };

const N_TWIST=2187, N_FLIP=2048, N_FRtoBR=11880, N_SLICE1=495, N_SLICE2=24;
const N_URFtoDLF=20160, N_URtoDF=20160, N_URtoUL=1320, N_UBtoDF=1320;
const PARITY_MOVE=[[1,0,1,1,0,1,1,0,1,1,0,1,1,0,1,1,0,1],[0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0]];
const MOVES2=[0,1,2,4,7,9,10,11,13,16];
const IN_MOVES2=new Uint8Array(18); for(const m of MOVES2) IN_MOVES2[m]=1;
const NEXT1=Array.from({length:7},(_,last)=>{ const out=[];
  for(let face=0;face<6;face++) if(last===6||(face!==last&&face!==last-3))
    for(let p=0;p<3;p++) out.push(face*3+p);
  return Int8Array.from(out); });
const NEXT2=Array.from({length:7},(_,last)=>Int8Array.from(MOVES2.filter(m=>last===6||(((m/3)|0)!==last&&((m/3)|0)!==last-3))));

const T={};
function moveTable(corners,coord,size){
  const table=new Int32Array(size*18); const cube=new Cube();
  const apply=corners?'cornerMultiply':'edgeMultiply';
  for(let i=0;i<size;i++){
    COORD[coord].set(cube,i);
    for(let j=0;j<6;j++){
      for(let k=0;k<3;k++){ cube[apply](BASIC[j]); table[i*18+j*3+k]=COORD[coord].get(cube); }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}
function pruningTable(size,moves,next){
  const table=new Int8Array(size).fill(-1); table[0]=0;
  const q=new Int32Array(size); let qh=0,qt=0; q[qt++]=0;
  while(qh<qt){ const i=q[qh++]; const d=table[i]+1;
    for(let k=0;k<moves.length;k++){ const j=next(i,moves[k]);
      if(table[j]===-1){ table[j]=d; q[qt++]=j; } } }
  return table;
}
function initTables(){
  if(T.ready) return T;
  T.twist=moveTable(true,'twist',N_TWIST);
  T.flip=moveTable(false,'flip',N_FLIP);
  T.FRtoBR=moveTable(false,'FRtoBR',N_FRtoBR);
  T.URFtoDLF=moveTable(true,'URFtoDLF',N_URFtoDLF);
  T.URtoDF=moveTable(false,'URtoDF',N_URtoDF);
  T.URtoUL=moveTable(false,'URtoUL',N_URtoUL);
  T.UBtoDF=moveTable(false,'UBtoDF',N_UBtoDF);
  T.merge=new Int32Array(336*336);
  const a=new Cube(), b=new Cube();
  for(let x=0;x<336;x++) for(let y=0;y<336;y++){
    COORD.URtoUL.set(a,x); COORD.UBtoDF.set(b,y);
    let v=0;
    for(let i=0;i<8;i++){ if(a.ep[i]!==-1){ if(b.ep[i]!==-1){ v=-1; break; } b.ep[i]=a.ep[i]; } }
    T.merge[x*336+y]=v===-1?-1:COORD.URtoDF.get(b);
  }
  const all=Array.from({length:18},(_,m)=>m);
  T.sliceTwist=pruningTable(N_SLICE1*N_TWIST,all,(i,m)=>{
    const slice=i%N_SLICE1, twist=(i/N_SLICE1)|0;
    return T.twist[twist*18+m]*N_SLICE1+((T.FRtoBR[slice*24*18+m]/24)|0); });
  T.sliceFlip=pruningTable(N_SLICE1*N_FLIP,all,(i,m)=>{
    const slice=i%N_SLICE1, flip=(i/N_SLICE1)|0;
    return T.flip[flip*18+m]*N_SLICE1+((T.FRtoBR[slice*24*18+m]/24)|0); });
  T.sliceURFtoDLFParity=pruningTable(N_SLICE2*N_URFtoDLF*2,MOVES2,(i,m)=>{
    const parity=i%2, slice=((i/2)|0)%N_SLICE2, c=((i/2/N_SLICE2)|0);
    return (T.URFtoDLF[c*18+m]*N_SLICE2+T.FRtoBR[slice*18+m])*2+PARITY_MOVE[parity][m]; });
  T.sliceURtoDFParity=pruningTable(N_SLICE2*N_URtoDF*2,MOVES2,(i,m)=>{
    const parity=i%2, slice=((i/2)|0)%N_SLICE2, c=((i/2/N_SLICE2)|0);
    return (T.URtoDF[c*18+m]*N_SLICE2+T.FRtoBR[slice*18+m])*2+PARITY_MOVE[parity][m]; });
  T.ready=true; return T;
}

// ---------------------------------------------------------------- the search
const dist1 = (flip, twist, frtobr) => {
  const slice = (frtobr / 24) | 0;
  const a = T.sliceFlip[N_SLICE1 * flip + slice];
  const b = T.sliceTwist[N_SLICE1 * twist + slice];
  return a > b ? a : b;
};
// Phase-2 distance of a state inside G1. URtoDF (edges 0..5) is a phase-2-only
// coordinate: it is only valid while the UD edges sit in UD positions, so it is
// recovered here from URtoUL + UBtoDF through the merge table.
const dist2 = (s) => {
  const urtodf = T.merge[s.urtoul * 336 + s.ubtodf];
  const a = T.sliceURtoDFParity[(N_SLICE2 * urtodf + s.frtobr) * 2 + s.parity];
  const b = T.sliceURFtoDLFParity[(N_SLICE2 * s.urftodlf + s.frtobr) * 2 + s.parity];
  return a > b ? a : b;
};

function stateOf(cube) {
  return {
    flip: COORD.flip.get(cube),
    twist: COORD.twist.get(cube),
    frtobr: COORD.FRtoBR.get(cube),
    urftodlf: COORD.URFtoDLF.get(cube),
    urtoul: COORD.URtoUL.get(cube),
    ubtodf: COORD.UBtoDF.get(cube),
    parity: cornerParity(cube),
  };
}
const step = (s, m) => ({
  flip: T.flip[s.flip * 18 + m],
  twist: T.twist[s.twist * 18 + m],
  frtobr: T.FRtoBR[s.frtobr * 18 + m],
  urftodlf: T.URFtoDLF[s.urftodlf * 18 + m],
  urtoul: T.URtoUL[s.urtoul * 18 + m],
  ubtodf: T.UBtoDF[s.ubtodf * 18 + m],
  parity: PARITY_MOVE[s.parity][m],
});
const inG1 = (s) => s.flip === 0 && s.twist === 0 && s.frtobr < 24;
// Solved: orientations 0, slice edges home, corners 0..5 home, parity even, and
// the merged URtoDF coordinate 0. (UBtoDF alone is 114 when solved, so the
// solved test must go through the merge table; ubtodf === 0 can never fire.)
const solvedState = (s) => s.flip === 0 && s.twist === 0 && s.frtobr === 0 && s.urftodlf === 0 && s.parity === 0 && T.merge[s.urtoul * 336 + s.ubtodf] === 0;

/** Kociemba two-phase: phase 1 by iterative deepening into G1, then phase 2
 *  inside it. Keeps the shortest solution within `nodes` nodes and
 *  `maxLength` moves. {moves|null, nodes}. */
function solveTwoPhase(cube, { maxLength = 22, nodes = Infinity } = {}) {
  const s0 = stateOf(cube);
  const path = new Int8Array(64);
  let best = null, bestLen = maxLength + 1, spent = 0, stop = false;

  function phase2(depth, togo, s, last) {
    if (++spent > nodes) { stop = true; return false; }
    if (togo === 0) return solvedState(s);
    if (dist2(s) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k]; path[depth] = m;
      if (phase2(depth + 1, togo - 1, step(s, m), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  function startPhase2(d1) {
    let s = s0;
    for (let i = 0; i < d1; i++) s = step(s, path[i]);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(s);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, s, last)) {
        best = Array.from(path.subarray(0, d1 + d2)); bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }
  function phase1(depth, togo, s, last) {
    if (++spent > nodes) { stop = true; return; }
    if (togo === 0) {
      if (dist1(s.flip, s.twist, s.frtobr) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(s.flip, s.twist, s.frtobr) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k]; path[depth] = m;
      phase1(depth + 1, togo - 1, step(s, m), (m / 3) | 0);
      if (stop) return;
    }
  }
  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, s0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

/** Targeted IDA* polish: search for a solution of length at most D, trying
 *  moves best-first by resulting heuristic distance. Node-budgeted.
 *  {moves|null, nodes}. */
function solveTarget(cube, D, nodes) {
  const s0 = stateOf(cube);
  const path = new Int8Array(32);
  const movesArr = new Int8Array(18), estsArr = new Int8Array(18);
  let spent = 0, stop = false, foundDepth = -1;
  function dfs(depth, togo, s, last) {
    if (++spent > nodes) { stop = true; return false; }
    if (solvedState(s)) { foundDepth = depth; return true; }
    const g1 = inG1(s);
    const est = g1 ? dist2(s) : dist1(s.flip, s.twist, s.frtobr);
    if (est > togo) return false;
    if (togo === 0) return false;
    const next = g1 ? NEXT2[last] : NEXT1[last];
    let n = 0;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const ns = step(s, m);
      const e = inG1(ns) ? dist2(ns) : dist1(ns.flip, ns.twist, ns.frtobr);
      movesArr[n] = m; estsArr[n] = e; n++;
      let j = n - 1;
      while (j > 0 && estsArr[j] < estsArr[j - 1]) {
        const tm = movesArr[j]; movesArr[j] = movesArr[j - 1]; movesArr[j - 1] = tm;
        const te = estsArr[j]; estsArr[j] = estsArr[j - 1]; estsArr[j - 1] = te;
        j--;
      }
    }
    for (let k = 0; k < n; k++) {
      const m = movesArr[k]; path[depth] = m;
      if (dfs(depth + 1, togo - 1, step(s, m), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  const found = dfs(0, D, s0, 6);
  return { moves: found ? Array.from(path.subarray(0, foundDepth)) : null, nodes: Math.min(spent, nodes) };
}

// ---------------------------------------------------------------- rotations
// Whole-cube rotations via 3D coordinates of the 54 facelets (x=R+, y=U+,
// z=F+). A rotation is used to re-aim the two-phase search at a different
// axis: the transformed cube is the rotated cube with its colors relabeled so
// the string stays a valid standard-orientation cube.
const facePos = (face, r, c) => {
  switch (face) {
    case 'U': return [c - 1, 1, r - 1];
    case 'D': return [c - 1, -1, 1 - r];
    case 'F': return [c - 1, 1 - r, 1];
    case 'B': return [1 - c, 1 - r, -1];
    case 'R': return [1, 1 - r, 1 - c];
    case 'L': return [-1, 1 - r, c - 1];
  }
};
const faceNormal = (face) => ({ U: [0,1,0], D: [0,-1,0], F: [0,0,1], B: [0,0,-1], R: [1,0,0], L: [-1,0,0] }[face]);
const fidx = (face, r, c) => FACES.indexOf(face) * 9 + r * 3 + c;
function locate(normal, pos) {
  const face = Object.keys({ U: 0, D: 0, F: 0, B: 0, R: 0, L: 0 }).find(f => {
    const n = faceNormal(f); return n[0] === normal[0] && n[1] === normal[1] && n[2] === normal[2];
  });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const p = facePos(face, r, c);
    if (p[0] === pos[0] && p[1] === pos[1] && p[2] === pos[2]) return fidx(face, r, c);
  }
  throw new Error('locate failed');
}
function makeRotation(ax, sg) {
  const rot = (v) => [v[ax[0]] * sg[0], v[ax[1]] * sg[1], v[ax[2]] * sg[2]];
  const perm = new Array(54);
  const faceMap = {};
  const normalToFace = { '1,0,0': 'R', '-1,0,0': 'L', '0,1,0': 'U', '0,-1,0': 'D', '0,0,1': 'F', '0,0,-1': 'B' };
  for (const f of FACES) faceMap[f] = normalToFace[rot(faceNormal(f)).join(',')];
  for (let fi = 0; fi < 6; fi++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const f = FACES[fi];
    perm[locate(rot(faceNormal(f)), rot(facePos(f, r, c)))] = fidx(f, r, c);
  }
  return { perm, faceMap };
}
function allRotations() {
  const out = [];
  const perms = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const sgns = [[1,1,1],[1,1,-1],[1,-1,1],[1,-1,-1],[-1,1,1],[-1,1,-1],[-1,-1,1],[-1,-1,-1]];
  for (const ax of perms) for (const sg of sgns) {
    const inv = (ax[0] > ax[1] ? 1 : 0) + (ax[0] > ax[2] ? 1 : 0) + (ax[1] > ax[2] ? 1 : 0);
    if (((inv % 2 === 0) ? 1 : -1) * sg[0] * sg[1] * sg[2] === 1) out.push(makeRotation(ax, sg));
  }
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

// ---------------------------------------------------------------- driver
const NODES_PER_ORIENTATION = 1500000; // node budget, never the clock
const POLISH_NODES = 1000000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
const rots = allRotations();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const orig = fromFacelets(facelets);
  if (orig === null) throw new Error(`${id}/cube.txt names no cube`);
  let best = null, bestLen = 99;
  for (const rot of rots) {
    const c = fromFacelets(transformString(facelets, rot));
    const r = solveTwoPhase(c, { maxLength: 22, nodes: NODES_PER_ORIENTATION });
    if (r.moves && r.moves.length < bestLen) {
      best = r.moves.map(m => untransformMove(m, rot));
      bestLen = r.moves.length;
    }
  }
  // One targeted try to shave a move off the incumbent.
  if (best !== null && bestLen > 1) {
    const t = solveTarget(orig, bestLen - 1, POLISH_NODES);
    if (t.moves) { best = t.moves; bestLen = t.moves.length; }
  }
  if (best === null) best = [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), best.map(moveName).join(' ') + '\n');
}
