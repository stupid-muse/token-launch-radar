// Token Launch Radar (token-radar-01): the entry program. Node 22, standard library only.
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// watchlist protocol and every launch candidate below the floor with the peer-multiple and
// launch-odds model in lib/model.ts, and writes to /output:
//   board.json    the ranked board (the gate reads this file)
//   data.js       the same radar, shaped for the dashboard
//   dashboard/    this repository's dashboard, copied
//   screenshots/  this repository's screenshots, copied
//   dossier.json  the judge's summary, written with the vendored make.fun library
//
// The run is deterministic: nothing here reads a clock, a random source or the network, and
// every age is counted from the snapshot's own as_of date, so two runs write the same bytes.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The dossier caps the gate builds with: text at most 64 KiB, at most 4 screenshots of at most 512 KiB. */
const DOSSIER_CAPS = {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
};

/** A fatal usage or input problem: printed as one line, exit 2. */
class UsageError extends Error {}

function argValue(flag: string): string | null {
  const at = process.argv.indexOf(flag);
  if (at === -1) return null;
  const value = process.argv[at + 1];
  if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
  return value;
}

/** The snapshot file: --input names a file, a directory holding snapshot.json, or nothing (the sealed path). */
function snapshotPath(): string {
  const given = argValue('--input');
  if (given === null) return '/input/snapshot.json';
  return given.endsWith('.json') ? given : join(given, 'snapshot.json');
}

/** The output directory: --output, else $MAKEFUN_OUTPUT_DIR, else /output. */
function outputDir(): string {
  return argValue('--output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
}

/** Copy a repository directory into the output, replacing whatever a previous run left there. */
function copyInto(dir: string, out: string): void {
  const target = join(out, dir);
  rmSync(target, { recursive: true, force: true });
  cpSync(join(HERE, dir), target, { recursive: true });
}

function main(): void {
  const input = snapshotPath();
  if (!existsSync(input)) throw new UsageError(`no snapshot at ${input}`);
  const snapshot = parseSnapshot(readFileSync(input, 'utf8'));

  const radar = buildRadar(snapshot);
  const boardRows = radar.rows.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    tvl_usd: r.tvl_usd,
    watchlist: r.watchlist,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));
  const issue = boardIssue(boardRows, snapshot.watchlist);
  if (issue !== null) throw new UsageError(`the board fails its own check: ${issue}`);

  const out = outputDir();
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: boardRows }, null, 2)}\n`);
  writeFileSync(join(out, 'data.js'), dataScript(snapshot, radar));
  copyInto('dashboard', out);
  copyInto('screenshots', out);

  writeFileSync(join(out, 'dossier.json'), buildDossier(out, DOSSIER_CAPS));

  console.log(`token radar: ${boardRows.length} rows (${radar.early_count} early) from ${snapshot.protocols.length} protocols, as of ${snapshot.as_of}`);
  console.log(`board, data, dashboard, screenshots and dossier written to ${out}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}
