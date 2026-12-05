/**
 * AST audit for React hook-order violations in the PaperThink client sources.
 *
 * Flags hook calls that are reachable after a top-level early return, or that
 * sit inside a conditional/loop/try block of a component function — the two
 * classic causes of React error #310 ("Rendered more hooks than during the
 * previous render") when a component renders first without, then with, data.
 *
 * Usage: node tools/hook-ast-audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse } from '../.tmp-audit/node_modules/acorn/dist/acorn.mjs';

const dir = path.resolve(import.meta.dirname, '..', 'src', 'client');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
const HOOK_RE = /^use[A-Z]/;
let problems = 0;

function isHookCall(node) {
  if (!node || node.type !== 'CallExpression') return false;
  const callee = node.callee;
  let name = '';
  if (callee.type === 'MemberExpression') {
    const obj = callee.object;
    const prop = callee.property;
    if (obj && obj.type === 'Identifier' && obj.name === 'React' && prop && prop.type === 'Identifier') name = prop.name;
  } else if (callee.type === 'Identifier') {
    name = callee.name;
  }
  return HOOK_RE.test(name);
}

function containsHook(node) {
  let found = null;
  (function walk(n) {
    if (!n || found) return;
    if (!Array.isArray(n) && typeof n === 'object') {
      if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') return; // do not descend into nested components/handlers
      if (isHookCall(n)) {
        found = n;
        return;
      }
      for (const key of Object.keys(n)) {
        if (key === 'type' || key === 'start' || key === 'end') continue;
        const v = n[key];
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') walk(v);
      }
    }
  })(node);
  return found;
}

function functionName(node) {
  if (node.id && node.id.name) return node.id.name;
  if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') return node.id.name;
  return 'anonymous';
}

for (const file of files) {
  const source = fs.readFileSync(path.join(dir, file), 'utf8');
  let ast;
  try {
    ast = parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  } catch (error) {
    console.error(`PARSE FAIL ${file}: ${error.message}`);
    problems++;
    continue;
  }
  const report = (node, hook, why) => {
    problems++;
    const line = hook.loc ? hook.loc.start.line : '?';
    const fnLine = node.loc ? node.loc.start.line : '?';
    console.log(`⚠ ${file}:${line}  ${why}  (function at line ${fnLine})`);
  };
  (function walkTop(node, parentKey) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item) => walkTop(item, parentKey));
      return;
    }
    const isFn = node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression';
    if (isFn && node.body && node.body.type === 'BlockStatement') {
      const fn = node;
      const statements = fn.body.body || [];
      let sawEarlyExit = false;
      for (const stmt of statements) {
        const hook = containsHook(stmt);
        if (hook) {
          if (sawEarlyExit) report(fn, hook, 'hook after an early top-level return');
          if (stmt.type === 'IfStatement' || stmt.type === 'ForStatement' || stmt.type === 'ForOfStatement' || stmt.type === 'ForInStatement' || stmt.type === 'WhileStatement' || stmt.type === 'DoWhileStatement' || stmt.type === 'SwitchStatement' || stmt.type === 'TryStatement') {
            report(fn, hook, 'hook inside a conditional/loop block');
          }
        }
        if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement') sawEarlyExit = true;
        if (stmt.type === 'IfStatement') {
          // an if whose consequent/then returns counts as a potential early exit
          const hasReturn = (n) => {
            let hit = false;
            (function w(x) {
              if (!x || hit) return;
              if (Array.isArray(x)) return x.forEach(w);
              if (typeof x !== 'object') return;
              if (x.type === 'FunctionDeclaration' || x.type === 'FunctionExpression' || x.type === 'ArrowFunctionExpression') return;
              if (x.type === 'ReturnStatement') {
                hit = true;
                return;
              }
              for (const k of Object.keys(x)) {
                if (k === 'type' || k === 'start' || k === 'end') continue;
                const v = x[k];
                if (v && typeof v === 'object') w(v);
              }
            })(stmt.consequent);
            return hit;
          };
          if (hasReturn(stmt.consequent) || (stmt.alternate && hasReturn(stmt.alternate))) sawEarlyExit = true;
        }
      }
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') continue;
      const v = node[key];
      if (v && typeof v === 'object') walkTop(v, key);
    }
  })(ast, null);
}

console.log(`\n${problems} hook-order risk(s) found`);
process.exit(problems ? 1 : 0);
