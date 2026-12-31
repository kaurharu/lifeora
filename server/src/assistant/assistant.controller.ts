import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Req, StreamableFile } from '@nestjs/common';
import { AskInput, ASSISTANT_PARTS, ASSISTANT_START, AssistantSettings, EmailText, helpFor, languageOf, MemoryInput, newDose, PAID_ONLY, plain, safetyCheck, secretIn, wordingFor } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { z } from 'zod';
import { config } from '../config.js';
import { limitsOf } from '../limits.js';
import { Db, type Row, type Tx } from '../db.js';
import { EXPORTERS } from '../export.js';
import { fileType } from '../files.js';
import { Fail, Me, Needs, parse } from '../http.js';
import { open, seal } from '../seal.js';
import { type Brain, BrainError, costOf, type Said, type Use } from './brain.js';
import { claude } from './claude.js';
import { gemini } from './gemini.js';
import { openai } from './openai.js';
import { EMAIL, RECEIPT, RULES } from './prompt.js';
import { type Action, type Ask, doStep, linksIn, runTool, toMinor, toolsFor } from './tools.js';

export const BRAIN = 'BRAIN';
export const theBrain = (): Brain | null => {
  const a = config.assistant; if (!a.on) return null;
  if (a.service === 'claude') return a.claudeKey ? claude(a.claudeKey, a.model || 'claude-haiku-5-5') : null;
  if (a.service === 'openai') return a.openaiKey ? openai(a.openaiKey, a.model || 'gpt-6-luna') : null;
  return a.geminiKey ? gemini(a.geminiKey, a.model || 'gemini-3.1-flash-lite') : null;
};
const Allow = z.strictObject({ health: z.boolean(), money: z.boolean() }).partial();
const NAMES = { en: 'English', hi: 'Hindi in Devanagari', hinglish: 'Hinglish in Latin letters' } as Record<string, string>;
const Receipt = z.strictObject({ shop: z.string(), date: z.string().describe('YYYY-MM-DD, or empty if not printed'), currency: z.string().describe('Three-letter code, or empty if unclear'), items: z.array(z.strictObject({ name: z.string(), quantity: z.number(), unit: z.enum(['piece', 'g', 'kg', 'ml', 'litre', 'pack']), price: z.number() })) });
const Email = z.strictObject({ summary: z.string(), todos: z.array(z.strictObject({ title: z.string(), date: z.string().describe('YYYY-MM-DD or empty'), time: z.string().describe('HH:MM or empty') })), reply: z.string() });

EXPORTERS.assistantChat = async (t, me) => (await t.all('select sealed, created_at from assistant_turn where person_id = $1 order by created_at', me)).map((r) => { const x = open(r.sealed, me); return { said: x.ask, answer: x.answer, at: r.createdAt }; });
EXPORTERS.memories = async (t, me) => (await t.all('select sealed, created_at from memory where person_id = $1 order by created_at', me)).map((r) => ({ text: open(r.sealed, me), at: r.createdAt }));

interface Person { id: string; language: string; chatLanguage: string; country: string; currency: string; timeZone: string; style: string; name: string | null; interests: string[]; assistant: AssistantSettings & { allow?: z.infer<typeof Allow> } }

@Controller()
export class AssistantController {
  constructor(@Inject(Db) private readonly db: Db, @Inject(BRAIN) private readonly brain: Brain | null) {}
  get plan() { return this.brain?.service === 'gemini' ? config.assistant.plan : 'paid'; }
  get parts() { return ASSISTANT_PARTS.filter((p) => !config.assistant.off.includes(p)); }
  person(t: Tx, id: string) { return t.one<Person>('select id, language, chat_language, country, currency, time_zone, style, name, interests, assistant from person where id = $1', id) as Promise<Person>; }
  async agreed(t: Tx, id: string, c = 'assistant') { const r = await t.one('select granted, wording_version from consent where person_id = $1 and category = $2 order by id desc limit 1', id, c); return !!r?.granted && (c !== 'assistant' || r.wordingVersion === wordingFor(this.brain!.service, this.plan)); }
  blocked(p: Person) { return this.brain?.service === 'gemini' && this.plan === 'free' && PAID_ONLY.includes(p.country); }
  private fresh = (t: Tx, id: string) => t.run("delete from assistant_turn where person_id = $1 and (select max(created_at) from assistant_turn where person_id = $1) < now() - interval '24 hours'", id);
  private day = (p: Person) => DateTime.now().setZone(p.timeZone).toISODate()!;

  @Get('assistant') @Needs('own')
  see(@Me() me: Me) {
    return this.db.as(me.id, async (t) => {
      const p = await this.person(t, me.id); await this.fresh(t, me.id);
      const { allow, ...settings } = p.assistant, base = { settings: { ...ASSISTANT_START, ...settings }, allow: { health: false, money: false, ...allow } };
      if (!this.brain) return { on: false, ...base };
      const lim = await limitsOf(t), agreed = await this.agreed(t, me.id), used = (await t.one('select messages from assistant_use where person_id = $1 and day = $2', me.id, this.day(p)))?.messages ?? 0;
      const turns = agreed ? await t.all('select id, sealed, created_at from assistant_turn where person_id = $1 order by created_at', me.id) : [], acts = agreed ? await t.all('select * from assistant_action where person_id = $1 order by created_at', me.id) : [];
      return { on: true, service: this.brain.service, plan: this.plan, wording: wordingFor(this.brain.service, this.plan), blocked: this.blocked(p), agreed, remembers: await this.agreed(t, me.id, 'memory'), parts: this.parts, limit: lim.limits.chat, left: Math.max(0, lim.limits.chat - used), owner: lim.owner, ...base,
        turns: turns.map((r) => ({ id: r.id, at: r.createdAt, ...open(r.sealed, me.id), actions: acts.filter((a) => a.turnId === r.id).map((a) => this.shown(a, me.id)) })) };
    });
  }
  private shown(a: Row, me: string) { const { steps, ...x } = open(a.sealed, me) as Action; return { ...x, id: a.id, state: a.state === 'doing' ? 'waiting' : a.state }; }

  @Patch('assistant') @Needs('own')
  settings(@Me() me: Me, @Body() body: unknown) {
    const { allow, ...s } = parse(AssistantSettings.extend({ allow: Allow.optional() }), body);
    return this.db.as(me.id, async (t) => {
      const old = (await this.person(t, me.id)).assistant;
      await t.run('update person set assistant = $2 where id = $1', me.id, JSON.stringify({ ...old, ...s, allow: { ...old.allow, ...allow } }));
      // Taking a permission back also clears what was said while it was on.
      if ((allow?.health === false && old.allow?.health) || (allow?.money === false && old.allow?.money)) await t.run('delete from assistant_turn where person_id = $1', me.id);
      return { ok: true };
    });
  }
  @Delete('assistant/chat') @Needs('own')
  clear(@Me() me: Me) { return this.db.as(me.id, async (t) => { await t.run('delete from assistant_turn where person_id = $1', me.id); await t.run('delete from assistant_action where person_id = $1', me.id); return { ok: true }; }); }

  /** Agreement, place, daily limit and monthly limit, before anything is sent to the AI. Counts one message. */
  async allowed(t: Tx, me: string, count: boolean | 'cost' = true): Promise<Person> {
    if (!this.brain) throw new Fail('assistant_off');
    const p = await this.person(t, me);
    if (this.blocked(p)) throw new Fail('assistant_place');
    if (!(await this.agreed(t, me))) throw new Fail('consent_needed', 'assistant');
    if (!count) return p;
    const lim = await limitsOf(t);
    if (this.plan === 'paid' && (await t.one('select app.assistant_cost(0) as n'))!.n >= lim.monthly * 1e6) throw new Fail('assistant_month');
    if (count === 'cost') return p;                            // plans have their own limits, not the daily one
    if (lim.limits.chat < 1 || !(await t.run('insert into assistant_use (person_id, day, messages) values ($1, $2, 1) on conflict (person_id, day) do update set messages = assistant_use.messages + 1 where assistant_use.messages < $3', me, this.day(p), lim.limits.chat))) throw new Fail('assistant_day');
    return p;
  }
  private async paid(me: string, u: Use) { if (this.plan === 'paid') await this.db.as(me, (t) => t.one('select app.assistant_cost($1)', costOf(this.brain!.model, u))); }
  /** Gives a message back when the AI failed, so nobody loses one of a few. */
  refund(me: string) { return this.db.as(me, async (t) => { const p = await this.person(t, me); await t.run('update assistant_use set messages = greatest(messages - 1, 0) where person_id = $1 and day = $2', me, this.day(p)); }); }
  private why(e: unknown): string { if (e instanceof Fail) return e.code; if (e instanceof BrainError) { if (e.why !== 'refused') console.error('assistant', e.message); return { limit: 'assistant_busy', key: 'assistant_down', down: 'assistant_down', refused: 'assistant_refused' }[e.why]; } console.error('assistant', (e as Error)?.stack ?? e); return 'assistant_down'; }

  /**
   * One message. The answer arrives as lines of JSON: {text} pieces, {clear} when the words so far were not the
   * answer, and at the end {turn} or {error}.
   */
  @Post('assistant/ask') @Needs('own')
  async ask(@Me() me: Me, @Req() req: any, @Body() body: unknown) {
    const q = parse(AskInput, body), danger = safetyCheck(q.text);
    const ready = await this.db.as(me.id, async (t) => {
      const p = await this.allowed(t, me.id, !danger); await this.fresh(t, me.id);
      if (await t.one('select 1 from assistant_turn where id = $1', q.id)) throw new Fail('conflict');
      // Fixed help, never written by an AI. The message is not sent to the AI, now or as part of the chat later.
      if (danger) { const help = { kind: danger, ...helpFor(p.country) }; await t.insert('assistant_turn', { id: q.id, personId: me.id, sealed: seal({ ask: q.text, answer: '', links: [], help }, me.id) }); return { help }; }
      const memory = this.parts.includes('memory') && await this.agreed(t, me.id, 'memory'), allow = p.assistant.allow ?? {};
      const ask: Ask = { me, db: this.db, zone: p.timeZone, today: this.day(p), currency: p.currency, homes: await t.all<{ id: string; name: string }>('select h.id, h.name from household h join membership m on m.household_id = h.id where m.person_id = $1 order by m.joined_at', me.id), parts: new Set(this.parts), refs: new Map(), actions: [], seen: [],
        allow: { health: !!allow.health && await this.agreed(t, me.id, 'health'), money: !!allow.money, memory } };
      const memories = memory ? (await t.all('select sealed from memory where person_id = $1 order by created_at', me.id)).map((r) => open<string>(r.sealed, me.id)) : [];
      const before = (await t.all('select sealed from assistant_turn where person_id = $1 order by created_at desc limit 5', me.id)).reverse().map((r) => open(r.sealed, me.id)).filter((x) => !x.help && x.answer);
      return { p, ask, memories, before };
    });
    const out = new PassThrough(), send = (x: object) => { if (!out.destroyed) out.write(`${JSON.stringify(x)}\n`); };
    if ('help' in ready) { send({ turn: { id: q.id, ask: q.text, answer: '', links: [], help: ready.help, actions: [] } }); out.end(); return new StreamableFile(out, { type: 'application/x-ndjson' }); }
    const stop = new AbortController(), slow = setTimeout(() => stop.abort(), 90_000); req.raw?.socket?.once?.('close', () => stop.abort());
    void this.talk(me, q, ready, send, stop.signal).catch(async (e) => { await this.refund(me.id).catch(() => {}); send({ error: this.why(e) }); }).finally(() => { clearTimeout(slow); out.end(); });
    return new StreamableFile(out, { type: 'application/x-ndjson' });
  }

  private async talk(me: Me, q: { id: string; text: string }, { p, ask, memories, before }: { p: Person; ask: Ask; memories: string[]; before: Row[] }, send: (x: object) => void, signal: AbortSignal) {
    const now = DateTime.now().setZone(p.timeZone), tools = toolsFor(ask), use: Use = { input: 0, cached: 0, output: 0 };
    // Decided here, not by the AI. A message too short to tell keeps the language of the chat so far.
    const spoken = [q.text, ...before.map((x) => x.ask as string).reverse()].map(languageOf).find(Boolean) ?? p.chatLanguage, answerIn = NAMES[spoken] ?? 'English';
    const facts = { now: now.toFormat("cccc yyyy-MM-dd HH:mm"), nextDays: Array.from({ length: 8 }, (_, i) => now.plus({ days: i }).toFormat('cccc yyyy-MM-dd')).join(', '), timeZone: p.timeZone, currency: p.currency, yourName: p.assistant.name ?? 'Lifeora', person: (p.name ?? '').split(' ')[0], ...(p.interests?.length && { likes: p.interests }), style: p.style, answerIn, homes: ask.homes.map((h) => h.name), ...(memories.length && { theyAskedYouToRemember: memories }) };
    // Earlier messages go back as words only. Items are read again each time, so a removed permission counts at once.
    const said: Said[] = [...before.flatMap((x): Said[] => [{ who: 'person', text: x.ask }, { who: 'ai', text: `${plain(x.answer)}${x.offered ? ` (I showed a suggestion: ${x.offered})` : ''}` }]), { who: 'person', text: `<facts>${JSON.stringify(facts)}</facts>\n\n${q.text}` }];
    const known = () => `${q.text} ${before.map((x) => x.ask).join(' ')} ${memories.join(' ')} ${ask.seen.join(' ')}`;
    let answer = '', first = '';                                   // first: an answer in the wrong language, which is asked for once more
    try {
      for (let round = 0; ; round++) {
        let text = '', held = false;
        const r = await this.brain!.turn({ system: RULES, said, tools: round < 7 ? tools : [], signal, onText: (s) => { text += s; held ||= !!newDose(text, known()); if (!held) send({ text: s }); } });
        use.input += r.use.input; use.cached += r.use.cached; use.output += r.use.output;
        if (r.stop === 'refused') throw new BrainError('refused', 'refused');
        if (r.stop === 'tools') {
          if (r.text) send({ clear: true });
          const results = []; for (const call of r.calls) { const got = await runTool(ask, tools, call.name, call.input), d = got.data; results.push({ call, ...got, data: typeof d === 'string' ? `${d} (Answer in ${answerIn}.)` : d && typeof d === 'object' && !Array.isArray(d) ? { ...d, answerIn } : d }); }
          said.push({ who: 'ai', text: r.text, raw: r.raw }, { who: 'tools', results }); continue;
        }
        const got = r.text.trim(), was = languageOf(plain(got));
        if (first) { answer = was === spoken ? got : first; break; }
        if (got && was && was !== spoken && NAMES[spoken] && round < 7 && !/hindi|english|hinglish|translat|हिंदी|हिन्दी|अंग्रेज|इंग्लिश/i.test(q.text)) {
          first = got; tools.length = 0; send({ clear: true }); said.push({ who: 'ai', text: got }, { who: 'person', text: `Write that same answer again in ${answerIn}. Change nothing else, and keep every mark in double brackets.` }); continue;
        }
        answer = got; if (!answer && !ask.actions.length) throw new BrainError('down', `empty answer (${r.stop})`);
        break;
      }
    } finally { await this.paid(me.id, use); }
    // A last fixed check: an amount of medicine that the person did not write themselves is never shown.
    if (newDose(answer, known())) answer = p.language === 'hi' ? 'दवा की मात्रा हम नहीं बता सकते। कृपया अपने डॉक्टर या फ़ार्मासिस्ट से पूछें।' : 'I can’t give an amount of medicine. Please ask your doctor or pharmacist.';
    const links = linksIn(ask, answer), turn = { ask: q.text, answer: plain(answer), links, ...(ask.actions.length && { offered: ask.actions.flatMap((a) => a.items.map((i) => i.title)).join(', ').slice(0, 400) }) };
    await this.db.as(me.id, async (t) => { await t.insert('assistant_turn', { id: q.id, personId: me.id, sealed: seal(turn, me.id) }, 'on conflict (id) do nothing'); await this.offer(t, me.id, ask.actions, q.id); });
    send({ turn: { id: q.id, ...turn, actions: ask.actions.map(({ steps, ...a }) => ({ ...a, state: 'waiting' })) } });
  }
  private async offer(t: Tx, me: string, actions: Action[], turnId: string | null) { for (const a of actions) await t.insert('assistant_action', { id: a.id, personId: me, turnId, sealed: seal(a, me) }); }

  /** The person's own yes or no. Only here is a suggestion saved, and only once. */
  @Post('assistant/actions/:id') @Needs('own')
  async answer(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { yes } = parse(z.strictObject({ yes: z.boolean() }), body);
    const a = await this.db.as(me.id, async (t) => (await t.one("update assistant_action set state = $2, created_at = clock_timestamp() where id = $1 and (state = 'waiting' or (state = 'doing' and created_at < now() - interval '1 minute')) returning *", id, yes ? 'doing' : 'no')) ?? (await t.one('select state from assistant_action where id = $1', id)));
    if (!a) throw new Fail('not_found');
    if (!a.sealed) { if (a.state === (yes ? 'done' : 'no')) return { state: a.state }; throw new Fail('conflict'); }
    if (!yes) return { state: 'no' };
    try { for (const s of (open(a.sealed, me.id) as Action).steps) await doStep(this.db, me, s); }
    catch (e) { await this.db.as(me.id, (t) => t.run("update assistant_action set state = 'waiting' where id = $1", id)); throw e; }
    await this.db.as(me.id, (t) => t.run("update assistant_action set state = 'done' where id = $1", id));
    return { state: 'done' };
  }

  @Get('memories') @Needs('own')
  memories(@Me() me: Me) { return this.db.as(me.id, async (t) => (await t.all('select * from memory order by created_at desc')).map((r) => ({ id: r.id, text: open(r.sealed, me.id), at: r.createdAt }))); }
  @Put('memories/:id') @Needs('own')
  remember(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { text } = parse(MemoryInput, body); if (secretIn(text)) throw new Fail('memory_secret');
    return this.db.as(me.id, async (t) => { if (!(await this.agreed(t, me.id, 'memory'))) throw new Fail('consent_needed', 'memory');
      if (!(await t.run('update memory set sealed = $2, updated_at = now() where id = $1', id, seal(text, me.id)))) await doStep(this.db, me, { op: 'memory', id, body: { text } });
      else await t.run('delete from assistant_turn where person_id = $1', me.id); return { ok: true }; });
  }
  /** Forgetting also clears the chat, so a forgotten thing cannot come back from an earlier message. */
  @Delete('memories/:id') @Needs('own')
  forget(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { if (id === 'all') await t.run('delete from memory where person_id = $1', me.id); else if (!(await t.run('delete from memory where id = $1', id))) throw new Fail('not_found'); await t.run('delete from assistant_turn where person_id = $1', me.id); return { ok: true }; }); }

  async form<T extends z.ZodType>(me: Me, q: { system: string; text: string; picture?: { mime: string; base64: string }; shape: T }, counted = true): Promise<z.infer<T>> {
    try { const r = await this.brain!.form(q); await this.paid(me.id, r.use); return r.value; } catch (e) { if (counted) await this.refund(me.id).catch(() => {}); throw new Fail(this.why(e)); }
  }
  private part(p: 'read') { if (!this.brain || !this.parts.includes(p)) throw new Fail('assistant_off'); }

  /** Reads a receipt into purchases to approve. The picture is not kept. */
  @Post('assistant/receipt') @Needs('own')
  async receipt(@Me() me: Me, @Req() req: any) {
    this.part('read'); const b: Buffer = req.body, mime = Buffer.isBuffer(b) ? fileType(b) : null;
    if (!mime) throw new Fail('file_type'); if (b.length > 5_000_000) throw new Fail('file_big');
    const p = await this.db.as(me.id, (t) => this.allowed(t, me.id));
    const r = await this.form(me, { system: RECEIPT, text: `Today is ${this.day(p)}. The person's currency is ${p.currency}.`, picture: { mime, base64: b.toString('base64') }, shape: Receipt });
    const items = r.items.filter((i) => i.name.trim() && i.price >= 0 && i.price < 1e7).slice(0, 60); if (!items.length) throw new Fail('receipt_empty');
    const today = this.day(p), day = z.iso.date().safeParse(r.date).success && r.date <= today && r.date > '2000-01-01' ? r.date : today, currency = /^[A-Z]{3}$/.test(r.currency) ? r.currency : p.currency, shop = r.shop.trim().slice(0, 80);
    const action: Action = { id: randomUUID(), kind: 'save_receipt', items: items.map((i) => ({ title: i.name.trim().slice(0, 120), note: `${i.price} ${currency}` })), steps: items.map((i) => ({ op: 'purchase', id: randomUUID(), body: { name: i.name.trim().slice(0, 120), quantity: i.quantity > 0 && i.quantity < 1e5 ? i.quantity : 1, unit: i.unit, price: toMinor(i.price, currency), currency, shop, boughtOn: day } })) };
    await this.db.as(me.id, (t) => this.offer(t, me.id, [action], null));
    const { steps, ...shown } = action; return { shop, day, currency, action: { ...shown, state: 'waiting' } };
  }
  /** Reads a pasted email: a summary, a draft reply and things to do. It has no tools, so an email cannot make Lifeora act. */
  @Post('assistant/email') @Needs('own')
  async email(@Me() me: Me, @Body() body: unknown) {
    this.part('read'); const { text } = parse(EmailText, body), p = await this.db.as(me.id, (t) => this.allowed(t, me.id));
    const r = await this.form(me, { system: EMAIL, text: `Today is ${this.day(p)}. Write the summary and todos in ${NAMES[p.chatLanguage] ?? 'English'}.\n\n<email>\n${text}\n</email>`, shape: Email });
    const actions = r.todos.filter((x) => x.title.trim()).slice(0, 6).map((x): Action => {
      const date = z.iso.date().safeParse(x.date).success ? x.date : undefined, time = date && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.time) ? x.time : undefined, title = x.title.trim().slice(0, 200);
      const start = date ? DateTime.fromISO(`${date}T${time ?? '00:00'}`, { zone: p.timeZone }) : null;
      return { id: randomUUID(), kind: 'add_task', items: [{ title, date, time }], steps: [{ op: 'task', id: randomUUID(), body: { kind: 'task', title, startsAt: start?.toUTC().toISO() ?? null, allDay: !!start && !time, timeZone: p.timeZone } }] };
    });
    await this.db.as(me.id, (t) => this.offer(t, me.id, actions, null));
    return { summary: r.summary, reply: r.reply, actions: actions.map(({ steps, ...a }) => ({ ...a, state: 'waiting' })) };
  }
  /** Fills an empty account with a made-up day, so the assistant can be tried without real information. */
  @Post('assistant/practice') @Needs('own')
  async practice(@Me() me: Me) {
    const p = await this.db.as(me.id, async (t) => { if ((await t.one('select count(*) as n from task where owner_id = $1', me.id))!.n) throw new Fail('practice_used'); return this.person(t, me.id); });
    const at = (d: number, h: number, m = 0) => DateTime.now().setZone(p.timeZone).startOf('day').plus({ days: d }).set({ hour: h, minute: m }).toUTC().toISO(), list = randomUUID();
    const task = (title: string, d: number, h: number, x: object = {}) => ({ op: 'task' as const, id: randomUUID(), body: { kind: 'task', title, startsAt: at(d, h), timeZone: p.timeZone, area: 'home', ...x } });
    for (const s of [task('Water the balcony plants', 0, 18), task('Dentist check-up', 1, 16, { kind: 'event', endsAt: at(1, 17), place: 'Rose Street Clinic', area: 'personal' }), task('Send the monthly report', 1, 11, { area: 'work' }), task('Yoga', 2, 7, { area: 'personal' }), task('Car service', 3, 9), task('Dinner with Asha', 4, 19, { kind: 'event', endsAt: at(4, 21), place: 'Lotus Café', area: 'personal' }), task('Renew library card', -1, 12),
      { op: 'list' as const, id: list, body: { name: 'Weekly shop', currency: p.currency } }, ...['Milk', 'Rice', 'Tomatoes', 'Bananas'].map((name) => ({ op: 'listItem' as const, id: randomUUID(), body: { listId: list, name } }))]) await doStep(this.db, me, s);
    return { ok: true };
  }
}
