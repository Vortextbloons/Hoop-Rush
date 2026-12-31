import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const engine = JSON.parse(readFileSync(resolve(root, 'perf-baseline.json'), 'utf8'));
const lowendPath = resolve(root, 'perf-baseline-lowend.json');
const lowend = existsSync(lowendPath) ? JSON.parse(readFileSync(lowendPath, 'utf8')) : null;
const cap = JSON.parse(readFileSync(resolve(root, 'perf-cap-rush-baseline.json'), 'utf8'));
const universePath = resolve(root, 'perf-universe-baseline.json');
const universe = existsSync(universePath) ? JSON.parse(readFileSync(universePath, 'utf8')) : null;
const lat = JSON.parse(
  readFileSync(resolve(root, 'tools/latency-harness/results/latest.json'), 'utf8'),
);

const f2 = (n) => n.toFixed(2);
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function hbars(
  rows,
  { w = 640, barH = 16, gap = 5, colors = ['var(--chart-1)', 'var(--chart-2)'] } = {},
) {
  const max = Math.max(...rows.flatMap((r) => r.values.map((v) => v.value)), 0.001);
  const labelW = 150;
  const valW = 86;
  const plotW = w - labelW - valW;
  const h = rows.length * (barH * 2 + gap) + 8;
  let x = 0;
  const parts = [
    `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" style="font-family:var(--font-sans)">`,
  ];
  for (const row of rows) {
    const y = x;
    parts.push(
      `<text x="0" y="${y + barH - 4}" font-size="12" fill="var(--foreground)">${esc(row.label)}</text>`,
    );
    row.values.forEach((v, i) => {
      const bw = Math.max(1.5, (v.value / max) * plotW);
      const by = y + i * barH + 2;
      parts.push(
        `<rect x="${labelW}" y="${by}" width="${bw.toFixed(1)}" height="${barH - 6}" rx="4" fill="${colors[i % colors.length]}"/>`,
      );
      parts.push(
        `<text x="${labelW + bw + 6}" y="${by + barH - 9}" font-size="11.5" fill="var(--muted)" font-family="var(--font-mono)">${esc(v.text)}</text>`,
      );
    });
    x += barH * 2 + gap;
  }
  parts.push('</svg>');
  return parts.join('');
}

const engineRows = [
  ['poolCold', 'pool cold'],
  ['poolCached', 'pool cached'],
  ['singleGame', 'single game'],
  ['challenge82', '82-game run'],
].map(([key, label]) => ({
  label: `${label} (n=${engine[key].sampleCount})`,
  values: [
    { value: engine[key].medianMs, text: `${f2(engine[key].medianMs)} ms med` },
    { value: engine[key].p95Ms, text: `${f2(engine[key].p95Ms)} ms p95` },
  ],
}));

const capPolicies = cap.policies ?? [];
const capRows = capPolicies.map((p) => ({
  label: `${p.policy} total`,
  values: [
    { value: p.phases.total.medianMs, text: `${f2(p.phases.total.medianMs)} ms med` },
    { value: p.phases.total.p95Ms, text: `${f2(p.phases.total.p95Ms)} ms p95` },
  ],
}));
const balanced = capPolicies.find((p) => p.policy === 'balanced') ?? capPolicies[0];
const phaseNames = [
  'seasonSimulate',
  'seasonAccept',
  'leagueSimulate',
  'leagueAccept',
  'seasonFinalize',
  'standings',
  'postseasonStep',
  'postseasonSimulate',
  'postseasonAccept',
  'postseasonFinalize',
];
const phaseRows = balanced
  ? phaseNames.map((name) => ({
      label: name,
      values: [
        { value: balanced.phases[name].medianMs, text: `${f2(balanced.phases[name].medianMs)} ms` },
      ],
    }))
  : [];

const universePhaseKeys = [
  'createLeague',
  'serializeSave',
  'deserializeSave',
  'cloneState',
  'advanceRegular10',
  'tradeOffers',
  'reportCard',
];
const universeSeasonKeys = [
  'seasonRegular',
  'seasonPlayoffs',
  'seasonDraft',
  'seasonOffseason',
  'seasonProgression',
  'seasonNextSeason',
  'seasonTotal',
];
const universeRows = universe
  ? [...universePhaseKeys, ...universeSeasonKeys].map((key) => ({
      label: key,
      values: [
        {
          value: universe.phases[key].medianMs,
          text: `${f2(universe.phases[key].medianMs)} ms med`,
        },
        { value: universe.phases[key].p95Ms, text: `${f2(universe.phases[key].p95Ms)} ms p95` },
      ],
    }))
  : [];

const latRows = (lat.stages ?? []).map((s) => ({
  label: `${s.transport} · ${s.roomPairs} pair${s.roomPairs === 1 ? '' : 's'}`,
  values: [
    { value: s.clientToClientMs.p50Ms, text: `${f2(s.clientToClientMs.p50Ms)} ms med` },
    { value: s.clientToClientMs.p95Ms, text: `${f2(s.clientToClientMs.p95Ms)} ms p95` },
  ],
}));

const harnessPath = resolve(root, '.verify-report.json');
const harness = existsSync(harnessPath) ? JSON.parse(readFileSync(harnessPath, 'utf8')) : null;
const harnessPhases = new Map();
for (const r of harness?.results ?? []) {
  let id = 'other';
  if (r.label === 'format' || r.label === 'fix:format') id = 'format';
  else if (r.label.includes(':test')) id = 'test';
  else if (r.label.endsWith(':check')) id = 'check';
  else if (r.label.includes(':lint')) id = 'lint';
  harnessPhases.set(id, (harnessPhases.get(id) ?? 0) + r.ms);
}
const harnessTaskMs = [...harnessPhases.values()].reduce((sum, ms) => sum + ms, 0);
const harnessRows = [...harnessPhases.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([id, ms]) => ({
    label: `${id} (${harnessTaskMs > 0 ? ((ms / harnessTaskMs) * 100).toFixed(1) : '0'}%)`,
    values: [{ value: ms, text: `${(ms / 1000).toFixed(1)}s` }],
  }));
const harnessSlowest = [...(harness?.results ?? [])].sort((a, b) => b.ms - a.ms).slice(0, 8);

const broadcast8 = (lat.stages ?? []).find((s) => s.transport === 'broadcast' && s.roomPairs === 8);
const kpis = [
  ['Single game (median)', `${f2(engine.singleGame.medianMs)} ms`],
  ['82-game run (median)', `${f2(engine.challenge82.medianMs)} ms`],
  ['Cap Rush total · balanced', balanced ? `${f2(balanced.phases.total.medianMs)} ms` : '—'],
  ['Latency broadcast · 8 pairs', broadcast8 ? `${f2(broadcast8.clientToClientMs.p50Ms)} ms` : '—'],
];

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Hoop Rush — performance</title>
<style>
  body { margin: 0; font-family: var(--font-sans); color: var(--foreground); }
  .wrap { display: flex; flex-direction: column; gap: 10px; padding: 4px 2px 8px; }
  h1 { font-size: 20px; margin: 4px 0 2px; }
  h2 { font-size: 15px; margin: 0 0 4px; }
  .sub { color: var(--muted); font-size: 12.5px; margin: 0 0 6px; }
  .card { background: var(--card); border-radius: var(--radius); padding: 12px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .kpi .v { font-size: 24px; font-weight: 700; font-family: var(--font-mono); }
  .kpi .k { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .legend { font-size: 12px; color: var(--muted); margin: 2px 0 8px; }
  .sw { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin: 0 4px 0 10px; vertical-align: -1px; }
  .tblwrap { overflow-x: auto; margin-top: 10px; }
  table { border-collapse: collapse; font-size: 12.5px; font-family: var(--font-mono); }
  th, td { padding: 2px 10px 2px 0; text-align: right; white-space: nowrap; }
  th { color: var(--muted); font-family: var(--font-sans); font-weight: 600; }
  td:first-child, th:first-child { text-align: left; font-family: var(--font-sans); }
</style>
</head>
<body>
<div class="wrap">
  <div>
    <h1>Hoop Rush — performance snapshot</h1>
    <p class="sub">Engine ${esc(engine.engineVersion)} · data ${esc(engine.dataVersion)} · fingerprint ${esc(engine.environment?.fingerprint ?? '')}<br>
    Sources: perf-baseline.json (engine, ${engine.singleGame?.sampleCount ?? '?'} samples) · perf-cap-rush-baseline.json (${cap.samples ?? '?'} samples) · latency harness ${esc(lat.generatedAt ?? '')}</p>
  </div>

  <div class="kpis">
    ${kpis.map(([k, v]) => `<div class="card kpi"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`).join('')}
  </div>

  <section class="card">
    <h2>Engine timings</h2>
    <p class="sub">Median (top bar) vs p95 (bottom bar) per measurement, milliseconds.</p>
    ${hbars(engineRows)}
  </section>

  ${
    lowend
      ? `<section class="card">
    <h2>Low-end device profile (simulated on this PC)</h2>
    <p class="sub">Constraints: ${lowend.constraints.cpuLoadThreads} CPU-load threads · ${lowend.constraints.memoryPressureMb} MB held RAM · ${lowend.constraints.storageLatencyMs} ms/storage load. Calibration ${Math.round(lowend.calibrationOpsPerSec).toLocaleString('en-US')} ops/s. <span class="sw" style="background:var(--chart-1)"></span>desktop <span class="sw" style="background:var(--chart-2)"></span>low-end (simulated)</p>
    ${hbars(
      [
        ['poolCold', 'pool cold'],
        ['singleGame', 'single game'],
        ['challenge82', '82-game run'],
      ].map(([k, label]) => ({
        label: `${label} · ${(lowend[k].medianMs / engine[k].medianMs).toFixed(1)}x`,
        values: [
          { value: engine[k].medianMs, text: `${f2(engine[k].medianMs)} ms desktop` },
          { value: lowend[k].medianMs, text: `${f2(lowend[k].medianMs)} ms low-end` },
        ],
      })),
    )}
    <p class="sub">Projection: work units (single game ≈ ${lowend.singleGameOps.toLocaleString('en-US')} ops, 82-game ≈ ${lowend.challenge82Ops.toLocaleString('en-US')} ops) ÷ target device ops/s (run <code>perf engine</code> calibration there). Simulation is approximate (±~40% on work units).</p>
  </section>`
      : ''
  }

  <section class="card">
    <h2>Cap Rush phase timings</h2>
    <p class="sub">Total per policy, then the balanced-policy phase breakdown (medians, ms).</p>
    ${hbars(capRows)}
    ${hbars(phaseRows, { colors: ['var(--chart-3)'] })}
  </section>

  ${
    universe
      ? `<section class="card">
    <h2>Franchise Universe lifecycle (MyNBA / Hot Seat, headless)</h2>
    <p class="sub">30 teams · ${universe.counts.playerCount} players · save median ${Math.round(universe.saveSizeBytes.medianBytes / 1024)} KB JSON · ${universe.samples} samples. Re-run: <code>hoop-rush perf universe --samples 3 --write-baseline perf-universe-baseline.json</code></p>
    ${hbars(universeRows)}
  </section>`
      : ''
  }

  <section class="card">
    <h2>Multiplayer latency (recorded)</h2>
    <p class="sub">Client-to-client delivery, recorded ${esc(lat.generatedAt ?? 'unknown')} by tools/latency-harness. Re-run: <code>hoop-rush perf latency --run</code></p>
    ${hbars(latRows)}
    <div class="tblwrap"><table>
      <tr><th>transport</th><th>pairs</th><th>n</th><th>median</th><th>p95</th><th>p99</th></tr>
      ${(lat.stages ?? []).map((s) => `<tr><td>${esc(s.transport)}</td><td>${s.roomPairs}</td><td>${s.samples}</td><td>${f2(s.clientToClientMs.p50Ms)}</td><td>${f2(s.clientToClientMs.p95Ms)}</td><td>${f2(s.clientToClientMs.p99Ms)}</td></tr>`).join('')}
    </table></div>
  </section>

  ${
    harness
      ? `<section class="card">
    <h2>Test harness (verify)</h2>
    <p class="sub">Recorded ${esc(harness.generatedAt ?? 'unknown')} · wall ${harness.wallMs ? `${(harness.wallMs / 1000).toFixed(1)}s` : 'n/a (pre-wallMs report)'} · summed task time ${(harnessTaskMs / 1000).toFixed(1)}s. Full audit: <code>hoop-rush perf harness</code> (re-measure: <code>perf harness --run</code>).</p>
    ${hbars(harnessRows)}
    <div class="tblwrap"><table>
      <tr><th>slowest task</th><th>time</th><th>pass</th></tr>
      ${harnessSlowest.map((r) => `<tr><td>${esc(r.label)}</td><td>${(r.ms / 1000).toFixed(2)}s</td><td>${r.ok ? 'yes' : 'FAIL'}</td></tr>`).join('')}
    </table></div>
  </section>`
      : ''
  }

  <p class="sub">Regenerate: <code>bun run hoop-rush perf report --samples 50</code> · compare locally against the committed baselines at the repo root.</p>
</div>
</body>
</html>`;

const out = resolve(root, 'perf-dashboard.html');
writeFileSync(out, html, 'utf8');
console.log('wrote', out, html.length, 'bytes');
console.log(
  'singleGame median',
  engine.singleGame.medianMs,
  'challenge82',
  engine.challenge82.medianMs,
);
console.log(
  'cap balanced total',
  balanced?.phases?.total?.medianMs,
  'premium total',
  capPolicies[1]?.phases?.total?.medianMs,
);
console.log('latency stages', (lat.stages ?? []).length, 'generatedAt', lat.generatedAt);
