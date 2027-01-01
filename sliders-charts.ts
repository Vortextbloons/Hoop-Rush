/* Generates sliders-charts.html from sliders-stress-results.json + late-breakout probe constants. */
import { readFileSync, writeFileSync } from 'node:fs';
const j = JSON.parse(readFileSync('sliders-stress-results.json', 'utf8'));

function groupedBars(
  title: string,
  groups: string[],
  series: { name: string; color: string; values: number[] }[],
  yMax: number,
  yLabel: string,
  note: string,
  fmt = (v: number) => String(v),
) {
  const W = 720,
    H = 310,
    L = 48,
    B = 40,
    T = 36,
    plotW = W - L - 14,
    plotH = H - T - B;
  const gw = plotW / groups.length;
  const bw = Math.min(30, (gw - 18) / series.length);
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
      const h = yMax > 0 ? (v / yMax) * plotH : 0;
      svg += `<rect x="${x0 + si * (bw + 4)}" y="${T + plotH - h}" width="${bw}" height="${Math.max(h, v > 0 ? 2 : 0)}" rx="2" fill="${s.color}"><title>${s.name} ${g}: ${fmt(v)}</title></rect>`;
      svg += `<text x="${x0 + si * (bw + 4) + bw / 2}" y="${T + plotH - h - 5}" font-size="10" fill="#e8ecf4" text-anchor="middle">${v === 0 ? '0' : fmt(v)}</text>`;
    });
    svg += `<text x="${L + gi * gw + gw / 2}" y="${H - 14}" font-size="11" fill="#8b93a5" text-anchor="middle">${g}</text>`;
  });
  svg += `<text x="${W / 2}" y="${H - 1}" font-size="11" fill="#8b93a5" text-anchor="middle">${yLabel}</text></svg>`;
  const legend = series.map((s) => `<span style="color:${s.color}">■</span> ${s.name}`).join(' &nbsp; ');
  return `<div style="background:#12141b;border:1px solid #232838;border-radius:12px;padding:14px 16px;margin:14px 0">${svg}<div style="font-size:12px;color:#c8cede">${legend}</div><p style="font-size:12px;color:#8b93a5;margin:6px 0 0">${note}</p></div>`;
}
function miniBars(title: string, labels: string[], values: number[], color: string, unit: string) {
  const max = Math.max(...values, 1) * 1.12;
  const rows = labels
    .map((l, i) => {
      const v = values[i] ?? 0;
      const wpx = Math.max(0, Math.min(100, (v / max) * 100));
      return `<div style="display:flex;align-items:center;gap:8px;margin:5px 0"><span style="width:118px;font-size:12px;color:#c8cede;text-align:right">${l}</span><div style="flex:1;background:#1a1e2a;border-radius:4px;height:16px"><div style="width:${wpx}%;height:16px;background:${color};border-radius:4px"></div></div><span style="width:74px;font-size:12px;color:#e8ecf4">${v}${unit}</span></div>`;
    })
    .join('');
  return `<div style="flex:1;min-width:280px;background:#12141b;border:1px solid #232838;border-radius:12px;padding:12px 14px"><h3 style="margin:0 0 8px;font-size:14px">${title}</h3>${rows}</div>`;
}

const sliders = ['slider0 (offset -6)', 'slider25 (offset -3)', 'slider50 (offset 0)', 'slider75 (offset +3)', 'slider100 (offset +6)'];
const sliderShort = ['0', '25', '50', '75', '100'];
const ceil90 = sliders.map((s) => j.draftQualityGeneration[s].ceiling_ge90_perClass);
const ever90 = sliderShort.map((s) => j.draftQualityDevelopedCore[`slider${s}`].ever_ge90_perClass);
const ever95 = sliderShort.map((s) => j.draftQualityDevelopedCore[`slider${s}`].ever_ge95_perClass);
const meanCeil = sliders.map((s) => j.draftQualityGeneration[s].meanCeiling);

const jokicGroups = ['Picks 1–5', 'Picks 6–14', 'Picks 15–29', 'Picks 30–44', 'Picks 45–60'];
const jokicDefault = [13, 0.722, 0.2, 0, 0];
const jokicMax = [38.9, 12.722, 2.267, 0.667, 0.063];

const driftKeys = ['drift0', 'drift25', 'drift50', 'drift75', 'drift100'];
const anchored = driftKeys.map((k) => j.historyDrift.destinyWithArc[k].anchoredSharePct);
const headroom = driftKeys.map((k) => j.historyDrift.destinyWithArc[k].meanHeadroom);

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Universe sliders effectiveness</title></head>
<body style="margin:0;background:#0b0d12;color:#e8ecf4;font-family:system-ui,sans-serif">
<div style="max-width:800px;margin:0 auto;padding:24px 16px 48px">
<h1 style="font-size:24px;margin:0 0 4px">Universe settings sliders — how much do they actually move?</h1>
<p style="color:#8b93a5;margin:0">Seeded sweeps from <code>sliders-stress-test.ts</code> + <code>late-breakout-probe.ts</code>. Draft quality is creation-only and shifts generated classes by −6…+6 target OVR (unicorns and historical classes unaffected).</p>
${groupedBars(
  'Draft quality slider → star pipeline per 60-man class',
  sliderShort,
  [
    { name: 'Ceilings ≥90 / class (draft day)', color: '#4ea1f2', values: ceil90 },
    { name: 'Developed peaks ≥90 / class', color: '#ff6a3d', values: ever90 },
    { name: 'Developed peaks ≥95 / class', color: '#f5b82e', values: ever95 },
  ],
  7,
  'Draft class quality slider (0 = −6 OVR … 50 = normal … 100 = +6 OVR)',
  'Default (50) mints ~1.2 developed 90+ players per class. Max quality roughly triples that (3.8/class) and quadruples 90+ ceilings (6.3/class). Universe-layer check (120 graduates, 10 seasons, chaos + Fix-4 tail): 90+ stock 3 at default vs 11 at max.',
  (v) => v.toFixed(1),
)}
${groupedBars(
  'Jokic zone: ever-90+ peak rate by draft slot',
  jokicGroups,
  [
    { name: 'Default quality (50)', color: '#4ade80', values: jokicDefault },
    { name: 'Max quality (100)', color: '#b78cff', values: jokicMax },
  ],
  42,
  '% of players in slot ever reaching 90+ peak',
  'At default quality, picks 30+ NEVER became 90+ stars in 1,500 sampled (Jokic zone) — their ceilings cap near 80. Even at max quality a Jokic-zone pick reaches 90+ only 0.67% of the time (~1 per decade), and 95+ never occurred from pick 30+. Stars are minted at the top of the draft.',
  (v) => (v === 0 ? '0' : v < 1 ? v.toFixed(2) + '%' : v.toFixed(1) + '%'),
)}
${groupedBars(
  'History drift: destiny follows the real arc vs formula freedom',
  ['0 True Hist.', '25', '50 Alternate', '75', '100 Wild Card'],
  [
    { name: '% anchored to real career arc', color: '#4ea1f2', values: anchored },
    { name: 'Mean ceiling headroom (OVR pts)', color: '#ff6a3d', values: headroom },
  ],
  100,
  'History drift slider',
  'True History: 92% of players follow their real arc (ceiling ≈ real peak; +0.5 mean headroom). Wild Card: 0% anchored, legacy formula headroom mean +6.9. Alternate Timeline blends both and adds rare leaps (10 leaps / 300 in trials). Arc-less players: headroom 9.7 → 6.0 → 9.7 (mid-stop tempering).',
  (v) => String(v),
)}
<div style="display:flex;gap:14px;flex-wrap:wrap;margin:14px 0">
${miniBars(
  'Player growth: young cohort ΔOVR (6 yrs)',
  ['Slider 0 (0.5×)', 'Slider 25 (0.75×)', 'Slider 50 (1×)', 'Slider 75 (1.5×)', 'Slider 100 (2×)'],
  sliderShort.map((s) => j.playerGrowth[`slider${s} (scale ${universeGrowthScaleOf(s)})`].youngMeanDelta6y),
  '#4ade80',
  '',
)}
${miniBars(
  'Injury severity: % season-ending',
  ['Slider 0 (0.35×)', 'Slider 50 (1×)', 'Slider 100 (2.5×)'],
  ['sev0 (mult 0.35)', 'sev50 (mult 1)', 'sev100 (mult 2.5)'].map((k) => j.healthSliders.severitySampling[k].mixPct['season-ending']),
  '#ff6a3d',
  '%',
)}
${miniBars(
  'Fatigue: mean fatigue after 12 slots',
  ['Slider 0 (0×)', 'Slider 50 (1×)', 'Slider 100 (2×)'],
  ['slider0 (scale 0)', 'slider50 (scale 1)', 'slider100 (scale 2)'].map(
    (k) => j.healthSliders.fatigueEmpirical[k].meanFatigueAfter12Slots,
  ),
  '#f5b82e',
  '',
)}
${miniBars(
  'Injury frequency: prob / game (30 MPG)',
  ['Slider 0', 'Slider 50', 'Slider 100', 'Slider 150'],
  [0, 50, 100, 150].map((f) => +(j.healthSliders.injuryProbabilityByFrequency[`freq${f}`] * 100).toFixed(2)),
  '#b78cff',
  '%',
)}
</div>
<div style="background:#12141b;border:1px solid #232838;border-radius:12px;padding:14px 16px;margin:14px 0">
<h3 style="margin:0 0 8px;font-size:15px">Trade sliders (exact mappings)</h3>
<table style="border-collapse:collapse;font-size:13px;width:100%">
<tr style="color:#8b93a5;text-align:left"><th style="padding:4px 8px">Slider</th><th style="padding:4px 8px">Loose / Min</th><th style="padding:4px 8px">Default (50)</th><th style="padding:4px 8px">Strict / Max</th><th style="padding:4px 8px">Empirical</th></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">Incoming offers</td><td style="padding:5px 8px">0× attempts</td><td style="padding:5px 8px">1×</td><td style="padding:5px 8px">4× attempts</td><td style="padding:5px 8px">Delivered in 30 slots (6-team): 0 / 2 / 4</td></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">Rival standards</td><td style="padding:5px 8px">Band 0.65–1.45, rail 2.5×</td><td style="padding:5px 8px">Band 0.85–1.18, rail 1.6×</td><td style="padding:5px 8px">Band 0.93–1.10, rail 1.25×</td><td style="padding:5px 8px">Band exact; random-offer acceptance ~2–3% at all stops (other gates dominate spam)</td></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">Injury duration</td><td style="padding:5px 8px">Band minimum (long-term: 8g)</td><td style="padding:5px 8px">Sampled (15g)</td><td style="padding:5px 8px">Band maximum (24g)</td><td style="padding:5px 8px">Season-ending never shortened (60g at all stops)</td></tr>
</table>
<p style="font-size:12px;color:#8b93a5;margin:8px 0 0">Mean draft ceiling by quality slider: ${meanCeil.join(' → ')}. Growth slider also speeds decline (vets −14.8 → −17.4 over 6 yrs) and retirements (2 → 6 at max).</p>
</div>
</div></body></html>`;
function universeGrowthScaleOf(s: string): string {
  const v = Number(s);
  return v === 0 ? '0.5' : v === 25 ? '0.75' : v === 50 ? '1' : v === 75 ? '1.5' : '2';
}
writeFileSync('sliders-charts.html', html);
console.log('wrote sliders-charts.html', html.length);
