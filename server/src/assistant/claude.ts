import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { type Brain, BrainError, simple, type Use } from './brain.js';

type Msg = Anthropic.Beta.Messages.BetaMessageParam;
const useOf = (u: Anthropic.Beta.Messages.BetaUsage): Use => ({ input: u.input_tokens + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, output: u.output_tokens });
const explain = (e: unknown): never => {
  if (e instanceof BrainError || e instanceof Anthropic.APIUserAbortError) throw e;
  if (e instanceof Anthropic.RateLimitError) throw new BrainError('limit', e.message);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new BrainError('key', e.message);
  throw new BrainError('down', String((e as Error)?.message).slice(0, 300));
};

export function claude(apiKey: string, model: string): Brain {
  const ai = new Anthropic({ apiKey });
  // If a safety check declines a harmless request, the service tries it again on its own second model. Haiku has none.
  const second = model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const };
  return {
    service: 'claude', model,
    async turn({ system, said, tools, onText, signal }) {
      const messages = said.map((m): Msg => m.who === 'person' ? { role: 'user', content: m.text } : m.who === 'ai' ? { role: 'assistant', content: (m.raw as any) ?? m.text }
        : { role: 'user', content: m.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.call.id, content: JSON.stringify(r.data), is_error: !!r.failed })) });
      try {
        const s = ai.beta.messages.stream({ model, max_tokens: 3000, output_config: { effort: 'low' }, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages, ...second,
          tools: tools.map((t) => ({ name: t.name, description: t.about, input_schema: simple(z.toJSONSchema(t.input, { io: 'input' })), eager_input_streaming: true })) }, { signal });
        s.on('text', onText);
        const r = await s.finalMessage();
        const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''), calls = r.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : []));
        return { text, calls, raw: r.content, stop: r.stop_reason === 'end_turn' ? 'done' : r.stop_reason === 'tool_use' ? 'tools' : r.stop_reason === 'refusal' ? 'refused' : 'cut', use: useOf(r.usage) };
      } catch (e) { return explain(e); }
    },
    async form({ system, text, picture, shape }) {
      try {
        const file = !picture ? [] : picture.mime === 'application/pdf' ? [{ type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: picture.base64 } }] : [{ type: 'image' as const, source: { type: 'base64' as const, media_type: picture.mime as 'image/jpeg', data: picture.base64 } }];
        const r = await ai.beta.messages.parse({ model, max_tokens: 12000, system, ...second, messages: [{ role: 'user', content: [...file, { type: 'text', text }] }], output_config: { effort: 'low', format: betaZodOutputFormat(shape) } });
        if (r.stop_reason !== 'end_turn' || !r.parsed_output) throw new BrainError('refused', `stopped: ${r.stop_reason}`);
        return { value: r.parsed_output as any, use: useOf(r.usage) };
      } catch (e) { return explain(e); }
    },
  };
}
