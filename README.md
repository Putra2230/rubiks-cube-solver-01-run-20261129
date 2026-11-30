# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Putra2230/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Putra2230/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for make.fun's
[Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
bounty ($175 in USDC, 50 paid places). One program answers all 10 instances of
a set in a single run.

> New to make.fun? Sign up with my referral link:
> [https://make.fun/r/y42a41xa](https://make.fun/r/y42a41xa) (referral code
> `y42a41xa`).

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch from the
published description of the algorithm (no existing solver's source was used):

- **Phase 1** — IDA\* search over (corner twist, edge flip, UD-slice position)
  into the subgroup G1 = ⟨U, D, R2, L2, F2, B2⟩.
- **Phase 2** — IDA\* search inside G1 over (corner permutation, U/D-edge
  permutation, slice-edge permutation) to the solved cube.
- **Inverse search (v2)** — every cube is also solved from its inverse (the
  inverse search only looks for a strictly shorter solution than the forwards
  one, so it prunes harder); the shorter of the two is kept. The two searches
  explore different trees, so their minimum is usually shorter than either
  alone.
- **Deeper phase 1 (v3)** — the phase-1 search goes one level deeper
  (MAX_D1 12 → 13) with a doubled node budget (10,000,000 → 20,000,000 nodes
  per solve). v2's notes showed MAX_D1, not the budget, was the binding
  constraint — and the 10M budget alone starves the deeper search, so both had
  to move together. Both searches share one fixed node budget each, never the
  wall clock, so two runs write byte-identical outputs.

Pruning tables are built at runtime by breadth-first search from the solved
state (twist+flip, slice+flip, slice+twist, corner-perm+slice-perm,
edge-perm+slice-perm). The search budget is a fixed node count, never the wall
clock, so two runs write byte-identical outputs. The whole repository is a
single ~20 KB source file — far under the 1 MiB cap.

## Results (practice set, kit scorer)

| | this solver (v3) | v2 | house baseline (two-phase 1.0.0) |
| --- | --- | --- | --- |
| Score | **696,556** | 692,912 | 564,967 |
| Mean solution length | 18.8 moves | 18.9 moves | 21.8 moves |
| Time for 10 cubes | ~27 s | ~12 s | ~3 s |

On three further freshly drawn sets (same generator, same distribution as the
scored set — never used for tuning): **704,534**, **696,734** and **731,046**,
against v2's 699,003 / 691,974 / 725,514 on the same sets (mean 710,771 vs
705,497). The v3 solver's answer was shorter than or equal to the v2 solver's
on every one of the 40 cubes tested (one cube shorter per set), and two runs
are byte-identical. Every instance is answered in the stated format
(`solution.txt`, moves separated by spaces, half-turn metric); every solution
is verified against the cube before it is written. Runtime roughly doubles
versus v2 but stays inside the 60 s wall (about 26–30 s for 10 cubes locally).

## Running it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22 runs `main.ts` directly (plain JavaScript, no dependencies, nothing to
install). It reads `/input/<id>/cube.txt` for each instance and writes
`/output/<id>/solution.txt`. In the grader it runs as `node /bot/main.ts` with
`/input` and `/output` mounted.

## License

MIT — see [LICENSE](LICENSE).
