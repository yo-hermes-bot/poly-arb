import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hfDir = dirname(fileURLToPath(import.meta.url));
const bookRoot = resolve(hfDir, '..');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq >= 0) {
      args[a.slice(2, eq)] = a.slice(eq + 1);
    } else {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = '';
      }
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const slug = args.slug || 'unl-esp-eng-2026-11-15';
const outcome = args.outcome || 'home_win';
const mode = args.mode || 'kickoff';
if (mode !== 'kickoff' && mode !== 'halftime') {
  console.error(`Invalid --mode ${mode} (expected kickoff|halftime)`);
  process.exit(1);
}
const stem = mode === 'halftime' ? `ht-${slug}` : slug;
const inputPath = join(bookRoot, 'public', 'data', `${stem}.json`);
if (!existsSync(inputPath)) {
  console.error(`Data file not found: ${inputPath}`);
  process.exit(1);
}
const game = JSON.parse(readFileSync(inputPath, 'utf8'));
const frames = game.venues?.polymarket?.assets?.[outcome]?.frames;
if (!Array.isArray(frames)) {
  console.error(
    `No polymarket frames for outcome ${outcome} in ${inputPath}; ` +
      `available: ${Object.keys(game.venues?.polymarket?.assets ?? {}).join(', ')}`,
  );
  process.exit(1);
}
const duration = Number((frames.length * 0.1).toFixed(1));

const generatedDir = join(hfDir, 'generated');
mkdirSync(join(generatedDir, 'fonts'), { recursive: true });
mkdirSync(join(generatedDir, 'vendor'), { recursive: true });

writeFileSync(
  join(generatedDir, 'data.js'),
  `window.BOOKDEPTH_DATA = ${JSON.stringify({ game, outcome, mode, duration })};\n`,
);

const tpl = readFileSync(join(hfDir, 'index.html'), 'utf8');
writeFileSync(join(generatedDir, 'index.html'), tpl.split('__DURATION__').join(String(duration)));
copyFileSync(join(hfDir, 'composition.js'), join(generatedDir, 'composition.js'));

const fontCopies = [
  [
    join(bookRoot, 'node_modules', '@fontsource-variable', 'archivo', 'files', 'archivo-latin-wght-normal.woff2'),
    join(generatedDir, 'fonts', 'archivo.woff2'),
  ],
  [
    join(bookRoot, 'node_modules', '@fontsource', 'ibm-plex-mono', 'files', 'ibm-plex-mono-latin-400-normal.woff2'),
    join(generatedDir, 'fonts', 'mono-400.woff2'),
  ],
  [
    join(bookRoot, 'node_modules', '@fontsource', 'ibm-plex-mono', 'files', 'ibm-plex-mono-latin-500-normal.woff2'),
    join(generatedDir, 'fonts', 'mono-500.woff2'),
  ],
  [
    join(bookRoot, 'node_modules', '@fontsource', 'ibm-plex-mono', 'files', 'ibm-plex-mono-latin-600-normal.woff2'),
    join(generatedDir, 'fonts', 'mono-600.woff2'),
  ],
];
const missing = fontCopies.filter(([src]) => !existsSync(src)).map(([src]) => src);
if (missing.length > 0) {
  console.error(`Missing font files (tried):\n${missing.join('\n')}`);
  process.exit(1);
}
for (const [src, dest] of fontCopies) copyFileSync(src, dest);

const gsapSrc = join(bookRoot, 'node_modules', 'gsap', 'dist', 'gsap.min.js');
if (!existsSync(gsapSrc)) {
  console.error(`Missing GSAP file (tried): ${gsapSrc}`);
  process.exit(1);
}
copyFileSync(gsapSrc, join(generatedDir, 'vendor', 'gsap.min.js'));

console.log(`stem=${stem} frames=${frames.length} duration=${duration}`);
