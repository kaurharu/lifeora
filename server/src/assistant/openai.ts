import OpenAI from 'openai';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type Brain, BrainError, type Call, simple, type Use } from './brain.js';

type Item = OpenAI.Responses.ResponseInputItem;
const useOf = (u?: OpenAI.Responses.ResponseUsage | null): Use => { const cached = u?.input_tokens_details?.cached_tokens ?? 0; return { input: Math.max(0, (u?.input_tokens ?? 0) - cached), cached, output: u?.output_tokens ?? 0 }; };
const explain = (e: unknown): never => {
  if (e instanceof BrainError || e instanceof OpenAI.APIUserAbortError) throw e;
  const s = e instanceof OpenAI.APIError ? e.status : 0, code = String((e as any)?.code ?? '');
  // Out of credit also arrives as 429, but waiting does not help, so it is not called "busy".
  throw new BrainError(/credit|quota|billing/.test(code) || s === 401 || s === 403 ? 'key' : s === 429 ? 'limit' : 'down', `OpenAI ${s || ''} ${code} ${(e as Error)?.message ?? ''}`.slice(0, 300));
};
/** The final words only. This model sometimes adds a message of working notes, marked "commentary". */
const words = (output: any[]) => output.filter((o) => o.type === 'message' && o.phase !== 'commentary').flatMap((o) => o.content).filter((c: any) => c.type === 'output_text').map((c: any) => c.text as string);
const refused = (r: any) => r.incomplete_details?.reason === 'content_filter' || r.output.some((o: any) => o.type === 'message' && o.content.some((c: any) => c.type === 'refusal'));

export function openai(apiKey: string, model: string, baseURL?: string): Brain {
  const ai = new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
  // Nothing is stored for later at OpenAI. Its own notes come back locked, and are returned unchanged.
  const base = { model, store: false as const, include: ['reasoning.encrypted_content' as const], reasoning: { effort: 'low' as const } };
  return {
    service: 'openai', model,
    async turn({ system, said, tools, onText, signal }) {
      const input = said.flatMap((m): Item[] => m.who === 'person' ? [{ role: 'user', content: m.text }] : m.who === 'ai' ? (m.raw as Item[]) ?? [{ role: 'assistant', content: m.text }]
        : m.results.map((r) => ({ type: 'function_call_output' as const, call_id: r.call.id, output: JSON.stringify(r.failed ? { error: r.data } : r.data) })));
      try {
        const stream = await ai.responses.create({ ...base, instructions: system, input, max_output_tokens: 3000, stream: true, tools: tools.map((t) => ({ type: 'function' as const, name: t.name, description: t.about, strict: false, parameters: simple(z.toJSONSchema(t.input, { io: 'input' })) })) }, { signal });
        const notes = new Set<number>(); let r: any = null;
        for await (const e of stream) {
          if (e.type === 'response.output_item.added' && (e.item as any).phase === 'commentary') notes.add(e.output_index);
          else if (e.type === 'response.output_text.delta' && !notes.has(e.output_index)) onText(e.delta);
          else if (e.type === 'response.completed' || e.type === 'response.incomplete') r = e.response;
          else if (e.type === 'response.failed') throw new BrainError('down', `OpenAI ${e.response.error?.message ?? 'failed'}`.slice(0, 300));
          else if (e.type === 'error') throw new BrainError('down', `OpenAI ${e.message}`.slice(0, 300));
        }
        if (!r) throw new BrainError('down', 'OpenAI ended early');
        const calls = r.output.flatMap((o: any): Call[] => { if (o.type !== 'function_call') return []; let input: unknown = null; try { input = JSON.parse(o.arguments || '{}'); } catch { /* the tool answers that it did not fit */ } return [{ id: o.call_id ?? randomUUID(), name: o.name, input }]; });
        return { text: words(r.output).join(''), calls: r.status === 'completed' ? calls : [], raw: r.output, stop: refused(r) ? 'refused' : r.status !== 'completed' ? 'cut' : calls.length ? 'tools' : 'done', use: useOf(r.usage) };
      } catch (e) { return explain(e); }
    },
    async form({ system, text, picture, shape }) {
      try {
        const url = picture && `data:${picture.mime};base64,${picture.base64}`, file = !url ? [] : picture!.mime === 'application/pdf' ? [{ type: 'input_file' as const, filename: 'receipt.pdf', file_data: url }] : [{ type: 'input_image' as const, image_url: url, detail: 'auto' as const }];
        const r = await ai.responses.create({ ...base, instructions: system, input: [{ role: 'user', content: [...file, { type: 'input_text', text }] }], max_output_tokens: 12000, text: { format: { type: 'json_schema', name: 'form', strict: true, schema: simple(z.toJSONSchema(shape)) } } });
        if (refused(r) || r.status !== 'completed') throw new BrainError('refused', `stopped: ${r.incomplete_details?.reason ?? r.status}`);
        for (const w of words(r.output).reverse()) { let v: unknown; try { v = JSON.parse(w); } catch { continue; } const ok = shape.safeParse(v); if (ok.success) return { value: ok.data as any, use: useOf(r.usage) }; }
        throw new BrainError('refused', 'not a form');
      } catch (e) { return explain(e); }
    },
  };
}
