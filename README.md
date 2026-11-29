[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Cm11w/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Cm11w/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# Rubik's Cube Solver v2 — make.fun `rubiks-cube-solver-01-run-20261129`

One program (`main.ts`, Node 22, no dependencies, no network) answers all
10 instances of a set in a single run. Each instance is a scrambled 3x3x3
cube (`cube.txt`, 54-letter Kociemba facelet string); the program writes a
move string solving it, as short as it can, in the half-turn metric.

Bounty: https://make.fun/bounty/rubiks-cube-solver-01-run-20261129

## Method

Kociemba's two-phase algorithm, written from scratch, with an exact
phase-2 and a two-direction search:

1. **Coordinates + tables (built once at startup, ~2 s).** Corner/edge
   orientation (`twist` 2187, `flip` 2048), slice edges (`FRtoBR` 11880),
   corner permutation (`URFtoDLF` 20160), edge permutation split
   (`URtoUL`/`UBtoDF` 1320 each, merged to `URtoDF` 20160), corner parity.
   Move tables for all 18 moves; BFS pruning tables: phase 1
   (`sliceTwist`, `sliceFlip`) and phase 2 (`sliceURtoDFParity`,
   `sliceURFtoDLFParity`).
2. **Tail map (built once, ~0.5 s).** Every G1 state within 7 phase-2
   moves of solved, by BFS, storing the exact distance and the move that
   steps toward solved. Any phase-1 prefix landing in the map is solved
   exactly and immediately.
3. **Multi-axis, two-direction search.** For each cube, the two-phase
   search runs in the 3 distinct whole-cube axes (identity, U→F, U→R —
   the only 3 distinct G1 subgroups) and in both the normal and the
   inverse (NISS) direction. The inverse direction is where several
   cubes find their best solution. Each of the 6 searches gets an equal
   share of the per-cube node budget, so no direction starves the other.
4. **Exact phase 2.** Each G1 prefix is solved exactly: a short forward
   enumeration (at most 5 moves) meeting the tail map, pruned by the
   phase-2 lower bound. Candidates are deduplicated by G1 state and
   processed best-first by their lower bound. Depth-11 leaves one or two
   moves from G1 are extended for free to depth-12/13 prefixes.
5. **Verification.** Every accepted solution is replayed on the original
   cube before it is written; a solution that does not solve the cube is
   discarded.

## Determinism

Every search is node-budgeted, never clocked: the program reads no clock
and no randomness. The only environment it reads is the
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` protocol the kit's starter
uses. Two executions on the same set write byte-identical outputs
(verified locally: two runs, `diff -r`, identical).

## Local run (practice set)

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

then score with the kit's scorer (`program/scorer/checker/check.mjs`)
against `practice/reference/`. On the practice set this entry scores
**702,272** in ~50 s on 1 CPU (inside the 60 s grader limit), with move
lengths [16, 21, 18, 20, 17, 20, 20, 19, 20, 17]. The previous entry
(v1) scored 670,704 with [16, 19, 20, 20, 19, 20, 20, 19, 20, 20];
v2 improves the total by 31,568 points and solves i005 in 17 (the
leaderboard's top-15 value for that instance) and i010 in 17.

## License

MIT. The cubie model and the six face-turn permutations follow the kit's
`cube.mjs` (Kociemba order U,R,F,D,L,B); the coordinates, tables and
searches are original work written for this bounty.

## Known limits

702,272 is still below the prize zone (rank 50 = 823,193, rank 10 =
835,615, rank 1 = 843,270). The gap is structural, not a tuning issue:
the top entries reach 15–18 moves with WASM speed plus symmetry-pruned
optimal IDA* / hash-completed G1-sandwich searches, and several of these
cubes provably need a phase-1 prefix of depth 13–14 for their optimal
solution (for example i004's optimal 15 first enters G1 at depth 13 or
14), which a pure-JS two-phase search cannot enumerate inside 60 s on
1 CPU. v2 is the best this approach reaches inside the limit; closing
the remaining gap needs WASM or an optimal-search component.
