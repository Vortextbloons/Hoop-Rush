export type LabCatalogKind = 'experiment' | 'tool';

export interface LabCatalogEntry {
  readonly id: string;
  readonly command: string;
  readonly title: string;
  readonly kind: LabCatalogKind;
  readonly temporary: boolean;
  readonly summary: string;
  readonly systems: readonly string[];
  readonly output: readonly string[];
  readonly smokeArgs: readonly string[] | null;
  readonly examples: readonly string[];
}

export const LAB_CATALOG: readonly LabCatalogEntry[] = [
  {
    id: 'overview',
    command: 'lab',
    title: 'Lab overview',
    kind: 'tool',
    temporary: false,
    summary:
      'Generalized lab entry point: lists every registered lab experiment, the engine systems it exercises, and its smoke/JSON usage.',
    systems: [],
    output: ['registered lab table with purpose + systems', 'wiring check against the registry', 'related engine harness commands'],
    smokeArgs: null,
    examples: ['bun run hoop-rush lab', 'bun run hoop-rush lab --verbose --format json'],
  },
  {
    id: 'info',
    command: 'lab info',
    title: 'Lab detail',
    kind: 'tool',
    temporary: false,
    summary: 'Print full help, options, engine systems, output sections, and runnable examples for one lab.',
    systems: [],
    output: ['full lab help text', 'declared options + defaults', 'smoke command + example commands'],
    smokeArgs: null,
    examples: ['bun run hoop-rush lab info franchise', 'bun run hoop-rush lab info "lab hot-seat" --format json'],
  },
  {
    id: 'smoke',
    command: 'lab smoke',
    title: 'Lab smoke runner',
    kind: 'tool',
    temporary: false,
    summary:
      'Run a quick smoke pass across every registered lab (or a subset) in parallel subprocesses and report timings, summaries, and failures.',
    systems: [],
    output: ['pass/fail per lab with wall time', 'first-line summary and failures', 'total wall time and selection payload'],
    smokeArgs: null,
    examples: ['bun run hoop-rush lab smoke', 'bun run hoop-rush lab smoke --only franchise,hot-seat --jobs 2 --format json'],
  },
  {
    id: 'progression',
    command: 'lab progression',
    title: 'Player progression',
    kind: 'experiment',
    temporary: false,
    summary: 'Simulate a seeded offseason progression cohort from real catalog players across aging tiers.',
    systems: ['progression', 'mentorship', 'collection-catalog'],
    output: ['year-by-year trajectory tables', 'league-wide sanity summary', 'hidden ceilings/source metadata with --verbose'],
    smokeArgs: ['--seed', '1', '--years', '10', '--mentorship', 'standard'],
    examples: ['bun run hoop-rush lab progression --seed 42 --years 10'],
  },
  {
    id: 'wire',
    command: 'lab wire',
    title: 'Hoop Wire / Rewrite',
    kind: 'experiment',
    temporary: false,
    summary: 'Simulate a short Rewrite block, extract Story Sparks, and print a Hoop Wire drama feed.',
    systems: ['rewrite', 'story-sparks', 'hoop-wire', 'wire-feed'],
    output: ['Story Sparks JSON', 'template or model Hoop Wire feed', 'multi-block feeds with --count'],
    smokeArgs: ['--seed', '1', '--slots', '1', '--offline', '--no-chaos'],
    examples: ['bun run hoop-rush lab wire --season 2015 --seed 42 --offline'],
  },
  {
    id: 'draft',
    command: 'lab draft',
    title: 'Draft night',
    kind: 'experiment',
    temporary: false,
    summary: 'Simulate a seeded two-round draft night from the packaged draft catalog.',
    systems: ['draft-lab', 'lottery', 'auto-draft', 'scouting', 'draft-night'],
    output: ['lottery + two-round pick board', 'team grades', 'lab assumption list'],
    smokeArgs: ['--class', '2021', '--seed', '1', '--scouting-level', 'basic'],
    examples: ['bun run hoop-rush lab draft --class 2024 --seed 42'],
  },
  {
    id: 'trade',
    command: 'lab trade',
    title: 'Trade engine',
    kind: 'experiment',
    temporary: false,
    summary: 'Inspect the headless trade engine on a real 30-team league snapshot.',
    systems: ['trade-engine', 'gm-personalities', 'trade-finder', 'cap/apron'],
    output: ['GM personality table', 'Shop Player/Pick offers', 'cheese stress test results'],
    smokeArgs: ['--season', '2026', '--seed', '1'],
    examples: ['bun run hoop-rush lab trade --season 2026 --seed 42'],
  },
  {
    id: 'free-agency',
    command: 'lab free-agency',
    title: 'Free agency / offseason',
    kind: 'experiment',
    temporary: false,
    summary: 'Inspect the headless offseason engine on a real 30-team league snapshot.',
    systems: ['offseason', 'contracts-options-extensions', 'free-agency-market', 'aprons-exceptions', 'star-patience'],
    output: ['option/extension decisions and cap sheets', '3-wave market with motivation tags', 'star patience stress test'],
    smokeArgs: ['--season', '2026', '--seed', '1'],
    examples: ['bun run hoop-rush lab free-agency --season 2026 --seed 42'],
  },
  {
    id: 'hot-seat',
    command: 'lab hot-seat',
    title: 'Hot Seat clock & variants',
    kind: 'experiment',
    temporary: false,
    summary:
      'Run a headless multi-year Hot Seat clock (or Franchise/Fantasy Draft variant) through every phase with shipped persisted morale and Franchise Universe living AI. --roster <path> runs a custom league file (compact player specs or full UniversePlayers; seeded fillers complete rosters) and the report ends with per-player mood/patience/role reactions.',
    systems: [
      'hot-seat-clock',
      'persisted-morale',
      'franchise-living-ai',
      'coaching',
      'draft',
      'offseason',
      'progression',
      'historical-scenarios',
      'diagnostics',
    ],
    output: [
      'mandate header, GM ledger, report card receipts',
      'per-player reactions: user-team mood/patience/role/promise snapshot + league disgruntled stars',
      'per-season diagnostics + contract/rookie/star anomaly checks',
      'variant, persisted-morale, and living-AI snapshot state',
      'historical scenario audit sweep support',
      'custom-roster runs (--roster): custom/filler/protected counts in text + payload.customRoster',
    ],
    smokeArgs: ['--seed', '1', '--years', '1', '--teams', '6', '--variant', 'franchise'],
    examples: [
      'bun run hoop-rush lab hot-seat --seed 7 --teams 6',
      'bun run hoop-rush lab hot-seat --seed 7 --teams 6 --variant franchise --verbose',
      'bun run hoop-rush lab hot-seat --scenario okc-2012 --seed 1 --format json',
      'bun run hoop-rush lab hot-seat --roster tools/cli/src/fixtures/custom-roster.example.json --seed 7 --variant franchise --years 1 --format json',
    ],
  },
  {
    id: 'universe-stress',
    command: 'lab universe-stress',
    title: 'Franchise Universe stress tests',
    kind: 'experiment',
    temporary: false,
    summary:
      'Run full Franchise Universe regular seasons through the shipped Universe harness (real catalog seasons, a synthetic 30-team 3-archetype lab, and the six wild torture lineups as Universe teams), stopped at slot 82 with no trades, and grade the scoring curve against real-NBA benchmarks: league environment, top-10 PPG leaderboard, standings, archetype pass bands, and wild-lineup watch metrics.',
    systems: ['franchise-universe', 'regular-season-schedule', 'cpu-rotations', 'living-ai', 'era-profiles'],
    output: [
      'league scoring environment (PPG, pace, 3PAr, eFG, TOV%, ORB%) and 20+/30+ PPG counts',
      'top-10 PPG leaderboard with MPG, efficiency, and usage share',
      'standings (best/worst) and accounting drift vs game summaries',
      'custom lab: per-archetype wins/lead-scorer ranges against the 34-38 PPG / 55+ wins / 14-19 PPG pass bands',
      'wild lineups: per-team core lines, snipers-vs-beasts and all-offense mirror head-to-head scores',
    ],
    smokeArgs: ['--league', 'wild', '--seed', '1'],
    examples: [
      'bun run hoop-rush lab universe-stress --league 2018-19 --seed 1',
      'bun run hoop-rush lab universe-stress --league 2023-24 --seed 1',
      'bun run hoop-rush lab universe-stress --league 2003-04 --seed 1',
      'bun run hoop-rush lab universe-stress --league custom --seed 1',
      'bun run hoop-rush lab universe-stress --league wild --seed 1',
      'bun run hoop-rush lab universe-stress --league all --seed 1 --format json',
    ],
  },
  {
    id: 'dynamics',
    command: 'lab dynamics',
    title: 'Player dynamics A/B tests',
    kind: 'experiment',
    temporary: false,
    summary:
      'Controlled lineup A/Bs (floor-raiser, playmaker-to-finisher, spacing gravity, usage cannibalization, defensive anchors, slot-swap, torture lineups) against a mirror league-average opponent over identical paired seeds, with standard errors on every delta. Default 1,000 paired games per variant per the margin-SD guardrail.',
    systems: [
      'possession-engine',
      'usage-allocation',
      'position-responsibilities',
      'spacing',
      'zone-mix',
      'security',
      'rebounding',
      'fouls',
    ],
    output: [
      'per-variant team rates (ORtg/DRtg/Net, pace, eFG/TS, 3PAr, AST%, assisted%, TOV%, ORB%, rim%, opp rim/ORB)',
      'per-player lines (PPG/APG/TOV, FG/eFG/TS, 3PA, rim attempts, usage share, MPG)',
      'paired deltas vs baseline with SEs (margin, ORtg, Net, teammate eFG, swapped-slot and common-player PPG)',
      'resolved catalog seasons + substitutions, guardrail status, invariant failures',
    ],
    smokeArgs: ['--games', '20', '--only', 'A'],
    examples: [
      'bun run hoop-rush lab dynamics --games 1000 --only A,B1,B2',
      'bun run hoop-rush lab dynamics --games 1000 --only C1,C2,D1,D2 --format json',
      'bun run hoop-rush lab dynamics --games 1000 --only E1,E2,F,S,T1,T2',
    ],
  },
  {
    id: 'prospect-gen',
    command: 'lab prospect-gen',
    title: 'Prospect generation',
    kind: 'experiment',
    temporary: false,
    summary: 'Generate consecutive headless draft classes with grounded names, origin-path bios, hidden arcs, and anti-clone portraits.',
    systems: ['prospect-gen', 'names-bios-arcs', 'portrait-deck'],
    output: ['class spotlights', 'variety/anti-clone scorecard', 'determinism digest'],
    smokeArgs: ['--classes', '2', '--class-size', '5', '--start-year', '2027', '--seed', '1'],
    examples: ['bun run hoop-rush lab prospect-gen --classes 20 --class-size 15 --seed 1'],
  },
  {
    id: 'portrait-deck',
    command: 'lab portrait-deck',
    title: 'Portrait deck audit',
    kind: 'experiment',
    temporary: false,
    summary: 'Audit the headless portrait deck across consecutive generated draft classes.',
    systems: ['prospect-gen', 'portrait-deck', 'anti-clone', 'blueprint'],
    output: ['deck audit scorecard', 'hero shelf', 'customization seams', 'offline portrait blueprint'],
    smokeArgs: ['--classes', '2', '--class-size', '5', '--start-year', '2025', '--seed', '1'],
    examples: ['bun run hoop-rush lab portrait-deck --classes 25 --class-size 12 --seed 1'],
  },
];

export function labCatalogEntry(idOrCommand: string): LabCatalogEntry | undefined {
  const normalized = idOrCommand
    .trim()
    .replace(/^lab\s+/, '')
    .replace(/\s+/g, ' ');
  const lower = normalized.toLowerCase();
  return LAB_CATALOG.find(
    (entry) =>
      entry.id.toLowerCase() === lower ||
      entry.command.toLowerCase() === idOrCommand.trim().toLowerCase() ||
      entry.command.toLowerCase() === `lab ${lower}`,
  );
}

export function labSmokeEntries(only: readonly string[] | null): { selected: LabCatalogEntry[]; unknown: string[] } {
  const experiments = LAB_CATALOG.filter((entry) => entry.kind === 'experiment' && entry.smokeArgs !== null);
  if (only === null || only.length === 0) return { selected: experiments, unknown: [] };
  const selected: LabCatalogEntry[] = [];
  const unknown: string[] = [];
  for (const token of only) {
    const entry = labCatalogEntry(token);
    if (entry === undefined || entry.kind !== 'experiment' || entry.smokeArgs === null) {
      unknown.push(token);
      continue;
    }
    if (!selected.includes(entry)) selected.push(entry);
  }
  return { selected, unknown };
}

export const RELATED_ENGINE_HARNESSES: readonly { command: string; summary: string }[] = [
  { command: 'sim game', summary: 'one seeded game from a fixture + invariants' },
  { command: 'sim batch', summary: 'seeded game range distribution batch' },
  { command: 'sim season', summary: '82-game season shooting-variance gate' },
  { command: 'sim challenge', summary: 'full 82-game bracket challenge run' },
  { command: 'replay', summary: 'reproduce a saved game input and diff expected output' },
  { command: 'bracket audit', summary: 'frozen bracket + schedule integrity audit' },
  { command: 'classic audit', summary: 'classic draft catalog + seeded draft audit' },
  { command: 'sandbox audit', summary: 'sandbox adapter validation over packaged pools' },
  { command: 'rewrite audit', summary: 'Rewrite scenario accounting + determinism audit' },
  { command: 'havoc simulate', summary: 'Havoc draft + battle simulation' },
  { command: 'havoc audit', summary: 'audit a saved Havoc simulate report' },
  { command: 'calibrate run', summary: 'calibration gates against era profile targets' },
  { command: 'calibrate sensitivity', summary: 'single-dimension sensitivity fixtures' },
  { command: 'perf report', summary: 'combined engine/cap-rush/projection/latency perf dashboard' },
];
