// The driver the harness runs: `node /bot/main.ts` (node22). It reads every case
// from /input/cases.json (a JSON array of {id, input}), answers each one alone
// with run() from solve.js, in the cases' order, and writes /output/answers.json:
// a JSON array of the answers, one per case and in the cases' order. The run
// is deterministic: the same input always writes the same bytes, so the two
// executions the grader runs agree byte for byte. Outside a container
// MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR stand in for /input and /output.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// No V8 flag tuning: measured on this machine, the plain flags run this
// entry faster than --no-incremental-marking (the house baseline's choice),
// so the driver leaves V8 alone and imports solve.js straight away.

/** solve.js, imported by its URL (a .js module carries no types) and typed by its contract. */
const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as { run: (input: unknown) => unknown };

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(INPUT_DIR, 'cases.json'), 'utf8')) as { id: string; input: unknown }[];
const answers: unknown[] = [];
for (const c of cases) answers.push(run(c.input));
writeFileSync(join(OUTPUT_DIR, 'answers.json'), JSON.stringify(answers));
