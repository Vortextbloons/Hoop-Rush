import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = 'apps/web/src';
const skip = [
  'features/portrait-creator/',
  'components/basketball/DeckPortrait.svelte',
  'components/basketball/PlayerPortrait.svelte',
  'ui/player-view.ts',
  'features/franchise-universe/universe-presentation-portrait.test.ts',
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|svelte)$/.test(name)) out.push(full);
  }
  return out;
}

const subs = [
  [/portraitDescriptorForPick/g, 'appearanceForPick'],
  [/portraitByPlayerIdOf/g, 'appearanceByPlayerIdOf'],
  [/PortraitByPlayerId/g, 'AppearanceByPlayerId'],
  [/portraitByPlayerId/g, 'appearanceByPlayerId'],
  [/portraitByProspectId/g, 'appearanceByProspectId'],
  [/\.portrait\b/g, '.appearance'],
  [/portrait: player\.appearance/g, 'appearance: player.appearance'],
  [/descriptor=\{/g, 'appearance={'],
];

for (const file of walk(root)) {
  const rel = relative(root, file).replaceAll('\\', '/');
  if (skip.some((s) => rel.includes(s))) continue;
  let text = readFileSync(file, 'utf8');
  const orig = text;
  for (const [re, rep] of subs) text = text.replace(re, rep);
  if (text !== orig) {
    writeFileSync(file, text);
    console.log('updated', rel);
  }
}
console.log('done');
