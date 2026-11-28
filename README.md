# diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/jamete21/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/jamete21/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: for each case's `{ old, new }`,
`solve.js` returns exactly the patch makefun-diff returns, as one JSON string.

## How it is faster

- Every distinct line is interned to a small integer id once, so the search
  compares integers instead of strings.
- The common prefix and suffix of lines are trimmed before the search, so
  Myers's greedy search runs on the middle only.
- The search keeps its furthest-reached point per diagonal in one flat
  `Int32Array` (level `d` at index `d*d`), with no object allocated per
  diagonal, and the edit script is read back from that trace.
- The patch is rendered into one array of string pieces joined once.

## Layout

- `solve.js` — dependency-free ES module, exports `run(input)`.
- `main.ts` — the driver: reads `/input/cases.json`, answers each case with
  `run`, writes `/output/answers.json`.

## Check it

Grade it on the practice set exactly as the server will (from the unpacked
kit directory, with `--driver process` where Docker is unavailable):

```sh
node cli/makefun.mjs grade-local --kit . --bot <path-to-this-repo> --driver process
```

The entry passes when every practice case is identical to the reference
(4/4) and its `cpu_us` is smaller than the house baseline's measured beside
it on the same machine.

## License

MIT — see `LICENSE`.
