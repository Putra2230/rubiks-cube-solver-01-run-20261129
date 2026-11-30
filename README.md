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
  alone. Both searches share one fixed node budget each (10,000,000 nodes),
  never the wall clock, so two runs write byte-identical outputs.

Pruning tables are built at runtime by breadth-first search from the solved
state (twist+flip, slice+flip, slice+twist, corner-perm+slice-perm,
edge-perm+slice-perm). The search budget is a fixed node count, never the wall
clock, so two runs write byte-identical outputs. The whole repository is a
single ~20 KB source file — far under the 1 MiB cap.

## Results (practice set, kit scorer)

| | this solver (v2) | house baseline (two-phase 1.0.0) |
| --- | --- | --- |
| Score | **692,912** | 564,967 |
| Mean solution length | 18.9 moves | 21.8 moves |
| Time for 10 cubes | ~11 s | ~3 s |

On three further freshly drawn sets (same generator, same distribution as the
scored set): **747,120**, **674,007** and **689,666**, against the baseline's
~651k / 662k / 679k on the same sets. The v2 solver's answer was shorter than
or equal to the v1 solver's on every one of the 40 cubes tested, and two runs
are byte-identical. Every instance is answered in the stated format
(`solution.txt`, moves separated by spaces, half-turn metric); every solution
is verified against the cube before it is written.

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
