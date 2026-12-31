#!/usr/bin/env node
/*
Publica una versión de DokkanDB. Funciona igual en Linux, Windows y macOS. Ver RELEASING.md.

  Beta (funciones nuevas, para probar):
    node scripts/release.mjs beta                  # 2.7.0-beta.1, 2.7.0-beta.2, ...
    node scripts/release.mjs beta --bump major     # empieza una beta de 3.0.0

  Estable:
    node scripts/release.mjs stable --from-beta    # pasa la beta a estable (2.7.0-beta.3 -> 2.7.0)
    node scripts/release.mjs stable --notes "Corregido: ..." "Corregido: ..."   # corrección directa (2.6.1 -> 2.6.2)

  Volver atrás (la web estable vuelve a una versión anterior hasta la siguiente publicación):
    node scripts/release.mjs rollback --to v2.6.0

  Opciones: --skip-checks (no pasa las pruebas), --no-wait (no espera a que la web muestre la versión).

Antes de publicar: el trabajo debe estar guardado en commits (sin cambios sueltos).
Las notas de las funciones que están en beta se escriben en NEXT.md.
*/
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://waltz4replica.github.io/dokkandb/';
const VERSION_FILES = ['js/version.js', 'sw.js', 'package.json'];
const GIT_ID = ['-c', 'user.name=waltz4replica', '-c', 'user.email=244011484+waltz4replica@users.noreply.github.com'];
const USAGE = 'Uso: node scripts/release.mjs beta|stable|rollback [--bump patch|minor|major] [--from-beta] [--notes "..." ...] [--to vX.Y.Z] [--skip-checks] [--no-wait]';

class Fail extends Error {}

// ---------- argumentos ----------
function parseArgs(argv) {
  const o = { action: argv[0], notes: [] };
  if (!['beta', 'stable', 'rollback'].includes(o.action)) throw new Fail(USAGE);
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--bump') {
      o.bump = argv[++i];
      if (!['patch', 'minor', 'major'].includes(o.bump)) throw new Fail('--bump tiene que ser patch, minor o major');
    } else if (a === '--from-beta') o.fromBeta = true;
    else if (a === '--to') o.to = argv[++i];
    else if (a === '--skip-checks') o.skipChecks = true;
    else if (a === '--no-wait') o.noWait = true;
    else if (a === '--notes') {
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) o.notes.push(argv[++i]);
    } else throw new Fail(`Opción desconocida: ${a}\n${USAGE}`);
  }
  return o;
}

// ---------- programas externos ----------
// run: muestra la salida; falla si el programa falla.
function run(exe, args, { quiet = false } = {}) {
  const r = spawnSync(exe, args, { cwd: ROOT, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit' });
  if (r.error) throw new Fail(`No puedo ejecutar ${exe}: ${r.error.message}`);
  if (r.status !== 0) {
    const out = quiet ? `\n${(r.stdout || '') + (r.stderr || '')}`.trimEnd() : '';
    throw new Fail(`${exe} ${args.join(' ')} falló (código ${r.status})${out}`);
  }
  return r.stdout || '';
}
// tryRun: devuelve el resultado sin fallar.
function tryRun(exe, args) {
  return spawnSync(exe, args, { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' });
}
const git = (...args) => run('git', args);
const gitOut = (...args) => run('git', args, { quiet: true }).trim();
const commit = (msg) => git(...GIT_ID, 'commit', '-q', '-m', `${msg}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`);

// ---------- archivos ----------
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const write = (p, t) => writeFileSync(join(ROOT, p), t, 'utf8');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function getVersion() {
  const m = read('js/version.js').match(/APP_VERSION = '([^']+)'/);
  if (!m) throw new Fail('No encuentro APP_VERSION en js/version.js');
  return m[1];
}
function setVersion(v) {
  write('js/version.js', read('js/version.js').replace(/APP_VERSION = '[^']+'/, `APP_VERSION = '${v}'`));
  write('sw.js', read('sw.js').replace(/const VERSION = '[^']+'/, `const VERSION = '${v}'`));
  write('package.json', read('package.json').replace(/"version": "[^"]+"/, `"version": "${v}"`));
}
function testVersions() {
  const v = getVersion();
  if (!new RegExp(escapeRe(`const VERSION = '${v}'`)).test(read('sw.js'))) throw new Fail(`sw.js no tiene la versión ${v}`);
  if (!new RegExp(escapeRe(`"version": "${v}"`)).test(read('package.json'))) throw new Fail(`package.json no tiene la versión ${v}`);
}
function stepVersion(v, kind) {
  const p = v.replace(/-beta\.\d+$/, '').split('.').map(Number);
  if (kind === 'major') return `${p[0] + 1}.0.0`;
  if (kind === 'minor') return `${p[0]}.${p[1] + 1}.0`;
  return `${p[0]}.${p[1]}.${p[2] + 1}`;
}

// Notas pendientes (NEXT.md sin la cabecera y sin comentarios)
function getNextNotes() {
  const t = read('NEXT.md').replace(/<!--[\s\S]*?-->/g, '');
  return t.split('\n').filter((l) => !/^#/.test(l)).join('\n').trim();
}
function clearNextNotes() {
  const t = read('NEXT.md');
  const m = t.match(/^[\s\S]*?-->\s*/);
  const head = m ? m[0] : '# Próxima versión\n\n';
  write('NEXT.md', `${head.trimEnd()}\n`);
}
function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function addChangelogEntry(v, body) {
  const t = read('CHANGELOG.md');
  const i = t.indexOf('\n## ');
  if (i < 0) throw new Fail('CHANGELOG.md no tiene entradas');
  write('CHANGELOG.md', `${t.slice(0, i + 1)}## ${v} — ${today()}\n${body.trim()}\n\n${t.slice(i + 1)}`);
}

// Mezcla una rama en la actual; si solo chocan los números de versión, se queda con los de la actual.
function mergeKeep(ref) {
  if (tryRun('git', [...GIT_ID, 'merge', '--no-edit', '-q', ref]).status === 0) return;
  const conf = gitOut('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
  const other = conf.filter((f) => !VERSION_FILES.includes(f));
  if (other.length || !conf.length) {
    git('merge', '--abort');
    throw new Fail(`Conflicto al mezclar ${ref} en: ${other.join(', ') || '(ver git status)'}. Resuélvelo a mano.`);
  }
  for (const f of conf) {
    git('checkout', '--ours', '--', f);
    git('add', '--', f);
  }
  git(...GIT_ID, 'commit', '-q', '--no-edit');
}

function assertClean() {
  const dirty = gitOut('status', '--porcelain');
  if (dirty) throw new Fail(`Hay cambios sin guardar en commits:\n${dirty}`);
}

function checks(opts) {
  if (opts.skipChecks) return console.log('Comprobaciones saltadas (--skip-checks)');
  console.log('== Comprobaciones');
  testVersions();
  for (const t of ['tests/teams-check.mjs', 'tests/effects-check.mjs', 'tests/advice-check.mjs', 'tests/events-check.mjs', 'tests/campaigns-check.mjs', 'tests/power-check.mjs']) {
    run(process.execPath, [t], { quiet: true });
  }
  // Solo si están las páginas de ejemplo guardadas (el sistema puede vaciar la carpeta temporal).
  const probe = join(tmpdir(), 'dokkan-probe');
  if (existsSync(join(probe, 'ds-tier.html'))) run(process.execPath, ['tests/scrapers-check.mjs', probe], { quiet: true });
  if (existsSync(join(probe, 'fyi-chars.html'))) run(process.execPath, ['tests/fyi-check.mjs', probe], { quiet: true });
  console.log('   ok');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitLive(opts, url, v) {
  if (opts.noWait) return;
  console.log(`== Esperando a que ${url} muestre ${v} (suele tardar 1-3 min)`);
  for (let i = 1; i <= 40; i++) {
    await sleep(15000);
    try {
      const res = await fetch(`${url}js/version.js?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok && (await res.text()).includes(`'${v}'`)) return console.log(`   publicada en ${i * 15} s`);
    } catch {
      /* la web todavía no responde: se vuelve a probar */
    }
  }
  console.warn(`AVISO: la web todavía no muestra ${v}. Mira la pestaña Actions de GitHub.`);
}

function ghRelease(tag, body, pre) {
  const dir = mkdtempSync(join(tmpdir(), 'dokkandb-release-'));
  const file = join(dir, 'notes.md');
  try {
    writeFileSync(file, body, 'utf8');
    const args = ['release', 'create', tag, '--title', pre ? `${tag} (beta)` : tag, '--notes-file', file];
    run('gh', [...args, pre ? '--prerelease' : '--latest']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function publish(branch, v, body, pre = false) {
  const tag = `v${v}`;
  setVersion(v);
  git('add', '-A');
  commit(tag);
  git('tag', '-a', tag, '-m', tag);
  git('push', '-q', 'origin', branch);
  git('push', '-q', 'origin', tag);
  ghRelease(tag, body, pre);
  console.log(`== ${tag} subida a ${branch}`);
}

// ------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.action === 'rollback') {
    if (!opts.to) throw new Fail('Indica la versión: --to v2.6.0');
    git('fetch', '-q', '--tags');
    if (tryRun('git', ['rev-parse', '-q', '--verify', `refs/tags/${opts.to}`]).status !== 0) throw new Fail(`No existe la etiqueta ${opts.to}`);
    run('gh', ['workflow', 'run', 'deploy.yml', '-f', `stable_ref=${opts.to}`]);
    console.log(`Publicando ${opts.to} en la web estable. Se mantendrá hasta la próxima subida a main o actualización de datos.`);
    return waitLive(opts, SITE, opts.to.replace(/^v/, ''));
  }

  assertClean();
  git('fetch', '-q', 'origin');
  const start = gitOut('branch', '--show-current');
  try {
    if (opts.action === 'beta') {
      git('checkout', '-q', 'beta');
      git('pull', '-q', '--rebase', 'origin', 'beta');
      mergeKeep('origin/main'); // la beta siempre lleva las correcciones de la estable
      const notes = getNextNotes();
      if (!notes) throw new Fail('NEXT.md está vacío: escribe ahí las novedades de esta beta.');
      const cur = getVersion();
      const m = cur.match(/^(\d+\.\d+\.\d+)-beta\.(\d+)$/);
      const v = m && !opts.bump ? `${m[1]}-beta.${Number(m[2]) + 1}` : `${stepVersion(cur, opts.bump || 'minor')}-beta.1`;
      checks(opts);
      publish('beta', v, notes, true);
      await waitLive(opts, `${SITE}beta/`, v);
    } else if (opts.fromBeta) {
      // 1) la beta recoge lo último de main, 2) main avanza hasta la beta, 3) versión estable
      git('checkout', '-q', 'beta');
      git('pull', '-q', '--rebase', 'origin', 'beta');
      mergeKeep('origin/main');
      git('push', '-q', 'origin', 'beta');
      const notes = getNextNotes();
      if (!notes) throw new Fail('NEXT.md está vacío: no hay novedades que publicar.');
      const cur = getVersion();
      const m = cur.match(/^(\d+\.\d+\.\d+)-beta\.\d+$/);
      const v = m ? m[1] : stepVersion(cur, 'minor');
      git('checkout', '-q', 'main');
      git('pull', '-q', '--rebase', 'origin', 'main');
      git('merge', '-q', '--ff-only', 'beta');
      addChangelogEntry(v, notes);
      clearNextNotes();
      checks(opts);
      publish('main', v, notes);
      git('checkout', '-q', 'beta');
      git('merge', '-q', '--ff-only', 'main');
      git('push', '-q', 'origin', 'beta');
      await waitLive(opts, SITE, v);
    } else {
      if (!opts.notes.length) throw new Fail('Indica qué cambia: --notes "Corregido: ..."');
      git('checkout', '-q', 'main');
      git('pull', '-q', '--rebase', 'origin', 'main');
      const v = stepVersion(getVersion(), opts.bump || 'patch');
      const body = opts.notes.map((n) => `- ${n}`).join('\n');
      addChangelogEntry(v, body);
      checks(opts);
      publish('main', v, body);
      // Si la beta no tiene nada pendiente, avanza con la estable para que las dos webs coincidan.
      if (tryRun('git', ['merge-base', '--is-ancestor', 'origin/beta', 'main']).status === 0) {
        git('push', '-q', 'origin', 'main:beta');
        console.log('   beta puesta al día');
      }
      await waitLive(opts, SITE, v);
    }
  } finally {
    // Vuelve a la rama de partida si se puede (si algo falló, deja la copia como esté para revisarla).
    if (start && start !== gitOut('branch', '--show-current') && !gitOut('status', '--porcelain')) {
      tryRun('git', ['checkout', '-q', start]);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Fail ? `ERROR: ${e.message}` : e);
  process.exit(1);
});
