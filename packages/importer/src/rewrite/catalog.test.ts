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
      '1992-93-suns',
      '1995-96-bulls',
      '2000-01-sixers',
      '2001-02-kings',
      '2003-04-pistons',
      '2009-10-thunder',
      '2010-11-mavericks',
      '2010-11-bulls',
      '2015-16-warriors',
      '2017-18-cavaliers',
      '2023-24-spurs',
    ]);
    expect(catalog.scenarios.map((scenario) => scenario.teams.length)).toEqual([
      23, 27, 29, 29, 29, 29, 30, 30, 30, 30, 30, 30,
    ]);
    expect(catalog.scenarios.map((scenario) => scenario.realWins)).toEqual([
      67, 62, 72, 56, 61, 54, 50, 57, 62, 73, 50, 22,
    ]);
    expect(catalog.scenarios[0]?.firstRoundBestOf).toBe(5);
    expect(catalog.scenarios[2]?.firstRoundBestOf).toBe(5);
    expect(catalog.scenarios[5]?.firstRoundBestOf).toBe(7);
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
    const cavs = parsed.scenarios.find((scenario) => scenario.id === '2017-18-cavaliers');
    expect(cavs?.coachName).toBe('Tyronn Lue');
    expect(cavs?.realStar.displayName).toBe('LeBron James');
    expect(cavs?.realPlayoffFinish).toBe('finals');
    expect(cavs?.realPlayoffWins).toBe(11);
    expect(cavs?.realPlayoffLosses).toBe(10);
    expect(cavs?.realPlayoffPointDifferential).toBe(-38);
    expect(cavs?.realChampion).toBe(false);
    expect(cavs?.firstRoundBestOf).toBe(7);
    expect(cavs?.seasonLeaguePace).toBe(99);
    const spurs = parsed.scenarios.find((scenario) => scenario.id === '2023-24-spurs');
    expect(spurs?.realStar.displayName).toBe('Victor Wembanyama');
    const wemby = spurs?.teams
      .find((team) => team.teamId === 'spurs')
      ?.roster.find((player) => player.displayName === 'Victor Wembanyama');
    expect(wemby?.isRookie).toBe(true);
    const celticsRoster = celtics?.teams.find((team) => team.teamId === 'celtics')?.roster ?? [];
    expect(celticsRoster.some((player) => player.displayName === 'Larry Bird')).toBe(true);
    expect(celticsRoster.length).toBeGreaterThanOrEqual(12);

    const suns = parsed.scenarios.find((scenario) => scenario.id === '1992-93-suns');
    expect(suns?.coachName).toBe('Paul Westphal');
    expect(suns?.realStar.displayName).toBe('Charles Barkley');
    expect(suns?.realPlayoffFinish).toBe('finals');
    expect(suns?.realPlayoffWins).toBe(13);
    expect(suns?.realPlayoffLosses).toBe(11);
    expect(suns?.realPlayoffPointDifferential).toBe(20);
    expect(suns?.firstRoundBestOf).toBe(5);
    expect(suns?.teams.find((team) => team.teamId === 'thunder')?.displayName).toBe(
      'Seattle SuperSonics',
    );
    const kings = parsed.scenarios.find((scenario) => scenario.id === '2001-02-kings');
    expect(kings?.realPlayoffFinish).toBe('conference-finals');
    expect(kings?.realPlayoffPointDifferential).toBe(36);
    expect(kings?.teams.find((team) => team.teamId === 'grizzlies')?.displayName).toBe(
      'Memphis Grizzlies',
    );
    const sixers = parsed.scenarios.find((scenario) => scenario.id === '2000-01-sixers');
    expect(sixers?.realStar.displayName).toBe('Allen Iverson');
    expect(sixers?.realPlayoffPointDifferential).toBe(-2);
    const thunder = parsed.scenarios.find((scenario) => scenario.id === '2009-10-thunder');
    expect(thunder?.realStar.displayName).toBe('Kevin Durant');
    expect(thunder?.realPlayoffFinish).toBe('first-round');
    expect(thunder?.firstRoundBestOf).toBe(7);
    const bulls = parsed.scenarios.find((scenario) => scenario.id === '2010-11-bulls');
    expect(bulls?.realStar.displayName).toBe('Derrick Rose');
    expect(bulls?.coachName).toBe('Tom Thibodeau');
    expect(bulls?.realPlayoffPointDifferential).toBe(68);
  });
});
