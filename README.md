# Diff two texts faster

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/iwanr94/diff-speed-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/iwanr94/diff-speed-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` answers
exactly as it does on every case — the same patch of `{ old, new }`, as one
JSON string — and does it with far less work per step. Built for the make.fun
bounty [diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126)
("Diff two texts faster", $100 total, 1st–10th $10 each).

## How it is faster

- **Lines interned to integer ids once** — every later comparison is one
  integer compare instead of a string compare, and repeated lines share one id.
- **Common prefix and suffix trimmed** before the search, so only the lines
  that actually changed are searched.
- **Myers's greedy search on flat `Int32Array` diagonals** — no path objects,
  no component lists, no allocation inside the search — under the baseline's
  exact rule: furthest into the old text on each diagonal, the deletion when a
  deletion and an insertion reach the same point, no diagonal pruned, no move
  past either text's end, and the first path to reach both ends is the script.
- **The path is recovered by walking the stored diagonals back**, and the
  patch is written with the same hunk rule (3 kept lines of context, runs at
  most 6 kept lines apart share a hunk).

## How it runs

`main.ts` (Node 22, standard library only) reads every case from
`$MAKEFUN_INPUT_DIR` (default `/input`), answers each one alone with `run`
from `solve.js`, and writes `$MAKEFUN_OUTPUT_DIR/answers.json` (default
`/output`).

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=../kit/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Verification

On the kit's practice set (4 cases, 21,584–31,524 old lines each) every
answer is byte-identical to makefun-diff 1.0.0's, and the entry is several
times faster than the house baseline on full-process CPU time (see the
verification numbers in the project notes).

---

Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards
