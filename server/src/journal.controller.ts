import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { Body, Controller, Delete, Get, Inject, Param, Put, Query, Req, Res } from '@nestjs/common';
import { helpFor, JournalInput, PrintInput, PrintSpan, safetyCheck } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { Db, type Row, type Tx } from './db.js';
import { EXPORTERS } from './export.js';
import { FILES, type FileStore, fileType } from './files.js';
import { Fail, Me, Needs, parse } from './http.js';
import { JournalPdf } from './journal-pdf.js';
import { open, openBytes, seal, sealBytes } from './seal.js';

const page = (r: Row) => ({ day: r.day, text: open(r.sealed, r.ownerId).text as string, photo: r.fileKey ? String(r.fileKey).split('/').pop() : null });
EXPORTERS.journal = async (t, me) => (await t.all('select * from journal_page where owner_id = $1 order by day', me)).map((r) => { const { photo, ...p } = page(r); return { ...p, hasPicture: !!photo }; });

/** A private diary. There is no way to share a page, and the worker cannot read one. */
@Controller('journal')
export class JournalController {
  constructor(@Inject(Db) private readonly db: Db, @Inject(FILES) private readonly files: FileStore) {}

  @Get() @Needs('records:see')
  list(@Me() me: Me, @Query() q: unknown) {
    const f = parse(z.object({ before: z.iso.date().optional() }), q);
    return this.db.as(me.id, async (t) => (await t.all("select * from journal_page where day < coalesce($1, 'infinity'::date) order by day desc limit 60", f.before ?? null)).map(page));
  }
  private printed(me: string, from: string, to: string) {
    return this.db.as(me, async (t) => (await t.all('select * from journal_page where day between $1 and $2 order by day', from, to)).map((r) => ({ ...page(r), fileKey: r.fileKey as string | null })).filter((p) => p.text.trim() || p.fileKey));
  }
  /** How much is written in these days, before a PDF is made. */
  @Get('print/count') @Needs('records:see')
  async count(@Me() me: Me, @Query() q: unknown) {
    const f = parse(PrintSpan, q), pages = await this.printed(me.id, f.from, f.to), pdf = new JournalPdf();
    return { days: pages.length, pictures: pages.filter((p) => p.photo).length, lettersMissing: pages.some((p) => !pdf.canPrint(p.text)) };
  }
  /** The chosen days as a PDF in the chosen template. It is made on request and never stored. */
  @Get('print') @Needs('records:see')
  async print(@Me() me: Me, @Query() q: unknown, @Res() res: any) {
    const f = parse(PrintInput, q), pages = await this.printed(me.id, f.from, f.to); if (!pages.length) throw new Fail('not_found');
    const { language } = (await this.db.as(me.id, (t) => t.one('select language from person where id = $1', me.id)))!, out = new PassThrough();
    res.header('content-type', 'application/pdf').header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').send(out);
    await new JournalPdf().write(out, pages.map((p) => ({ day: p.day, text: p.text, ...(p.fileKey && f.pictures === 'yes' ? { photo: async () => openBytes(await this.files.get(p.fileKey!), me.id) } : {}) })), f.template, language).catch((e) => { console.error('journal pdf', e?.message); out.destroy(e); });
  }
  /** Null means that nothing is written for that day yet. */
  @Get(':day') @Needs('records:see')
  one(@Me() me: Me, @Param('day') day: string) {
    const on = parse(z.iso.date(), day);
    return this.db.as(me.id, async (t) => { const r = await t.one('select * from journal_page where day = $1', on); return { page: r ? page(r) : null }; });
  }
  /** A page can be written for today or an earlier day. */
  private async mayWrite(t: Tx, me: string, day: string) {
    const p = (await t.one('select time_zone, country from person where id = $1', me))!;
    if (parse(z.iso.date(), day) > DateTime.now().setZone(p.timeZone).toISODate()!) throw new Fail('bad_request', [{ field: 'day', problem: 'not_yet' }]);
    return p.country as string;
  }
  @Put(':day') @Needs('records:write')
  save(@Me() me: Me, @Param('day') day: string, @Body() body: unknown) {
    const { text } = parse(JournalInput, body);
    return this.db.as(me.id, async (t) => {
      const country = await this.mayWrite(t, me.id, day);
      await t.run('insert into journal_page (id, owner_id, day, sealed) values ($1, $2, $3, $4) on conflict (owner_id, day) do update set sealed = $4, updated_at = now()', randomUUID(), me.id, day, seal({ text }, me.id));
      const help = safetyCheck(text);
      return { ok: true, help: help && { kind: help, ...helpFor(country) } };
    });
  }
  /** One picture a day: a new one takes the place of the old one. */
  @Put(':day/photo') @Needs('records:write')
  async addPhoto(@Me() me: Me, @Param('day') day: string, @Req() req: any) {
    const b: Buffer = req.body, mime = Buffer.isBuffer(b) ? fileType(b) : null;
    if (!mime?.startsWith('image/')) throw new Fail('picture_type');
    await this.db.as(me.id, (t) => this.mayWrite(t, me.id, day));
    const fileKey = `${me.id}/journal/${randomUUID()}`;
    await this.files.put(fileKey, sealBytes(b, me.id), 'application/octet-stream');
    try {
      await this.db.as(me.id, (t) => t.run('insert into journal_page (id, owner_id, day, sealed, file_key) values ($1, $2, $3, $4, $5) on conflict (owner_id, day) do update set file_key = $5, updated_at = now()', randomUUID(), me.id, day, seal({ text: '' }, me.id), fileKey));
    } catch (e) { await this.files.remove(fileKey); throw e; }
    return { ok: true };
  }
  @Get(':day/photo') @Needs('records:see')
  async photo(@Me() me: Me, @Param('day') day: string, @Res() res: any) {
    const on = parse(z.iso.date(), day), r = await this.db.as(me.id, (t) => t.one('select file_key from journal_page where day = $1 and file_key is not null', on));
    if (!r) throw new Fail('not_found');
    const b = openBytes(await this.files.get(r.fileKey), me.id);
    res.header('content-type', fileType(b) ?? 'application/octet-stream').header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').send(b);
  }
  @Delete(':day/photo') @Needs('records:write')
  dropPhoto(@Me() me: Me, @Param('day') day: string) { return this.change(me.id, 'update journal_page set file_key = null, updated_at = now() where day = $1 and file_key is not null', day); }
  /** Deleting a page is final. Its picture leaves the file store within the hour. */
  @Delete(':day') @Needs('records:write')
  drop(@Me() me: Me, @Param('day') day: string) { return this.change(me.id, 'delete from journal_page where day = $1', day); }
  private change(me: string, sql: string, day: string) { const on = parse(z.iso.date(), day); return this.db.as(me, async (t) => { if (!(await t.run(sql, on))) throw new Fail('not_found'); return { ok: true }; }); }
}
