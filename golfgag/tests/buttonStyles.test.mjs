import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";

function appFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return appFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

test("every native app button opts into the shared Golfgag action styles", () => {
  const root = new URL("../src/", import.meta.url);
  const files = appFiles(root.pathname);
  const css = readFileSync(new URL("app/globals.css", root), "utf8");
  for (const path of files) {
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(source) === "button") {
        const at = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        const variant = node.attributes.properties.find((prop) => ts.isJsxAttribute(prop) && prop.name.getText(source) === "data-golf-button");
        assert.ok(variant?.initializer, `${path}:${at} is missing data-golf-button`);
        const values = variant.initializer.getText(source).match(/"([a-z-]+)"/g);
        assert.ok(values?.length, `${path}:${at} has no supported variants`);
        for (const value of values) {
          assert.ok(css.includes(`[data-golf-button=${value}]`), `${path}:${at} uses an undefined variant: ${value}`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
});
