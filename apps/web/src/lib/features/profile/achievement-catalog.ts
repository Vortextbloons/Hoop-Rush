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
import achievementCatalogData from './data/achievement-catalog.json';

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
  icon: Component<{ class?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  rarity?: AchievementRarity;
};

const FULL_COURT_CATEGORY: Record<FullCourtAchievementCategory, AchievementCategory> = {
  roster: 'full-court-roster',
  coaching: 'full-court-coaching',
  injuries: 'full-court-injuries',
  championship: 'full-court-championship',
  'front-office': 'full-court-front-office',
};

function fullCourtEntry<const Icon extends Component<{ class?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>>(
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

const DIRECT_ACHIEVEMENT_ICONS: Record<string, Component<{ class?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>> = {
  Trophy,
  Target,
  ClipboardList,
  CircleDot,
  HardHat,
  Network,
  HeartHandshake,
  Gauge,
  Crosshair,
  Workflow,
  Sparkles,
  Eye,
  Crown,
  Star,
  Landmark,
  ScrollText,
  Layers,
  Dumbbell,
  Droplets,
  Zap,
  Hand,
  Grip,
  HandMetal,
  Blocks,
  TrendingUp,
  Medal,
  Gem,
  Banknote,
  Dice5,
  Flame,
  Rocket,
  HeartPulse,
  Shield,
  Goal,
  WandSparkles,
  Award,
  ArrowDown,
  Ghost,
  Orbit,
  Repeat,
  Dna,
  Heart,
  RefreshCcw,
  Wind,
  Timer,
  Swords,
  CalendarCheck,
  Repeat2,
};

const directAchievementCatalog = Object.fromEntries(
  Object.entries(achievementCatalogData).map(([id, entry]) => {
    const source = entry as Omit<AchievementCatalogEntry, 'icon'> & { icon: string };
    return [id, { ...source, icon: DIRECT_ACHIEVEMENT_ICONS[source.icon] ?? Trophy }];
  }),
) as Record<AchievementUnlock['id'], AchievementCatalogEntry>;

export const achievementCatalog = { ...directAchievementCatalog, ...fullCourtCatalog, ...rewriteCatalog } satisfies Record<
  AchievementUnlock['id'],
  AchievementCatalogEntry
>;
