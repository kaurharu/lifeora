import { createServer } from 'node:http';
/** Stands in for OpenAI, so that testing the screens costs nothing and gives the same answer each time. */
export function pretendAI(port) {
  createServer((q, r) => {
    let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => {
      const j = JSON.parse(b), last = j.input.at(-1), said = JSON.stringify(last.content ?? '').toLowerCase(), use = { input_tokens: 1000, output_tokens: 60, total_tokens: 1060, input_tokens_details: { cached_tokens: 0 } };
      const words = (text) => ({ type: 'message', id: 'm', role: 'assistant', status: 'completed', phase: 'final_answer', content: [{ type: 'output_text', text, annotations: [] }] }), call = (name, args) => ({ type: 'function_call', id: 'f', call_id: 'c', name, arguments: JSON.stringify(args), status: 'completed' });
      if (!j.stream) {
        const recipe = { title: 'Jackfruit coconut bowl', titleHi: 'कटहल कटोरा', diet: 'vegan', meals: ['lunch', 'dinner'], minutes: 25, servings: 2, ingredients: ['Jackfruit', 'Coconut', 'Ginger'].map((name) => ({ name, quantity: 100, unit: 'g' })), steps: ['Chop everything.', 'Cook until soft.'], stepsHi: ['काट लें।', 'पकाएँ।'] };
        r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ id: 'x', object: 'response', status: 'completed', output: [words(JSON.stringify({ recipes: [recipe] }))], usage: use }));
      }
      const out = last.type === 'function_call_output' ? words('Shall I add this?') : /milk/.test(said) ? call('suggest_list_items', { items: [{ name: 'Milk' }] }) : words('That sounds hard. What happened?');
      r.writeHead(200, { 'content-type': 'text/event-stream' }); const send = (x) => r.write(`data: ${JSON.stringify(x)}\n\n`);
      send({ type: 'response.output_item.added', output_index: 0, item: out }); if (out.type === 'message') send({ type: 'response.output_text.delta', output_index: 0, content_index: 0, item_id: 'm', delta: out.content[0].text });
      send({ type: 'response.completed', response: { id: 'x', object: 'response', status: 'completed', output: [out], usage: use } }); r.end();
    });
  }).listen(port, '127.0.0.1');
}
