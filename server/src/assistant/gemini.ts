import { ApiError, type Content, GoogleGenAI, type Part } from '@google/genai';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type Brain, BrainError, type Call, simple, type Use } from './brain.js';

const useOf = (m: any): Use => { const cached = m?.cachedContentTokenCount ?? 0; return { input: Math.max(0, (m?.promptTokenCount ?? 0) + (m?.toolUsePromptTokenCount ?? 0) - cached), cached, output: (m?.candidatesTokenCount ?? 0) + (m?.thoughtsTokenCount ?? 0) }; };
const explain = (e: unknown): never => {
  if (e instanceof BrainError || (e as Error)?.name === 'AbortError') throw e;
  const s = e instanceof ApiError ? e.status : 0;
  throw new BrainError(s === 429 ? 'limit' : s === 401 || s === 403 ? 'key' : 'down', `Gemini ${s || ''} ${(e as Error)?.message ?? ''}`.slice(0, 300));
};
const schema = (s: z.ZodType) => simple(z.toJSONSchema(s, { io: 'input' }));

export function gemini(apiKey: string, model: string): Brain {
  const ai = new GoogleGenAI({ apiKey });
  return {
    service: 'gemini', model,
    async turn({ system, said, tools, onText, signal }) {
      const contents: Content[] = said.map((m) => m.who === 'person' ? { role: 'user', parts: [{ text: m.text }] } : m.who === 'ai' ? { role: 'model', parts: (m.raw as Part[]) ?? [{ text: m.text }] }
        : { role: 'user', parts: m.results.map((r) => ({ functionResponse: { ...((r.call as any).theirs ? { id: r.call.id } : {}), name: r.call.name, response: r.failed ? { error: r.data } : { result: r.data } } })) });
      try {
        const stream = await ai.models.generateContentStream({ model, contents, config: { systemInstruction: system, maxOutputTokens: 3000, abortSignal: signal, tools: tools.length ? [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.about, parametersJsonSchema: schema(t.input) })) }] : undefined } });
        const raw: Part[] = [], calls: Call[] = []; let text = '', why = '', use: any, blocked = false;
        for await (const c of stream) {
          use = c.usageMetadata ?? use; blocked ||= !!c.promptFeedback?.blockReason; why = c.candidates?.[0]?.finishReason ?? why;
          for (const p of c.candidates?.[0]?.content?.parts ?? []) {
            raw.push(p);                                       // kept as sent: Google checks the signature on each part
            if (p.functionCall) calls.push({ id: p.functionCall.id ?? randomUUID(), name: p.functionCall.name ?? '', input: p.functionCall.args ?? {}, ...(p.functionCall.id ? { theirs: true } : {}) } as Call);
            else if (p.text && !p.thought) { text += p.text; onText(p.text); }
          }
        }
        const stop = blocked || (why && !['STOP', 'MAX_TOKENS'].includes(why) && !(calls.length && why === 'OTHER')) ? 'refused' : why === 'MAX_TOKENS' ? 'cut' : calls.length ? 'tools' : why ? 'done' : 'cut';
        return { text, calls, raw, stop, use: useOf(use) };
      } catch (e) { return explain(e); }
    },
    async form({ system, text, picture, shape }) {
      try {
        const r = await ai.models.generateContent({ model, contents: [{ role: 'user', parts: [...(picture ? [{ inlineData: { mimeType: picture.mime, data: picture.base64 } }] : []), { text }] }], config: { systemInstruction: system, maxOutputTokens: 12000, responseMimeType: 'application/json', responseJsonSchema: schema(shape) } });
        if (r.candidates?.[0]?.finishReason !== 'STOP') throw new BrainError('refused', `stopped: ${r.candidates?.[0]?.finishReason ?? 'blocked'}`);
        let v: unknown; try { v = JSON.parse(r.text ?? ''); } catch { throw new BrainError('refused', 'not a form'); }
        const ok = shape.safeParse(v); if (!ok.success) throw new BrainError('refused', 'form does not fit');
        return { value: ok.data as any, use: useOf(r.usageMetadata) };
      } catch (e) { return explain(e); }
    },
  };
}
