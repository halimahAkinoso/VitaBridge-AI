#!/usr/bin/env node
/**
 * Finds text that would render outside a <Text> component.
 *
 * React Native crashes on a device when a string is a direct child of a View
 * (or of a component that passes children into one); on web it renders in
 * the browser's default font. This scans app/ and src/ for:
 *
 *  1. literal, template or interpolated text directly inside a layout
 *     component (View, Card, Section, Page, Pressable, ...);
 *  2. a Banner whose children mix text with elements (Banner wraps text
 *     only when all of its children are text).
 *
 * It recognises text by syntax (JSX text, string and template literals,
 * conditionals whose branches are those). A bare variable such as {name}
 * cannot be typed without the compiler, so it is not flagged.
 *
 * Usage: node scripts/check-raw-text.js   (exit code 1 when something is found)
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOTS = ['app', 'src'];
const LAYOUT = new Set([
  'View', 'ScrollView', 'SafeAreaView', 'KeyboardAvoidingView', 'Pressable',
  'TouchableOpacity', 'TouchableHighlight', 'Card', 'Section', 'Page', 'Modal',
]);

function files(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(full));
    else if (/\.tsx$/.test(entry.name)) out.push(full);
  }
  return out;
}

function isTextish(expr) {
  if (!expr) return false;
  switch (expr.kind) {
    case ts.SyntaxKind.StringLiteral:
    case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
    case ts.SyntaxKind.TemplateExpression:
    case ts.SyntaxKind.NumericLiteral:
      return true;
    case ts.SyntaxKind.ParenthesizedExpression:
      return isTextish(expr.expression);
    case ts.SyntaxKind.ConditionalExpression:
      return isTextish(expr.whenTrue) || isTextish(expr.whenFalse);
    case ts.SyntaxKind.BinaryExpression:
      // a && 'text', a || 'text', 'a' + b
      return isTextish(expr.right) || (expr.operatorToken.kind === ts.SyntaxKind.PlusToken && isTextish(expr.left));
    default:
      return false;
  }
}

function childKinds(children) {
  let text = 0;
  let elements = 0;
  const textNodes = [];
  for (const child of children) {
    if (ts.isJsxText(child)) {
      if (child.text.trim()) {
        text++;
        textNodes.push(child);
      }
    } else if (ts.isJsxExpression(child)) {
      if (!child.expression) continue; // comment
      if (isTextish(child.expression)) {
        text++;
        textNodes.push(child);
      } else if (
        ts.isJsxElement(child.expression) ||
        ts.isJsxSelfClosingElement(child.expression) ||
        ts.isConditionalExpression(child.expression) ||
        ts.isBinaryExpression(child.expression) ||
        ts.isCallExpression(child.expression)
      ) {
        elements++;
      }
    } else {
      elements++;
    }
  }
  return { text, elements, textNodes };
}

function tagName(node) {
  const name = node.openingElement.tagName;
  return ts.isIdentifier(name) ? name.text : name.getText();
}

const findings = [];
for (const root of ROOTS) {
  for (const file of files(path.join(__dirname, '..', root))) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node) => {
      if (ts.isJsxElement(node)) {
        const tag = tagName(node);
        const kinds = childKinds(node.children);
        const report = (child, why) => {
          const { line } = source.getLineAndCharacterOfPosition(child.getStart());
          findings.push(`${path.relative(path.join(__dirname, '..'), file)}:${line + 1}  <${tag}> ${why}: ${child.getText().trim().slice(0, 60)}`);
        };
        if (LAYOUT.has(tag)) kinds.textNodes.forEach((c) => report(c, 'text outside <Text>'));
        if (tag === 'Banner' && kinds.text && kinds.elements) {
          kinds.textNodes.forEach((c) => report(c, 'text mixed with elements'));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}

if (findings.length) {
  console.log(findings.join('\n'));
  console.log(`\n${findings.length} place(s) render text outside a Text component.`);
  process.exit(1);
}
console.log('No raw text outside Text components found.');
