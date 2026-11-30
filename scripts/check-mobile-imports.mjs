// The mobile app runs the till's own code from lib/pos/ (see the shared-core
// refactor in the mobile plan). That only works while that code stays free
// of anything that needs a Next.js server: server-only, next/*, Node's
// crypto, or the Supabase server client. One stray import and the phone
// build breaks, or worse, pulls a server secret path into the APK.
//
// This walks the import graph from the files the phone reuses and fails if
// any of them reach a forbidden module, printing the chain that got there.
// It reports; it does not fix. Run with `npm run check:mobile` (also part of
// `npm run check`).
//
// Type-only imports (`import type ...`, `export type ... from`) are skipped:
// they vanish at compile time and cannot pull code onto the phone.

import fs from "fs";
import path from "path";

const ROOT = path.resolve(process.cwd());

const ENTRIES = [
  "lib/pos/sale.ts",
  "lib/pos/outbox.ts",
  "lib/pos/registration.ts",
  "lib/pos/shift.ts",
  "lib/pos/held.ts",
  "lib/pos/refunds.ts",
  "lib/pos/customers.ts",
  "lib/pos/receipt.ts",
  "lib/pos/stock.ts",
  "lib/pos/printer/index.ts",
  "lib/money.ts",
  "lib/ids.ts",
];

function forbidden(spec) {
  if (spec === "server-only") return "server-only";
  if (spec === "next" || spec.startsWith("next/")) return "next/*";
  if (spec === "crypto" || spec === "node:crypto") return "crypto";
  if (spec === "@/lib/supabase" || spec.startsWith("@/lib/supabase/") || spec.startsWith("@/lib/supabase.")) {
    return "@/lib/supabase";
  }
  return null;
}

const EXTS = [".ts", ".tsx", ".js", ".mjs", ".jsx"];

function resolveFile(base) {
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of EXTS) if (fs.existsSync(base + ext)) return base + ext;
  for (const ext of EXTS) {
    const index = path.join(base, "index" + ext);
    if (fs.existsSync(index)) return index;
  }
  return null;
}

// Returns an absolute file path for local imports, or null for packages.
function resolveLocal(spec, fromFile) {
  if (spec.startsWith("@/")) return resolveFile(path.join(ROOT, spec.slice(2)));
  if (spec.startsWith("./") || spec.startsWith("../")) {
    return resolveFile(path.resolve(path.dirname(fromFile), spec));
  }
  return null;
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function importsOf(file) {
  const src = stripComments(fs.readFileSync(file, "utf8"));
  const specs = new Set();
  // import ... from "x" / export ... from "x", skipping type-only forms.
  for (const m of src.matchAll(/\b(import|export)\s+([^;]*?)\s+from\s+["']([^"']+)["']/g)) {
    if (/^type\s/.test(m[2])) continue;
    specs.add(m[3]);
  }
  // Side-effect imports: import "x";
  for (const m of src.matchAll(/\bimport\s+["']([^"']+)["']/g)) specs.add(m[1]);
  // Dynamic imports and requires still land in the bundle.
  for (const m of src.matchAll(/\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g)) specs.add(m[1]);
  return [...specs];
}

const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");

const problems = [];
const seen = new Map(); // file -> chain that first reached it
const queue = [];

for (const entry of ENTRIES) {
  const file = path.join(ROOT, entry);
  if (!fs.existsSync(file)) {
    problems.push(`${entry}: entry file not found`);
    continue;
  }
  if (!seen.has(file)) {
    seen.set(file, [rel(file)]);
    queue.push(file);
  }
}

while (queue.length) {
  const file = queue.shift();
  const chain = seen.get(file);
  for (const spec of importsOf(file)) {
    const bad = forbidden(spec);
    if (bad) {
      problems.push(`${[...chain, spec].join(" -> ")}   (${bad})`);
      continue;
    }
    const local = resolveLocal(spec, file);
    if (spec.startsWith("@/") || spec.startsWith(".")) {
      if (!local) {
        problems.push(`${chain.join(" -> ")}: cannot resolve "${spec}"`);
        continue;
      }
      if (!seen.has(local)) {
        seen.set(local, [...chain, rel(local)]);
        queue.push(local);
      }
    }
  }
}

if (problems.length) {
  console.error(`Mobile import check: ${problems.length} problem(s) in code the phone reuses.\n`);
  for (const p of problems) console.error("  " + p);
  console.error(
    "\nThe files above must not need a Next.js server. Move the server-only part out," +
      " or keep the phone off that path."
  );
  process.exit(1);
}

console.log(`Mobile import check: ${seen.size} files reachable from ${ENTRIES.length} entries, none reach server code.`);
