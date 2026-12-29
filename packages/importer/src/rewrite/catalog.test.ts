import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRewriteCatalog } from '@hoop-rush/data-contracts';
import { PUBLIC_DATA } from '../config.ts';
import { buildRewriteCatalog } from './catalog.ts';

describe('Rewrite catalog artifact', () => {
  test('packaged catalog matches the deterministic build and validates', () => {
    const built = buildRewriteCatalog();
    const packaged: unknown = JSON.parse(
      readFileSync(join(PUBLIC_DATA, 'rewrite', 'catalog.json'), 'utf8'),
    );
    expect(packaged).toEqual(built.catalog);
    const catalog = parseRewriteCatalog(packaged);
    expect(catalog.scenarios.map((scenario) => scenario.id)).toEqual([
      '1985-86-celtics',
      '1995-96-bulls',
      '2003-04-pistons',
      '2010-11-mavericks',
      '2015-16-warriors',
      '2023-24-spurs',
    ]);
    expect(catalog.scenarios.map((scenario) => scenario.teams.length)).toEqual([
      23, 29, 29, 30, 30, 30,
    ]);
    expect(catalog.scenarios.map((scenario) => scenario.realWins)).toEqual([
      67, 72, 54, 57, 73, 22,
    ]);
    expect(catalog.scenarios[0]?.firstRoundBestOf).toBe(5);
    expect(catalog.scenarios[1]?.firstRoundBestOf).toBe(5);
    expect(catalog.scenarios[2]?.firstRoundBestOf).toBe(7);
  });

  test('historical team names, real stars, and rookie flags are packaged', () => {
    const { catalog } = buildRewriteCatalog();
    const parsed = parseRewriteCatalog(catalog);
    const celtics = parsed.scenarios.find((scenario) => scenario.id === '1985-86-celtics');
    const sonics = celtics?.teams.find((team) => team.teamId === 'thunder');
    const bullets = celtics?.teams.find((team) => team.teamId === 'wizards');
    expect(sonics?.displayName).toBe('Seattle SuperSonics');
    expect(sonics?.abbreviation).toBe('SEA');
    expect(bullets?.displayName).toBe('Washington Bullets');
    const spurs = parsed.scenarios.find((scenario) => scenario.id === '2023-24-spurs');
    expect(spurs?.realStar.displayName).toBe('Victor Wembanyama');
    const wemby = spurs?.teams
      .find((team) => team.teamId === 'spurs')
      ?.roster.find((player) => player.displayName === 'Victor Wembanyama');
    expect(wemby?.isRookie).toBe(true);
    const celticsRoster = celtics?.teams.find((team) => team.teamId === 'celtics')?.roster ?? [];
    expect(celticsRoster.some((player) => player.displayName === 'Larry Bird')).toBe(true);
    expect(celticsRoster.length).toBeGreaterThanOrEqual(12);
  });
});
