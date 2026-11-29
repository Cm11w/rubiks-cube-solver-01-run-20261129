[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Cm11w/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Cm11w/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# Rubik's Cube Solver — make.fun `rubiks-cube-solver-01-run-20261129`

One program (`main.ts`, Node 22, no dependencies, no network) answers all
10 instances of a set in a single run. Each instance is a scrambled 3x3x3
cube (`cube.txt`, 54-letter Kociemba facelet string); the program writes a
move string solving it, as short as it can, in the half-turn metric.

## Method

Kociemba's two-phase algorithm, written from scratch:

1. **Coordinates + tables (built once at startup, ~2 s).** Corner/edge
   orientation (`twist` 2187, `flip` 2048), slice edges (`FRtoBR` 11880),
   corner permutation (`URFtoDLF` 20160), edge permutation split
   (`URtoUL`/`UBtoDF` 1320 each, merged to `URtoDF` 20160), corner parity.
   Move tables for all 18 moves; BFS pruning tables: phase 1
   (`sliceTwist`, `sliceFlip`) and phase 2 (`sliceURtoDFParity`,
   `sliceURFtoDLFParity`).
2. **Multi-axis two-phase search.** The two-phase search is run in all 24
   whole-cube orientations (each orientation aims the phase-1 subgroup at a
   different axis, so each is a different search tree) with a fixed node
   budget per orientation (1,500,000 nodes); the shortest solution found
   wins. Solutions are mapped back to the original orientation.
3. **Targeted optimal polish.** One heuristic-ordered IDA* attempt per cube
   at one move under the incumbent (1,000,000 nodes), keeping the shorter
   solution if it finds one.

## Determinism

Every search is node-budgeted, never clocked: the program reads no clock,
no randomness, no environment (besides the `MAKEFUN_INPUT_DIR` /
`MAKEFUN_OUTPUT_DIR` protocol the kit's starter uses). Two executions on
the same set write byte-identical outputs.

## Local run (practice set)

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

then score with the kit's scorer (`program/scorer/score.ts`) against
`practice/reference/`. On the practice set this entry scores **670,704**
(house baseline two-phase 1.0.0 scores 564,967; the leaderboard's top
entries score 843,270 with WASM + optimal-style solvers — see the
"known limits" note below).

## License

MIT. The cubie model and the six face-turn permutations follow the kit's
`cube.mjs` (Kociemba order U,R,F,D,L,B); the coordinates, tables and
searches are original work written for this bounty.

## Known limits

The two-phase search plateaus at 19–20 moves on these cubes (verified:
doubling or 6x-ing the node budget per orientation changes nothing, and a
15-move solution for i004 is provably non-decomposable — no 15-move
two-phase decomposition exists within 100M nodes). The leaderboard's top
entries reach 15–18 moves using WASM speed plus symmetry-pruned optimal
IDA* / hash-completed G1-sandwich searches, which this pure-JS entry does
not implement. Closing that 3–4 move gap is the next step if a top-50
finish is wanted.
