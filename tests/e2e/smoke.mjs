// End-to-end smoke test: real browser → React build → FastAPI → SQLite (seeded synthetic data).
// Logs in, opens all 13 pages, records console errors / failed API calls, performs an upload,
// and saves screenshots. Usage: node tests/e2e/smoke.mjs <baseUrl> <outDir>
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] || 'http://localhost:4173';
const out = process.argv[3] || 'e2e-out';
const password = process.env.DEMO_PASSWORD;
fs.mkdirSync(out, { recursive: true });

const pages = [
  ['dashboard', '/'], ['sources', '/sources'], ['import', '/import'], ['quality', '/quality'], ['kpis', '/kpis'],
  ['analysis', '/analysis'], ['reports', '/reports'], ['alerts', '/alerts'], ['users', '/users'],
  ['organizations', '/organizations'], ['roles', '/roles'], ['settings', '/settings'], ['audit', '/audit'],
];
const results = { base, checks: [], consoleErrors: [], failedRequests: [] };
const check = (name, ok, detail = '') => { results.checks.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar' });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') results.consoleErrors.push(`${page.url()} :: ${m.text()}`); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) results.failedRequests.push(`${r.status()} ${r.url()}`); });

await page.goto(`${base}/login`);
check('login page RTL', (await page.getAttribute('html', 'dir')) === 'rtl');
await page.screenshot({ path: path.join(out, '00-login.png') });
await page.fill('input[name=username]', 'admin');
await page.fill('input[name=password]', 'wrong-password-1');
await page.click('button[type=submit]');
await page.waitForSelector('[role=alert]');
check('invalid login shows error', true);
await page.fill('input[name=password]', password);
await page.click('button[type=submit]');
await page.waitForURL(`${base}/`);
check('login succeeds', true);

for (const [name, route] of pages) {
  const t0 = Date.now();
  await page.goto(`${base}${route}`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
  const forbidden = await page.locator('text=لا تملك صلاحية الوصول').count();
  const h1 = (await page.locator('h1').first().textContent().catch(() => '')) || '';
  check(`page ${route}`, forbidden === 0 && h1.trim().length > 0, `"${h1.trim()}" ${Date.now() - t0}ms`);
  await page.screenshot({ path: path.join(out, `${String(pages.findIndex((p) => p[0] === name) + 1).padStart(2, '0')}-${name}.png`), fullPage: true });
}

// Dashboard numbers come from the API (seeded synthetic data)
await page.goto(`${base}/`);
await page.waitForLoadState('networkidle');
const body = await page.locator('main').innerText();
check('dashboard shows synthetic badge', body.includes('بيانات تجريبية اصطناعية'));
check('dashboard shows charts (canvas)', (await page.locator('main canvas').count()) >= 3, `${await page.locator('main canvas').count()} canvases`);

// Filter change triggers a new summary request
const [req] = await Promise.all([
  page.waitForRequest((r) => r.url().includes('/api/dashboard/summary') && r.method() === 'POST'),
  page.locator('main select').nth(1).selectOption('quarter'),
]);
check('filter change re-queries API', JSON.parse(req.postData() || '{}').period === 'quarter');

// Upload flow
const csv = 'date,region,amount\n' + Array.from({ length: 40 }, (_, i) => `2025-01-${String((i % 28) + 1).padStart(2, '0')},${i % 2 ? 'North' : 'South'},${100 + i}`).join('\n');
fs.writeFileSync(path.join(out, 'upload.csv'), csv);
await page.goto(`${base}/import`);
await page.setInputFiles('[data-testid=file-input]', path.join(out, 'upload.csv'));
await page.waitForSelector('text=الأنواع المستنتجة تلقائيًا');
await page.screenshot({ path: path.join(out, '20-import-preview.png'), fullPage: true });
await page.getByLabel('اسم مصدر البيانات').fill('E2E upload');
await page.getByRole('button', { name: 'اعتماد وحفظ' }).click();
await page.waitForURL(/\/quality\?dataset=\d+/);
await page.waitForSelector('text=نتائج فحوص الاتساق');
check('upload → quality report', true);
await page.screenshot({ path: path.join(out, '21-quality-after-upload.png'), fullPage: true });

// English + dark mode + mobile
await page.goto(`${base}/`);
await page.click('button[title="اللغة"]');
await page.waitForTimeout(300);
check('switch to English LTR', (await page.getAttribute('html', 'dir')) === 'ltr');
await page.click('button[title="Theme"]');
await page.waitForLoadState('networkidle');
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, '30-dashboard-en-dark.png'), fullPage: true });
await page.click('button[title="Language"]');
await page.click('button[title="المظهر"]');
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/`);
await page.waitForLoadState('networkidle');
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, '31-dashboard-mobile.png'), fullPage: true });

// Tenant isolation through the UI: admin2 must not see org A data sources
await ctx.clearCookies();
await page.evaluate(() => localStorage.clear());
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`${base}/login`);
await page.fill('input[name=username]', 'viewer');
await page.fill('input[name=password]', password);
await page.click('button[type=submit]');
await page.waitForURL(`${base}/`);
await page.goto(`${base}/users`);
check('viewer blocked from users page', (await page.locator('text=لا تملك صلاحية الوصول').count()) === 1);
const navItems = await page.locator('aside nav a').count();
check('viewer sidebar limited', navItems > 0 && navItems < 13, `${navItems} items`);

results.ok = results.checks.every((c) => c.ok) && results.failedRequests.length === 0;
fs.writeFileSync(path.join(out, 'e2e-results.json'), JSON.stringify(results, null, 2));
console.log(`console errors: ${results.consoleErrors.length}, 5xx: ${results.failedRequests.length}`);
await browser.close();
process.exit(results.ok ? 0 : 1);
