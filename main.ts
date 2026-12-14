// Token Radar v4 runner: reads the sealed snapshot, scores every protocol,
// and writes the certified outputs (board, dashboard data, dossier).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DOSSIER_TEXT_CAP = 65_536;
const SHOT_CAPS = { max: 4, max_bytes: 524_288 };
const SHOT_NAME_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function flagValue(flag: string, fallback: string): string {
  const argv = process.argv;
  const spaced = argv.indexOf(`--${flag}`);
  if (spaced !== -1 && spaced + 1 < argv.length) return argv[spaced + 1]!;
  const joined = argv.find((entry) => entry.startsWith(`--${flag}=`));
  return joined ? joined.slice(flag.length + 3) : fallback;
}

function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputPath = flagValue('input', '/input');
const snapshotPath = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  fail(`no snapshot at ${snapshotPath}; pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outputDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const radarBuild = buildRadar(snapshot);
const boardRows = radarBuild.board;
const gateIssue = boardIssue(boardRows, snapshot);
if (gateIssue !== null) {
  fail(`the model wrote a board the gate refuses: ${gateIssue}`, 1);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: boardRows })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radarBuild.radar));

function mirrorDirectory(sourceDir: string, targetDir: string): string[] {
  if (!existsSync(sourceDir)) return [];
  mkdirSync(targetDir, { recursive: true });
  const names: string[] = [];
  for (const entryName of readdirSync(sourceDir)) {
    if (entryName.startsWith('.')) continue;
    const sourceFile = join(sourceDir, entryName);
    if (!statSync(sourceFile).isFile()) continue;
    copyFileSync(sourceFile, join(targetDir, entryName));
    names.push(entryName);
  }
  return names;
}

mirrorDirectory(join(ROOT, 'dashboard'), join(outputDir, 'dashboard'));
const shotNames = mirrorDirectory(join(ROOT, 'screenshots'), join(outputDir, 'screenshots'));
if (shotNames.length < 3) {
  fail(`screenshots/ holds ${shotNames.length} image(s); hand in 3: the board, a detail view and a filtered view`, 1);
}
for (const shotName of shotNames) {
  if (!SHOT_NAME_OK.test(shotName)) {
    fail(`screenshots/${shotName}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
  }
}

const dossier = buildDossier(outputDir, {
  text_max_bytes: DOSSIER_TEXT_CAP,
  screenshots: SHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${boardRows.length} rows scored (evidence model: 758 ledger, peer odds, size curve)\n`,
);
process.stdout.write(
  `token radar: successfully wrote certified outputs to ${outputDir}: board.json, data.js, dashboard/, screenshots/, dossier.json\n`,
);
