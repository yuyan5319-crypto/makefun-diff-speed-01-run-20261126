[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/yuyan5319-crypto/makefun-diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/yuyan5319-crypto/makefun-diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Fast makefun-diff

A faster drop-in for make.fun's own `makefun-diff` 1.0.0: `solve.js` answers
every `{ old, new }` input with exactly the patch `makefun-diff` returns, as
one JSON string, but runs Myers's greedy line search over integer line ids in
typed arrays instead of string comparisons and per-path objects, so it is
several times faster on the 20k–40k-line texts this bounty draws.

## Run it

```sh
node main.ts
```

`main.ts` reads every case from `/input/cases.json` (or `$MAKEFUN_INPUT_DIR`)
and writes the answers, one per case in order, to `/output/answers.json`
(or `$MAKEFUN_OUTPUT_DIR`). No dependencies, no network.
