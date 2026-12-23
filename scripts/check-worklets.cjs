// Finds worklet mistakes that only crash on a phone. See "Worklet traps" in CLAUDE.md.
const ts = require('typescript');
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '../src'), files = [];
(function walk(d){ for (const e of fs.readdirSync(d,{withFileTypes:true})) { const p = path.join(d,e.name);
  if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) && !/\.d\.ts$/.test(e.name)) files.push(p); } })(root);
const isFn = n => ts.isFunctionDeclaration(n)||ts.isFunctionExpression(n)||ts.isArrowFunction(n)||ts.isMethodDeclaration(n);
const isWorklet = f => f.body && ts.isBlock(f.body) && f.body.statements.length && ts.isExpressionStatement(f.body.statements[0]) && ts.isStringLiteral(f.body.statements[0].expression) && f.body.statements[0].expression.text==='worklet';
let bad = 0, count = 0;
for (const file of files) {
  const sf = ts.createSourceFile(file, fs.readFileSync(file,'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const decl = new Map(), imported = new Set();
  for (const s of sf.statements) if (ts.isImportDeclaration(s) && s.importClause) { const c = s.importClause; if (c.name) imported.add(c.name.text);
    const b = c.namedBindings; if (b) ts.isNamespaceImport(b) ? imported.add(b.name.text) : b.elements.forEach(e => imported.add(e.name.text)); }
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name) decl.set(s.name.text, { pos: s.pos, worklet: isWorklet(s), fn: true });
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) decl.set(d.name.text, { pos: s.pos, fn: !!d.initializer && isFn(d.initializer), worklet: !!d.initializer && isFn(d.initializer) && isWorklet(d.initializer) });
  }
  for (const s of sf.statements) (function visit(n){
    if (isFn(n) && isWorklet(n)) { count++;
      for (const prm of n.parameters) if (prm.initializer) (function d(m){ if (ts.isIdentifier(m) && (decl.has(m.text) || imported.has(m.text))) { bad++;
        console.log(`DEFAULT ${path.relative(root,file)}:${sf.getLineAndCharacterOfPosition(m.getStart()).line+1}  parameter default uses ${m.text}: read it in the body instead`); } ts.forEachChild(m, d); })(prm.initializer);
      // only worklets created while the module loads are affected
      let p = n.parent, nested = false; while (p) { if (isFn(p)) nested = true; p = p.parent; }
      const own = n.name && n.name.text || (ts.isVariableDeclaration(n.parent) && n.parent.name.text) || '<anon>';
      if (!ts.isFunctionDeclaration(n) && !n.name && ts.isVariableDeclaration(n.parent)) (function self(m){ if (ts.isIdentifier(m) && m.text === own && !(ts.isPropertyAccessExpression(m.parent) && m.parent.name === m)) { bad++;
        console.log(`SELF   ${path.relative(root,file)}:${sf.getLineAndCharacterOfPosition(m.getStart()).line+1}  const ${own} is a worklet that refers to itself: use a function declaration, or drop the inner directive`); return; } ts.forEachChild(m, self); })(n.body);
      const seen = new Set();
      (function refs(m){ if (ts.isIdentifier(m) && decl.has(m.text) && !seen.has(m.text) && m.text !== own) {
          const par = m.parent; const prop = (ts.isPropertyAccessExpression(par) && par.name===m)||(ts.isPropertyAssignment(par)&&par.name===m)||ts.isTypeReferenceNode(par);
          if (!prop) { seen.add(m.text); const d = decl.get(m.text);
            const line = sf.getLineAndCharacterOfPosition(m.getStart()).line+1;
            if (!nested && d.pos > s.pos) { bad++; console.log(`ORDER  ${path.relative(root,file)}:${line}  ${own} uses ${m.text} (declared later)`); }
            if (d.fn && !d.worklet && ts.isCallExpression(par) && par.expression===m) { bad++; console.log(`PLAIN  ${path.relative(root,file)}:${line}  ${own} calls ${m.text} (no 'worklet' directive)`); } } }
        ts.forEachChild(m, refs); })(n.body);
    } ts.forEachChild(n, visit); })(s);
}
console.log(`${count} worklets in ${files.length} files, ${bad} problems`);
if (bad > 0) process.exitCode = 1;
