/* Generates autogen-charts.html from autogen-variance-results.json. */
import { readFileSync, writeFileSync } from 'node:fs';
const j = JSON.parse(readFileSync('autogen-variance-results.json', 'utf8'));

function groupedBars(
  title: string,
  groups: string[],
  series: { name: string; color: string; values: (number | null)[] }[],
  yMax: number,
  note: string,
  fmt = (v: number) => String(v),
) {
  const W = 720,
    H = 320,
    L = 48,
    B = 36,
    T = 36,
    plotW = W - L - 14,
    plotH = H - T - B;
  const gw = plotW / groups.length;
  const bw = Math.min(28, (gw - 16) / series.length);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${title}">`;
  svg += `<text x="0" y="18" font-size="15" font-weight="700" fill="#f2f4f8">${title}</text>`;
  for (let i = 0; i <= 4; i++) {
    const y = T + plotH - (i / 4) * plotH;
    svg += `<line x1="${L}" y1="${y}" x2="${W - 10}" y2="${y}" stroke="#2a2f3d"/><text x="${L - 6}" y="${y + 4}" font-size="10" fill="#8b93a5" text-anchor="end">${fmt((yMax * i) / 4)}</text>`;
  }
  groups.forEach((g, gi) => {
    const x0 = L + gi * gw + (gw - bw * series.length - (series.length - 1) * 4) / 2;
    series.forEach((s, si) => {
      const v = s.values[gi] ?? 0;
      if (v === null) return;
      const h = (v / yMax) * plotH;
      svg += `<rect x="${x0 + si * (bw + 4)}" y="${T + plotH - h}" width="${bw}" height="${Math.max(h, v > 0 ? 2 : 0)}" rx="2" fill="${s.color}"><title>${s.name} ${g}: ${fmt(v)}</title></rect>`;
      svg += `<text x="${x0 + si * (bw + 4) + bw / 2}" y="${T + plotH - h - 5}" font-size="10" fill="#e8ecf4" text-anchor="middle">${v === 0 ? '0' : fmt(v)}</text>`;
    });
    svg += `<text x="${L + gi * gw + gw / 2}" y="${H - 12}" font-size="11" fill="#8b93a5" text-anchor="middle">${g}</text>`;
  });
  svg += '</svg>';
  const legend = series.map((s) => `<span style="color:${s.color}">■</span> ${s.name}`).join(' &nbsp; ');
  return `<div style="background:#12141b;border:1px solid #232838;border-radius:12px;padding:14px 16px;margin:14px 0">${svg}<div style="font-size:12px;color:#c8cede">${legend}</div><p style="font-size:12px;color:#8b93a5;margin:6px 0 0">${note}</p></div>`;
}
function stacked(title: string, groups: string[], bands: { name: string; color: string; values: number[] }[], note: string) {
  const W = 720,
    H = 320,
    L = 48,
    B = 36,
    T = 36,
    plotW = W - L - 14,
    plotH = H - T - B;
  const gw = plotW / groups.length;
  const bw = Math.min(52, gw * 0.55);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${title}">`;
  svg += `<text x="0" y="18" font-size="15" font-weight="700" fill="#f2f4f8">${title}</text>`;
  for (let i = 0; i <= 4; i++) {
    const y = T + plotH - (i / 4) * plotH;
    svg += `<line x1="${L}" y1="${y}" x2="${W - 10}" y2="${y}" stroke="#2a2f3d"/><text x="${L - 6}" y="${y + 4}" font-size="10" fill="#8b93a5" text-anchor="end">${i * 25}%</text>`;
  }
  groups.forEach((g, gi) => {
    const x = L + gi * gw + (gw - bw) / 2;
    let acc = 0;
    for (const band of bands) {
      const v = band.values[gi] ?? 0;
      const h = (v / 100) * plotH;
      svg += `<rect x="${x}" y="${T + plotH - acc - h}" width="${bw}" height="${h}" fill="${band.color}"><title>${g} ${band.name}: ${v}%</title></rect>`;
      if (v >= 9)
        svg += `<text x="${x + bw / 2}" y="${T + plotH - acc - h / 2 + 4}" font-size="10" fill="#0b0d12" font-weight="700" text-anchor="middle">${v}%</text>`;
      acc += v;
    }
    svg += `<text x="${L + gi * gw + gw / 2}" y="${H - 12}" font-size="11" fill="#8b93a5" text-anchor="middle">${g}</text>`;
  });
  svg += '</svg>';
  const legend = bands.map((b) => `<span style="color:${b.color}">■</span> ${b.name}`).join(' &nbsp; ');
  return `<div style="background:#12141b;border:1px solid #232838;border-radius:12px;padding:14px 16px;margin:14px 0">${svg}<div style="font-size:12px;color:#c8cede">${legend}</div><p style="font-size:12px;color:#8b93a5;margin:6px 0 0">${note}</p></div>`;
}

const buckets = ['pick1', 'picks2-5', 'picks6-14', 'picks15-29', 'picks30-44', 'picks45-60'];
const b50 = j.bust.slider50;
const b100 = j.bust.slider100;
const outcomeBands = (b: any) => [
  { name: 'Bust (peak <75)', color: '#e5484d', values: buckets.map((k) => b[k].bust_peak_lt75_pct) },
  {
    name: 'Rotation (75–79)',
    color: '#f5b82e',
    values: buckets.map((k) => +(b[k].bust_peak_lt80_pct - b[k].bust_peak_lt75_pct).toFixed(2)),
  },
  {
    name: 'Starter (80–84)',
    color: '#4ea1f2',
    values: buckets.map((k) => +(b[k].neverStar_peak_lt85_pct - b[k].bust_peak_lt80_pct).toFixed(2)),
  },
  {
    name: 'Star (85–89)',
    color: '#4ade80',
    values: buckets.map((k) => +(100 - b[k].neverStar_peak_lt85_pct - b[k].star90_pct).toFixed(2)),
  },
  { name: 'Superstar (90+)', color: '#b78cff', values: buckets.map((k) => b[k].star90_pct) },
];
const posLabels = ['PG', 'SG', 'SF', 'PF', 'C'];
const posGap = posLabels.map((p) => j.variance.byPosition[p].meanGap);
const gapHist = j.variance.gapHistogramPct;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Auto-generated players: variance &amp; bust rates</title></head>
<body style="margin:0;background:#0b0d12;color:#e8ecf4;font-family:system-ui,sans-serif">
<div style="max-width:800px;margin:0 auto;padding:24px 16px 48px">
<h1 style="font-size:24px;margin:0 0 4px">Auto-generated players: playstyle variance &amp; bust rates</h1>
<p style="color:#8b93a5;margin:0">200 generated classes per arm (<code>autogen-variance-test.ts</code>, seeded). Developed peaks: 16-season core progression at 28 MPG unless noted.</p>
${stacked('Career outcome by draft slot (default quality)', buckets, outcomeBands(b50), 'Even #1 picks bust below 75 OVR 6.5% of the time and never reach 85+ half the time. By picks 15+, the median career is a sub-75 outcome — late picks are dart throws, stars come from the top of the board.')}
${groupedBars(
  'Bust rate (peak &lt;80) by slot — default vs max quality vs buried (12 MPG)',
  buckets,
  [
    { name: 'Default (50) @28 MPG', color: '#4ea1f2', values: buckets.map((k) => b50[k].bust_peak_lt80_pct) },
    { name: 'Max quality (100) @28 MPG', color: '#4ade80', values: buckets.map((k) => b100[k].bust_peak_lt80_pct) },
    {
      name: 'Default @12 MPG (buried, top-14 only)',
      color: '#e5484d',
      values: buckets.map((k) => b50[`${k}@12mpg`]?.bust_peak_lt80_pct ?? null),
    },
  ],
  100,
  'Share peaking below 80 OVR (never a starter). Lottery picks bust <80 at 64% by default — max draft quality cuts that to 34%, and burying a top pick at 12 MPG pushes his bust rate from 23% to 32%.',
  (v) => v.toFixed(0) + '%',
)}
${groupedBars(
  'Playstyle specialization: skill gap by position (mean, family max−min)',
  posLabels,
  [{ name: 'Mean specialization gap', color: '#b78cff', values: posGap }],
  32,
  'Points between a player’s best and worst skill family. PGs are hyper-specialized (gap 29.5, 99.8% have gap ≥15, 87% playmaking-first); centers split rim/rebounding (99.6%); SFs are the generic hybrid (gap 12.5, only 27% specialists).',
  (v) => v.toFixed(1),
)}
${groupedBars(
  'Specialization histogram (all 12,000 generated players)',
  Object.keys(gapHist),
  [{ name: 'Share of players', color: '#f5b82e', values: Object.values(gapHist) }],
  50,
  'Only 3.7% of generated players are flat (gap &lt;8); 46% have a 20+ point chasm between best and worst families. Underlying skill variance is high — and after relative-shape classification, labels spread too: “Rotation Swingman” dropped from 74.5% to 35.4% of prospects, entropy up from 1.05 to 2.69 bits across the same 12 labels.',
  (v) => v.toFixed(1) + '%',
)}
<div style="background:#12141b;border:1px solid #232838;border-radius:12px;padding:14px 16px;margin:14px 0">
<h3 style="margin:0 0 8px;font-size:15px">Reading the variance</h3>
<table style="border-collapse:collapse;font-size:13px;width:100%">
<tr style="color:#8b93a5;text-align:left"><th style="padding:4px 8px">Position</th><th style="padding:4px 8px">Avg gap</th><th style="padding:4px 8px">Specialists ≥15</th><th style="padding:4px 8px">Top family mix</th><th style="padding:4px 8px">Distinct archetypes</th></tr>
${posLabels
  .map((p) => {
    const v = j.variance.byPosition[p];
    const top = Object.entries(v.topFamilyShare)
      .sort((a: any, b: any) => b[1] - a[1])
      .slice(0, 2)
      .map(([k, val]: any) => `${k} ${val}%`)
      .join(', ');
    return `<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">${p}</td><td style="padding:5px 8px">${v.meanGap}</td><td style="padding:5px 8px">${v.specialists_ge15_pct}%</td><td style="padding:5px 8px">${top}</td><td style="padding:5px 8px">${v.distinctArchetypes}</td></tr>`;
  })
  .join('')}
</table>
<p style="font-size:12px;color:#8b93a5;margin:8px 0 0">Hidden arcs spread evenly (Steady 23%, Boom-or-Bust 19%, Late Bloomer 17%, Ageless 16%, Prodigy 13%, Flash-in-the-Pan 11%) — development variance is healthy; the sameness is in the scout label layer, not the players. PG tendency spread is moderate (usage IQR 21–25, 3PT-rate IQR 25–30); centers almost never shoot (median 3PT rate 4.9).</p>
</div>
</div></body></html>`;
writeFileSync('autogen-charts.html', html);
console.log('wrote autogen-charts.html', html.length);
