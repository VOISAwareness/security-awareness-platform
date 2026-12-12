/** Pixel comparison of the two builds' screenshots (run by check.cjs). */
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.env.V3_PARITY_OUT || require('path').join(__dirname, 'out');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  for (const n of ['1-scenarios', '2-details-email', '3-landing', '4-start-campaign', '5-editor']) {
    const a = fs.readFileSync(`${OUT}/legacy-${n}.png`).toString('base64');
    const c = fs.readFileSync(`${OUT}/v3-${n}.png`).toString('base64');
    const r = await p.evaluate(async ([a, c]) => {
      const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = 'data:image/png;base64,' + s; });
      const [x, y] = await Promise.all([load(a), load(c)]);
      const draw = (i) => { const k = new OffscreenCanvas(i.width, i.height).getContext('2d'); k.drawImage(i, 0, 0); return k.getImageData(0, 0, i.width, i.height).data; };
      const d1 = draw(x), d2 = draw(y); let n = 0;
      for (let i = 0; i < d1.length; i += 4) if (Math.abs(d1[i] - d2[i]) + Math.abs(d1[i + 1] - d2[i + 1]) + Math.abs(d1[i + 2] - d2[i + 2]) > 60) n++;
      return { n, pct: (100 * n / (x.width * x.height)).toFixed(2) };
    }, [a, c]);
    console.log(n, r.n === 0 ? 'identical' : `${r.n} pixels differ (${r.pct}%)`);
  }
  await b.close();
})();
