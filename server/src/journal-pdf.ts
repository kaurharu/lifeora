import { readFileSync } from 'node:fs';
import type { PassThrough } from 'node:stream';
import type { JournalTemplate } from '@lifeora/shared';
import { DateTime } from 'luxon';
import PDF from 'pdfkit';

const asset = (name: string) => readFileSync(new URL(`../../assets/journal/${name}`, import.meta.url));
/** One ruled line of a template: its height, and where writing may start and end without touching the artwork. */
type Line = [y: number, left: number, right: number];
interface Template { w: number; h: number; ink: string; dateInk: string; size: number; gap: number; lines: Line[]; date: [x: number, y: number][] }
const rows = (n: number, first: number, gap: number, edge: (y: number) => [number, number]): Line[] => Array.from({ length: n }, (_, i) => { const y = Math.round(first + i * gap); return [y, ...edge(y)]; });
/** Measured on the pictures in assets/journal, in their own pixels. */
export const TEMPLATES: Record<JournalTemplate, Template> = {
  green: { w: 1024, h: 1357, ink: '#2f4a45', dateInk: '#2f4a45', size: 25, gap: 47.7, date: [[846, 79]], lines: rows(21, 252, 47.7, (y) => [84, y > 1160 ? 730 : y > 920 ? 845 : 938]) },
  blue: { w: 1056, h: 1408, ink: '#16324f', dateInk: '#16324f', size: 24.5, gap: 42.83, date: [[588, 97], [673, 97], [763, 97]], lines: [...rows(19, 248, 42.83, () => [100, 965]), [1061, 100, 895], [1104, 125, 880], [1147, 170, 815], [1190, 212, 785], [1233, 255, 715]] },
  pink: { w: 1056, h: 1408, ink: '#5d3a48', dateInk: '#b4506b', size: 25, gap: 48.05, date: [[484, 174], [576, 174], [681, 174]], lines: rows(20, 303, 48.05, (y) => [y > 1200 ? 335 : y > 1050 ? 232 : 192, y > 1200 ? 745 : y > 1150 ? 760 : y > 1100 ? 795 : y > 1050 ? 825 : y > 850 ? 868 : 880]) },
};
const FONTS = ['PlusJakartaSans', 'NotoSansDevanagari', 'NotoSansGurmukhi', 'NotoEmoji'] as const;
const parts = new Intl.Segmenter('en', { granularity: 'grapheme' });
const SILENT = /[\u200b-\u200d\u2060\ufe0e\ufe0f\ufeff\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u;
interface Run { font: string; text: string }
export interface PrintPage { day: string; text: string; photo?: () => Promise<Buffer> }

/** Writes journal pages into the person's chosen template. */
export class JournalPdf {
  private readonly doc = new PDF({ autoFirstPage: false, margin: 0, info: { Title: 'My journal', Creator: 'Lifeora', Producer: 'Lifeora' } });
  private readonly has: ((c: number) => boolean)[];
  constructor() {
    this.has = FONTS.map((name) => { this.doc.registerFont(name, asset(`${name}.ttf`)); this.doc.font(name); const f = (this.doc as any)._font.font; return (c: number) => f.hasGlyphForCodePoint(c); });
  }
  /** The letters of a text, each with a font that can draw it. */
  private runs(text: string) {
    const out: Run[] = []; let missing = false;
    for (const { segment } of parts.segment(text)) {
      const codes = [...segment].filter((c) => !SILENT.test(c)).map((c) => c.codePointAt(0)!), last = out.at(-1);
      if (!codes.length) { if (last) last.text += segment; continue; }
      const n = /^\s+$/.test(segment) && last && last.font !== 'NotoEmoji' ? FONTS.indexOf(last.font as any) : this.has.findIndex((has) => codes.every(has));
      if (n < 0) { missing = true; continue; }
      const font = FONTS[n]!, clean = font === 'NotoEmoji' ? String.fromCodePoint(...codes) : segment;
      if (last?.font === font) last.text += clean; else out.push({ font, text: clean });
    }
    return { out, missing };
  }
  /** False when the text has letters that none of our fonts can print. */
  canPrint(text: string) { return !this.runs(text.replace(/\s+/g, ' ')).missing; }
  private width(text: string, size: number) { return this.runs(text).out.reduce((n, r) => n + this.doc.font(r.font).fontSize(size).widthOfString(r.text), 0); }
  private put(text: string, x: number, y: number, size: number, ink: string) {
    for (const r of this.runs(text).out) { this.doc.font(r.font).fontSize(size).fillColor(ink).text(r.text, x, y, { lineBreak: false, baseline: 'alphabetic' } as any); x += this.doc.widthOfString(r.text); }
  }
  /** Takes as many words as fit in this width. A word longer than a whole line is cut. */
  private take(words: string[], room: number, size: number, whole: number) {
    let line = '';
    while (words.length) {
      const next = line ? `${line} ${words[0]}` : words[0]!;
      if (this.width(next, size) <= room) { line = next; words.shift(); continue; }
      if (line || this.width(words[0]!, size) <= whole) break;
      const letters = [...parts.segment(words[0]!)].map((s) => s.segment); let n = 1;
      while (n < letters.length && this.width(letters.slice(0, n + 1).join(''), size) <= room) n++;
      line = letters.slice(0, n).join(''); words[0] = letters.slice(n).join(''); break;
    }
    return line;
  }
  /** The PDF goes out page by page, so a long journal does not fill the server's memory. */
  async write(to: PassThrough, pages: PrintPage[], name: JournalTemplate, language: string) {
    const doc = this.doc, t = TEMPLATES[name], back = (doc as any).openImage(asset(`${name}.jpg`));
    doc.pipe(to);
    for (const p of pages) {
      const paragraphs = p.text.trim().replace(/\n\s*\n\s*/g, '\n\n').split('\n').map((x) => x.trim().split(/\s+/).filter(Boolean));
      let image: any = null;
      if (p.photo) try { image = (doc as any).openImage(await p.photo()); } catch { image = null; }   // a picture that cannot be read is left out
      let first = true;
      do {
        doc.addPage({ size: [t.w * 0.75, t.h * 0.75], margin: 0 }); doc.scale(0.75); doc.image(back, 0, 0, { width: t.w, height: t.h });
        const d = DateTime.fromISO(p.day), blanks = t.date.length > 1 ? [d.toFormat('dd'), d.toFormat('MM'), d.toFormat('yyyy')] : [d.setLocale(language === 'hi' ? 'hi-IN-u-nu-latn' : 'en-GB').toLocaleString({ day: 'numeric', month: 'long', year: 'numeric' })];
        blanks.forEach((s, i) => { const [x, y] = t.date[i]!; this.put(s, x - this.width(s, 24) / 2, y, 24, t.dateInk); });
        const [top, left, right] = t.lines[0]!, room = right - left; let photoEnds = 0, photoLeft = Infinity;
        if (first && image) {
          const alone = !p.text.trim(), high = Math.floor((alone ? 13 : 10) * t.gap) - 24, shape = image.width / image.height;
          const w = Math.min(room * (alone ? 0.7 : shape >= 1 ? 0.46 : 0.36), high * shape), h = w / shape, x = alone ? left + (room - w) / 2 : right - w, y = top + 12;
          doc.rect(x, y, w, h).fillAndStroke('#ffffff', '#dddddd'); doc.image(image, x + 9, y + 9, { width: w - 18, height: h - 18 });
          photoEnds = y + h + 6; photoLeft = x - 26;
        }
        for (const [y, l, r] of t.lines) {
          if (!paragraphs.length) break;
          const words = paragraphs[0]!;
          if (!words.length) { paragraphs.shift(); continue; }
          // Letters stand about one line's height above their rule.
          const beside = y > top + 2 && y - t.size < photoEnds, end = beside ? Math.min(r, photoLeft) : r;
          this.put(this.take(words, end - l, t.size, room), l, y - 10, t.size, t.ink);
          if (!words.length) paragraphs.shift();
        }
        first = false;
      } while (paragraphs.some((x) => x.length));
      // Lets other people's requests in, and waits while the person's connection catches up.
      do await new Promise((r) => setTimeout(r, doc.readableLength > 1e6 || to.writableNeedDrain ? 5 : 0)); while (!to.destroyed && (doc.readableLength > 4e6));
      if (to.destroyed) return;   // the person left
    }
    doc.end();
  }
}
