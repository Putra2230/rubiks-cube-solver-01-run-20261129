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
- **Second axis (v4)** — every cube is also solved under a second UD axis
  (F/B as the new U/D) via the axis-change map T: rotate the whole cube 180°
  about the (0,1,1) axis, then relabel the colours so the centres come back.
  T fixes the solved cube, is an involution, and conjugates every move, so a
  solution of T(C) maps back to a solution of C by sending each move's face
  through the face map. The four searches (axis-0 forwards/inverse, axis-1
  forwards/inverse) are independent trees, so their minimum is usually shorter
  than axis-0 alone. The total node budget per cube stays at v3's 40M cap by
  splitting it: 10M per search instead of 20M.

Pruning tables are built at runtime by breadth-first search from the solved
state (twist+flip, slice+flip, slice+twist, corner-perm+slice-perm,
edge-perm+slice-perm). The search budget is a fixed node count, never the wall
clock, so two runs write byte-identical outputs. The whole repository is a
single ~20 KB source file — far under the 1 MiB cap.

## Results (practice set, kit scorer)

| | this solver (v4) | v3 | v2 | house baseline (two-phase 1.0.0) |
| --- | --- | --- | --- | --- |
| Score | **707,046** | 696,556 | 692,912 | 564,967 |
| Mean solution length | 18.7 moves | 18.8 moves | 18.9 moves | 21.8 moves |
| Time for 10 cubes | ~32 s | ~27 s | ~12 s | ~3 s |

On five further freshly drawn sets (same generator, same distribution as the
scored set — never used for tuning): **717,491**, **718,980**, **763,571**,
**769,167** and **722,059**, against v3's 704,534 / 696,734 / 731,046 / 752,814
/ 674,007 on the same sets (fresh-set mean 738,254 vs 710,771, +3.7%). The v4
solver beats v3 on all six sets tested (17 of 60 cubes improve, only 1 regresses
by one move), and two runs are byte-identical. Every instance is answered in the
stated format (`solution.txt`, moves separated by spaces, half-turn metric);
every solution is verified against the cube before it is written. Runtime stays
inside the 60 s wall and is lower than v3 on the slowest sets (verify-F 48.2 s
→ 32.8 s, verify-G 54.2 s → 30.8 s locally).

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
