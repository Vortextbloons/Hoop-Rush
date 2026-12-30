import { join } from 'node:path';
import {
  SEASON_DURABILITY_VERSION,
  SEASON_STAMINA_VERSION,
  playerVersionId,
  type Position,
} from '@hoop-rush/data-contracts';
import { NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { readJson, sha256Hex, writeJsonCompact } from '../json.ts';
import { canonicalPlayerName } from '../identity.ts';
import { normalizePositionLabels, primaryPositionForSource } from '../positions/normalize.ts';
import { positionOverrideFor } from '../positions/overrides.ts';

type JsonRecord = Record<string, unknown>;

interface ScenarioSeed {
  readonly id: string;
  readonly seasonKey: string;
  readonly franchiseId: string;
  readonly teamName: string;
  readonly characterName: string;
  readonly characterNote: string;
  readonly coachName: string;
  readonly nativeSystem: string;
  readonly coachSystemLabel: string;
  readonly directiveTitle: string;
  readonly directiveDescription: string;
  readonly benchmarkSummary: string;
  readonly realPlayoffWins: number;
  readonly realPlayoffLosses: number;
  readonly realPlayoffPointDifferential: number;
  readonly realPlayoffFinish:
    'missed' | 'first-round' | 'semifinals' | 'conference-finals' | 'finals' | 'champion';
  readonly firstRoundBestOf: 5 | 7;
  readonly realTeamRatings: {
    readonly pace: number;
    readonly offRtg: number;
    readonly defRtg: number;
  };
}

const SCENARIOS: readonly ScenarioSeed[] = [
  {
    id: '1985-86-celtics',
    seasonKey: '1985-86',
    franchiseId: 'celtics',
    teamName: 'Boston Celtics',
    characterName: 'Larry Bird',
    characterNote: 'The apex passer and shooter',
    coachName: 'K.C. Jones',
    nativeSystem: 'inside-out',
    coachSystemLabel: 'Inside-Out',
    directiveTitle: 'Championship or bust',
    directiveDescription: 'Defend the crown with the deepest frontcourt of its era.',
    benchmarkSummary: 'Champions (15-3 playoffs), 67 wins',
    realPlayoffWins: 15,
    realPlayoffLosses: 3,
    realPlayoffPointDifferential: 151,
    realPlayoffFinish: 'champion',
    firstRoundBestOf: 5,
    realTeamRatings: { pace: 102.3, offRtg: 111.3, defRtg: 103.2 },
  },
  {
    id: '1992-93-suns',
    seasonKey: '1992-93',
    franchiseId: 'suns',
    teamName: 'Phoenix Suns',
    characterName: 'Charles Barkley',
    characterNote: 'The MVP frontman',
    coachName: 'Paul Westphal',
    nativeSystem: 'inside-out',
    coachSystemLabel: 'Inside-Out',
    directiveTitle: 'Beat Jordan',
    directiveDescription: "Take the 62-win Suns past Michael Jordan's Bulls and finish the Finals.",
    benchmarkSummary: 'Lost the Finals to Chicago (13-11 playoffs), 62 wins',
    realPlayoffWins: 13,
    realPlayoffLosses: 11,
    realPlayoffPointDifferential: 20,
    realPlayoffFinish: 'finals',
    firstRoundBestOf: 5,
    realTeamRatings: { pace: 99.8, offRtg: 113.3, defRtg: 106.7 },
  },
  {
    id: '1995-96-bulls',
    seasonKey: '1995-96',
    franchiseId: 'bulls',
    teamName: 'Chicago Bulls',
    characterName: 'Michael Jordan',
    characterNote: 'The closer',
    coachName: 'Phil Jackson',
    nativeSystem: 'triangle',
    coachSystemLabel: 'Triangle',
    directiveTitle: 'Challenge 72-10',
    directiveDescription: 'Chase the single-season wins record with the three-peat core.',
    benchmarkSummary: 'Champions (15-3 playoffs), 72 wins',
    realPlayoffWins: 15,
    realPlayoffLosses: 3,
    realPlayoffPointDifferential: 229,
    realPlayoffFinish: 'champion',
    firstRoundBestOf: 5,
    realTeamRatings: { pace: 91.1, offRtg: 115.2, defRtg: 101.8 },
  },
  {
    id: '2000-01-sixers',
    seasonKey: '2000-01',
    franchiseId: 'sixers',
    teamName: 'Philadelphia 76ers',
    characterName: 'Allen Iverson',
    characterNote: 'The one-man offense',
    coachName: 'Larry Brown',
    nativeSystem: 'defense-first',
    coachSystemLabel: 'Defense-First',
    directiveTitle: 'One man vs. the Lakers',
    directiveDescription:
      "Carry Allen Iverson's MVP season past Shaq and Kobe — and keep him upright doing it.",
    benchmarkSummary: 'Lost the Finals to LA (12-11 playoffs), 56 wins',
    realPlayoffWins: 12,
    realPlayoffLosses: 11,
    realPlayoffPointDifferential: -2,
    realPlayoffFinish: 'finals',
    firstRoundBestOf: 5,
    realTeamRatings: { pace: 90.6, offRtg: 103.6, defRtg: 98.9 },
  },
  {
    id: '2001-02-kings',
    seasonKey: '2001-02',
    franchiseId: 'kings',
    teamName: 'Sacramento Kings',
    characterName: 'Chris Webber',
    characterNote: 'The hub of the motion',
    coachName: 'Rick Adelman',
    nativeSystem: 'triangle',
    coachSystemLabel: 'Adelman Motion',
    directiveTitle: 'Unseat the three-peat',
    directiveDescription:
      'Out-pass, out-cut, and outlast the Shaq-Kobe Lakers dynasty in the West.',
    benchmarkSummary: 'Lost the WCF in Game 7 OT (10-6 playoffs), 61 wins',
    realPlayoffWins: 10,
    realPlayoffLosses: 6,
    realPlayoffPointDifferential: 36,
    realPlayoffFinish: 'conference-finals',
    firstRoundBestOf: 5,
    realTeamRatings: { pace: 95.6, offRtg: 109.0, defRtg: 101.1 },
  },
  {
    id: '2003-04-pistons',
    seasonKey: '2003-04',
    franchiseId: 'pistons',
    teamName: 'Detroit Pistons',
    characterName: 'Ben Wallace',
    characterNote: 'No superstar, all wall',
    coachName: 'Larry Brown',
    nativeSystem: 'defense-first',
    coachSystemLabel: 'Defense-First',
    directiveTitle: 'Win it with defense',
    directiveDescription:
      'Win with balance and a superstar-free roster. No 20-PPG scorer required.',
    benchmarkSummary: 'Champions on balance, no 20-PPG scorer',
    realPlayoffWins: 16,
    realPlayoffLosses: 7,
    realPlayoffPointDifferential: 128,
    realPlayoffFinish: 'champion',
    firstRoundBestOf: 7,
    realTeamRatings: { pace: 87.8, offRtg: 105.5, defRtg: 95.4 },
  },
  {
    id: '2009-10-thunder',
    seasonKey: '2009-10',
    franchiseId: 'thunder',
    teamName: 'Oklahoma City Thunder',
    characterName: 'Kevin Durant',
    characterNote: 'Age 21. Already elite.',
    coachName: 'Scott Brooks',
    nativeSystem: 'modern-development',
    coachSystemLabel: 'Modern Development',
    directiveTitle: 'Accelerate the timeline',
    directiveDescription:
      'Fast-track Durant, Westbrook, and Harden from plucky playoff team to contender — now.',
    benchmarkSummary: 'Lost Round 1 to LA (2-4 playoffs), 50 wins',
    realPlayoffWins: 2,
    realPlayoffLosses: 4,
    realPlayoffPointDifferential: -10,
    realPlayoffFinish: 'first-round',
    firstRoundBestOf: 7,
    realTeamRatings: { pace: 93.1, offRtg: 108.3, defRtg: 104.6 },
  },
  {
    id: '2010-11-mavericks',
    seasonKey: '2010-11',
    franchiseId: 'mavericks',
    teamName: 'Dallas Mavericks',
    characterName: 'Dirk Nowitzki',
    characterNote: 'Age 32. The window is now.',
    coachName: 'Rick Carlisle',
    nativeSystem: 'read-and-react',
    coachSystemLabel: 'Read-and-React',
    directiveTitle: 'The window is now',
    directiveDescription: "Spend an aging star's last window and beat the superteam path.",
    benchmarkSummary: 'Champions over the superteam path, 57 wins',
    realPlayoffWins: 16,
    realPlayoffLosses: 5,
    realPlayoffPointDifferential: 142,
    realPlayoffFinish: 'champion',
    firstRoundBestOf: 7,
    realTeamRatings: { pace: 91.7, offRtg: 109.7, defRtg: 105.4 },
  },
  {
    id: '2010-11-bulls',
    seasonKey: '2010-11',
    franchiseId: 'bulls',
    teamName: 'Chicago Bulls',
    characterName: 'Derrick Rose',
    characterNote: 'The youngest MVP',
    coachName: 'Tom Thibodeau',
    nativeSystem: 'defense-first',
    coachSystemLabel: 'Defense-First',
    directiveTitle: 'Protect the MVP',
    directiveDescription:
      "Ride Thibodeau's defense and a 22-year-old Rose — manage the minutes, beat Miami.",
    benchmarkSummary: 'Lost the ECF to Miami (9-7 playoffs), 62 wins',
    realPlayoffWins: 9,
    realPlayoffLosses: 7,
    realPlayoffPointDifferential: 68,
    realPlayoffFinish: 'conference-finals',
    firstRoundBestOf: 7,
    realTeamRatings: { pace: 90.4, offRtg: 108.3, defRtg: 100.3 },
  },
  {
    id: '2015-16-warriors',
    seasonKey: '2015-16',
    franchiseId: 'warriors',
    teamName: 'Golden State Warriors',
    characterName: 'Stephen Curry',
    characterNote: 'The gravity engine',
    coachName: 'Steve Kerr',
    nativeSystem: 'pace-and-space',
    coachSystemLabel: 'Pace-and-Space',
    directiveTitle: 'Beat 73-9 and/or win the title they lost',
    directiveDescription: 'Chase the wins record, then finish the job in June.',
    benchmarkSummary: '73 wins, lost the Finals',
    realPlayoffWins: 15,
    realPlayoffLosses: 9,
    realPlayoffPointDifferential: 157,
    realPlayoffFinish: 'finals',
    firstRoundBestOf: 7,
    realTeamRatings: { pace: 100.5, offRtg: 114.5, defRtg: 103.8 },
  },
  {
    id: '2017-18-cavaliers',
    seasonKey: '2017-18',
    franchiseId: 'cavaliers',
    teamName: 'Cleveland Cavaliers',
    characterName: 'LeBron James',
    characterNote: 'Year 15. One-man offense, every night',
    coachName: 'Tyronn Lue',
    nativeSystem: 'read-and-react',
    coachSystemLabel: 'LeBron-Led Read-and-React',
    directiveTitle: 'Take down Golden State',
    directiveDescription:
      'LeBron carries a top-five offense and a bottom-tier defense back to June. This time, finish Golden State.',
    benchmarkSummary: 'Lost the Finals to Golden State (11-10 playoffs), 50 wins',
    realPlayoffWins: 11,
    realPlayoffLosses: 10,
    realPlayoffPointDifferential: -38,
    realPlayoffFinish: 'finals',
    firstRoundBestOf: 7,
    realTeamRatings: { pace: 98.0, offRtg: 112.9, defRtg: 111.9 },
  },
  {
    id: '2023-24-spurs',
    seasonKey: '2023-24',
    franchiseId: 'spurs',
    teamName: 'San Antonio Spurs',
    characterName: 'Victor Wembanyama',
    characterNote: 'Rookie. The future.',
    coachName: 'Gregg Popovich',
    nativeSystem: 'modern-development',
    coachSystemLabel: 'Modern Development',
    directiveTitle: 'Develop the kid; improve on 22 wins',
    directiveDescription: 'Grow a rookie centerpiece and build past a 22-win season.',
    benchmarkSummary: 'Wembanyama Rookie of the Year, 22 wins',
    realPlayoffWins: 0,
    realPlayoffLosses: 0,
    realPlayoffPointDifferential: 0,
    realPlayoffFinish: 'missed',
    firstRoundBestOf: 7,
    realTeamRatings: { pace: 101.5, offRtg: 109.4, defRtg: 116.6 },
  },
];

const HISTORICAL_TEAM_NAMES: Readonly<
  Record<
    string,
    Readonly<Record<string, { readonly displayName: string; readonly abbreviation: string }>>
  >
> = {
  '1985-86': {
    thunder: { displayName: 'Seattle SuperSonics', abbreviation: 'SEA' },
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    wizards: { displayName: 'Washington Bullets', abbreviation: 'WSB' },
  },
  '1992-93': {
    thunder: { displayName: 'Seattle SuperSonics', abbreviation: 'SEA' },
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    wizards: { displayName: 'Washington Bullets', abbreviation: 'WSB' },
    pelicans: { displayName: 'Charlotte Hornets', abbreviation: 'CHA' },
  },
  '1995-96': {
    thunder: { displayName: 'Seattle SuperSonics', abbreviation: 'SEA' },
    grizzlies: { displayName: 'Vancouver Grizzlies', abbreviation: 'VAN' },
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    wizards: { displayName: 'Washington Bullets', abbreviation: 'WSB' },
  },
  '2000-01': {
    thunder: { displayName: 'Seattle SuperSonics', abbreviation: 'SEA' },
    grizzlies: { displayName: 'Vancouver Grizzlies', abbreviation: 'VAN' },
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    wizards: { displayName: 'Washington Bullets', abbreviation: 'WSB' },
    pelicans: { displayName: 'Charlotte Hornets', abbreviation: 'CHA' },
  },
  '2001-02': {
    thunder: { displayName: 'Seattle SuperSonics', abbreviation: 'SEA' },
    grizzlies: { displayName: 'Memphis Grizzlies', abbreviation: 'MEM' },
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    wizards: { displayName: 'Washington Bullets', abbreviation: 'WSB' },
    pelicans: { displayName: 'Charlotte Hornets', abbreviation: 'CHA' },
  },
  '2009-10': {
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    pelicans: { displayName: 'New Orleans Hornets', abbreviation: 'NOH' },
    hornets: { displayName: 'Charlotte Bobcats', abbreviation: 'CHA' },
  },
  '2003-04': {
    thunder: { displayName: 'Seattle SuperSonics', abbreviation: 'SEA' },
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    pelicans: { displayName: 'New Orleans Hornets', abbreviation: 'NOH' },
  },
  '2010-11': {
    nets: { displayName: 'New Jersey Nets', abbreviation: 'NJN' },
    pelicans: { displayName: 'New Orleans Hornets', abbreviation: 'NOH' },
    hornets: { displayName: 'Charlotte Bobcats', abbreviation: 'CHA' },
  },
};

/**
 * Head coach per franchise for each scenario season (the coach who led the
 * team for the most games that season). Coach of the Year candidates need a
 * person to name; without this table they could only show the franchise.
 */
const SEASON_COACHES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '1985-86': {
    hawks: 'Mike Fratello',
    celtics: 'K.C. Jones',
    cavaliers: 'George Karl',
    bulls: 'Stan Albeck',
    mavericks: 'Dick Motta',
    nuggets: 'Doug Moe',
    warriors: 'John Bach',
    rockets: 'Bill Fitch',
    clippers: 'Don Chaney',
    lakers: 'Pat Riley',
    bucks: 'Don Nelson',
    nets: 'Dave Wohl',
    knicks: 'Hubie Brown',
    pacers: 'George Irvine',
    sixers: 'Matt Guokas',
    suns: 'John MacLeod',
    blazers: 'Jack Ramsay',
    kings: 'Jack McKinney',
    spurs: 'Cotton Fitzsimmons',
    thunder: 'Lenny Wilkens',
    jazz: 'Frank Layden',
    wizards: 'Kevin Loughery',
    pistons: 'Chuck Daly',
  },
  '1992-93': {
    hawks: 'Bob Weiss',
    celtics: 'Chris Ford',
    cavaliers: 'Lenny Wilkens',
    bulls: 'Phil Jackson',
    mavericks: 'Garry St. Jean',
    nuggets: 'Dan Issel',
    warriors: 'Don Nelson',
    rockets: 'Rudy Tomjanovich',
    clippers: 'Larry Brown',
    lakers: 'Randy Pfund',
    heat: 'Kevin Loughery',
    bucks: 'Mike Dunleavy',
    timberwolves: 'Sidney Lowe',
    nets: 'Chuck Daly',
    knicks: 'Pat Riley',
    magic: 'Matt Goukas',
    pacers: 'Bob Hill',
    sixers: 'Doug Moe',
    suns: 'Paul Westphal',
    blazers: 'Rick Adelman',
    kings: 'Rex Hughes',
    spurs: 'John Lucas II',
    thunder: 'George Karl',
    jazz: 'Jerry Sloan',
    wizards: 'Wes Unseld',
    pistons: 'Ron Rothstein',
    hornets: 'Allan Bristow',
  },
  '1995-96': {
    hawks: 'Lenny Wilkens',
    celtics: 'M.L. Carr',
    cavaliers: 'Mike Fratello',
    bulls: 'Phil Jackson',
    mavericks: 'Dick Motta',
    nuggets: 'Bernie Bickerstaff',
    warriors: 'Rick Adelman',
    rockets: 'Rudy Tomjanovich',
    clippers: 'Bill Fitch',
    lakers: 'Del Harris',
    heat: 'Pat Riley',
    bucks: 'Mike Dunleavy',
    timberwolves: 'Flip Saunders',
    nets: 'Butch Beard',
    knicks: 'Don Nelson',
    magic: 'Brian Hill',
    pacers: 'Larry Brown',
    sixers: 'John Lucas III',
    suns: 'Cotton Fitzsimmons',
    blazers: 'P.J. Carlesimo',
    kings: 'Garry St. Jean',
    spurs: 'Bob Hill',
    thunder: 'George Karl',
    raptors: 'Brendan Malone',
    jazz: 'Jerry Sloan',
    grizzlies: 'Brian Winters',
    wizards: 'Jimmy Lynam',
    pistons: 'Doug Collins',
    hornets: 'Dave Cowens',
  },
  '2000-01': {
    hawks: 'Lon Kruger',
    celtics: 'Jim O\u2019Brien',
    cavaliers: 'Randy Wittman',
    bulls: 'Tim Floyd',
    mavericks: 'Don Nelson',
    nuggets: 'Dan Issel',
    warriors: 'Dave Cowens',
    rockets: 'Rudy Tomjanovich',
    clippers: 'Alvin Gentry',
    lakers: 'Phil Jackson',
    heat: 'Pat Riley',
    bucks: 'George Karl',
    timberwolves: 'Flip Saunders',
    nets: 'Byron Scott',
    knicks: 'Jeff Van Gundy',
    magic: 'Doc Rivers',
    pacers: 'Isiah Thomas',
    sixers: 'Larry Brown',
    suns: 'Scott Skiles',
    blazers: 'Mike Dunleavy',
    kings: 'Rick Adelman',
    spurs: 'Gregg Popovich',
    thunder: 'Nate McMillan',
    raptors: 'Lenny Wilkens',
    jazz: 'Jerry Sloan',
    grizzlies: 'Sidney Lowe',
    wizards: 'Leonard Hamilton',
    pistons: 'George Irvine',
    hornets: 'Paul Silas',
  },
  '2001-02': {
    hawks: 'Lon Kruger',
    celtics: 'Jim O\u2019Brien',
    cavaliers: 'John Lucas',
    bulls: 'Bill Cartwright',
    mavericks: 'Don Nelson',
    nuggets: 'Mike Evans',
    warriors: 'Brian Winters',
    rockets: 'Rudy Tomjanovich',
    clippers: 'Alvin Gentry',
    lakers: 'Phil Jackson',
    heat: 'Pat Riley',
    bucks: 'George Karl',
    timberwolves: 'Flip Saunders',
    nets: 'Byron Scott',
    knicks: 'Don Chaney',
    magic: 'Doc Rivers',
    pacers: 'Isiah Thomas',
    sixers: 'Larry Brown',
    suns: 'Frank Johnson',
    blazers: 'Maurice Cheeks',
    kings: 'Rick Adelman',
    spurs: 'Gregg Popovich',
    thunder: 'Nate McMillan',
    raptors: 'Lenny Wilkens',
    jazz: 'Jerry Sloan',
    grizzlies: 'Sidney Lowe',
    wizards: 'Doug Collins',
    pistons: 'Rick Carlisle',
    hornets: 'Paul Silas',
  },
  '2003-04': {
    hawks: 'Terry Stotts',
    celtics: 'Jim O\u2019Brien',
    cavaliers: 'Paul Silas',
    pelicans: 'Tim Floyd',
    bulls: 'Scott Skiles',
    mavericks: 'Don Nelson',
    nuggets: 'Jeff Bzdelik',
    warriors: 'Eric Musselman',
    rockets: 'Jeff Van Gundy',
    clippers: 'Mike Dunleavy',
    lakers: 'Phil Jackson',
    heat: 'Stan Van Gundy',
    bucks: 'Terry Porter',
    timberwolves: 'Flip Saunders',
    nets: 'Lawrence Frank',
    knicks: 'Lenny Wilkens',
    magic: 'Johnny Davis',
    pacers: 'Rick Carlisle',
    sixers: 'Randy Ayers',
    suns: 'Mike D\u2019Antoni',
    blazers: 'Maurice Cheeks',
    kings: 'Rick Adelman',
    spurs: 'Gregg Popovich',
    thunder: 'George Karl',
    raptors: 'Kevin O\u2019Neill',
    jazz: 'Jerry Sloan',
    grizzlies: 'Hubie Brown',
    wizards: 'Eddie Jordan',
    pistons: 'Larry Brown',
  },
  '2009-10': {
    hawks: 'Mike Woodson',
    celtics: 'Doc Rivers',
    cavaliers: 'Mike Brown',
    pelicans: 'Paul Silas',
    bulls: 'Vinny Del Negro',
    mavericks: 'Rick Carlisle',
    nuggets: 'George Karl',
    warriors: 'Don Nelson',
    rockets: 'Rick Adelman',
    clippers: 'Mike Dunleavy',
    lakers: 'Phil Jackson',
    heat: 'Erik Spoelstra',
    bucks: 'Scott Skiles',
    timberwolves: 'Kurt Rambis',
    nets: 'Kiki Vandeweghe',
    knicks: 'Mike D\u2019Antoni',
    magic: 'Stan Van Gundy',
    pacers: 'Jim O\u2019Brien',
    sixers: 'Eddie Jordan',
    suns: 'Alvin Gentry',
    blazers: 'Nate McMillan',
    kings: 'Paul Westphal',
    spurs: 'Gregg Popovich',
    thunder: 'Scott Brooks',
    raptors: 'Jay Triano',
    jazz: 'Jerry Sloan',
    grizzlies: 'Lionel Hollins',
    wizards: 'Flip Saunders',
    pistons: 'John Kuester',
    hornets: 'Paul Silas',
  },
  '2010-11': {
    hawks: 'Larry Drew',
    celtics: 'Doc Rivers',
    cavaliers: 'Byron Scott',
    pelicans: 'Monty Williams',
    bulls: 'Tom Thibodeau',
    mavericks: 'Rick Carlisle',
    nuggets: 'George Karl',
    warriors: 'Keith Smart',
    rockets: 'Rick Adelman',
    clippers: 'Vinny Del Negro',
    lakers: 'Phil Jackson',
    heat: 'Erik Spoelstra',
    bucks: 'Scott Skiles',
    timberwolves: 'Kurt Rambis',
    nets: 'Avery Johnson',
    knicks: 'Mike D\u2019Antoni',
    magic: 'Stan Van Gundy',
    pacers: 'Frank Vogel',
    sixers: 'Doug Collins',
    suns: 'Alvin Gentry',
    blazers: 'Nate McMillan',
    kings: 'Paul Westphal',
    spurs: 'Gregg Popovich',
    thunder: 'Scott Brooks',
    raptors: 'Jay Triano',
    jazz: 'Jerry Sloan',
    grizzlies: 'Lionel Hollins',
    wizards: 'Flip Saunders',
    pistons: 'John Kuester',
    hornets: 'Paul Silas',
  },
  '2015-16': {
    hawks: 'Mike Budenholzer',
    celtics: 'Brad Stevens',
    cavaliers: 'David Blatt',
    pelicans: 'Alvin Gentry',
    bulls: 'Fred Hoiberg',
    mavericks: 'Rick Carlisle',
    nuggets: 'Michael Malone',
    warriors: 'Steve Kerr',
    rockets: 'J.B. Bickerstaff',
    clippers: 'Doc Rivers',
    lakers: 'Byron Scott',
    heat: 'Erik Spoelstra',
    bucks: 'Jason Kidd',
    timberwolves: 'Sam Mitchell',
    nets: 'Lionel Hollins',
    knicks: 'Derek Fisher',
    magic: 'Scott Skiles',
    pacers: 'Frank Vogel',
    sixers: 'Brett Brown',
    suns: 'Jeff Hornacek',
    blazers: 'Terry Stotts',
    kings: 'George Karl',
    spurs: 'Gregg Popovich',
    thunder: 'Billy Donovan',
    raptors: 'Dwane Casey',
    jazz: 'Quin Snyder',
    grizzlies: 'David Joerger',
    wizards: 'Randy Wittman',
    pistons: 'Stan Van Gundy',
    hornets: 'Steve Clifford',
  },
  '2017-18': {
    hawks: 'Mike Budenholzer',
    celtics: 'Brad Stevens',
    cavaliers: 'Tyronn Lue',
    pelicans: 'Alvin Gentry',
    bulls: 'Fred Hoiberg',
    mavericks: 'Rick Carlisle',
    nuggets: 'Michael Malone',
    warriors: 'Steve Kerr',
    rockets: 'Mike D\u2019Antoni',
    clippers: 'Doc Rivers',
    lakers: 'Luke Walton',
    heat: 'Erik Spoelstra',
    bucks: 'Jason Kidd',
    timberwolves: 'Tom Thibodeau',
    nets: 'Kenny Atkinson',
    knicks: 'Jeff Hornacek',
    magic: 'Frank Vogel',
    pacers: 'Nate McMillan',
    sixers: 'Brett Brown',
    suns: 'Jay Triano',
    blazers: 'Terry Stotts',
    kings: 'Dave Joerger',
    spurs: 'Gregg Popovich',
    thunder: 'Billy Donovan',
    raptors: 'Dwane Casey',
    jazz: 'Quin Snyder',
    grizzlies: 'J.B. Bickerstaff',
    wizards: 'Scott Brooks',
    pistons: 'Stan Van Gundy',
    hornets: 'Steve Clifford',
  },
  '2023-24': {
    hawks: 'Quin Snyder',
    celtics: 'Joe Mazzulla',
    cavaliers: 'J.B. Bickerstaff',
    pelicans: 'Willie Green',
    bulls: 'Billy Donovan',
    mavericks: 'Jason Kidd',
    nuggets: 'Michael Malone',
    warriors: 'Steve Kerr',
    rockets: 'Ime Udoka',
    clippers: 'Tyronn Lue',
    lakers: 'Darvin Ham',
    heat: 'Erik Spoelstra',
    bucks: 'Adrian Griffin',
    timberwolves: 'Chris Finch',
    nets: 'Jacque Vaughn',
    knicks: 'Tom Thibodeau',
    magic: 'Jamahl Mosley',
    pacers: 'Rick Carlisle',
    sixers: 'Nick Nurse',
    suns: 'Frank Vogel',
    blazers: 'Chauncey Billups',
    kings: 'Mike Brown',
    spurs: 'Gregg Popovich',
    thunder: 'Mark Daigneault',
    raptors: 'Darko Rajakovi\u0107',
    jazz: 'Will Hardy',
    grizzlies: 'Taylor Jenkins',
    wizards: 'Wes Unseld Jr.',
    pistons: 'Monty Williams',
    hornets: 'Steve Clifford',
  },
};

function eraIdOf(seasonKey: string): string {
  const start = Number(seasonKey.slice(0, 4));
  return `${String(Math.floor(start / 10) * 10)}s`;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null ? (value as JsonRecord) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function numberOf(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringOf(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

interface RawPlayer {
  readonly externalId: string;
  readonly id: string;
  readonly teamExternalId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly position: string;
  readonly secondaryPositions: readonly string[];
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly age: number;
  readonly draftYear: number;
  readonly ratings: JsonRecord;
  readonly tendencies: JsonRecord;
  readonly anchors: JsonRecord;
  readonly summaryRatings: { overallRating: number; offenseRating: number; defenseRating: number };
}

interface RawSeasonStats {
  readonly playerExternalId: string;
  readonly teamExternalId: string;
  readonly gamesPlayed: number;
  readonly starts: number;
  readonly points: number;
  readonly rebounds: number;
  readonly offensiveRebounds: number;
  readonly assists: number;
  readonly turnovers: number;
  readonly fieldGoalsAttempted: number;
  readonly freeThrowsAttempted: number;
}

function rawPlayerOf(value: unknown): RawPlayer {
  const player = asRecord(value);
  return {
    externalId: stringOf(player.externalId),
    id: stringOf(player.id),
    teamExternalId: stringOf(player.teamExternalId),
    firstName: stringOf(player.firstName),
    lastName: stringOf(player.lastName),
    position: stringOf(player.position, 'F'),
    secondaryPositions: asArray(player.secondaryPositions).map(String),
    heightInches: typeof player.heightInches === 'number' ? player.heightInches : null,
    weightLbs: typeof player.weightLbs === 'number' ? player.weightLbs : null,
    age: Math.round(numberOf(player.age, 25)),
    draftYear: Math.round(numberOf(player.draftYear, 0)),
    ratings: asRecord(player.ratings),
    tendencies: asRecord(player.tendencies),
    anchors: asRecord(player.anchors),
    summaryRatings: {
      overallRating: Math.round(numberOf(asRecord(player.summaryRatings).overallRating, 70)),
      offenseRating: Math.round(numberOf(asRecord(player.summaryRatings).offenseRating, 68)),
      defenseRating: Math.round(numberOf(asRecord(player.summaryRatings).defenseRating, 68)),
    },
  };
}

function rawSeasonStatsOf(value: unknown): RawSeasonStats {
  const line = asRecord(value);
  return {
    playerExternalId: stringOf(line.playerExternalId),
    teamExternalId: stringOf(line.teamExternalId),
    gamesPlayed: Math.round(numberOf(line.gamesPlayed)),
    starts: Math.round(numberOf(line.starts)),
    points: numberOf(line.points),
    rebounds: numberOf(line.rebounds),
    offensiveRebounds: numberOf(line.offensiveRebounds),
    assists: numberOf(line.assists),
    turnovers: numberOf(line.turnovers),
    fieldGoalsAttempted: numberOf(line.fga),
    freeThrowsAttempted: numberOf(line.fta),
  };
}

function summaryAnchors(anchors: JsonRecord): JsonRecord {
  const output: JsonRecord = {
    gamesPlayed: Math.round(numberOf(anchors.gamesPlayed)),
    minutesPerGame: numberOf(anchors.minutesPerGame),
    pointsPerGame: numberOf(anchors.pointsPerGame),
    fieldGoalAttemptsPerGame: numberOf(anchors.fieldGoalAttemptsPerGame),
    reboundsPerGame: numberOf(anchors.reboundsPerGame),
    offensiveReboundsPerGame: numberOf(anchors.offensiveReboundsPerGame),
    defensiveReboundsPerGame: numberOf(anchors.defensiveReboundsPerGame),
    assistsPerGame: numberOf(anchors.assistsPerGame),
    stealsPerGame: numberOf(anchors.stealsPerGame),
    blocksPerGame: numberOf(anchors.blocksPerGame),
    turnoversPerGame: numberOf(anchors.turnoversPerGame),
    fieldGoalPct: numberOf(anchors.fieldGoalPct),
    threePointPct: typeof anchors.threePointPct === 'number' ? anchors.threePointPct : null,
    freeThrowPct: numberOf(anchors.freeThrowPct),
    threePointAttemptRate:
      typeof anchors.threePointAttemptRate === 'number' ? anchors.threePointAttemptRate : null,
    freeThrowAttemptRate: numberOf(anchors.freeThrowAttemptRate),
    threePointPctShrunk:
      typeof anchors.threePointPctShrunk === 'number' ? anchors.threePointPctShrunk : null,
    freeThrowPctShrunk:
      typeof anchors.freeThrowPctShrunk === 'number' ? anchors.freeThrowPctShrunk : null,
    threePointPctPrior:
      typeof anchors.threePointPctPrior === 'number' ? anchors.threePointPctPrior : null,
    freeThrowPctPrior:
      typeof anchors.freeThrowPctPrior === 'number' ? anchors.freeThrowPctPrior : null,
    rateShrinkAttempts: Math.round(numberOf(anchors.rateShrinkAttempts, 0)),
  };
  return output;
}

function playerCandidateOf(input: {
  readonly player: RawPlayer;
  readonly franchiseId: string;
  readonly eraId: string;
  readonly seasonKey: string;
  readonly draftCatalogByVersion: ReadonlyMap<string, JsonRecord>;
  readonly priorRosterIds: ReadonlySet<string>;
}): JsonRecord {
  const { player, franchiseId, eraId, seasonKey } = input;
  const playerId = `p-${player.externalId}`;
  const versionId = playerVersionId(playerId, franchiseId, eraId, seasonKey);
  const labels = normalizePositionLabels([player.position, ...player.secondaryPositions]);
  const override = positionOverrideFor(player.externalId);
  const playable: Position[] = [
    ...new Set<Position>([
      ...(labels.detailed.length > 0 ? labels.detailed : ['SF' as Position]),
      ...(override !== null ? [override.primary, ...override.secondary] : []),
    ]),
  ].sort();
  const primary =
    override?.primary ??
    (playable.includes(primaryPositionForSource(player.position))
      ? primaryPositionForSource(player.position)
      : (playable[0] ?? 'SF'));
  const secondary = playable.filter((position) => position !== primary);
  const [canonicalFirstName, canonicalLastName] = canonicalPlayerName(
    player.externalId,
    player.firstName,
    player.lastName,
  );
  const minutesPerGame = numberOf(player.anchors.minutesPerGame, 0);
  const gamesPlayed = Math.round(numberOf(player.anchors.gamesPlayed, 0));
  const existing = input.draftCatalogByVersion.get(versionId);
  const stamina =
    existing !== undefined && typeof existing.stamina === 'object' && existing.stamina !== null
      ? (existing.stamina as JsonRecord)
      : {
          rating: Math.round(
            clamp(
              45 +
                (Math.min(minutesPerGame, 36) / 36) * 28 +
                (player.age <= 27 ? 8 : player.age <= 31 ? 4 : 0),
              45,
              95,
            ),
          ),
          historicalMpg: minutesPerGame,
          derivationVersion: SEASON_STAMINA_VERSION,
        };
  const durability =
    existing !== undefined &&
    typeof existing.durability === 'object' &&
    existing.durability !== null
      ? (existing.durability as JsonRecord)
      : {
          rating: Math.round(
            clamp(
              55 + (Math.min(gamesPlayed, 82) / 82) * 35 - Math.max(0, player.age - 30) * 1.5,
              45,
              95,
            ),
          ),
          derivationVersion: SEASON_DURABILITY_VERSION,
        };
  return {
    playerVersionId: versionId,
    playerId,
    franchiseId,
    eraId,
    seasonKey,
    displayName: `${canonicalFirstName} ${canonicalLastName}`.trim(),
    playerExternalId: player.externalId,
    positions: {
      primary,
      secondary,
      playable,
      normalizationVersion: 'position-v5',
    },
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    summaryRatings: player.summaryRatings,
    detailedRatings: player.ratings,
    tendencies: player.tendencies,
    stamina,
    durability,
    anchors: summaryAnchors(player.anchors),
    age: clamp(player.age, 18, 45),
    isRookie:
      player.draftYear > 0
        ? player.draftYear === Number(seasonKey.slice(0, 4))
        : player.age <= 23 && !input.priorRosterIds.has(player.externalId),
  };
}

function teamRealStatsOf(input: {
  readonly roster: readonly RawPlayer[];
  readonly stats: readonly RawSeasonStats[];
  readonly realWins: number;
  readonly realLosses: number;
  readonly override?: ScenarioSeed['realTeamRatings'];
}): JsonRecord {
  const hasTeamStats =
    input.stats.length > 0 && input.stats.some((line) => line.teamExternalId !== '');
  const games = Math.max(1, input.realWins + input.realLosses);
  const totals = input.stats.reduce(
    (sum, line) => ({
      points: sum.points + line.points,
      rebounds: sum.rebounds + line.rebounds,
      offensiveRebounds: sum.offensiveRebounds + line.offensiveRebounds,
      assists: sum.assists + line.assists,
      turnovers: sum.turnovers + line.turnovers,
      fga: sum.fga + line.fieldGoalsAttempted,
      fta: sum.fta + line.freeThrowsAttempted,
    }),
    { points: 0, rebounds: 0, offensiveRebounds: 0, assists: 0, turnovers: 0, fga: 0, fta: 0 },
  );
  const ordered = [...input.roster].sort(
    (left, right) => numberOf(right.anchors.minutesPerGame) - numberOf(left.anchors.minutesPerGame),
  );
  const benchPointsEstimate = ordered.slice(5).reduce((sum, player) => {
    const points =
      numberOf(player.anchors.pointsPerGame) * numberOf(player.anchors.gamesPlayed, 82);
    return sum + points;
  }, 0);
  const rosterPointsEstimate = ordered.reduce((sum, player) => {
    const points =
      numberOf(player.anchors.pointsPerGame) * numberOf(player.anchors.gamesPlayed, 82);
    return sum + points;
  }, 0);
  const estimatedPointsPerGame = rosterPointsEstimate / games;
  const possessions = hasTeamStats
    ? Math.max(1, totals.fga + 0.44 * totals.fta + totals.turnovers - totals.offensiveRebounds)
    : Math.max(1, games * (input.override?.pace ?? 96));
  const pace = round1(possessions / games);
  const pointsForRating = hasTeamStats ? totals.points : estimatedPointsPerGame * games;
  const offRtg = input.override
    ? round1(input.override.offRtg)
    : round1((pointsForRating / possessions) * 100);
  const defRtg = input.override ? round1(input.override.defRtg) : round1(offRtg - 0.2);
  const netRtg = round1(offRtg - defRtg);
  const homeGames = Math.round(games / 2);
  const awayGames = games - homeGames;
  const homeWins = clamp(Math.round(input.realWins * 0.55), 0, homeGames);
  const awayWins = clamp(input.realWins - homeWins, 0, awayGames);
  return {
    pace: input.override ? round1(input.override.pace) : pace,
    offRtg,
    defRtg,
    netRtg,
    benchScoring: round1(benchPointsEstimate / games),
    homeWins,
    homeLosses: homeGames - homeWins,
    awayWins,
    awayLosses: awayGames - awayWins,
  };
}

export interface RewriteCatalogBuildResult {
  readonly catalog: JsonRecord;
  readonly scenarioCount: number;
  readonly playerCount: number;
}

export function buildRewriteCatalog(): RewriteCatalogBuildResult {
  const manifest = asRecord(readJson(join(PUBLIC_DATA, 'manifest.json')));
  const modernSlots = asArray(manifest.modernFranchiseSlots).map(asRecord);
  const franchiseByExternalId = new Map<string, string>();
  const modernNameByFranchise = new Map<string, string>();
  for (const slot of modernSlots) {
    const externalId = stringOf(slot.teamExternalId);
    const franchiseId = stringOf(slot.franchiseId);
    if (externalId === '' || franchiseId === '') continue;
    franchiseByExternalId.set(externalId, franchiseId);
    modernNameByFranchise.set(franchiseId, stringOf(slot.displayName, franchiseId));
  }
  const draftCatalogPath = join(PUBLIC_DATA, 'draft-catalog.json');
  let draftCatalogByVersion = new Map<string, JsonRecord>();
  try {
    const draftCatalog = asRecord(readJson(draftCatalogPath));
    draftCatalogByVersion = new Map(
      asArray(draftCatalog.candidates)
        .map(asRecord)
        .filter((candidate) => typeof candidate.playerVersionId === 'string')
        .map((candidate) => [candidate.playerVersionId as string, candidate]),
    );
  } catch {
    draftCatalogByVersion = new Map();
  }

  let playerCount = 0;
  const scenarios = SCENARIOS.map((seed) => {
    const seasonDir = join(NBA_ROOT, seed.seasonKey);
    const rosterRaw = asArray(readJson(join(seasonDir, 'roster.json')));
    const teamsRaw = asArray(readJson(join(seasonDir, 'teams.json'))).map(asRecord);
    const standings = asRecord(readJson(join(seasonDir, 'standings.json')));
    const statsRaw = asArray(readJson(join(seasonDir, 'season-stats.json'))).map(rawSeasonStatsOf);
    const startYear = Number(seed.seasonKey.slice(0, 4));
    const previousSeasonKey = `${String(startYear - 1)}-${String(startYear % 100).padStart(2, '0')}`;
    let priorRosterIds = new Set<string>();
    try {
      priorRosterIds = new Set(
        asArray(readJson(join(NBA_ROOT, previousSeasonKey, 'roster.json')))
          .map(rawPlayerOf)
          .map((player) => player.externalId),
      );
    } catch {
      priorRosterIds = new Set();
    }
    const players = rosterRaw.map(rawPlayerOf);
    const eraId = eraIdOf(seed.seasonKey);
    const teamMetaByExternalId = new Map<string, JsonRecord>(
      teamsRaw.map((team) => [stringOf(team.externalId), team]),
    );
    const teamExternalIds = [...new Set(players.map((player) => player.teamExternalId))].sort();
    const statsByTeam = new Map<string, RawSeasonStats[]>();
    for (const line of statsRaw) {
      const list = statsByTeam.get(line.teamExternalId) ?? [];
      list.push(line);
      statsByTeam.set(line.teamExternalId, list);
    }
    const teams = teamExternalIds.map((externalId) => {
      const franchiseId = franchiseByExternalId.get(externalId);
      if (franchiseId === undefined) {
        throw new Error(`Rewrite: unknown franchise for external id ${externalId}`);
      }
      const meta = teamMetaByExternalId.get(externalId) ?? {};
      const colorsRaw = asRecord(meta.colors);
      const historical = HISTORICAL_TEAM_NAMES[seed.seasonKey]?.[franchiseId];
      const displayName =
        historical?.displayName ??
        modernNameByFranchise.get(franchiseId) ??
        stringOf(meta.name, franchiseId);
      const abbreviation =
        historical?.abbreviation ??
        stringOf(meta.abbreviation, franchiseId.slice(0, 3).toUpperCase());
      const conferenceRaw = stringOf(meta.conference, 'East').toLowerCase();
      const conference = conferenceRaw === 'west' ? 'west' : 'east';
      const winPct = numberOf(standings[externalId], 0.5);
      const realWins = Math.round(clamp(winPct, 0, 1) * 82);
      const realLosses = 82 - realWins;
      const rosterPlayers = players
        .filter((player) => player.teamExternalId === externalId)
        .sort(
          (left, right) =>
            numberOf(right.anchors.minutesPerGame) - numberOf(left.anchors.minutesPerGame) ||
            numberOf(right.anchors.pointsPerGame) - numberOf(left.anchors.pointsPerGame) ||
            left.externalId.localeCompare(right.externalId),
        );
      const roster = rosterPlayers.map((player) => {
        const candidate = playerCandidateOf({
          player,
          franchiseId,
          eraId,
          seasonKey: seed.seasonKey,
          draftCatalogByVersion,
          priorRosterIds,
        });
        playerCount += 1;
        return candidate;
      });
      const isScenarioTeam = franchiseId === seed.franchiseId;
      const realStats = teamRealStatsOf({
        roster: rosterPlayers,
        stats: statsByTeam.get(externalId) ?? [],
        realWins,
        realLosses,
        ...(isScenarioTeam ? { override: seed.realTeamRatings } : {}),
      });
      const coachName = SEASON_COACHES[seed.seasonKey]?.[franchiseId];
      return {
        teamId: franchiseId,
        displayName,
        ...(coachName !== undefined ? { coachName } : {}),
        abbreviation,
        conference,
        colors: {
          primary: stringOf(colorsRaw.primary, '#f97316'),
          secondary: stringOf(colorsRaw.secondary, '#f5f5f4'),
        },
        realWins,
        realLosses,
        realWinPct: round2(realWins / 82),
        realStats,
        roster,
      };
    });
    const scenarioTeam = teams.find((team) => team.teamId === seed.franchiseId);
    if (scenarioTeam === undefined) {
      throw new Error(`Rewrite: scenario team ${seed.franchiseId} missing from ${seed.seasonKey}`);
    }
    const scenarioRoster = players.filter(
      (player) =>
        player.teamExternalId === teamExternalIdFor(seed.franchiseId, franchiseByExternalId),
    );
    const lastName = seed.characterName.split(' ').at(-1) ?? seed.characterName;
    const starRaw =
      scenarioRoster.find(
        (player) => `${player.firstName} ${player.lastName}` === seed.characterName,
      ) ??
      scenarioRoster.find((player) =>
        `${player.firstName} ${player.lastName}`.includes(lastName),
      ) ??
      [...scenarioRoster].sort(
        (left, right) =>
          numberOf(right.anchors.pointsPerGame) - numberOf(left.anchors.pointsPerGame),
      )[0];
    if (starRaw === undefined) {
      throw new Error(`Rewrite: real star ${seed.characterName} missing for ${seed.id}`);
    }
    const [starFirstName, starLastName] = canonicalPlayerName(
      starRaw.externalId,
      starRaw.firstName,
      starRaw.lastName,
    );
    const realStar = {
      playerId: `p-${starRaw.externalId}`,
      displayName: `${starFirstName} ${starLastName}`.trim(),
      ppg: round1(numberOf(starRaw.anchors.pointsPerGame)),
      rpg: round1(numberOf(starRaw.anchors.reboundsPerGame)),
      apg: round1(numberOf(starRaw.anchors.assistsPerGame)),
    };
    return {
      id: seed.id,
      seasonKey: seed.seasonKey,
      eraId,
      teamId: seed.franchiseId,
      teamName: scenarioTeam.displayName,
      city: scenarioTeam.displayName.split(' ').slice(0, -1).join(' '),
      abbreviation: scenarioTeam.abbreviation,
      colors: scenarioTeam.colors,
      conference: scenarioTeam.conference,
      characterName: seed.characterName,
      characterNote: seed.characterNote,
      coachName: seed.coachName,
      nativeSystem: seed.nativeSystem,
      coachSystemLabel: seed.coachSystemLabel,
      directiveTitle: seed.directiveTitle,
      directiveDescription: seed.directiveDescription,
      benchmarkSummary: seed.benchmarkSummary,
      realWins: scenarioTeam.realWins,
      realLosses: scenarioTeam.realLosses,
      realPlayoffWins: seed.realPlayoffWins,
      realPlayoffLosses: seed.realPlayoffLosses,
      realPlayoffPointDifferential: seed.realPlayoffPointDifferential,
      realPlayoffFinish: seed.realPlayoffFinish,
      realChampion: seed.realPlayoffFinish === 'champion',
      firstRoundBestOf: seed.firstRoundBestOf,
      seasonLeaguePace: seasonLeaguePaceOf(seasonDir, teams),
      realStar,
      fidelityMarginWins: 3,
      teams,
    };
  });

  const catalogVersion = 'rewrite-catalog-v1';
  const dataVersion = stringOf(manifest.dataVersion, 'rewrite-local');
  const content = {
    schemaVersion: 1,
    catalogVersion,
    dataVersion,
    scenarios,
  };
  return { catalog: content, scenarioCount: scenarios.length, playerCount };
}

/**
 * League possessions per 48 minutes for the scenario season, estimated from
 * stint totals. Dividing by total minutes (rather than games) keeps the
 * estimate correct for shortened seasons and overtime games.
 */
function seasonLeaguePaceOf(
  seasonDir: string,
  teams: readonly { readonly realStats: { readonly pace?: unknown } }[],
): number {
  try {
    const rows = asArray(readJson(join(seasonDir, 'stints.json'))).map(asRecord);
    let possessions = 0;
    let minutes = 0;
    for (const row of rows) {
      possessions +=
        numberOf(row.fga) +
        0.44 * numberOf(row.fta) +
        numberOf(row.turnovers) -
        numberOf(row.offensiveRebounds);
      minutes += numberOf(row.minutes);
    }
    if (minutes <= 0 || possessions <= 0) throw new Error('empty stint totals');
    return round1((240 * possessions) / minutes);
  } catch {
    const total = teams.reduce((sum, team) => sum + numberOf(team.realStats.pace), 0);
    return round1(teams.length > 0 ? total / teams.length : 96);
  }
}

function teamExternalIdFor(
  franchiseId: string,
  franchiseByExternalId: ReadonlyMap<string, string>,
): string {
  for (const [externalId, mapped] of franchiseByExternalId) {
    if (mapped === franchiseId) return externalId;
  }
  throw new Error(`Rewrite: no external id for franchise ${franchiseId}`);
}

export function writeRewriteCatalog(): {
  readonly path: string;
  readonly scenarioCount: number;
  readonly playerCount: number;
  readonly contentHash: string;
  readonly bytes: number;
} {
  const { catalog, scenarioCount, playerCount } = buildRewriteCatalog();
  const path = join(PUBLIC_DATA, 'rewrite', 'catalog.json');
  writeJsonCompact(path, catalog);
  const text = JSON.stringify(catalog);
  return {
    path,
    scenarioCount,
    playerCount,
    contentHash: sha256Hex(text),
    bytes: Buffer.byteLength(text, 'utf8'),
  };
}
