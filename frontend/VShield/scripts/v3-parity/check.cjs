/**
 * V3 parity check: do the screens look and read the same on the V3 API as on
 * today's API? (docs/v3-wiring-status.md)
 *
 * Starts two dev servers (today's build, and one built with
 * VITE_CONTENT_MODEL=v3), drives each through the same five screens with the
 * same records (fixtures.cjs: today's API shape and the V3 shape), and
 * compares what each screen shows (its text, the editor's fields) and its
 * screenshot. Run from frontend/VShield:  node scripts/v3-parity/check.cjs
 * Needs the pre-installed Chromium and Playwright. Exit code 1 on a
 * difference in text; pixel differences are reported (a preview picture is
 * expected to differ from a live drawing).
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.env.V3_PARITY_OUT || path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const servers = [];
const start = (port, env) => {
  // vite itself, not through npx, so stopping it stops the server
  const root = path.join(__dirname, '..', '..');
  const child = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort'], {
    cwd: root, env: { ...process.env, ...env }, stdio: 'ignore',
  });
  servers.push(child);
};
const stop = () => servers.forEach((s) => s.kill());
process.on('exit', stop);

(async () => {
  start(5181, { VITE_CONTENT_MODEL: '' });
  start(5182, { VITE_CONTENT_MODEL: 'v3' });
  await new Promise((r) => setTimeout(r, 8000));
  const run = (mode, port) => new Promise((ok, fail) => {
    const c = spawn('node', [path.join(__dirname, 'screens.cjs'), mode, String(port)], { stdio: 'inherit', env: { ...process.env, V3_PARITY_OUT: OUT } });
    c.on('exit', (code) => (code ? fail(new Error(`${mode} failed`)) : ok()));
  });
  await Promise.all([run('legacy', 5181), run('v3', 5182)]);
  const a = JSON.parse(fs.readFileSync(path.join(OUT, 'legacy.json')));
  const b = JSON.parse(fs.readFileSync(path.join(OUT, 'v3.json')));
  let same = true;
  for (const k of Object.keys(a)) {
    if (k === 'calls') continue;
    const ok = JSON.stringify(a[k]) === JSON.stringify(b[k]);
    same = same && ok;
    console.log(`${ok ? 'same     ' : 'DIFFERENT'} ${k}`);
  }
  execFileSync('node', [path.join(__dirname, 'pixels.cjs')], { stdio: 'inherit', env: { ...process.env, V3_PARITY_OUT: OUT } });
  stop();
  process.exit(same ? 0 : 1);
})().catch((e) => { console.error(e.message); stop(); process.exit(1); });
