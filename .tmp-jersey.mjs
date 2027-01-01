import { readFileSync, writeFileSync } from 'node:fs';

const base = 'C:/Users/isaac/Desktop/DevProjects/Web Apps/Hoop Rush/apps/web/src/lib/features/franchise-universe/';
const sites = [
  ['FranchiseUniverseHealthControls.svelte', [['appearance={row.player.appearance}', 'appearance={appearanceWithTeamJersey(row.player)}']]],
  ['FranchiseUniverseFrontOfficeAssets.svelte', [['appearance={row.player.appearance}', 'appearance={appearanceWithTeamJersey(row.player)}']]],
  ['FranchiseUniverseOverviewStakes.svelte', [['appearance={member.player?.appearance}', 'appearance={appearanceWithTeamJersey(member.player)}']]],
  ['FranchiseUniversePlayerProduction.svelte', [['appearance={player.appearance}', 'appearance={appearanceWithTeamJersey(player)}']]],
  ['FranchiseUniversePlayerProfile.svelte', [['appearance={player.appearance}', 'appearance={appearanceWithTeamJersey(player)}']]],
  ['FranchiseUniverseRosterMoves.svelte', [['appearance={player.appearance}', 'appearance={appearanceWithTeamJersey(player)}']]],
  ['FranchiseUniverseTeamStats.svelte', [
    ['appearance={player.appearance}', 'appearance={appearanceWithTeamJersey(player)}'],
    ['appearance={selectedPlayer.appearance}', 'appearance={appearanceWithTeamJersey(selectedPlayer)}'],
  ]],
  ['FranchiseUniverseTradeAssetPicker.svelte', [['appearance={player.appearance}', 'appearance={appearanceWithTeamJersey(player)}']]],
  ['FranchiseUniverseTradeTeamColumn.svelte', [['appearance={player.appearance}', 'appearance={appearanceWithTeamJersey(player)}']]],
  ['FranchiseUniverseTradeRoom.svelte', [['appearance={marketPulse.star.appearance}', 'appearance={appearanceWithTeamJersey(marketPulse.star)}']]],
  ['FranchiseUniverseLockerRoom.svelte', [['appearance={developmentPlayer.appearance}', 'appearance={appearanceWithTeamJersey(developmentPlayer)}']]],
  ['FranchiseUniverseCoaching.svelte', [['appearance={devPlayer.appearance}', 'appearance={appearanceWithTeamJersey(devPlayer)}']]],
  ['FranchiseUniverseRosterList.svelte', [['appearance: player.appearance,', 'appearance: appearanceWithTeamJersey(player),']]],
  ['FranchiseUniverseRosterSpotlight.svelte', [['appearance: player.appearance,', 'appearance: appearanceWithTeamJersey(player),']]],
  ['FranchiseUniverseRotationPreview.svelte', [['appearance: player.appearance,', 'appearance: appearanceWithTeamJersey(player),']]],
  ['FranchiseUniverseStartingFive.svelte', [['appearance: player.appearance,', 'appearance: appearanceWithTeamJersey(player),']]],
  ['FranchiseUniverseMinutesBoard.svelte', [['appearance: player.appearance,', 'appearance: appearanceWithTeamJersey(player),']]],
  ['universe-coaching-model.ts', [['appearance: player.appearance,', 'appearance: appearanceWithTeamJersey(player),']]],
  ['universe-trade-pieces.ts', [['appearance: player.appearance,', 'appearance: appearanceWithTeamJersey(player),']]],
];

for (const [file, subs] of sites) {
  const path = base + file;
  let text = readFileSync(path, 'utf8');
  const orig = text;
  for (const [from, to] of subs) {
    if (!text.includes(from)) console.log('MISS', file, from);
    text = text.replaceAll(from, to);
  }
  if (!text.includes('appearanceWithTeamJersey')) continue;
  const importLine = "import { appearanceWithTeamJersey } from './universe-presentation.js';";
  // Insert after the existing universe-presentation import if present, else after <script...>
  if (text.includes("from './universe-presentation.js'")) {
    // merge into first such import statement if simple single-line, else add new line after it
    const lines = text.split('\n');
    const idx = lines.findIndex((l) => l.includes("from './universe-presentation.js'") || l.includes('from "./universe-presentation.js"'));
    if (idx >= 0 && lines[idx].includes('import {')) {
      const m = lines[idx].match(/import \{([^}]*)\}/);
      if (m && !m[1].includes('appearanceWithTeamJersey')) {
        lines[idx] = lines[idx].replace(/import \{([^}]*)\}/, `import {$1 appearanceWithTeamJersey,`);
      }
      text = lines.join('\n');
    } else if (!text.includes(importLine)) {
      text = text.replace(/(<script[^>]*>\n)/, `$1  ${importLine}\n`);
    }
  } else if (!text.includes(importLine)) {
    text = text.replace(/(<script[^>]*>\n)/, `$1  ${importLine}\n`);
  }
  if (text !== orig) {
    writeFileSync(path, text);
    console.log('updated', file);
  }
}
console.log('done');
