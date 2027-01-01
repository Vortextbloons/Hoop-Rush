import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const h = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const mode = process.argv[2] ?? "save";
if (mode === "save") {
  const R = JSON.parse(readFileSync("torture-results.json", "utf8"));
  const P = JSON.parse(readFileSync("torture-probes.json", "utf8"));
  const out: Record<string, string> = {};
  for (const r of R.longRuns) out[`seed:${r.seedLabel}`] = h({ captures: r.captures, finalPhase: r.finalPhase, finalStatus: r.finalStatus, commands: r.commands });
  for (const k of Object.keys(P).sort()) if (k !== "generatedAt" && k !== "mode") out[`probe:${k}`] = h(P[k]);
  writeFileSync("torture-baseline-hashes.json", JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
} else {
  const base = JSON.parse(readFileSync("torture-baseline-hashes.json", "utf8"));
  const R = JSON.parse(readFileSync("torture-results.json", "utf8"));
  const P = JSON.parse(readFileSync("torture-probes.json", "utf8"));
  let ok = true;
  for (const r of R.longRuns) {
    const got = h({ captures: r.captures, finalPhase: r.finalPhase, finalStatus: r.finalStatus, commands: r.commands });
    const want = base[`seed:${r.seedLabel}`];
    console.log(`seed ${r.seedLabel}: ${got === want ? "IDENTICAL" : "DIFFERS"} (${got} vs ${want})`);
    if (got !== want) ok = false;
  }
  for (const k of Object.keys(P).sort()) {
    if (k === "generatedAt" || k === "mode") continue;
    const got = h(P[k]); const want = base[`probe:${k}`];
    console.log(`probe ${k}: ${got === want ? "IDENTICAL" : "DIFFERS"} (${got} vs ${want})`);
    if (got !== want) ok = false;
  }
  console.log(ok ? "ALL IDENTICAL" : "MISMATCH FOUND");
}
