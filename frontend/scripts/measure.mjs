// 4-state freeze measurement. Usage: node scripts/measure.mjs <baseUrl> [minutesPerState]
import { chromium } from 'playwright';
const BASE = process.argv[2] || 'http://localhost:4200';
const MIN = +(process.argv[3] || 2) * 60000;

const browser = await chromium.launch({ channel: 'chrome', args: ['--no-proxy-server', '--proxy-bypass-list=*'] });
const page = await browser.newPage();
let reqCount = 0;
page.on('request', () => reqCount++);
await page.addInitScript(() => {
  window.__lt = { count: 0, total: 0 };
  new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__lt.count++; window.__lt.total += e.duration; } })
    .observe({ entryTypes: ['longtask'] });
});

async function state(name, fn, ms = MIN) {
  reqCount = 0;
  await page.evaluate(() => { window.__lt = { count: 0, total: 0 }; });
  const t0 = Date.now();
  if (fn) await fn();
  // sample every 10s
  const samples = [];
  while (Date.now() - t0 < ms) {
    await page.waitForTimeout(10000);
    const m = await page.evaluate(() => ({ lt: window.__lt, mem: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1 }));
    samples.push(m);
    console.log(`  [${name}] ${Math.round((Date.now() - t0) / 1000)}s longtasks=${m.lt.count}(${Math.round(m.lt.total)}ms) heap=${m.mem}MB reqs=${reqCount}`);
  }
  const last = samples[samples.length - 1] || { lt: { count: 0, total: 0 }, mem: -1 };
  console.log(`RESULT ${name}: longtasks=${last.lt.count} longtaskMs=${Math.round(last.lt.total)} heapMB=${last.mem} requests=${reqCount} perMin=${Math.round(reqCount / (ms / 60000))}`);
  return last;
}

await page.goto(BASE, { waitUntil: 'commit', timeout: 60000 });
// demo login
const demoBtn = page.locator('a:has-text("Demo Login"), button:has-text("Demo")').first();
if (await demoBtn.count()) { await demoBtn.click(); await page.waitForTimeout(5000); }
console.log('logged in, url=', page.url());

// (a) dashboard idle
await page.locator('a:has-text("Dashboard")').first().click(); await page.waitForTimeout(3000);
await state('a-dashboard', null);

// (b) upload small CSV via analyzer
await page.locator('a:has-text("CSV Analyzer")').first().click(); await page.waitForTimeout(2000);
await page.locator('input[type=file]').first().setInputFiles({ name: 't.csv', mimeType: 'text/csv', buffer: Buffer.from('id,name,amount\n' + Array.from({ length: 1000 }, (_, i) => `${i},u${i},${i * 1.5}`).join('\n')) });
await page.waitForTimeout(4000);
await state('b-csv-uploaded', null);

// (c) assistant idle
await page.locator('a:has-text("AI Assistant")').first().click(); await page.waitForTimeout(2000);
await state('c-assistant-idle', null);

// (d) ask one question then idle
await page.locator('input.input').last().fill('Summarize my data');
await page.locator('button:has(app-icon[name="send"])').first().click().catch(() => page.keyboard.press('Enter'));
await page.waitForTimeout(5000);
await state('d-after-ai-question', null);

await browser.close();
