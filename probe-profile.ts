// Analyze Chrome cpuprofile: self time per function + parents of zod frames.
const raw = JSON.parse(await Bun.file('probe.cpuprofile.json.cpuprofile').text());
const nodes = new Map(raw.nodes.map((n: any) => [n.id, n]));
const parent = new Map<number, number>();
for (const n of raw.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const self = new Map<number, number>();
for (let i = 0; i < raw.samples.length; i++) {
  const id = raw.samples[i];
  const d = raw.timeDeltas[i] ?? 1000;
  self.set(id, (self.get(id) ?? 0) + d);
}
const name = (n: any) => n.callFrame.functionName || '(anon)';
const loc = (n: any) => `${n.callFrame.url.split(/[\\/]/).pop()}:${n.callFrame.lineNumber + 1}`;
function showChain(id: number, depth = 6) {
  let cur: any = nodes.get(id);
  const parts: string[] = [];
  for (let i = 0; i < depth && cur; i++) {
    parts.push(`${name(cur)} ${loc(cur)}`);
    cur = nodes.get(parent.get(cur.id) ?? -1);
  }
  return parts.join(' <- ');
}
// Top self frames with parent chains
const tops = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
for (const [id, t] of tops) {
  const n = nodes.get(id);
  console.log(`${(t / 1000).toFixed(0)}ms self ${name(n)} ${loc(n)}`);
  console.log('   ', showChain(id, 5));
}
// Inclusive: simulateLeagueGame node children totals via subtree sums (sample-based: count samples in subtree)
const hitCount = new Map<number, number>();
for (const s of raw.samples) {
  let cur = s;
  while (cur !== undefined) {
    hitCount.set(cur, (hitCount.get(cur) ?? 0) + 1);
    cur = parent.get(cur);
  }
}
console.log('\n-- inclusive top (sample hits) --');
for (const [id, c] of [...hitCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) {
  const n = nodes.get(id);
  console.log(`${c} ${name(n)} ${loc(n)}`);
}
