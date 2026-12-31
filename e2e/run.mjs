import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, say } from '../scripts/lib.mjs';
import { journeys } from './journeys.mjs';

const OUT = join(ROOT, 'web-test-report'), PHONE = { width: 390, height: 844 };
async function browser() {
  const path = process.env.LIFEORA_BROWSER;
  for (const o of path ? [{ executablePath: path }] : [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) try { return await chromium.launch(o); } catch (e) { if (path) throw e; }
  throw new Error('This test needs Google Chrome. Install it from https://www.google.com/chrome and run npm run test:web again.');
}
/** One person with their own browser. */
export class Person {
  constructor(world, name, page, errors) { Object.assign(this, { world, name, page, errors }); }
  async open(path) { await this.page.goto(this.world.app + path); await this.quiet(); }
  /** Waits until the page has stopped loading. */
  async quiet() { await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await this.page.waitForTimeout(80); }
  /** Anything on screen that can be pressed. An exact name wins over one that only starts with it. */
  pressable(name) { const p = this.page; return ['button', 'link', 'radio', 'tab', 'checkbox', 'switch'].map((r) => p.getByRole(r, { name })).reduce((a, b) => a.or(b)).filter({ visible: true }); }
  async find(name, n = 0) {
    if (name instanceof RegExp) return this.pressable(name).nth(n);
    const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), full = this.pressable(new RegExp(`^${safe}$`)), begins = this.pressable(new RegExp(`^${safe}`));
    for (let i = 0; i < 70; i++) { if (await full.count() > n) return full.nth(n); if (i > 3 && await begins.count() > n) return begins.nth(n); await this.page.waitForTimeout(100); }
    throw new Error(`"${name}" was not on the screen`);
  }
  async tap(name, n = 0) { await (await this.find(name, n)).click(); await this.quiet(); }
  async has(name) { return (await this.pressable(name).count()) > 0; }
  async fill(label, value, n = 0) { await this.page.getByLabel(label, { exact: typeof label === 'string' }).filter({ visible: true }).nth(n).fill(value); }
  async see(text) { await this.page.getByText(text).filter({ visible: true }).first().waitFor(); }
  async gone(text) { await this.page.getByText(text).filter({ visible: true }).first().waitFor({ state: 'hidden' }); }
  async at(re) { await this.page.waitForURL(re); await this.quiet(); }
  /** Asks the server directly, to check what was really stored. */
  async api(method, path, body) { const token = await this.page.evaluate(() => Object.entries(localStorage).find(([k]) => /token/.test(k))?.[1]?.replace(/"/g, '')); const r = await fetch(this.world.server + path, { method, headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; }
  async words() { return (await this.page.locator('body').innerText().catch(() => '')).replace(/[\uE000-\uF8FF]/g, '').replace(/\n+/g, ' | ').slice(0, 1500); }
}
let count = 0;
export async function run(world) {
  mkdirSync(OUT, { recursive: true });
  const b = await browser(), list = journeys.filter((j) => !world.only || world.only.toLowerCase().split(',').some((x) => j.name.toLowerCase().includes(x.trim()))), results = [];
  const make = async (j, name, { size = PHONE, smart = false } = {}) => {
    const c = await b.newContext({ viewport: size, timezoneId: 'Australia/Brisbane', locale: 'en-AU', reducedMotion: 'reduce' }), page = await c.newPage(), errors = []; page.setDefaultTimeout(7000);
    if (smart) await page.route(`${world.server}/**`, (r) => r.continue({ url: r.request().url().replace(world.server, world.smart) }));
    page.on('pageerror', (e) => errors.push(`crash: ${String(e).slice(0, 200)}`)); const gone = new Set(); page.on('response', (r) => { const path = new URL(r.url()).pathname; if (r.request().method() === 'DELETE') gone.add(path); if (r.status() === 404 && gone.has(path)) return;   /* the page of something just deleted */ if (r.status() >= 500 || (r.status() >= 400 && !j.refuses)) errors.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    const p = new Person(smart ? { ...world, server: world.smart } : world, name, page, errors); j.people.push(p); return p;
  };
  /** Someone new, signed in through the real screens. */
  const join_ = async (j, name, o = {}) => {
    const p = await make(j, name, o), to = o.to ?? `${name.toLowerCase()}${++count}@example.com`; p.to = to;
    await p.open('/'); await p.fill('Phone number or email', to); await p.tap('Send me a code');
    const key = to.includes('@') ? to : `+61${to.replace(/\D/g, '').replace(/^0/, '')}`; for (let i = 0; i < 50 && !world.codes.has(key); i++) await page_wait(p, 100);
    await p.fill('Code', world.codes.get(key) ?? 'none'); await p.page.getByRole('checkbox').click(); await p.tap('Continue');
    if (!o.setup) { await p.api('PATCH', '/me', { name, country: 'AU', currency: 'AUD', timeZone: 'Australia/Brisbane', modules: ['plan', 'chores', 'food', 'money', 'split', 'health', 'pregnancy', 'children', 'people', 'journal'], setupDone: true, ...o.me }); await p.open('/'); }
    return p;
  };
  const page_wait = (p, n) => p.page.waitForTimeout(n);
  const queue = [...list], work = async () => {
    for (let j; (j = queue.shift());) {
      j.people = []; const from = Date.now(); let error = null, step = '';
      const tools = { join: (n, o) => join_(j, n, o), make: (n, o) => make(j, n, o), step: (s) => { step = s; }, world };
      try { await Promise.race([j.go(tools), new Promise((_, no) => setTimeout(() => no(new Error('took too long')), (j.seconds ?? 90) * 1000).unref())]); const e = j.people.flatMap((p) => p.errors); if (e.length) throw new Error(`Errors behind the screen: ${[...new Set(e)].join('; ')}`); } catch (e) { error = String(e.message ?? e).split('\n').filter((l) => l.trim()).slice(0, 4).join(' ').slice(0, 500); }
      if (error) for (const [n, p] of j.people.entries()) { const f = `${j.name.replace(/\W+/g, '-').toLowerCase()}-${n + 1}.png`; await p.page.screenshot({ path: join(OUT, f) }).catch(() => {}); error += `\n      ${p.name} saw (${f}, ${p.page.url().replace(world.app, '')}): ${(await p.words()).slice(0, process.env.LIFEORA_LONG ? 1500 : 300)}${p.errors.length ? `\n      behind the screen: ${[...new Set(p.errors)].join('; ')}` : ''}`; }
      results.push({ name: j.name, ok: !error, error, step }); say(`${error ? 'FAIL' : 'Pass'}  ${j.name} (${Math.round((Date.now() - from) / 1000)} s)${error ? `\n      at "${step}": ${error}` : ''}`);
      for (const p of j.people) await p.page.context().close().catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.LIFEORA_AT_ONCE ?? 4) }, work)); await b.close();
  const bad = results.filter((r) => !r.ok); if (world.faults.length) say(`\nThe server had ${world.faults.length} unexpected errors:\n${[...new Set(world.faults)].slice(0, 10).join('\n')}`);
  say(`\n${results.length - bad.length} of ${results.length} journeys passed.${bad.length ? ' Pictures of the failures are in web-test-report.' : ''}`);
  writeFileSync(join(OUT, 'result.json'), JSON.stringify(results, null, 1)); return !bad.length && !world.faults.length;
}
