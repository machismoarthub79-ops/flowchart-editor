// Render every fixture, print findings, save screenshots + exports.
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.env.E2E_OUT ?? path.join(here, '../../.e2e-out');
mkdirSync(out, { recursive: true });
const settings = {
  layoutDirection: 'TB',
  gridSnap: true,
  exportScale: 1,
  exportBackground: 'paper',
  pdfPageSize: 'fit',
  theme: 'auto',
  showConfidenceMarks: true,
};
const browser = await chromium.launch();
let bad = 0;
for (const f of readdirSync(path.join(here, '../fixtures')).filter((n) =>
  n.endsWith('.diagram.json'),
)) {
  const name = f.replace('.diagram.json', '');
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(pathToFileURL(path.join(here, 'harness.html')).href);
  await page.evaluate(
    ([t, s]) => window.postMessage({ type: 'init', version: 1, text: t, settings: s }, '*'),
    [readFileSync(path.join(here, '../fixtures', f), 'utf8'), settings],
  );
  await page.waitForSelector('.dg-node');
  await page.waitForTimeout(800);
  const findings = await page.evaluate(
    () => window.__sent.filter((m) => m.type === 'checks').pop()?.items ?? [],
  );
  console.log(
    `\n== ${name}: ${await page.locator('.dg-node').count()} nodes, ${await page.locator('.dg-edge').count()} edges, ${findings.length} findings`,
  );
  for (const i of findings) console.log(`  [${i.id}] ${i.message}`);
  if (errs.length) {
    bad++;
    console.log('  PAGE ERRORS', errs);
  }
  await page.screenshot({ path: path.join(out, `${name}-editor.png`) });
  await page.evaluate(() =>
    window.postMessage({ type: 'command', command: 'export', kind: 'png' }, '*'),
  );
  await page.waitForFunction(() =>
    window.__sent.some((m) => m.type === 'exportResult' || m.type === 'exportError'),
  );
  const r = await page.evaluate(() =>
    window.__sent.find((m) => m.type === 'exportResult' || m.type === 'exportError'),
  );
  if (r.type === 'exportResult')
    writeFileSync(path.join(out, `${name}-export.png`), Buffer.from(r.base64, 'base64'));
  else {
    bad++;
    console.log('  EXPORT ERROR', r.message);
  }
  await page.evaluate(() =>
    window.postMessage({ type: 'command', command: 'export', kind: 'svg' }, '*'),
  );
  await page.waitForFunction(() =>
    window.__sent.some((m) => m.type === 'exportResult' && m.kind === 'svg'),
  );
  const svg = Buffer.from(
    await page.evaluate(() => window.__sent.find((m) => m.kind === 'svg').base64),
    'base64',
  ).toString();
  const hops = (svg.match(/ A5,5 0 0 [01] /g) ?? []).length;
  const crossFinding = findings.find((i) => i.id === 'crossings');
  console.log(
    `  hops drawn in SVG: ${hops}; crossings finding: ${crossFinding ? crossFinding.message.slice(0, 90) : 'none'}`,
  );
  const drawn = Number(/\((\d+) drawn as hops\)/.exec(crossFinding?.message ?? '')?.[1] ?? 0);
  if (drawn !== hops) {
    bad++;
    console.log(`  MISMATCH: ${drawn} crossings reported as hops but ${hops} arcs in SVG`);
  }
  writeFileSync(path.join(out, `${name}-export.svg`), svg);
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
