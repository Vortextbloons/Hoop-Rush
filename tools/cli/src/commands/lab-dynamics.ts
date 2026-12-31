import { z } from 'zod';
import { checkGameResult, createEngineContext, createGameBatchSimulator } from '@hoop-rush/engine';
import {
  seedFromString,
  seedSchema,
  simulationPlayerSchema,
  type GameResult,
  type Position,
  type SeasonDraftCandidate,
  type SimulationPlayer,
  type SimulationTeam,
} from '@hoop-rush/data-contracts';
import { UsageError, parseCount } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, resolveEraProfile, type PackagedData } from './data-loader.ts';

/**
 * Controlled A/B dynamics harness: fixed shells with one swapped slot,
 * every variant faced against the same mirror league-average opponent
 * over identical paired seeds (500 home / 500 away per 1,000 games).
 * Paired per-game differences (same seed, same venue) carry the standard
 * errors — at a game-margin SD of ~18.7pts, 82-game samples have
 * SE ≈ ±2.1pts and cannot resolve the effects this harness targets;
 * the recommended minimum is 1,000 games per variant (SE ≈ ±0.59pts on
 * the margin mean, tighter on paired differences).
 */

const SLOT_POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
const GUARDRAIL_GAMES = 1000;

interface PlayerRef {
  readonly name: string;
  readonly season: string;
}
function ref(name: string, season: string): PlayerRef {
  return { name, season };
}
type SlotSpec = PlayerRef | { readonly mirror: Position };
function mirror(position: Position): SlotSpec {
  return { mirror: position };
}
function isMirrorSlot(spec: SlotSpec): spec is { readonly mirror: Position } {
  return 'mirror' in spec;
}

interface DynamicsVariantDef {
  readonly id: string;
  readonly label: string;
  readonly slots: readonly SlotSpec[];
}
interface DynamicsTestDef {
  readonly id: string;
  readonly title: string;
  readonly eraId: string;
  readonly mirrorSeason: string;
  readonly baselineId: string;
  readonly benchmark: string;
  readonly variants: readonly DynamicsVariantDef[];
  /** Explicit opponent five (vs the mirror five) for head-to-head tests. */
  readonly opponentSlots?: readonly SlotSpec[];
}

const TESTS: readonly DynamicsTestDef[] = [
  {
    id: 'A',
    title: 'Floor Raiser & One-Man Offense (LeBron test)',
    eraId: '2000s',
    mirrorSeason: '2008-09',
    baselineId: 'average-wing',
    benchmark:
      '2008-09 Cavs: 66-16, 112.4 ORtg / 102.4 DRtg (+10.0 Net); LeBron swap should lift a weak shell by ~+8-12 ORtg over the average wing, clearly more than a pure iso scorer.',
    variants: [
      {
        id: 'lebron',
        label: '2008-09 LeBron James at SF',
        slots: [
          ref('Mo Williams', '2008-09'),
          ref('Delonte West', '2008-09'),
          ref('LeBron James', '2008-09'),
          ref('Anderson Varejao', '2008-09'),
          ref('Zydrunas Ilgauskas', '2008-09'),
        ],
      },
      {
        id: 'iso-scorer',
        label: '2012-13 Carmelo Anthony at SF (pure volume)',
        slots: [
          ref('Mo Williams', '2008-09'),
          ref('Delonte West', '2008-09'),
          ref('Carmelo Anthony', '2012-13'),
          ref('Anderson Varejao', '2008-09'),
          ref('Zydrunas Ilgauskas', '2008-09'),
        ],
      },
      {
        id: 'average-wing',
        label: 'Mirror ~75-OVR 3&D wing at SF (baseline)',
        slots: [
          ref('Mo Williams', '2008-09'),
          ref('Delonte West', '2008-09'),
          mirror('SF'),
          ref('Anderson Varejao', '2008-09'),
          ref('Zydrunas Ilgauskas', '2008-09'),
        ],
      },
    ],
  },
  {
    id: 'B1',
    title: 'Playmaker Elevation: Nash & the finisher (2004-05 Suns)',
    eraId: '2000s',
    mirrorSeason: '2004-05',
    baselineId: 'average-pg',
    benchmark:
      "2003-04 Suns 101.4 ORtg -> 2004-05 Nash Suns 114.5 ORtg (+13.1); Nash ~15.5 PPG / 11.5 APG while Amar'e jumps to 26.0 PPG on 55.9% FG. Finisher FG%/assisted share should jump +3-6% with Nash vs an average PG.",
    variants: [
      {
        id: 'nash',
        label: '2004-05 Steve Nash at PG',
        slots: [
          ref('Steve Nash', '2004-05'),
          ref('Joe Johnson', '2004-05'),
          ref('Quentin Richardson', '2004-05'),
          ref('Shawn Marion', '2004-05'),
          ref("Amar'e Stoudemire", '2004-05'),
        ],
      },
      {
        id: 'score-first-pg',
        label: '2005-06 Allen Iverson at PG (score-first)',
        slots: [
          ref('Allen Iverson', '2005-06'),
          ref('Joe Johnson', '2004-05'),
          ref('Quentin Richardson', '2004-05'),
          ref('Shawn Marion', '2004-05'),
          ref("Amar'e Stoudemire", '2004-05'),
        ],
      },
      {
        id: 'average-pg',
        label: 'Mirror ~75-OVR PG (baseline)',
        slots: [
          mirror('PG'),
          ref('Joe Johnson', '2004-05'),
          ref('Quentin Richardson', '2004-05'),
          ref('Shawn Marion', '2004-05'),
          ref("Amar'e Stoudemire", '2004-05'),
        ],
      },
    ],
  },
  {
    id: 'B2',
    title: 'Playmaker Elevation: point-center Jokic (2022-23 Nuggets)',
    eraId: '2020s',
    mirrorSeason: '2022-23',
    baselineId: 'embiid',
    benchmark:
      '2022-23 Denver: 117.6 ORtg / 114.2 DRtg. Jokic should post abundant assists (~8-10 APG class creation) and lift Gordon/Murray finishing vs a traditional iso center; red flag is Jokic capped at ~3-4 APG by the C slot.',
    variants: [
      {
        id: 'jokic',
        label: '2022-23 Nikola Jokić at C',
        slots: [
          ref('Jamal Murray', '2022-23'),
          ref('Kentavious Caldwell-Pope', '2022-23'),
          ref('Michael Porter Jr.', '2022-23'),
          ref('Aaron Gordon', '2022-23'),
          ref('Nikola Jokić', '2022-23'),
        ],
      },
      {
        id: 'embiid',
        label: '2022-23 Joel Embiid at C (baseline)',
        slots: [
          ref('Jamal Murray', '2022-23'),
          ref('Kentavious Caldwell-Pope', '2022-23'),
          ref('Michael Porter Jr.', '2022-23'),
          ref('Aaron Gordon', '2022-23'),
          ref('Joel Embiid', '2022-23'),
        ],
      },
      {
        id: 'mirror-c',
        label: 'Mirror ~75-OVR C (baseline)',
        slots: [
          ref('Jamal Murray', '2022-23'),
          ref('Kentavious Caldwell-Pope', '2022-23'),
          ref('Michael Porter Jr.', '2022-23'),
          ref('Aaron Gordon', '2022-23'),
          mirror('C'),
        ],
      },
    ],
  },
  {
    id: 'C1',
    title: 'Off-Ball Gravity: Curry the spacer (2015-16 GSW core)',
    eraId: '2010s',
    mirrorSeason: '2015-16',
    baselineId: 'westbrook',
    benchmark:
      "Curry 2015-16 real line: 30.1 PPG / 11.2 3PA / 45.4% 3P / 63.0% TS. Teammates' 2P%/rim FG% should rise with Curry spacing vs a non-shooter slasher PG.",
    variants: [
      {
        id: 'curry',
        label: '2015-16 Stephen Curry at PG',
        slots: [
          ref('Stephen Curry', '2015-16'),
          ref('Andre Iguodala', '2015-16'),
          ref('Harrison Barnes', '2015-16'),
          ref('Draymond Green', '2015-16'),
          ref('Zaza Pachulia', '2015-16'),
        ],
      },
      {
        id: 'westbrook',
        label: '2016-17 Russell Westbrook at PG (baseline)',
        slots: [
          ref('Russell Westbrook', '2016-17'),
          ref('Andre Iguodala', '2015-16'),
          ref('Harrison Barnes', '2015-16'),
          ref('Draymond Green', '2015-16'),
          ref('Zaza Pachulia', '2015-16'),
        ],
      },
    ],
  },
  {
    id: 'C2',
    title: 'Off-Ball Gravity: star surrounded by shooters vs brick walls',
    eraId: '2010s',
    mirrorSeason: '2015-16',
    baselineId: 'non-shooters',
    benchmark:
      "Curry + Draymond fixed. Swapping three non-shooters for three elite shooters should move teammate rim/2P efficiency and Curry's contest/TOV burden; red flag is teammate paint efficiency moving <0.5% between shells.",
    variants: [
      {
        id: 'shooters',
        label: 'Klay / Korver / Horford around Curry',
        slots: [
          ref('Stephen Curry', '2015-16'),
          ref('Klay Thompson', '2015-16'),
          ref('Kyle Korver', '2014-15'),
          ref('Draymond Green', '2015-16'),
          ref('Al Horford', '2015-16'),
        ],
      },
      {
        id: 'non-shooters',
        label: 'Allen / Roberson / Jordan around Curry (baseline)',
        slots: [
          ref('Stephen Curry', '2015-16'),
          ref('Tony Allen', '2015-16'),
          ref('Andre Roberson', '2016-17'),
          ref('Draymond Green', '2015-16'),
          ref('DeAndre Jordan', '2016-17'),
        ],
      },
    ],
  },
  {
    id: 'D1',
    title: 'Diminishing Returns: adding Durant to 73-win GSW',
    eraId: '2010s',
    mirrorSeason: '2015-16',
    baselineId: 'gsw-2016',
    benchmark:
      'Real: ORtg 114.5 -> 115.6 (+1.1), Net +10.7 -> +11.6; Curry 30.1 -> 25.3 PPG, Draymond 14.0 -> 10.2, Klay held 22.1 -> 22.3. Red flag: ORtg jump of +6-10 or no cannibalization at all.',
    variants: [
      {
        id: 'gsw-2017',
        label: '2016-17 Warriors (with Durant)',
        slots: [
          ref('Stephen Curry', '2016-17'),
          ref('Klay Thompson', '2016-17'),
          ref('Kevin Durant', '2016-17'),
          ref('Draymond Green', '2016-17'),
          ref('Zaza Pachulia', '2016-17'),
        ],
      },
      {
        id: 'gsw-2016',
        label: '2015-16 Warriors (baseline)',
        slots: [
          ref('Stephen Curry', '2015-16'),
          ref('Klay Thompson', '2015-16'),
          ref('Harrison Barnes', '2015-16'),
          ref('Draymond Green', '2015-16'),
          ref('Andrew Bogut', '2015-16'),
        ],
      },
    ],
  },
  {
    id: 'D2',
    title: 'Too Many Cooks: five alphas vs one alpha + glue',
    eraId: '2010s',
    mirrorSeason: '2016-17',
    baselineId: 'glue',
    benchmark:
      'Each alpha should lose ~4-8 PPG vs solo season (not 28, not 0); 5-alpha team should show lower AST% and worse TOV%/defense than the Jokic/Klay/Draymond/Holiday glue five. Red flag: five alphas demolish the glue five purely on mean OVR.',
    variants: [
      {
        id: 'five-alphas',
        label: '5-alpha superteam (Iverson/Westbrook/Carmelo/DeRozan/Embiid)',
        slots: [
          ref('Allen Iverson', '2002-03'),
          ref('Russell Westbrook', '2016-17'),
          ref('Carmelo Anthony', '2012-13'),
          ref('DeMar DeRozan', '2021-22'),
          ref('Joel Embiid', '2022-23'),
        ],
      },
      {
        id: 'glue',
        label: '1-alpha + glue (Holiday/Klay/Iguodala/Draymond/Jokic, baseline)',
        slots: [
          ref('Jrue Holiday', '2023-24'),
          ref('Klay Thompson', '2015-16'),
          ref('Andre Iguodala', '2015-16'),
          ref('Draymond Green', '2015-16'),
          ref('Nikola Jokić', '2022-23'),
        ],
      },
    ],
  },
  {
    id: 'E1',
    title: 'Defensive Anchor: rim protector (2020-21 Jazz shell)',
    eraId: '2020s',
    mirrorSeason: '2020-21',
    baselineId: 'mirror-c',
    benchmark:
      'Gobert/Wallace should drop opponent rim FG% sharply, climb DRB%, and improve DRtg ~4-8 pts/100 without wrecking opponent TOV%. Wallace 2003-04 real context: DET 95.4 DRtg, 12.4 RPG / 3.0 BPG / 1.8 SPG.',
    variants: [
      {
        id: 'gobert',
        label: '2020-21 Rudy Gobert at C',
        slots: [
          ref('Mike Conley', '2020-21'),
          ref('Donovan Mitchell', '2020-21'),
          ref('Bojan Bogdanovic', '2020-21'),
          ref('Joe Ingles', '2020-21'),
          ref('Rudy Gobert', '2020-21'),
        ],
      },
      {
        id: 'wallace',
        label: '2003-04 Ben Wallace at C',
        slots: [
          ref('Mike Conley', '2020-21'),
          ref('Donovan Mitchell', '2020-21'),
          ref('Bojan Bogdanovic', '2020-21'),
          ref('Joe Ingles', '2020-21'),
          ref('Ben Wallace', '2003-04'),
        ],
      },
      {
        id: 'mirror-c',
        label: 'Mirror ~75-OVR low-anchor C (baseline)',
        slots: [
          ref('Mike Conley', '2020-21'),
          ref('Donovan Mitchell', '2020-21'),
          ref('Bojan Bogdanovic', '2020-21'),
          ref('Joe Ingles', '2020-21'),
          mirror('C'),
        ],
      },
    ],
  },
  {
    id: 'E2',
    title: 'Perimeter Stopper: point-of-attack defense (2020-21 Jazz shell)',
    eraId: '2020s',
    mirrorSeason: '2020-21',
    baselineId: 'mirror-sg',
    benchmark:
      'Kawhi/Allen should spike opponent TOV% and drop lead-guard efficiency with a smaller DRtg swing (~1.5-4) than a generational rim protector (~4-8). Red flag: wing stopper moves DRtg more than Wallace/Gobert.',
    variants: [
      {
        id: 'kawhi',
        label: '2015-16 Kawhi Leonard at SG',
        slots: [
          ref('Mike Conley', '2020-21'),
          ref('Kawhi Leonard', '2015-16'),
          ref('Bojan Bogdanovic', '2020-21'),
          ref('Joe Ingles', '2020-21'),
          mirror('C'),
        ],
      },
      {
        id: 'tony-allen',
        label: '2015-16 Tony Allen at SG',
        slots: [
          ref('Mike Conley', '2020-21'),
          ref('Tony Allen', '2015-16'),
          ref('Bojan Bogdanovic', '2020-21'),
          ref('Joe Ingles', '2020-21'),
          mirror('C'),
        ],
      },
      {
        id: 'mirror-sg',
        label: 'Mirror ~75-OVR SG (baseline)',
        slots: [ref('Mike Conley', '2020-21'), mirror('SG'), ref('Bojan Bogdanovic', '2020-21'), ref('Joe Ingles', '2020-21'), mirror('C')],
      },
    ],
  },
  {
    id: 'F',
    title: 'Solitary Ultra-Usage Carry (2000-01 Sixers profile, nearest catalog seasons)',
    eraId: '2000s',
    mirrorSeason: '2002-03',
    baselineId: 'sixers',
    benchmark:
      'Real 2000-01 Sixers: 56-26, ORtg 103.6 / DRtg 98.9 (+4.7); Iverson 31.1 PPG on 25.5 FGA + 10.1 FTA, 35.9% USG. Red flag: usage flattening (Iverson <20 FGA, Snow/Lynch 12+ FGA) or TS% ballooning past 60% at that volume.',
    variants: [
      {
        id: 'sixers',
        label: 'Sixers core (Snow/Iverson/Lynch/Hill/Mutombo)',
        slots: [
          ref('Eric Snow', '2002-03'),
          ref('Allen Iverson', '2002-03'),
          ref('George Lynch', '2002-03'),
          ref('Tyrone Hill', '2002-03'),
          ref('Dikembe Mutombo', '2002-03'),
        ],
      },
    ],
  },
  {
    id: 'S',
    title: 'Slot-Swap / Out-of-Position (2022-23 Nuggets PG<->C)',
    eraId: '2020s',
    mirrorSeason: '2022-23',
    baselineId: 'normal',
    benchmark:
      'Swapping Jokic to the PG slot and Murray to C should break initiation (TOV% up, AST% down) for a traditional big; Jokic at his normal C slot should still lead the team in assists via ratings, not be throttled by the slot tag.',
    variants: [
      {
        id: 'swapped',
        label: 'Jokic at PG slot, Murray at C slot',
        slots: [
          ref('Nikola Jokić', '2022-23'),
          ref('Kentavious Caldwell-Pope', '2022-23'),
          ref('Michael Porter Jr.', '2022-23'),
          ref('Aaron Gordon', '2022-23'),
          ref('Jamal Murray', '2022-23'),
        ],
      },
      {
        id: 'normal',
        label: 'Normal Nuggets five (baseline)',
        slots: [
          ref('Jamal Murray', '2022-23'),
          ref('Kentavious Caldwell-Pope', '2022-23'),
          ref('Michael Porter Jr.', '2022-23'),
          ref('Aaron Gordon', '2022-23'),
          ref('Nikola Jokić', '2022-23'),
        ],
      },
    ],
  },
  {
    id: 'L2',
    title: 'Playstyle Ecosystem: five archetype fives vs mirror (fingerprint check)',
    eraId: '2020s',
    mirrorSeason: '2023-24',
    baselineId: 'bos24',
    benchmark:
      'Each archetype should keep its fingerprint vs the same mirror field: BOS24 high 3PAr+AST, DET04 low pace/low DRtg, PHI heliocentric extreme Iverson USG, DEN23 high AST%/rim efficiency, LAL00 inside-out rim/FT heavy. Red flag: fingerprints converge (same pace/3PAr/AST% for every style) or one style breaks the meta purely on mean OVR. Catalog coverage is sparse (no Porzingis/Rip Hamilton rows), so nearest-season substitutes are reported per player.',
    variants: [
      {
        id: 'bos24',
        label: 'Pace-and-Space 2023-24 Celtics (Horford at C; Porzingis not in catalog)',
        slots: [
          ref('Jrue Holiday', '2023-24'),
          ref('Derrick White', '2023-24'),
          ref('Jaylen Brown', '2023-24'),
          ref('Jayson Tatum', '2023-24'),
          ref('Al Horford', '2022-23'),
        ],
      },
      {
        id: 'det04',
        label: 'Grit-and-Grind 2003-04 Pistons (Hunter at SG; Rip Hamilton not in catalog)',
        slots: [
          ref('Chauncey Billups', '2003-04'),
          ref('Lindsey Hunter', '2001-02'),
          ref('Tayshaun Prince', '2003-04'),
          ref('Rasheed Wallace', '2003-04'),
          ref('Ben Wallace', '2003-04'),
        ],
      },
      {
        id: 'phi00',
        label: 'Heliocentric 2000-01 Sixers (nearest catalog seasons)',
        slots: [
          ref('Eric Snow', '2002-03'),
          ref('Allen Iverson', '2002-03'),
          ref('George Lynch', '2002-03'),
          ref('Tyrone Hill', '2003-04'),
          ref('Dikembe Mutombo', '2001-02'),
        ],
      },
      {
        id: 'den23',
        label: 'Motion/Big-Hub 2022-23 Nuggets',
        slots: [
          ref('Jamal Murray', '2022-23'),
          ref('Kentavious Caldwell-Pope', '2022-23'),
          ref('Michael Porter Jr.', '2022-23'),
          ref('Aaron Gordon', '2022-23'),
          ref('Nikola Jokić', '2022-23'),
        ],
      },
      {
        id: 'lal00',
        label: 'Inside-Out 2001-02 Lakers (nearest catalog seasons)',
        slots: [
          ref('Derek Fisher', '2001-02'),
          ref('Kobe Bryant', '2001-02'),
          ref('Rick Fox', '2001-02'),
          ref('Robert Horry', '2002-03'),
          ref("Shaquille O'Neal", '2001-02'),
        ],
      },
    ],
  },
  {
    id: 'H96',
    title: 'Historical Anchor: 1995-96 Bulls vs era mirror',
    eraId: '1990s',
    mirrorSeason: '1995-96',
    baselineId: 'bulls96',
    benchmark:
      'Real 1995-96 Bulls: 72-10, Pace 91.1, ORtg 115.2, DRtg 101.8, Net +13.4. Mirror-opponent Net/ORtg/DRtg/Pace are the comparable anchors here (W-L vs a mirror five is not an NBA schedule). Nearest-season substitutes are reported (catalog has no 1995-96 Jordan/Pippen rows).',
    variants: [
      {
        id: 'bulls96',
        label: '1995-96 Bulls five (nearest catalog seasons)',
        slots: [
          ref('Ron Harper', '1995-96'),
          ref('Michael Jordan', '1995-96'),
          ref('Scottie Pippen', '1995-96'),
          ref('Dennis Rodman', '1995-96'),
          ref('Luc Longley', '1995-96'),
        ],
      },
    ],
  },
  {
    id: 'H04',
    title: 'Historical Anchor: 2003-04 Pistons vs era mirror',
    eraId: '2000s',
    mirrorSeason: '2003-04',
    baselineId: 'pistons04',
    benchmark:
      'Real 2003-04 Pistons: 54-28, Pace 87.9, ORtg 102.0, DRtg 95.4, Net +6.6. Hunter stands in at SG (Rip Hamilton not in catalog); nearest-season substitutes reported.',
    variants: [
      {
        id: 'pistons04',
        label: '2003-04 Pistons five (Hunter at SG)',
        slots: [
          ref('Chauncey Billups', '2003-04'),
          ref('Lindsey Hunter', '2001-02'),
          ref('Tayshaun Prince', '2003-04'),
          ref('Rasheed Wallace', '2003-04'),
          ref('Ben Wallace', '2003-04'),
        ],
      },
    ],
  },
  {
    id: 'H18',
    title: 'Historical Anchor: 2017-18 Cavaliers vs era mirror',
    eraId: '2010s',
    mirrorSeason: '2017-18',
    baselineId: 'cavs18',
    benchmark: 'Real 2017-18 Cavaliers: 50-32, Pace 98.0, ORtg 112.9, DRtg 111.9, Net +1.0. Nearest-season substitutes reported.',
    variants: [
      {
        id: 'cavs18',
        label: '2017-18 Cavaliers five (nearest catalog seasons)',
        slots: [
          ref('George Hill', '2017-18'),
          ref('JR Smith', '2017-18'),
          ref('LeBron James', '2017-18'),
          ref('Kevin Love', '2017-18'),
          ref('Tristan Thompson', '2017-18'),
        ],
      },
    ],
  },
  {
    id: 'T1',
    title: 'Torture: Zero-Creator Paint Clog (5 non-shooters / bad passers)',
    eraId: '2010s',
    mirrorSeason: '2016-17',
    baselineId: 'paint-clog',
    benchmark:
      'Expected ugly: ORtg <100, TOV% >17-20%, 3PAr <15-20%, while ORB% stays >30% and opponent paint FG% suffers. Red flag: respectable 105+ ORtg or 30%+ 3PAr means anchors/clamps override zero-skill rosters.',
    variants: [
      {
        id: 'paint-clog',
        label: 'Roberson/Allen/Wallace/Jordan/Mutombo',
        slots: [
          ref('Andre Roberson', '2016-17'),
          ref('Tony Allen', '2015-16'),
          ref('Ben Wallace', '2003-04'),
          ref('DeAndre Jordan', '2016-17'),
          ref('Dikembe Mutombo', '2002-03'),
        ],
      },
    ],
  },
  {
    id: 'T2',
    title: 'Torture: 5-Shooter Glass Cannon (zero rim protection)',
    eraId: '2010s',
    mirrorSeason: '2015-16',
    baselineId: 'glass-cannon',
    benchmark:
      'Expected extreme: 3PAr >50%, top-tier eFG%/TS%, poor DRtg, opponent rim FG% ~68-75%, opponent ORB% >30-35%, elevated opponent FTr. Red flag: opponent rim FG% near 60% or ORB% near 24% means rim-protection dispersion is compressed.',
    variants: [
      {
        id: 'glass-cannon',
        label: 'Curry/Redick/Korver/Anderson/Frye',
        slots: [
          ref('Stephen Curry', '2015-16'),
          ref('JJ Redick', '2015-16'),
          ref('Kyle Korver', '2014-15'),
          ref('Ryan Anderson', '2015-16'),
          ref('Channing Frye', '2015-16'),
        ],
      },
    ],
  },
  {
    id: 'G1',
    title: 'Defensive Stacking: paint-clog defense vs elite spacing offense',
    eraId: '2010s',
    mirrorSeason: '2016-17',
    baselineId: 'average-offense',
    benchmark:
      'Opponent is the T1 paint-clog five (Roberson/Allen/Wallace/Jordan/Mutombo). Question: can elite spacing/creation punish defensive stacking the way it should? Compare elite-spacing ORtg/rim% vs average-offense against the same stacked defense; paint-clog DRtg here should be far worse than its 73.3 vs the mirror five if spacing/creation exploitation works.',
    opponentSlots: [
      ref('Andre Roberson', '2016-17'),
      ref('Tony Allen', '2015-16'),
      ref('Ben Wallace', '2003-04'),
      ref('DeAndre Jordan', '2016-17'),
      ref('Dikembe Mutombo', '2002-03'),
    ],
    variants: [
      {
        id: 'elite-spacing',
        label: '2016-17 Warriors (elite spacing + creation)',
        slots: [
          ref('Stephen Curry', '2016-17'),
          ref('Klay Thompson', '2016-17'),
          ref('Kevin Durant', '2016-17'),
          ref('Draymond Green', '2016-17'),
          ref('Zaza Pachulia', '2016-17'),
        ],
      },
      {
        id: 'average-offense',
        label: '2004-05 Suns with average PG (baseline)',
        slots: [
          ref('Juan Dixon', '2004-05'),
          ref('Joe Johnson', '2004-05'),
          ref('Quentin Richardson', '2004-05'),
          ref('Shawn Marion', '2004-05'),
          ref("Amar'e Stoudemire", '2004-05'),
        ],
      },
    ],
  },
  {
    id: 'G2',
    title: 'Defensive Stacking: Gobert shell vs stretch five / post-heavy',
    eraId: '2020s',
    mirrorSeason: '2020-21',
    baselineId: 'post-heavy',
    benchmark:
      'Opponent is the 2020-21 Jazz with Gobert. Question: can a stretch five pull Gobert away from the rim and score more efficiently than a post/iso-heavy offense feeding into him? Compare stretch-five vs post-heavy ORtg/rim% against the same Gobert defense.',
    opponentSlots: [
      ref('Mike Conley', '2020-21'),
      ref('Donovan Mitchell', '2020-21'),
      ref('Bojan Bogdanovic', '2020-21'),
      ref('Joe Ingles', '2020-21'),
      ref('Rudy Gobert', '2020-21'),
    ],
    variants: [
      {
        id: 'stretch-five',
        label: 'Curry/Klay/Korver/Draymond/Horford (pull the center out)',
        slots: [
          ref('Stephen Curry', '2015-16'),
          ref('Klay Thompson', '2015-16'),
          ref('Kyle Korver', '2014-15'),
          ref('Draymond Green', '2015-16'),
          ref('Al Horford', '2015-16'),
        ],
      },
      {
        id: 'post-heavy',
        label: '2022-23 Nuggets shell with Embiid (feed the post, baseline)',
        slots: [
          ref('Jamal Murray', '2022-23'),
          ref('Kentavious Caldwell-Pope', '2022-23'),
          ref('Michael Porter Jr.', '2022-23'),
          ref('Aaron Gordon', '2022-23'),
          ref('Joel Embiid', '2022-23'),
        ],
      },
    ],
  },
];

export const DYNAMICS_TEST_IDS = TESTS.map((test) => test.id);

interface ResolvedInfo {
  readonly displayName: string;
  readonly playerId: string;
  readonly requestedSeason: string;
  readonly seasonKey: string;
  readonly overall: number;
  readonly substituted: boolean;
}

function seasonYearOf(seasonKey: string): number {
  return Number(seasonKey.slice(0, 4));
}

function toSimPlayer(candidate: SeasonDraftCandidate): SimulationPlayer {
  return simulationPlayerSchema.parse({
    playerId: candidate.playerId,
    playerVersionId: candidate.playerVersionId,
    displayName: candidate.displayName,
    positions: [...candidate.positions.playable],
    heightInches: candidate.heightInches,
    weightLbs: candidate.weightLbs,
    ratings: candidate.detailedRatings,
    tendencies: candidate.tendencies,
    ...(candidate.anchors === undefined ? {} : { anchors: candidate.anchors }),
    ...(candidate.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: candidate.reconstructedThreePoint }),
    overall: candidate.summaryRatings.overallRating,
  });
}

export interface ResolvedDynamicsPlayer {
  readonly player: SimulationPlayer;
  readonly info: ResolvedInfo;
}

export function resolveCatalogPlayer(
  data: PackagedData,
  specRef: PlayerRef,
  cache: Map<string, SeasonDraftCandidate>,
): { candidate: SeasonDraftCandidate; substituted: boolean } {
  const key = `${specRef.name}|${specRef.season}`;
  const cached = cache.get(key);
  if (cached !== undefined) return { candidate: cached, substituted: cached.seasonKey !== specRef.season };
  const catalog = data.draftCatalog();
  const byName = catalog.candidates.filter((candidate) => candidate.displayName === specRef.name);
  if (byName.length === 0) {
    throw new UsageError(`lab dynamics: no catalog player named "${specRef.name}" (requested ${specRef.season})`);
  }
  const exact = byName.filter((candidate) => candidate.seasonKey === specRef.season);
  const pool = exact.length > 0 ? exact : byName;
  const targetYear = seasonYearOf(specRef.season);
  const sorted = [...pool].sort((a, b) => {
    const distA = Math.abs(seasonYearOf(a.seasonKey) - targetYear);
    const distB = Math.abs(seasonYearOf(b.seasonKey) - targetYear);
    if (distA !== distB) return distA - distB;
    const gamesA = a.anchors?.gamesPlayed ?? 0;
    const gamesB = b.anchors?.gamesPlayed ?? 0;
    if (gamesB !== gamesA) return gamesB - gamesA;
    return a.seasonKey < b.seasonKey ? -1 : 1;
  });
  const candidate = sorted[0]!;
  cache.set(key, candidate);
  return { candidate, substituted: candidate.seasonKey !== specRef.season };
}

export function pickMirrorPlayer(
  data: PackagedData,
  seasonKey: string,
  position: Position,
  excludePlayerIds: ReadonlySet<string>,
): SeasonDraftCandidate {
  const catalog = data.draftCatalog();
  const candidates = catalog.candidates.filter(
    (candidate) =>
      candidate.seasonKey === seasonKey && candidate.positions.playable.includes(position) && !excludePlayerIds.has(candidate.playerId),
  );
  if (candidates.length === 0) {
    throw new UsageError(`lab dynamics: no mirror ${position} candidates in ${seasonKey}`);
  }
  const sorted = [...candidates].sort((a, b) => {
    const distA = Math.abs(a.summaryRatings.overallRating - 75.5);
    const distB = Math.abs(b.summaryRatings.overallRating - 75.5);
    if (distA !== distB) return distA - distB;
    return a.playerId < b.playerId ? -1 : 1;
  });
  return sorted[0]!;
}

interface BuiltLineup {
  readonly team: SimulationTeam;
  readonly resolved: readonly ResolvedInfo[];
}

function buildLineup(
  data: PackagedData,
  testId: string,
  variant: DynamicsVariantDef,
  mirrorSeason: string,
  cache: Map<string, SeasonDraftCandidate>,
  usedMirrorIds: Set<string>,
): BuiltLineup {
  const players: SimulationPlayer[] = [];
  const resolved: ResolvedInfo[] = [];
  const localIds = new Set<string>();
  for (const slot of variant.slots) {
    let candidate: SeasonDraftCandidate;
    let substituted = false;
    let requestedSeason: string;
    if (isMirrorSlot(slot)) {
      candidate = pickMirrorPlayer(data, mirrorSeason, slot.mirror, new Set([...usedMirrorIds, ...localIds]));
      usedMirrorIds.add(candidate.playerId);
      requestedSeason = mirrorSeason;
    } else {
      const hit = resolveCatalogPlayer(data, slot, cache);
      candidate = hit.candidate;
      substituted = hit.substituted;
      requestedSeason = slot.season;
    }
    localIds.add(candidate.playerId);
    players.push(toSimPlayer(candidate));
    resolved.push({
      displayName: candidate.displayName,
      playerId: candidate.playerId,
      requestedSeason,
      seasonKey: candidate.seasonKey,
      overall: candidate.summaryRatings.overallRating,
      substituted,
    });
  }
  return { team: { teamId: `dyn-${testId}-${variant.id}`, displayName: `${testId} ${variant.id}`, players }, resolved };
}

function buildMirrorTeam(data: PackagedData, testId: string, seasonKey: string): BuiltLineup {
  void testId;
  const used = new Set<string>();
  const players: SimulationPlayer[] = [];
  const resolved: ResolvedInfo[] = [];
  for (const position of SLOT_POSITIONS) {
    const candidate = pickMirrorPlayer(data, seasonKey, position, used);
    used.add(candidate.playerId);
    players.push(toSimPlayer(candidate));
    resolved.push({
      displayName: candidate.displayName,
      playerId: candidate.playerId,
      requestedSeason: seasonKey,
      seasonKey: candidate.seasonKey,
      overall: candidate.summaryRatings.overallRating,
      substituted: false,
    });
  }
  return { team: { teamId: 'dyn-mirror', displayName: 'Mirror (league-average)', players }, resolved };
}

// ---- per-game extraction and aggregation ----

interface PlayerGameLine {
  readonly playerId: string;
  readonly pts: number;
  readonly fgm: number;
  readonly fga: number;
  readonly tpm: number;
  readonly tpa: number;
  readonly ftm: number;
  readonly fta: number;
  readonly ast: number;
  readonly tov: number;
  readonly min: number;
  readonly rimMade: number;
  readonly rimAtt: number;
  readonly orb: number;
  readonly drb: number;
}

interface GameRecord {
  readonly index: number;
  readonly venue: 'home' | 'away';
  readonly margin: number;
  readonly won: boolean;
  readonly ortg: number;
  readonly drtg: number;
  readonly poss: number;
  readonly bbrefPoss: number;
  readonly pace48: number;
  readonly teamEfg: number;
  readonly oppEfg: number;
  readonly players: readonly PlayerGameLine[];
}

function extractSide(result: GameResult, venue: 'home' | 'away') {
  const side = venue === 'home' ? result.home : result.away;
  const opp = venue === 'home' ? result.away : result.home;
  return { side, opp };
}

function toPlayerLine(result: GameResult, venue: 'home' | 'away', slot: number, playerId: string): PlayerGameLine {
  const { side } = extractSide(result, venue);
  const box = side.players[slot];
  if (box === undefined) throw new Error(`lab dynamics: missing player slot ${String(slot)}`);
  const rim = box.diagnostics?.shotZones.find((zone) => zone.zone === 'rim');
  return {
    playerId,
    pts: box.points,
    fgm: box.fieldGoals.made,
    fga: box.fieldGoals.attempted,
    tpm: box.threes.made,
    tpa: box.threes.attempted,
    ftm: box.freeThrows.made,
    fta: box.freeThrows.attempted,
    ast: box.assists,
    tov: box.turnovers,
    min: box.minutes,
    rimMade: rim?.makes ?? 0,
    rimAtt: rim?.attempts ?? 0,
    orb: box.rebounds.offensive,
    drb: box.rebounds.defensive,
  };
}

interface TeamTotals {
  games: number;
  wins: number;
  pts: number;
  oppPts: number;
  poss: number;
  oppPoss: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  ast: number;
  tov: number;
  orb: number;
  drb: number;
  oppOrb: number;
  oppDrb: number;
  oppTov: number;
  oppFgm: number;
  oppFga: number;
  oppFta: number;
  oppTpm: number;
  rimMade: number;
  rimAtt: number;
  oppRimMade: number;
  oppRimAtt: number;
  assistedFg: number;
  otPeriods: number;
  margins: number[];
}

function emptyTotals(): TeamTotals {
  return {
    games: 0,
    wins: 0,
    pts: 0,
    oppPts: 0,
    poss: 0,
    oppPoss: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    ast: 0,
    tov: 0,
    orb: 0,
    drb: 0,
    oppOrb: 0,
    oppDrb: 0,
    oppTov: 0,
    oppFgm: 0,
    oppFga: 0,
    oppFta: 0,
    oppTpm: 0,
    rimMade: 0,
    rimAtt: 0,
    oppRimMade: 0,
    oppRimAtt: 0,
    assistedFg: 0,
    otPeriods: 0,
    margins: [],
  };
}

function addGame(totals: TeamTotals, result: GameResult, venue: 'home' | 'away'): void {
  const { side, opp } = extractSide(result, venue);
  const box = side.box;
  const obox = opp.box;
  const margin = box.points - obox.points;
  totals.games += 1;
  totals.otPeriods += result.overtimePeriods;
  totals.wins += margin > 0 ? 1 : 0;
  totals.pts += box.points;
  totals.oppPts += obox.points;
  totals.poss += box.possessions;
  totals.oppPoss += obox.possessions;
  totals.fgm += box.fieldGoals.made;
  totals.fga += box.fieldGoals.attempted;
  totals.tpm += box.threes.made;
  totals.tpa += box.threes.attempted;
  totals.ftm += box.freeThrows.made;
  totals.fta += box.freeThrows.attempted;
  totals.ast += box.assists;
  totals.tov += box.turnovers;
  totals.orb += box.rebounds.offensive;
  totals.drb += box.rebounds.defensive;
  totals.oppOrb += obox.rebounds.offensive;
  totals.oppDrb += obox.rebounds.defensive;
  totals.oppTov += obox.turnovers;
  totals.oppFgm += obox.fieldGoals.made;
  totals.oppFga += obox.fieldGoals.attempted;
  totals.oppFta += obox.freeThrows.attempted;
  totals.oppTpm += obox.threes.made;
  const rim = side.shotZones.find((zone) => zone.zone === 'rim');
  const oppRim = opp.shotZones.find((zone) => zone.zone === 'rim');
  totals.rimMade += rim?.makes ?? 0;
  totals.rimAtt += rim?.attempts ?? 0;
  totals.oppRimMade += oppRim?.makes ?? 0;
  totals.oppRimAtt += oppRim?.attempts ?? 0;
  totals.assistedFg += box.diagnostics?.assistedFieldGoals ?? 0;
  totals.margins.push(margin);
}

const pct = (made: number, att: number): number => (att === 0 ? 0 : made / att);

/**
 * Possession definitions used across this harness (single source):
 * - trips: kernel-simulated possessions (box.possessions).
 * - BBRef possessions: trips / 0.93, mirroring the engine's
 *   estimateToTripsFactor that converts era-profile pace into trip clocks.
 *   Pace and per-100-possession ratings use this definition so they are
 *   comparable to real league benchmarks.
 * - estimated possessions: box-score FGA + 0.44·FTA + TOV − ORB (the
 *   standard BBRef estimator; reported for cross-checking, not used as a
 *   rating denominator).
 * - pace48: BBRef pace normalized to a 48-minute game.
 */
const TRIPS_PER_BBREF_POSSESSION = 0.93;
function bbrefPossessions(trips: number): number {
  return trips / TRIPS_PER_BBREF_POSSESSION;
}
function pace48(bbrefPossPerGame: number, overtimePeriodsPerGame: number): number {
  return (bbrefPossPerGame * 48) / (48 + 5 * overtimePeriodsPerGame);
}
const round4 = (value: number): number => Math.round(value * 10000) / 10000;
const round2 = (value: number): number => Math.round(value * 100) / 100;

function teamRates(totals: TeamTotals) {
  const poss = Math.max(1, totals.poss);
  const oppPoss = Math.max(1, totals.oppPoss);
  const g = Math.max(1, totals.games);
  const marginMean = totals.margins.reduce((sum, value) => sum + value, 0) / g;
  const marginSd = Math.sqrt(totals.margins.reduce((sum, value) => sum + (value - marginMean) ** 2, 0) / Math.max(1, totals.games - 1));
  const bbrefPoss = bbrefPossessions(poss);
  const oppBbrefPoss = bbrefPossessions(oppPoss);
  const ortg = (totals.pts / bbrefPoss) * 100;
  const drtg = (totals.oppPts / oppBbrefPoss) * 100;
  const pace = bbrefPoss / g;
  const estPossPerGame = (totals.fga + 0.44 * totals.fta + totals.tov - totals.orb) / g;
  return {
    games: totals.games,
    wins: totals.wins,
    winPct: round4(totals.wins / g),
    ptsPerGame: round2(totals.pts / g),
    oppPtsPerGame: round2(totals.oppPts / g),
    marginMean: round2(marginMean),
    marginSd: round2(marginSd),
    marginSe: round2(marginSd / Math.sqrt(g)),
    possPerGame: round2(totals.poss / g),
    ortg: round2(ortg),
    drtg: round2(drtg),
    netRtg: round2(ortg - drtg),
    pace: round2(pace),
    pace48: round2(pace48(pace, totals.otPeriods / g)),
    estPossPerGame: round2(estPossPerGame),
    fgPct: round4(pct(totals.fgm, totals.fga)),
    efgPct: round4(pct(totals.fgm + 0.5 * totals.tpm, totals.fga)),
    tsPct: round4(totals.pts / Math.max(1, 2 * (totals.fga + 0.44 * totals.fta))),
    threePointPct: round4(pct(totals.tpm, totals.tpa)),
    threePointRate: round4(pct(totals.tpa, totals.fga)),
    freeThrowRate: round4(pct(totals.fta, totals.fga)),
    astPct: round4(pct(totals.ast, totals.fgm)),
    assistedFgPct: round4(pct(totals.assistedFg, totals.fgm)),
    tovPct: round4(pct(totals.tov, totals.fga + 0.44 * totals.fta + totals.tov)),
    orbPct: round4(pct(totals.orb, totals.orb + totals.oppDrb)),
    drbPct: round4(pct(totals.drb, totals.drb + totals.oppOrb)),
    rimPct: round4(pct(totals.rimMade, totals.rimAtt)),
    rimRate: round4(pct(totals.rimAtt, totals.fga)),
    oppRimPct: round4(pct(totals.oppRimMade, totals.oppRimAtt)),
    oppOrbPct: round4(pct(totals.oppOrb, totals.oppOrb + totals.drb)),
    oppTovPct: round4(pct(totals.oppTov, totals.oppFga + 0.44 * totals.oppFta + totals.oppTov)),
    oppEfgPct: round4(pct(totals.oppFgm + 0.5 * totals.oppTpm, totals.oppFga)),
  };
}

interface PlayerAgg {
  slot: number;
  playerId: string;
  displayName: string;
  seasonKey: string;
  overall: number;
  games: number;
  pts: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  ast: number;
  tov: number;
  min: number;
  rimMade: number;
  rimAtt: number;
  orb: number;
  drb: number;
  involvements: number;
}

function playerRates(agg: PlayerAgg, teamInvolvements: number) {
  const g = Math.max(1, agg.games);
  return {
    slot: agg.slot,
    playerId: agg.playerId,
    displayName: agg.displayName,
    seasonKey: agg.seasonKey,
    overall: agg.overall,
    games: agg.games,
    ptsPerGame: round2(agg.pts / g),
    astPerGame: round2(agg.ast / g),
    tovPerGame: round2(agg.tov / g),
    fgaPerGame: round2(agg.fga / g),
    fgPct: round4(pct(agg.fgm, agg.fga)),
    efgPct: round4(pct(agg.fgm + 0.5 * agg.tpm, agg.fga)),
    tsPct: round4(agg.pts / Math.max(1, 2 * (agg.fga + 0.44 * agg.fta))),
    threePaPerGame: round2(agg.tpa / g),
    threePointPct: round4(pct(agg.tpm, agg.tpa)),
    rimAttPerGame: round2(agg.rimAtt / g),
    rimPct: round4(pct(agg.rimMade, agg.rimAtt)),
    usgPct: round4(pct(agg.involvements, teamInvolvements)),
    minutesPerGame: round2(agg.min / g),
    orbPerGame: round2(agg.orb / g),
    drbPerGame: round2(agg.drb / g),
  };
}

function meanSdSe(values: readonly number[]): { mean: number; sd: number; se: number; n: number } {
  const n = values.length;
  if (n === 0) return { mean: 0, sd: 0, se: 0, n: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const sd = n < 2 ? 0 : Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1));
  return { mean: round4(mean), sd: round4(sd), se: round4(sd / Math.sqrt(n)), n };
}

interface VariantRun {
  readonly def: DynamicsVariantDef;
  readonly resolved: readonly ResolvedInfo[];
  readonly totals: TeamTotals;
  readonly playerAggs: PlayerAgg[];
  readonly games: readonly GameRecord[];
  readonly invariantFailures: number;
}

function runVariantGames(args: {
  def: DynamicsVariantDef;
  simulate: ReturnType<typeof createGameBatchSimulator>;
  profile: ReturnType<typeof resolveEraProfile>;
  dataVersion: string;
  test: BuiltLineup;
  opponent: BuiltLineup;
  games: number;
  seedBase: string;
}): VariantRun {
  const totals = emptyTotals();
  const playerAggs: PlayerAgg[] = args.test.resolved.map((info, slot) => ({
    slot,
    playerId: info.playerId,
    displayName: info.displayName,
    seasonKey: info.seasonKey,
    overall: info.overall,
    games: 0,
    pts: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    ast: 0,
    tov: 0,
    min: 0,
    rimMade: 0,
    rimAtt: 0,
    orb: 0,
    drb: 0,
    involvements: 0,
  }));
  const records: GameRecord[] = [];
  let invariantFailures = 0;
  for (let i = 0; i < args.games; i += 1) {
    const venue: 'home' | 'away' = i % 2 === 0 ? 'home' : 'away';
    const seed = seedSchema.parse(seedFromString(`lab-dynamics:${args.seedBase}:${String(i)}`));
    const input = {
      schemaVersion: 2 as const,
      seed,
      gameNumber: (i % 82) + 1,
      dataVersion: args.dataVersion,
      profile: args.profile,
      home: venue === 'home' ? args.test.team : args.opponent.team,
      away: venue === 'home' ? args.opponent.team : args.test.team,
    };
    const result = args.simulate(input);
    if (i === 0) invariantFailures += checkGameResult(result).length;
    addGame(totals, result, venue);
    const { side, opp } = extractSide(result, venue);
    const lines: PlayerGameLine[] = [];
    let teamInvolvements = 0;
    for (let slot = 0; slot < 5; slot += 1) {
      const info = args.test.resolved[slot]!;
      const line = toPlayerLine(result, venue, slot, info.playerId);
      lines.push(line);
      const agg = playerAggs[slot]!;
      agg.games += 1;
      agg.pts += line.pts;
      agg.fgm += line.fgm;
      agg.fga += line.fga;
      agg.tpm += line.tpm;
      agg.tpa += line.tpa;
      agg.ftm += line.ftm;
      agg.fta += line.fta;
      agg.ast += line.ast;
      agg.tov += line.tov;
      agg.min += line.min;
      agg.rimMade += line.rimMade;
      agg.rimAtt += line.rimAtt;
      agg.orb += line.orb;
      agg.drb += line.drb;
      const involvement = line.fga + 0.44 * line.fta + line.tov;
      agg.involvements += involvement;
      teamInvolvements += involvement;
    }
    void teamInvolvements;
    const poss = Math.max(1, side.box.possessions);
    const bbrefPoss = bbrefPossessions(poss);
    const efg = pct(side.box.fieldGoals.made + 0.5 * side.box.threes.made, side.box.fieldGoals.attempted);
    records.push({
      index: i,
      venue,
      margin: side.box.points - opp.box.points,
      won: side.box.points > opp.box.points,
      ortg: (side.box.points / bbrefPoss) * 100,
      drtg: (opp.box.points / bbrefPossessions(Math.max(1, opp.box.possessions))) * 100,
      poss: side.box.possessions,
      bbrefPoss,
      pace48: pace48(bbrefPoss, result.overtimePeriods),
      teamEfg: efg,
      oppEfg: pct(opp.box.fieldGoals.made + 0.5 * opp.box.threes.made, opp.box.fieldGoals.attempted),
      players: lines,
    });
  }
  return { def: args.def, resolved: args.test.resolved, totals, playerAggs, games: records, invariantFailures };
}

// ---- payload ----

const pairedStatSchema = z.object({ mean: z.number(), sd: z.number(), se: z.number(), n: z.number().int().nonnegative() });
const teamRatesSchema = z.object({
  games: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  winPct: z.number(),
  ptsPerGame: z.number(),
  oppPtsPerGame: z.number(),
  marginMean: z.number(),
  marginSd: z.number(),
  marginSe: z.number(),
  possPerGame: z.number(),
  ortg: z.number(),
  drtg: z.number(),
  netRtg: z.number(),
  pace: z.number(),
  pace48: z.number(),
  estPossPerGame: z.number(),
  fgPct: z.number(),
  efgPct: z.number(),
  tsPct: z.number(),
  threePointPct: z.number(),
  threePointRate: z.number(),
  freeThrowRate: z.number(),
  astPct: z.number(),
  assistedFgPct: z.number(),
  tovPct: z.number(),
  orbPct: z.number(),
  drbPct: z.number(),
  rimPct: z.number(),
  rimRate: z.number(),
  oppRimPct: z.number(),
  oppOrbPct: z.number(),
  oppTovPct: z.number(),
  oppEfgPct: z.number(),
});
const playerRatesSchema = z.object({
  slot: z.number().int().min(0).max(4),
  playerId: z.string().min(1).max(80),
  displayName: z.string().min(1).max(96),
  seasonKey: z.string().min(1).max(16),
  overall: z.number(),
  games: z.number().int().nonnegative(),
  ptsPerGame: z.number(),
  astPerGame: z.number(),
  tovPerGame: z.number(),
  fgaPerGame: z.number(),
  fgPct: z.number(),
  efgPct: z.number(),
  tsPct: z.number(),
  threePaPerGame: z.number(),
  threePointPct: z.number(),
  rimAttPerGame: z.number(),
  rimPct: z.number(),
  usgPct: z.number(),
  minutesPerGame: z.number(),
  orbPerGame: z.number(),
  drbPerGame: z.number(),
});

export const labDynamicsPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab dynamics'),
  gamesPerVariant: z.number().int().positive(),
  pairedSeeds: z.literal(true),
  seedBase: z.string().min(1).max(64),
  guardrail: z.object({ minimumRecommendedGames: z.literal(GUARDRAIL_GAMES), met: z.boolean(), marginSd: z.number() }),
  opponent: z.object({
    label: z.string().min(1).max(96),
    players: z.array(z.object({ displayName: z.string().min(1).max(96), seasonKey: z.string().min(1).max(16), overall: z.number() })),
  }),
  tests: z.array(
    z.object({
      id: z.string().min(1).max(8),
      title: z.string().min(1).max(160),
      eraId: z.string().min(1).max(32),
      profileVersion: z.string().min(1).max(64),
      baselineId: z.string().min(1).max(64),
      benchmark: z.string().min(1).max(480),
      variants: z.array(
        z.object({
          id: z.string().min(1).max(64),
          label: z.string().min(1).max(160),
          resolved: z.array(
            z.object({
              displayName: z.string().min(1).max(96),
              playerId: z.string().min(1).max(80),
              requestedSeason: z.string().min(1).max(16),
              seasonKey: z.string().min(1).max(16),
              overall: z.number(),
              substituted: z.boolean(),
            }),
          ),
          team: teamRatesSchema,
          players: z.array(playerRatesSchema),
        }),
      ),
      comparisons: z.array(
        z.object({
          variantId: z.string().min(1).max(64),
          vsBaselineId: z.string().min(1).max(64),
          teammateIds: z.array(z.string().min(1).max(80)),
          margin: pairedStatSchema,
          ortg: pairedStatSchema,
          netRtg: pairedStatSchema,
          teammateEfgPctPoints: pairedStatSchema,
          swappedSlotPts: pairedStatSchema.nullable(),
          commonPlayerPtsDiff: z.array(
            z.object({ playerId: z.string().min(1).max(80), displayName: z.string().min(1).max(96), ptsPerGame: pairedStatSchema }),
          ),
          flags: z.array(z.string().min(1).max(240)),
        }),
      ),
    }),
  ),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  durationMs: z.number().nonnegative(),
});
export type LabDynamicsPayload = z.infer<typeof labDynamicsPayloadSchema>;

function teammateEfgOf(record: GameRecord, teammateIds: ReadonlySet<string>): number {
  let fgm = 0;
  let fga = 0;
  let tpm = 0;
  for (const line of record.players) {
    if (!teammateIds.has(line.playerId)) continue;
    fgm += line.fgm;
    fga += line.fga;
    tpm += line.tpm;
  }
  return pct(fgm + 0.5 * tpm, fga) * 100;
}

function compareRuns(variant: VariantRun, baseline: VariantRun, baselineId: string) {
  const baselineIds = new Set(baseline.resolved.map((info) => info.playerId));
  const teammateIds = variant.resolved.map((info) => info.playerId).filter((id) => baselineIds.has(id));
  const teammateSet = new Set(teammateIds);
  const marginDiffs: number[] = [];
  const ortgDiffs: number[] = [];
  const netDiffs: number[] = [];
  const teammateDiffs: number[] = [];
  const swappedSlot = variant.resolved.findIndex((info, slot) => baseline.resolved[slot]?.playerId !== info.playerId);
  const swappedDiffs: number[] = [];
  const commonPts = new Map<string, number[]>();
  for (const id of teammateIds) commonPts.set(id, []);
  const byIndex = new Map(baseline.games.map((game) => [game.index, game]));
  for (const game of variant.games) {
    const base = byIndex.get(game.index);
    if (base === undefined) continue;
    marginDiffs.push(game.margin - base.margin);
    ortgDiffs.push(game.ortg - base.ortg);
    netDiffs.push(game.ortg - game.drtg - (base.ortg - base.drtg));
    teammateDiffs.push(teammateEfgOf(game, teammateSet) - teammateEfgOf(base, teammateSet));
    if (swappedSlot >= 0) {
      swappedDiffs.push((game.players[swappedSlot]?.pts ?? 0) - (base.players[swappedSlot]?.pts ?? 0));
    }
    for (const line of game.players) {
      const bucket = commonPts.get(line.playerId);
      if (bucket === undefined) continue;
      const baseLine = base.players.find((entry) => entry.playerId === line.playerId);
      if (baseLine !== undefined) bucket.push(line.pts - baseLine.pts);
    }
  }
  const teammateStat = meanSdSe(teammateDiffs);
  const ortgStat = meanSdSe(ortgDiffs);
  const flags: string[] = [];
  if (Math.abs(ortgStat.mean) >= 4 && Math.abs(teammateStat.mean) < 1) {
    flags.push(
      `possible static-card symptom: ORtg moved ${ortgStat.mean.toFixed(2)} but teammate eFG% moved only ${teammateStat.mean.toFixed(2)}pts (paired SE ${teammateStat.se.toFixed(2)})`,
    );
  }
  if (teammateIds.length === 0) {
    flags.push('no common teammates between variants; teammate paired delta not available');
  }
  return {
    variantId: variant.def.id,
    vsBaselineId: baselineId,
    teammateIds,
    margin: meanSdSe(marginDiffs),
    ortg: ortgStat,
    netRtg: meanSdSe(netDiffs),
    teammateEfgPctPoints: teammateStat,
    swappedSlotPts: swappedSlot < 0 ? null : meanSdSe(swappedDiffs),
    commonPlayerPtsDiff: teammateIds.map((id) => ({
      playerId: id,
      displayName: variant.resolved.find((info) => info.playerId === id)?.displayName ?? id,
      ptsPerGame: meanSdSe(commonPts.get(id) ?? []),
    })),
    flags,
  };
}

export interface LabDynamicsArgs {
  games?: string;
  only?: string;
  era?: string;
  seed?: string;
  manifest?: string;
}

export function runDynamicsLab(args: LabDynamicsArgs): { payload: LabDynamicsPayload; failures: string[] } {
  const started = performance.now();
  const games = parseCount(args.games, '--games', GUARDRAIL_GAMES);
  if (games < 2 || games % 2 !== 0) {
    throw new UsageError(`--games must be an even number >= 2 (half home, half away; got ${String(games)})`);
  }
  const wanted = args.only
    ?.split(',')
    .map((token) => token.trim().toUpperCase())
    .filter((token) => token !== '') ?? [...DYNAMICS_TEST_IDS];
  const unknown = wanted.filter((id) => !DYNAMICS_TEST_IDS.includes(id));
  if (unknown.length > 0) {
    throw new UsageError(`--only must be a subset of ${DYNAMICS_TEST_IDS.join(', ')} (got ${unknown.join(', ')})`);
  }
  const data = createPackagedData(args.manifest);
  const context = createEngineContext();
  const simulate = createGameBatchSimulator(context);
  const catalogCache = new Map<string, SeasonDraftCandidate>();
  const seedBase = args.seed ?? 'lab-dynamics-1';

  const testPayloads: LabDynamicsPayload['tests'] = [];
  let firstOpponent: BuiltLineup | null = null;
  const failures: string[] = [];
  let pooledMarginSd = 0;
  let pooledCount = 0;

  for (const testDef of TESTS.filter((test) => wanted.includes(test.id))) {
    const eraId = args.era ?? testDef.eraId;
    const profile = resolveEraProfile(data, undefined, eraId);
    const opponent =
      testDef.opponentSlots !== undefined
        ? buildLineup(
            data,
            testDef.id,
            { id: 'opponent', label: 'Custom opponent', slots: testDef.opponentSlots },
            testDef.mirrorSeason,
            catalogCache,
            new Set(),
          )
        : buildMirrorTeam(data, testDef.id, testDef.mirrorSeason);
    if (firstOpponent === null) firstOpponent = opponent;
    const usedMirrorIds = new Set(opponent.resolved.map((info) => info.playerId));
    const runs: VariantRun[] = [];
    for (const variantDef of testDef.variants) {
      const lineup = buildLineup(data, testDef.id, variantDef, testDef.mirrorSeason, catalogCache, new Set(usedMirrorIds));
      const run = runVariantGames({
        def: variantDef,
        simulate,
        profile,
        dataVersion: data.manifest.dataVersion,
        test: lineup,
        opponent,
        games,
        seedBase,
      });
      runs.push(run);
    }
    const baseline = runs.find((run) => run.def.id === testDef.baselineId);
    if (baseline === undefined && testDef.variants.length > 1) {
      throw new Error(`lab dynamics: test ${testDef.id} baseline ${testDef.baselineId} missing`);
    }
    for (const run of runs) {
      if (run.invariantFailures > 0) failures.push(`${testDef.id}/${run.def.id}: ${String(run.invariantFailures)} invariant failures`);
      const rates = teamRates(run.totals);
      pooledMarginSd += rates.marginSd * rates.marginSd * Math.max(0, rates.games - 1);
      pooledCount += rates.games;
    }
    const comparisons =
      baseline === undefined
        ? []
        : runs.filter((run) => run.def.id !== baseline.def.id).map((run) => compareRuns(run, baseline, baseline.def.id));
    testPayloads.push({
      id: testDef.id,
      title: testDef.title,
      eraId: profile.eraId,
      profileVersion: profile.profileVersion,
      baselineId: testDef.baselineId,
      benchmark: testDef.benchmark,
      variants: runs.map((run) => {
        const teamInvolvements = run.playerAggs.reduce((sum, agg) => sum + agg.involvements, 0);
        return {
          id: run.def.id,
          label: run.def.label,
          resolved: [...run.resolved],
          team: teamRates(run.totals),
          players: run.playerAggs.map((agg) => playerRates(agg, teamInvolvements)),
        };
      }),
      comparisons,
    });
  }

  const marginSd = pooledCount > 1 ? Math.sqrt(pooledMarginSd / Math.max(1, pooledCount - testPayloads.length)) : 0;
  const payload = labDynamicsPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab dynamics',
    gamesPerVariant: games,
    pairedSeeds: true,
    seedBase: seedBase.slice(0, 64),
    guardrail: { minimumRecommendedGames: GUARDRAIL_GAMES, met: games >= GUARDRAIL_GAMES, marginSd: round2(marginSd) },
    opponent: {
      label: 'Mirror league-average five (~75-76 OVR per slot, per-test-season catalog; first test shown)',
      players: (firstOpponent?.resolved ?? []).map((info) => ({
        displayName: info.displayName,
        seasonKey: info.seasonKey,
        overall: info.overall,
      })),
    },
    tests: testPayloads,
    engineVersion: context.engineVersion,
    dataVersion: data.manifest.dataVersion,
    durationMs: Math.round((performance.now() - started) * 10) / 10,
  });
  return { payload, failures };
}

function fmtPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}
function fmtSigned(value: number, digits = 2): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;
}

export function labDynamics(args: LabDynamicsArgs = {}): CliReport {
  const { payload, failures } = runDynamicsLab(args);
  const details: string[] = [
    `Dynamics A/B: ${String(payload.gamesPerVariant)} paired games per variant (half home / half away, identical seeds across variants) · margin SD ${payload.guardrail.marginSd.toFixed(2)}pts · SE(margin mean) ±${(payload.guardrail.marginSd / Math.sqrt(payload.gamesPerVariant)).toFixed(2)}pts`,
    ...(payload.guardrail.met
      ? ['Guardrail: MET (>=1,000 games per variant).']
      : [
          `Guardrail: NOT MET (${String(payload.gamesPerVariant)} < 1,000 games per variant) — wiring check only; do not draw conclusions from these numbers.`,
        ]),
    `engine ${payload.engineVersion} · data ${payload.dataVersion} · ${payload.durationMs.toFixed(1)} ms · opponent: mirror league-average five per test season`,
  ];
  for (const test of payload.tests) {
    details.push('');
    details.push(`Test ${test.id} — ${test.title} [era ${test.eraId} · ${test.profileVersion}]`);
    details.push(`  Benchmark: ${test.benchmark}`);
    for (const variant of test.variants) {
      const t = variant.team;
      details.push(
        `  ${variant.id}: W ${String(t.wins)}-${String(t.games - t.wins)} (${fmtPct(t.winPct)}) · Net ${fmtSigned(t.netRtg, 1)} (ORtg ${t.ortg.toFixed(1)} / DRtg ${t.drtg.toFixed(1)}) · Pace ${t.pace.toFixed(1)} · eFG ${fmtPct(t.efgPct)} TS ${fmtPct(t.tsPct)} · 3PAr ${fmtPct(t.threePointRate)} @ ${fmtPct(t.threePointPct)} · AST% ${fmtPct(t.astPct)} (assisted ${fmtPct(t.assistedFgPct)}) · TOV% ${fmtPct(t.tovPct)} · ORB% ${fmtPct(t.orbPct)} · rim ${fmtPct(t.rimPct)} · oppRim ${fmtPct(t.oppRimPct)} · oppORB ${fmtPct(t.oppOrbPct)}`,
      );
      for (const player of variant.players) {
        details.push(
          `    - ${player.displayName} (${player.seasonKey}, ${String(player.overall)} OVR): ${player.ptsPerGame.toFixed(1)} PPG · ${player.astPerGame.toFixed(1)} APG · ${player.tovPerGame.toFixed(1)} TOV · ${player.fgaPerGame.toFixed(1)} FGA · FG ${fmtPct(player.fgPct)} eFG ${fmtPct(player.efgPct)} TS ${fmtPct(player.tsPct)} · 3PA ${player.threePaPerGame.toFixed(1)} @ ${fmtPct(player.threePointPct)} · rim ${player.rimAttPerGame.toFixed(1)} att @ ${fmtPct(player.rimPct)} · USG ${fmtPct(player.usgPct)} · ${player.minutesPerGame.toFixed(1)} MPG`,
        );
      }
      const subs = variant.resolved.filter((info) => info.substituted);
      if (subs.length > 0) {
        details.push(
          `    resolved substitutions: ${subs.map((info) => `${info.displayName} requested ${info.requestedSeason} -> ${info.seasonKey}`).join('; ')}`,
        );
      }
    }
    for (const comparison of test.comparisons) {
      details.push(
        `  vs baseline (${comparison.vsBaselineId}) ${comparison.variantId}: Δmargin ${fmtSigned(comparison.margin.mean)} ±${(1.96 * comparison.margin.se).toFixed(2)} (SE) · ΔORtg ${fmtSigned(comparison.ortg.mean)} ±${(1.96 * comparison.ortg.se).toFixed(2)} · ΔNet ${fmtSigned(comparison.netRtg.mean)} ±${(1.96 * comparison.netRtg.se).toFixed(2)} · Δteammate eFG ${fmtSigned(comparison.teammateEfgPctPoints.mean)}pts ±${(1.96 * comparison.teammateEfgPctPoints.se).toFixed(2)}`,
      );
      if (comparison.swappedSlotPts !== null) {
        details.push(
          `    swapped-slot player ΔPPG ${fmtSigned(comparison.swappedSlotPts.mean)} ±${(1.96 * comparison.swappedSlotPts.se).toFixed(2)}`,
        );
      }
      for (const common of comparison.commonPlayerPtsDiff) {
        details.push(`    ${common.displayName} ΔPPG ${fmtSigned(common.ptsPerGame.mean)} ±${(1.96 * common.ptsPerGame.se).toFixed(2)}`);
      }
      for (const flag of comparison.flags) details.push(`    FLAG: ${flag}`);
    }
  }
  return makeReport(
    'lab dynamics',
    {
      games: payload.gamesPerVariant,
      tests: payload.tests.map((test) => test.id),
      seedBase: payload.seedBase,
      guardrailMet: payload.guardrail.met,
    },
    { details, failures, payload },
  );
}
