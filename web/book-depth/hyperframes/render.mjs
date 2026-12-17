import { spawn, spawnSync } from 'node:child_process';
import { accessSync, chmodSync, mkdirSync } from 'node:fs';
import { constants } from 'node:fs';
import { createRequire } from 'node:module';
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
const output = args.output
  ? resolve(args.output)
  : join(hfDir, 'renders', `book-depth-${stem}-${outcome}.mp4`);

const build = spawnSync(
  process.execPath,
  [join(hfDir, 'build.mjs'), '--slug', slug, '--outcome', outcome, '--mode', mode],
  { cwd: hfDir, stdio: 'inherit' },
);
if (build.status !== 0) process.exit(build.status ?? 1);

const req = createRequire(join(bookRoot, 'package.json'));
const ffmpegPath = req('@ffmpeg-installer/ffmpeg').path;
const ffprobePath = req('@ffprobe-installer/ffprobe').path;
if (!ffmpegPath || !ffprobePath) {
  console.error('Could not resolve ffmpeg/ffprobe paths from installer packages');
  process.exit(1);
}
for (const p of [ffmpegPath, ffprobePath]) {
  try {
    accessSync(p, constants.X_OK);
  } catch {
    try {
      chmodSync(p, 0o755);
    } catch (err) {
      console.error(`Failed to chmod ${p}: ${err.message}`);
      process.exit(1);
    }
  }
}

mkdirSync(dirname(output), { recursive: true });

const cli = join(bookRoot, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
const child = spawn(process.execPath, [cli, 'render', './generated', '-o', output, '--fps', '10'], {
  cwd: hfDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    HYPERFRAMES_FFMPEG_PATH: ffmpegPath,
    HYPERFRAMES_FFPROBE_PATH: ffprobePath,
    HYPERFRAMES_SKIP_SKILLS: '1',
  },
});
child.on('error', (err) => {
  console.error(err);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 1));
