// Webview e2e: renders fixtures in headless Chromium, drags, edits, exports.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.env.E2E_OUT ?? path.join(here, '../../.e2e-out');
mkdirSync(out, { recursive: true });
const fixture = readFileSync(path.join(here, '../fixtures/order.diagram.json'), 'utf8');

const settings = {
  layoutDirection: 'TB',
  gridSnap: true,
  exportScale: 2,
  exportBackground: 'paper',
  pdfPageSize: 'fit',
  theme: 'auto',
  showConfidenceMarks: true,
};
let failures = 0;
const ok = (c, m) => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`);
  if (!c) failures++;
};

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1200, height: 800 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
await page.goto(pathToFileURL(path.join(here, 'harness.html')).href);
await page.evaluate(
  ([text, settings]) => window.postMessage({ type: 'init', version: 1, text, settings }, '*'),
  [fixture, settings],
);
await page.waitForSelector('[data-id="n3"]');
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(out, 'editor.png') });

ok((await page.locator('.dg-node').count()) === 8, '8 nodes rendered');
ok((await page.locator('.dg-edge').count()) === 8, '8 edges rendered');
const checks = await page.evaluate(() => window.__sent.filter((m) => m.type === 'checks').pop());
ok(!!checks, 'checks message sent');
console.log('findings:', JSON.stringify(checks?.items.map((i) => i.message)));
ok(
  !checks?.items.some((i) => ['slanted', 'overlap', 'through-box', 'stacked'].includes(i.id)),
  'no slanted/overlap/through-box/stacked findings after auto layout',
);

// drag n7 -> pinned edit
const box = await page.locator('[data-id="n7"]').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 20, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(300);
const edit = await page.evaluate(() => window.__sent.filter((m) => m.type === 'edit').pop());
const doc = edit && JSON.parse(edit.text);
const n7 = doc?.nodes.find((n) => n.id === 'n7');
ok(
  n7?.pinned === true && n7.x % 4 === 0 && n7.y % 4 === 0,
  `drag pins n7 on 4px grid (${n7?.x},${n7?.y})`,
);
ok(
  doc &&
    !doc.nodes.find((n) => n.id === 'n1').pinned &&
    doc.nodes.find((n) => n.id === 'n1').x === undefined,
  'unpinned nodes carry no coordinates',
);

// inline edit via double click
await page.locator('[data-id="n4"]').dblclick();
await page.waitForSelector('.dg-inline');
await page.fill('.dg-inline', 'Reserve stock');
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
const edit2 = await page.evaluate(() => window.__sent.filter((m) => m.type === 'edit').pop());
ok(
  JSON.parse(edit2.text).nodes.find((n) => n.id === 'n4').label === 'Reserve stock',
  'inline label edit committed',
);

// delete
await page.locator('[data-id="n5"]').click();
await page.keyboard.press('Delete');
await page.waitForTimeout(200);
const edit3 = await page.evaluate(() => window.__sent.filter((m) => m.type === 'edit').pop());
const d3 = JSON.parse(edit3.text);
ok(
  !d3.nodes.some((n) => n.id === 'n5') &&
    !d3.edges.some((e) => e.source === 'n5' || e.target === 'n5'),
  'delete removes node + its edges',
);

await page.screenshot({ path: path.join(out, 'editor-after.png') });

// exports
const exp = async (kind) => {
  await page.evaluate(
    (k) => window.postMessage({ type: 'command', command: 'export', kind: k }, '*'),
    kind,
  );
  await page.waitForFunction(
    (k) =>
      window.__sent.some(
        (m) => (m.type === 'exportResult' || m.type === 'exportError') && m.kind === k,
      ),
    kind,
    { timeout: 20000 },
  );
  return page.evaluate((k) => window.__sent.filter((m) => m.kind === k).pop(), kind);
};
for (const kind of ['svg', 'png', 'pdf']) {
  const r = await exp(kind);
  if (r.type === 'exportError') {
    ok(false, `${kind} export: ${r.message}`);
    continue;
  }
  const buf = Buffer.from(r.base64, 'base64');
  writeFileSync(path.join(out, `export.${kind}`), buf);
  if (kind === 'svg') {
    const s = buf.toString('utf8');
    ok(
      s.includes('role="img"') && /<title[^>]*>Order approval/.test(s) && s.includes('<desc'),
      'svg has role=img, <title>, <desc>',
    );
    ok(
      !/var\(--vscode/.test(s) && !s.includes('<input') && !s.includes('data-handle'),
      'svg has no editor UI / CSS variables',
    );
  }
  if (kind === 'png')
    ok(
      buf.subarray(1, 4).toString() === 'PNG' && buf.length > 5000,
      `png valid (${buf.length} bytes)`,
    );
  if (kind === 'pdf')
    ok(
      buf.subarray(0, 5).toString() === '%PDF-' && buf.length > 2000,
      `pdf valid (${buf.length} bytes)`,
    );
}
ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
await browser.close();
process.exit(failures ? 1 : 0);
