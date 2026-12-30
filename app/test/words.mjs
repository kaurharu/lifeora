// Lists every sentence the app shows, so a missing Hindi translation is found by a test.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
const root = new URL('../src/', import.meta.url).pathname;
const files = readdirSync(root, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('hi.ts'));
export function words() {
  const out = new Set();
  for (const f of files) {
    const src = ts.createSourceFile(f, readFileSync(join(root, f), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const text = (n) => { if (ts.isStringLiteralLike(n)) out.add(n.text); else if (ts.isConditionalExpression(n)) { text(n.whenTrue); text(n.whenFalse); } else if (ts.isParenthesizedExpression(n)) text(n.expression); };
    const walk = (n) => {
      if (ts.isCallExpression(n) && n.expression.getText() === 't' && n.arguments[0]) text(n.arguments[0]);
      // Tables whose texts are translated where they are shown.
      if (ts.isVariableDeclaration(n) && ['ERR', 'TABS'].includes(n.name.getText())) { const deep = (m) => { if (ts.isPropertyAssignment(m) && ts.isStringLiteralLike(m.initializer) && (n.name.getText() === 'ERR' || m.name.getText() === 'label')) out.add(m.initializer.text); ts.forEachChild(m, deep); }; deep(n); }
      if (ts.isVariableDeclaration(n) && n.name.getText() === 'hello') { const deep = (m) => { if (ts.isStringLiteral(m)) out.add(m.text); ts.forEachChild(m, deep); }; deep(n); }
      ts.forEachChild(n, walk);
    };
    walk(src);
  }
  return [...out];
}
if (process.argv[2] === 'list') console.log(words().join('\n'));
