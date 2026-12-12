/**
 * One build of the app, through five screens, with the API answered from
 * fixtures.cjs. Usage: node screens.cjs <legacy|v3> <port>. Run by
 * check.cjs, which starts the dev servers and compares the two builds.
 * Every request that is not a GET is refused; nothing leaves this machine.
 */
const { chromium } = require('playwright');
const F = require('./fixtures.cjs');
const OUT = process.env.V3_PARITY_OUT || require('path').join(__dirname, 'out');
require('fs').mkdirSync(OUT, { recursive: true });
const MODE = process.argv[2]; // legacy | v3
const PORT = process.argv[3];
const API = 'https://1ldu4adn0l.execute-api.ap-south-1.amazonaws.com';
const v3 = MODE === 'v3';
const env = (data, extra = {}) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ data, ...extra }) });
const calls = [];
function answer(url) {
  const u = new URL(url); const p = u.pathname; const q = u.searchParams;
  let m;
  if (p === '/scenarios') {
    if (!v3) return env(F.S.map((s) => F.legacyScenario(s)));
    const rows = F.S.filter((s) => (q.get('status') === 'DRAFT' ? !s.pub : s.pub)).map((s) => F.v3Scenario(s));
    return env(rows, { count: rows.length, next: null });
  }
  if ((m = p.match(/^\/scenarios\/([^/]+)$/))) {
    const s = F.S.find((x) => x.id === decodeURIComponent(m[1]));
    return env(v3 ? F.v3Scenario(s, true) : F.legacyScenario(s));
  }
  if (p === '/landing-pages') {
    if (!v3) return env(F.L.map((x) => F.legacyPage(x)));
    const rows = F.L.filter((x) => (q.get('status') === 'DRAFT' ? !x.pub : x.pub)).map((x) => F.v3Page(x));
    return env(rows, { count: rows.length, next: null });
  }
  if ((m = p.match(/^\/landing-pages\/([^/]+)$/))) {
    const x = F.L.find((y) => y.id === decodeURIComponent(m[1]));
    return env(v3 ? F.v3Page(x, true) : F.legacyPage(x));
  }
  return env([], { count: 0, next: null });
}
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  await page.route('**/*', async (route) => {
    const req = route.request(); const url = req.url();
    if (req.method() !== 'GET' && req.method() !== 'OPTIONS') return route.abort();
    const apiBase = `http://localhost:${PORT}/api`;
    if (url.startsWith(apiBase + '/') || url.startsWith(API)) {
      const real = url.startsWith(apiBase) ? 'https://api.local' + url.slice(apiBase.length) : url;
      calls.push(new URL(real).pathname + new URL(real).search.replace(/[?&](actor|role|_w|viewer|owner)=[^&]*/g, ''));
      return route.fulfill(answer(real));
    }
    if (/\.(png|jpe?g|webp|svg)(\?|$)/.test(url) && !url.startsWith(`http://localhost:${PORT}`)) {
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="#e8e0f0"/></svg>' });
    }
    if (url.startsWith('https://previews.example.test/')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="#dde"/></svg>' });
    if (!url.startsWith(`http://localhost:${PORT}`)) return route.fulfill({ status: 404, body: '' });
    return route.continue();
  });
  await page.addInitScript((alice) => {
    const u = { role: 'Admin', UserEMailID: alice, UserName: 'Alice Example', email: alice };
    localStorage.setItem('voisshield_active_user', JSON.stringify(u));
    localStorage.setItem('voisshield_current_user', JSON.stringify(u));
  }, F.ALICE);
  const result = {};
  const go = async (path, wait) => { await page.goto(`http://localhost:${PORT}${path}`); if (wait) await page.getByText(wait).first().waitFor({ timeout: 15000 }); await page.waitForTimeout(1200); };
  const cards = async (sel) => page.$$eval(sel, (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).sort());

  // 1. Scenarios gallery
  await go('/create-scenario', 'Invoice overdue');
  result.scenarios = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  await page.screenshot({ path: `${OUT}/${MODE}-1-scenarios.png` });
  // 2. Details of someone else's scenario, then its email
  await page.getByText('Invoice overdue').first().click();
  await page.getByText('Preview Email Body').first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  result.details = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  await page.getByText('Preview Email Body').first().click();
  await page.waitForTimeout(1200);
  const frames = page.frames().map((f) => f.url());
  let emailShown = '';
  for (const f of page.frames()) { try { const t = await f.evaluate(() => document.body?.innerText || ''); if (t.includes('please review')) emailShown = t.replace(/\s+/g, ' ').trim(); } catch {} }
  result.emailPreview = emailShown || ((await page.locator('body').innerText()).includes('please review') ? 'in page' : '');
  await page.screenshot({ path: `${OUT}/${MODE}-2-details-email.png` });

  // 3. Landing page catalogue
  await go('/landing-page-catalogue', 'HR portal');
  result.landing = await cards('[data-testid="landing-card"]');
  await page.screenshot({ path: `${OUT}/${MODE}-3-landing.png` });

  // 4. Start New Campaign, step 1
  await go('/start-campaign', 'Invoice overdue');
  result.startCampaign = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  await page.screenshot({ path: `${OUT}/${MODE}-4-start-campaign.png` });

  // 5. Editor opened on Alice's published scenario
  await go('/new-scenario?edit=SC-00003', null);
  await page.waitForTimeout(3000);
  result.editorInputs = await page.$$eval('input, textarea', (els) => els.map((e) => e.value).filter((v) => v && v.length > 1).sort());
  await page.screenshot({ path: `${OUT}/${MODE}-5-editor.png` });

  result.errors = errors;
  result.calls = [...new Set(calls)].sort();
  require('fs').writeFileSync(`${OUT}/${MODE}.json`, JSON.stringify(result, null, 1));
  console.log(MODE, 'done; page errors:', errors.length);
  await browser.close();
})().catch((e) => { console.error(MODE, 'FAILED', e.message); process.exit(1); });
