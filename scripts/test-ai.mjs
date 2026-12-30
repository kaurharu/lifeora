// Asks the real AI made-up questions and writes ai-test-report.md. Your own Lifeora data is not used. Add --quick for a short test.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { end, keys, prepare, ready, ROOT, say, stopWith } from './lib.mjs';

const env = { ...keys(), ASSISTANT: 'on' }, service = env.ASSISTANT_SERVICE ?? 'openai', need = { openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', claude: 'ANTHROPIC_API_KEY' }[service];
if (!need) await stopWith('ASSISTANT_SERVICE in .env must be openai, gemini or claude.');
if (!env[need] && !process.env[need]) await stopWith(`There is no AI key yet. Open the file .env in this folder, put your key after ${need}= and save it. Then run npm run test:ai again.\nIf there is no .env yet, make one with: cp .env.example .env`);
const url = await ready(); await prepare({ DATABASE_URL: url });
const admin = new URL(url); admin.pathname = '/postgres'; say();
const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(ROOT, 'server/dist/test/ai.js'), ...process.argv.slice(2)], { cwd: join(ROOT, 'server'), stdio: 'inherit', env: { ...process.env, ...env, NODE_ENV: 'development', TEST_DATABASE_URL: admin.href } });
p.on('exit', (code) => end(code ?? 1));
