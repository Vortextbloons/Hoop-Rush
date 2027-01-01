/* Generates nba2k-charts.html: Hoop Rush distribution vs averaged NBA 2K target. */
import { writeFileSync } from 'node:fs';
const labels = ['95+', '90-94', '85-89', '80-84', '75-79', '70-74', '65-69', '60-64', '50-59', '40-49'];
const ours2425 = [0.56, 3.18, 5.43, 9.55, 23.03, 25.66, 19.85, 5.99, 2.43, 4.31];
const oldDesign = [0.78, 3.79, 6.83, 13.51, 24.38, 24.38, 13.17, 4.39, 2.93, 5.84];
const target2k = [1.48, 3.33, 7.33, 10.31, 26.84, 24.38, 13.17, 4.39, 2.93, 5.84];
const series = [
  { name: 'Hoop Rush catalog 2024-25 (n=534)', color: '#4ea1f2', values: ours2425 },
  { name: 'Previous design bands', color: '#8b93a5', values: oldDesign },
  { name: '2K25/26/27 launch average (new target)', color: '#ff6a3d', values: target2k },
];
const W = 720,
  H = 340,
  L = 48,
  B = 44,
  T = 36,
  plotW = W - L - 14,
  plotH = H - T - B;
const yMax = 28;
const gw = plotW / labels.length;
const bw = Math.min(22, (gw - 16) / series.length);
let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Overall distribution comparison">`;
svg += `<text x="0" y="18" font-size="15" font-weight="700" fill="#f2f4f8">Overall distribution: ours vs previous design vs 2K average target</text>`;
for (let i = 0; i <= 4; i++) {
  const y = T + plotH - (i / 4) * plotH;
  svg += `<line x1="${L}" y1="${y}" x2="${W - 10}" y2="${y}" stroke="#2a2f3d"/><text x="${L - 6}" y="${y + 4}" font-size="10" fill="#8b93a5" text-anchor="end">${((yMax * i) / 4).toFixed(0)}%</text>`;
}
labels.forEach((g, gi) => {
  const x0 = L + gi * gw + (gw - bw * series.length - (series.length - 1) * 3) / 2;
  series.forEach((s, si) => {
    const v = s.values[gi] ?? 0;
    const h = (v / yMax) * plotH;
    svg += `<rect x="${x0 + si * (bw + 3)}" y="${T + plotH - h}" width="${bw}" height="${Math.max(h, 1)}" rx="2" fill="${s.color}"><title>${s.name} ${g}: ${v}%</title></rect>`;
    if (v >= 2)
      svg += `<text x="${x0 + si * (bw + 3) + bw / 2}" y="${T + plotH - h - 4}" font-size="9" fill="#e8ecf4" text-anchor="middle">${v}</text>`;
  });
  svg += `<text x="${L + gi * gw + gw / 2}" y="${H - 22}" font-size="10" fill="#8b93a5" text-anchor="middle">${g}</text>`;
});
svg += `</svg>`;
const legend = series.map((s) => `<span style="color:${s.color}">■</span> ${s.name}`).join(' &nbsp; ');
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Hoop Rush vs 2K rating distribution</title></head>
<body style="margin:0;background:#0b0d12;color:#e8ecf4;font-family:system-ui,sans-serif">
<div style="max-width:800px;margin:0 auto;padding:24px 16px 40px">
<h1 style="font-size:23px;margin:0 0 4px">Rating distribution: Hoop Rush vs NBA 2K (25/26/27 averaged)</h1>
<p style="color:#8b93a5;margin:0">2K launch top-100s: 90+ = 20 / 24 / 21 players, 85+ = 53 / 53 / 58, max 97 / 98 / 97 per 450-man league. Ours (2024-25 catalog, 534 rostered incl. deep bench): 90+ = 3.7%, 85+ = 9.2%.</p>
<div style="background:#12141b;border:1px solid #232838;border-radius:12px;padding:14px 16px;margin:14px 0">${svg}
<div style="font-size:12px;color:#c8cede">${legend}</div>
<p style="font-size:12px;color:#8b93a5;margin:6px 0 0">New target bands (now in <code>overall-bands.ts</code>): 95+ roughly doubles (0.78% → 1.48%, ~7 players/league), 85–89 rises (→ 7.33%), 80–84 thins (13.5% → 10.3%), 75–79 absorbs the difference. Takes effect on the next importer regeneration; the generated-player linear calibration is unchanged (proxy refit was too unstable to trust), so historical imports shift on regeneration while generated players keep their scale.</p>
</div>
<div style="display:flex;gap:14px;flex-wrap:wrap">
<div style="flex:1;min-width:280px;background:#12141b;border:1px solid #232838;border-radius:12px;padding:12px 14px"><h3 style="margin:0 0 8px;font-size:14px">Per 450-man league</h3>
<table style="border-collapse:collapse;font-size:13px;width:100%">
<tr style="color:#8b93a5;text-align:left"><th style="padding:4px 8px">Band</th><th style="padding:4px 8px">Ours 24-25</th><th style="padding:4px 8px">2K avg target</th></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">95+</td><td style="padding:5px 8px">3</td><td style="padding:5px 8px">6.7</td></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">90–94</td><td style="padding:5px 8px">17</td><td style="padding:5px 8px">15</td></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">85–89</td><td style="padding:5px 8px">29</td><td style="padding:5px 8px">33</td></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">80–84</td><td style="padding:5px 8px">51</td><td style="padding:5px 8px">46</td></tr>
<tr style="border-top:1px solid #232838"><td style="padding:5px 8px">75–79</td><td style="padding:5px 8px">123</td><td style="padding:5px 8px">121</td></tr>
</table>
<p style="font-size:12px;color:#8b93a5;margin:8px 0 0">Top of league: 2K caps at 97–98 (no 100s in current-player launch lists); our scale still forces a single 100 knot for the all-time top historical score on regeneration.</p>
</div>
</div>
</div></body></html>`;
writeFileSync('nba2k-charts.html', html);
console.log('wrote nba2k-charts.html', html.length);
