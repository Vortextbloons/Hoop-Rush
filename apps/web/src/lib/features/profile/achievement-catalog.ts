import {
  FULL_COURT_ACHIEVEMENT_CATALOG,
  REWRITE_ACHIEVEMENT_CATALOG,
  type AchievementUnlock,
  type FullCourtAchievementCategory,
  type FullCourtAchievementId,
  type RewriteAchievementId,
} from '@hoop-rush/data-contracts';
import {
  ArrowDown,
  Award,
  Ban,
  Banknote,
  Blocks,
  Coins,
  CalendarCheck,
  CircleDot,
  ClipboardList,
  Crosshair,
  Crown,
  Diamond,
  Dice5,
  Dna,
  Droplets,
  Dumbbell,
  Eye,
  Flame,
  Gauge,
  Gem,
  Ghost,
  Goal,
  Grip,
  Hand,
  HandMetal,
  HardHat,
  Heart,
  HeartHandshake,
  HeartPulse,
  Landmark,
  Layers,
  Medal,
  Network,
  Orbit,
  RefreshCcw,
  Repeat,
  Repeat2,
  Rocket,
  ScrollText,
  Shield,
  Sparkles,
  Star,
  Swords,
  Syringe,
  Target,
  Timer,
  TrendingUp,
  Trophy,
  Users,
  Utensils,
  WandSparkles,
  Wind,
  Workflow,
  Zap,
} from '@lucide/svelte';
import type { Component } from 'svelte';

export type AchievementCategory =
  | 'classic'
  | 'player'
  | 'individual'
  | 'cap-rush'
  | 'havoc'
  | 'multiplayer'
  | 'full-court-roster'
  | 'full-court-coaching'
  | 'full-court-injuries'
  | 'full-court-championship'
  | 'full-court-front-office'
  | 'rewrite';

export type AchievementRarity = 'rare' | 'epic' | 'legendary' | 'mythic';

export type AchievementCatalogEntry = {
  name: string;
  description: string;
  category: AchievementCategory;
  icon: Component<{ class?: string }>;
  rarity?: AchievementRarity;
};

const FULL_COURT_CATEGORY: Record<FullCourtAchievementCategory, AchievementCategory> = {
  roster: 'full-court-roster',
  coaching: 'full-court-coaching',
  injuries: 'full-court-injuries',
  championship: 'full-court-championship',
  'front-office': 'full-court-front-office',
};

function fullCourtEntry<const Icon extends Component<{ class?: string }>>(
  id: FullCourtAchievementId,
  icon: Icon,
) {
  const definition = FULL_COURT_ACHIEVEMENT_CATALOG[id];
  return {
    name: definition.name,
    description: definition.description,
    category: FULL_COURT_CATEGORY[definition.category],
    icon,
    rarity: definition.rarity,
  } as const;
}

const REWRITE_ACHIEVEMENT_ICONS: Record<RewriteAchievementId, typeof Trophy> = {
  'rewrite-takeover': Trophy,
  'rewrite-matched-history': CalendarCheck,
  'rewrite-rewrote-history': Sparkles,
  'rewrite-record-breaker': TrendingUp,
  'rewrite-peak-title': Crown,
  'rewrite-revisionist': RefreshCcw,
  'rewrite-rookie-of-the-year': Star,
  'rewrite-banner': Landmark,
  'rewrite-coach-of-the-year': ClipboardList,
  'rewrite-dominant-postseason': Flame,
};

function rewriteEntry<const Id extends RewriteAchievementId>(id: Id) {
  const definition = REWRITE_ACHIEVEMENT_CATALOG[id];
  return {
    name: definition.name,
    description: definition.description,
    category: 'rewrite',
    icon: REWRITE_ACHIEVEMENT_ICONS[id],
    rarity: definition.rarity,
  } as const;
}

const rewriteCatalog = {
  'rewrite-takeover': rewriteEntry('rewrite-takeover'),
  'rewrite-matched-history': rewriteEntry('rewrite-matched-history'),
  'rewrite-rewrote-history': rewriteEntry('rewrite-rewrote-history'),
  'rewrite-record-breaker': rewriteEntry('rewrite-record-breaker'),
  'rewrite-peak-title': rewriteEntry('rewrite-peak-title'),
  'rewrite-revisionist': rewriteEntry('rewrite-revisionist'),
  'rewrite-rookie-of-the-year': rewriteEntry('rewrite-rookie-of-the-year'),
  'rewrite-banner': rewriteEntry('rewrite-banner'),
  'rewrite-coach-of-the-year': rewriteEntry('rewrite-coach-of-the-year'),
  'rewrite-dominant-postseason': rewriteEntry('rewrite-dominant-postseason'),
} satisfies Record<RewriteAchievementId, AchievementCatalogEntry>;

const fullCourtCatalog = {
  'bench-mob': fullCourtEntry('bench-mob', Sparkles),
  'the-chess-match': fullCourtEntry('the-chess-match', Swords),
  'strength-in-numbers': fullCourtEntry('strength-in-numbers', Users),
  'the-sixth-sense': fullCourtEntry('the-sixth-sense', Eye),
  'the-skeleton-crew': fullCourtEntry('the-skeleton-crew', Users),
  'everybody-eats': fullCourtEntry('everybody-eats', Utensils),
  'the-48-minute-problem': fullCourtEntry('the-48-minute-problem', Timer),
  'the-second-unit': fullCourtEntry('the-second-unit', Layers),
  'no-vip-section': fullCourtEntry('no-vip-section', Users),
  'the-peoples-champion': fullCourtEntry('the-peoples-champion', HeartHandshake),
  'the-expendables': fullCourtEntry('the-expendables', HardHat),
  'not-in-the-starting-five': fullCourtEntry('not-in-the-starting-five', TrendingUp),
  'seven-seconds-or-less': fullCourtEntry('seven-seconds-or-less', Zap),
  'welcome-to-the-grindhouse': fullCourtEntry('welcome-to-the-grindhouse', Shield),
  'the-triangle-offense': fullCourtEntry('the-triangle-offense', Network),
  'pass-the-rock': fullCourtEntry('pass-the-rock', Workflow),
  'no-fly-zone': fullCourtEntry('no-fly-zone', Ban),
  'death-lineup': fullCourtEntry('death-lineup', Crosshair),
  'twin-towers': fullCourtEntry('twin-towers', Layers),
  'out-of-the-laboratory': fullCourtEntry('out-of-the-laboratory', WandSparkles),
  'pick-your-poison': fullCourtEntry('pick-your-poison', Target),
  'the-mastermind': fullCourtEntry('the-mastermind', ClipboardList),
  'next-man-up': fullCourtEntry('next-man-up', HeartPulse),
  'the-hospital-ring': fullCourtEntry('the-hospital-ring', Syringe),
  'load-managed-to-perfection': fullCourtEntry('load-managed-to-perfection', HeartPulse),
  'running-on-fumes': fullCourtEntry('running-on-fumes', Gauge),
  'the-willis-reed-moment': fullCourtEntry('the-willis-reed-moment', Heart),
  'the-show-goes-on': fullCourtEntry('the-show-goes-on', Flame),
  'six-fouls-zero-problems': fullCourtEntry('six-fouls-zero-problems', Shield),
  'the-iron-curtain': fullCourtEntry('the-iron-curtain', Shield),
  '98-0-the-untouchables': fullCourtEntry('98-0-the-untouchables', Trophy),
  'the-1995-rockets': fullCourtEntry('the-1995-rockets', Rocket),
  'never-say-die': fullCourtEntry('never-say-die', Heart),
  'road-warriors': fullCourtEntry('road-warriors', Wind),
  'nobody-believed': fullCourtEntry('nobody-believed', TrendingUp),
  'the-grand-slam': fullCourtEntry('the-grand-slam', Crown),
  'not-today-history': fullCourtEntry('not-today-history', Swords),
  'the-resurrection': fullCourtEntry('the-resurrection', RefreshCcw),
  'lights-out': fullCourtEntry('lights-out', Zap),
  'the-last-dance': fullCourtEntry('the-last-dance', ScrollText),
  'the-salary-cap-is-a-suggestion': fullCourtEntry('the-salary-cap-is-a-suggestion', Banknote),
  'champagne-on-a-budget': fullCourtEntry('champagne-on-a-budget', Coins),
  'the-diamond-in-the-rough': fullCourtEntry('the-diamond-in-the-rough', Diamond),
  'the-30-million-bench': fullCourtEntry('the-30-million-bench', Coins),
} satisfies Record<FullCourtAchievementId, AchievementCatalogEntry>;

export const achievementCatalog = {
  'better-than-73-9': {
    name: 'Better Than 73-9',
    description: 'Finish an 82-game season undefeated.',
    category: 'classic',
    icon: Trophy,
    rarity: 'mythic',
  },
  'one-game-short': {
    name: 'One Game Short',
    description: 'Win 81 of 82 games in a season.',
    category: 'classic',
    icon: Target,
  },
  'the-popovich-way': {
    name: 'The Popovich Way',
    description: 'Win 70+ games without using either reroll.',
    category: 'classic',
    icon: ClipboardList,
  },
  'ball-dont-lie': {
    name: "Ball Don't Lie",
    description: 'Win 75+ games in Ball Knowledge.',
    category: 'classic',
    icon: CircleDot,
  },
  'goin-to-work': {
    name: "Goin' to Work",
    description: 'Win 65+ games without drafting a 90+ OVR player.',
    category: 'classic',
    icon: HardHat,
  },
  '30-for-30': {
    name: '30 for 30',
    description: 'Beat all 30 opponent franchises by 15+ points in one season.',
    category: 'classic',
    icon: Network,
  },
  'we-believe': {
    name: 'We Believe',
    description: 'Win 70+ games with a starting lineup averaging under 85 OVR.',
    category: 'classic',
    icon: HeartHandshake,
  },
  'brodie-mode': {
    name: 'Brodie Mode',
    description: 'Average a triple-double across all 82 games.',
    category: 'player',
    icon: Gauge,
    rarity: 'legendary',
  },
  'welcome-to-the-50-40-90-club': {
    name: 'Welcome to the 50/40/90 Club',
    description:
      'Shoot at least 50% FG, 40% 3PT, and 90% FT in 82 games on at least 600 FG, 205 3PT, and 140 FT attempts.',
    category: 'player',
    icon: Crosshair,
  },
  'the-harden-system': {
    name: 'The Harden System',
    description: "Win 70+ games while one player scores at least 35% of the team's points.",
    category: 'player',
    icon: Workflow,
  },
  'the-beautiful-game': {
    name: 'The Beautiful Game',
    description: 'Win 65+ games with all five starters averaging 15+ PPG.',
    category: 'player',
    icon: Sparkles,
  },
  'magic-vision': {
    name: 'Magic Vision',
    description: 'Average 10+ assists per game with at least five assists per turnover.',
    category: 'player',
    icon: Eye,
  },
  leeverything: {
    name: 'LeEverything',
    description:
      'Have one player lead your team in points, rebounds, assists, steals, and blocks over a full season.',
    category: 'player',
    icon: Crown,
  },
  'the-dream-team': {
    name: 'The Dream Team',
    description: 'Win 70+ games in Sandbox with players from five different decades.',
    category: 'player',
    icon: Star,
  },
  'laker-legacy': {
    name: 'Laker Legacy',
    description:
      'Win 70+ games with five players from one franchise spanning at least three decades.',
    category: 'player',
    icon: Landmark,
  },
  'old-school-legends': {
    name: 'Old School Legends',
    description: 'Win 70+ games with at least three players from pre-1980 seasons.',
    category: 'player',
    icon: ScrollText,
  },
  'the-hakeem-special': {
    name: 'The Hakeem Special',
    description: 'Record a quadruple-double in a single game.',
    category: 'individual',
    icon: Layers,
    rarity: 'mythic',
  },
  'the-ak-47': {
    name: 'The AK-47',
    description: 'Record at least five points, rebounds, assists, steals, and blocks in one game.',
    category: 'individual',
    icon: Crosshair,
    rarity: 'legendary',
  },
  'board-man-gets-paid': {
    name: 'Board Man Gets Paid',
    description: 'Record 30+ rebounds in a game.',
    category: 'individual',
    icon: Dumbbell,
    rarity: 'legendary',
  },
  'the-klay-thompson-experience': {
    name: 'The Klay Thompson Experience',
    description: 'Score 40+ points with no more than one assist and one turnover.',
    category: 'individual',
    icon: Droplets,
    rarity: 'epic',
  },
  'agent-zero': {
    name: 'Agent Zero',
    description: 'Score 50+ points without committing a turnover.',
    category: 'individual',
    icon: Zap,
    rarity: 'legendary',
  },
  'the-point-god': {
    name: 'The Point God',
    description: 'Record 20+ assists without committing a turnover.',
    category: 'individual',
    icon: Hand,
    rarity: 'legendary',
  },
  'the-glove': {
    name: 'The Glove',
    description: 'Record 10+ steals in one game.',
    category: 'individual',
    icon: Grip,
    rarity: 'legendary',
  },
  'the-human-highlight-film': {
    name: 'The Human Highlight Film',
    description: 'Make 10+ shots at the rim in one game.',
    category: 'individual',
    icon: HandMetal,
    rarity: 'epic',
  },
  'logo-lillard': {
    name: 'Logo Lillard',
    description: 'Make 12+ three-pointers in one game.',
    category: 'individual',
    icon: Target,
    rarity: 'legendary',
  },
  'the-rodman-paradox': {
    name: 'The Rodman Paradox',
    description: 'Record 20+ rebounds without scoring a single point.',
    category: 'individual',
    icon: Blocks,
    rarity: 'epic',
  },
  'the-jokers-masterpiece': {
    name: "The Joker's Masterpiece",
    description:
      'Record a triple-double without missing a field goal, with at least eight attempts.',
    category: 'individual',
    icon: Sparkles,
    rarity: 'legendary',
  },
  'the-moses-malone-special': {
    name: 'The Moses Malone Special',
    description: 'Record 15+ offensive rebounds in a single game.',
    category: 'individual',
    icon: TrendingUp,
    rarity: 'legendary',
  },
  'the-quiet-superstar': {
    name: 'The Quiet Superstar',
    description:
      'Average a double-double for a full season while attempting fewer than 10 field goals per game.',
    category: 'individual',
    icon: Star,
    rarity: 'epic',
  },
  'kobes-revenge': {
    name: "Kobe's Revenge",
    description: 'Score 81+ points in a non-Havoc game.',
    category: 'individual',
    icon: Medal,
    rarity: 'mythic',
  },
  'wilt-was-here': {
    name: 'Wilt Was Here',
    description: 'Score 100+ points in a non-Havoc game.',
    category: 'individual',
    icon: Trophy,
    rarity: 'mythic',
  },
  '73-9-hold-my-ring': {
    name: '73-9? Hold My Ring',
    description: 'Win 74+ games and go 16-0 in the playoffs.',
    category: 'cap-rush',
    icon: Gem,
  },
  moneyball: {
    name: 'Moneyball',
    description: 'Win a title with a starting five costing $80M or less.',
    category: 'cap-rush',
    icon: Banknote,
  },
  'the-dirk-run': {
    name: 'The Dirk Run',
    description: 'Win a Cap Roulette title without purchasing a spin.',
    category: 'cap-rush',
    icon: TrendingUp,
  },
  'going-all-in': {
    name: 'Going All-In',
    description: 'Win a title after purchasing at least two roulette spins.',
    category: 'cap-rush',
    icon: Dice5,
  },
  'the-heatles': {
    name: 'The Heatles',
    description: 'Win a title with a payroll of $115M or more.',
    category: 'cap-rush',
    icon: Flame,
  },
  'we-believe-2-0': {
    name: 'We Believe 2.0',
    description: 'Win a title as the 7 or 8 seed.',
    category: 'cap-rush',
    icon: Rocket,
  },
  'the-cardiac-kings': {
    name: 'The Cardiac Kings',
    description: 'Win a title with all four playoff series going to Game 7.',
    category: 'cap-rush',
    icon: HeartPulse,
  },
  linsanity: {
    name: 'Linsanity',
    description: 'Win a title with your leading scorer earning $12M or less.',
    category: 'cap-rush',
    icon: Zap,
  },
  'detroit-basketball': {
    name: 'Detroit Basketball',
    description: 'Win a title without a 90+ OVR player.',
    category: 'cap-rush',
    icon: Shield,
  },
  'the-shot': {
    name: 'The Shot',
    description: 'Win Game 7 of the Finals by one point.',
    category: 'cap-rush',
    icon: Goal,
  },
  'the-curry-effect': {
    name: 'The Curry Effect',
    description: 'Win 25+ matched games in Havoc that your Normal team loses.',
    category: 'havoc',
    icon: WandSparkles,
  },
  'the-dynasty-effect': {
    name: 'The Dynasty Effect',
    description: 'Finish with at least 40 more wins than your Normal team.',
    category: 'havoc',
    icon: Layers,
  },
  'all-star-game-numbers': {
    name: 'All-Star Game Numbers',
    description: 'Score 200+ team points in one Havoc game.',
    category: 'havoc',
    icon: Award,
  },
  'wilt-chamberlain-mode': {
    name: 'Wilt Chamberlain Mode',
    description: 'Have one player score 100+ points in one Havoc game.',
    category: 'havoc',
    icon: Medal,
    rarity: 'mythic',
  },
  'better-without-the-boost': {
    name: 'Better Without the Boost',
    description: 'Win more games in Normal than in Havoc.',
    category: 'havoc',
    icon: ArrowDown,
  },
  'the-monstars': {
    name: 'The Monstars',
    description: 'Go 82-0 in Havoc.',
    category: 'havoc',
    icon: Ghost,
  },
  'space-jam': {
    name: 'Space Jam',
    description: 'Score 40+ points in a stolen body with Body Snatcher.',
    category: 'havoc',
    icon: Orbit,
  },
  'manu-off-the-bench': {
    name: 'Manu Off the Bench',
    description: 'Have a Clone Army clone outscore at least three original starters in one game.',
    category: 'havoc',
    icon: Repeat,
  },
  'havoc-built-different': {
    name: 'Built Different',
    description: 'Win 75+ games with all three mutation tiers active.',
    category: 'havoc',
    icon: Dna,
  },
  'cleveland-this-is-for-you': {
    name: 'Cleveland, This Is for You!',
    description: 'Win a series after trailing 1-3.',
    category: 'multiplayer',
    icon: Heart,
  },
  'the-reverse-sweep': {
    name: 'The Reverse Sweep',
    description: 'Win a series after trailing 0-3.',
    category: 'multiplayer',
    icon: RefreshCcw,
    rarity: 'legendary',
  },
  'bring-out-the-brooms': {
    name: 'Bring Out the Brooms',
    description: 'Sweep a series 4-0.',
    category: 'multiplayer',
    icon: Wind,
  },
  'dame-time': {
    name: 'Dame Time',
    description: 'Win a Game 7 by one point.',
    category: 'multiplayer',
    icon: Timer,
  },
  'upset-of-the-year': {
    name: 'Upset of the Year',
    description: 'Win a series against a lineup averaging 6+ OVR higher.',
    category: 'multiplayer',
    icon: TrendingUp,
  },
  'the-revenge-tour': {
    name: 'The Revenge Tour',
    description: 'Lose a series, accept a rematch, and beat the same opponent.',
    category: 'multiplayer',
    icon: Swords,
  },
  'the-splash-brothers': {
    name: 'The Splash Brothers',
    description: 'Go 82-0 in a shared multiplayer season.',
    category: 'multiplayer',
    icon: Droplets,
  },
  'moneyball-champions': {
    name: 'Moneyball Champions',
    description:
      'Win a Cap Rush title spending at least $20M less than your human rival, including Roulette spins.',
    category: 'multiplayer',
    icon: Trophy,
  },
  'season-sweep': {
    name: 'Season Sweep',
    description: 'Beat your human rival in both regular-season Cap Rush games.',
    category: 'multiplayer',
    icon: CalendarCheck,
  },
  'the-finals-rematch': {
    name: 'The Finals Rematch',
    description: 'Beat a human rival in the Cap Rush Finals.',
    category: 'multiplayer',
    icon: Repeat2,
  },
  ...fullCourtCatalog,
  ...rewriteCatalog,
} satisfies Record<AchievementUnlock['id'], AchievementCatalogEntry>;
