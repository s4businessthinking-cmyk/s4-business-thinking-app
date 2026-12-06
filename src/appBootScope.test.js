import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// App boot runs inside one try/catch: a call to a state setter that belongs to MainApp (not App) throws a
// ReferenceError there, skips restoreLocalAuthSession and sends every cold start to the login page.
const src = readFileSync(new URL("./spare-parts-app.jsx", import.meta.url), "utf8");
const appStart = src.indexOf("export default function App()");
const appBody = src.slice(appStart);
const moduleHead = src.slice(0, src.indexOf("function MainApp("));

function declaredNames(code) {
  const names = new Set();
  for (const m of code.matchAll(/const\s*\[\s*\w+\s*,\s*(\w+)\s*\]\s*=/g)) names.add(m[1]);
  for (const m of code.matchAll(/(?:const|let|function)\s+(\w+)/g)) names.add(m[1]);
  return names;
}

function importedNames(code) {
  const names = new Set();
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
    for (const part of m[1].split(",")) {
      const name = part.split(/\s+as\s+/).pop().trim();
      if (name) names.add(name);
    }
  }
  return names;
}

test("App boot only calls setters declared in App or imported", () => {
  assert.ok(appStart > 0, "App component not found");
  const known = new Set([...declaredNames(appBody), ...importedNames(src), ...declaredNames(moduleHead), "setTimeout", "setInterval"]);
  const called = new Set([...appBody.matchAll(/(?<![\w.])(set[A-Z]\w*)\s*\(/g)].map((m) => m[1]));
  const unbound = [...called].filter((name) => !known.has(name));
  assert.deepEqual(unbound, []);
});
