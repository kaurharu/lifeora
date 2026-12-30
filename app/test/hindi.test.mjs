import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { READY, UNIT_NAMES } from '@lifeora/shared';
import { words } from './words.mjs';

const code = ts.transpileModule(readFileSync(new URL('../src/lib/hi.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { hi } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const all = [...new Set([...words(), ...UNIT_NAMES, ...Object.values(READY).flat()])], gaps = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();

test('every sentence has a Hindi translation', () => assert.deepEqual(all.filter((w) => !hi[w]), []));
test('Hindi keeps the same blanks to fill in', () => assert.deepEqual(Object.keys(hi).filter((k) => gaps(k) !== gaps(hi[k])), []));
test('no translation is left over', () => assert.deepEqual(Object.keys(hi).filter((k) => !all.includes(k)), []));
