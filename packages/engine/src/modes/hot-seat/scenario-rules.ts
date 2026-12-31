import type {
  HotSeatMandate,
  HotSeatRequirementResult,
  HotSeatScenarioId,
} from '@hoop-rush/data-contracts';

export interface HotSeatScenarioCorePlayer {
  readonly key: string;
  readonly label: string;
  readonly tokens: readonly string[];
}

export interface HotSeatRunTotals {
  readonly seasonsAssessed: number;
  readonly titles: number;
  readonly finals: number;
  readonly conferenceFinals: number;
  readonly playoffBerths: number;
  readonly seriesWins: number;
  readonly totalWins: number;
  readonly totalLosses: number;
  readonly currentWins: number;
  readonly currentLosses: number;
  readonly winsBySeason: readonly number[];
  readonly coreRetained: boolean;
  readonly coreMissing: readonly string[];
  readonly youngCoreCount: number;
  readonly blueChipYoungCoreCount: number;
  readonly draftedYoungCoreCount: number;
  readonly userDraftedRosterCount: number;
  readonly totalDraftPicks: number;
  readonly totalTrades: number;
  readonly tradeNetValue: number;
}

export interface HotSeatScenarioExpectation {
  readonly label: string;
  readonly detail: string;
}

export interface HotSeatScenarioRule {
  readonly id: HotSeatScenarioId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly corePlayers: readonly HotSeatScenarioCorePlayer[];
  readonly mandate: HotSeatMandate;
  readonly buildThroughDraft: boolean;
  readonly rebuildingGraceSeasons?: number;
  expectationFor(seasonIndex: number, seasonsRemaining: number): HotSeatScenarioExpectation;
  requirementsFor(
    seasonIndex: number,
    seasonsRemaining: number,
    totals: HotSeatRunTotals,
  ): HotSeatRequirementResult[];
  mandateMet(totals: HotSeatRunTotals): boolean;
  mandateEvidence(totals: HotSeatRunTotals): string;
}

function requirement(
  id: string,
  label: string,
  met: boolean,
  detail: string,
): HotSeatRequirementResult {
  return { id, label, met, detail };
}

function coreRequirement(
  rule: HotSeatScenarioRule,
  totals: HotSeatRunTotals,
): HotSeatRequirementResult {
  return requirement(
    'keep-core',
    `Keep ${rule.corePlayers.map((player) => player.label).join(', ')}`,
    totals.coreRetained,
    totals.coreRetained
      ? `${rule.corePlayers.map((player) => player.label).join(', ')} on the roster.`
      : `Missing from roster: ${totals.coreMissing.join(', ') || 'core players'}.`,
  );
}

function finalsCount(totals: HotSeatRunTotals): number {
  return Math.max(totals.finals, totals.titles);
}

const OKC_RULE: HotSeatScenarioRule = {
  id: 'okc-2012',
  label: '2012 Oklahoma City Thunder',
  shortLabel: 'Keep the Core. Win Two.',
  description:
    'Keep Kevin Durant, Russell Westbrook, and James Harden together and raise two banners inside four seasons.',
  corePlayers: [
    { key: 'durant', label: 'Kevin Durant', tokens: ['durant'] },
    { key: 'westbrook', label: 'Russell Westbrook', tokens: ['westbrook'] },
    { key: 'harden', label: 'James Harden', tokens: ['harden'] },
  ],
  buildThroughDraft: false,
  rebuildingGraceSeasons: 0,
  mandate: {
    kind: 'win-titles',
    label: 'Win 2 Championships',
    description:
      'Keep Durant, Westbrook, and Harden and raise two banners in the four-year window.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: 2,
    targetSeriesWins: null,
  },
  expectationFor(seasonIndex) {
    if (seasonIndex <= 1) {
      return {
        label: 'Keep the Core & Compete',
        detail: 'Keep Durant, Westbrook, and Harden together and look like a contender.',
      };
    }
    if (seasonIndex === 2) {
      return {
        label: 'Push for a Finals Run',
        detail:
          'Win a playoff series and reach at least the conference finals with the core intact.',
      };
    }
    if (seasonIndex === 3) {
      return {
        label: 'One Banner in Hand',
        detail: 'Have at least one championship raised with the core still together.',
      };
    }
    return {
      label: 'Win Two Championships',
      detail: 'Raise a second banner with Durant, Westbrook, and Harden on the roster.',
    };
  },
  requirementsFor(seasonIndex, _seasonsRemaining, totals) {
    const results = [coreRequirement(OKC_RULE, totals)];
    if (seasonIndex <= 1) {
      results.push(
        requirement(
          'contend',
          'Contend right away',
          totals.playoffBerths >= 1 || totals.currentWins >= 48,
          `${String(totals.currentWins)} wins and ${String(totals.playoffBerths)} playoff berth(s).`,
        ),
      );
      return results;
    }
    if (seasonIndex === 2) {
      results.push(
        requirement(
          'deep-run',
          'Reach the conference finals or better',
          totals.conferenceFinals >= 1 || totals.titles >= 1,
          `${String(totals.conferenceFinals)} conference finals and ${String(totals.titles)} title(s) so far.`,
        ),
      );
      results.push(
        requirement(
          'title-pace',
          'Stay on championship pace',
          totals.titles >= 0 && totals.seriesWins >= 1,
          `${String(totals.seriesWins)} playoff series win(s).`,
        ),
      );
      return results;
    }
    if (seasonIndex === 3) {
      results.push(
        requirement(
          'first-title',
          'Win a championship',
          totals.titles >= 1,
          `${String(totals.titles)} title(s) raised.`,
        ),
      );
      return results;
    }
    results.push(
      requirement(
        'two-titles',
        'Win two championships',
        totals.titles >= 2,
        `${String(totals.titles)} title(s) raised against a target of 2.`,
      ),
    );
    return results;
  },
  mandateMet(totals) {
    return totals.coreRetained && totals.titles >= 2;
  },
  mandateEvidence(totals) {
    if (!totals.coreRetained) {
      return `Core broken (${totals.coreMissing.join(', ') || 'missing star'}); ${String(totals.titles)} title(s) raised.`;
    }
    return `${String(totals.titles)} championship(s) with Durant, Westbrook, and Harden kept together`;
  },
};

const PHI_RULE: HotSeatScenarioRule = {
  id: 'phi-2013',
  label: '2013 Philadelphia 76ers — The Process',
  shortLabel: 'Trust the Draft.',
  description:
    'Build a young core through the draft and turn the rebuild into a playoff series win in four seasons.',
  corePlayers: [],
  buildThroughDraft: true,
  rebuildingGraceSeasons: 2,
  mandate: {
    kind: 'win-playoff-series',
    label: 'Win a Playoff Series',
    description: 'Draft and develop a young core, then win a playoff series within four years.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: null,
    targetSeriesWins: 1,
  },
  expectationFor(seasonIndex) {
    if (seasonIndex <= 1) {
      return {
        label: 'Start the Process',
        detail: 'Add young talent through the draft and start stacking young core pieces.',
      };
    }
    if (seasonIndex === 2) {
      return {
        label: 'See Growth',
        detail: 'Build a multi-player young core and show tangible improvement.',
      };
    }
    if (seasonIndex === 3) {
      return {
        label: 'Playoff Push',
        detail: 'Push into the playoff picture with the young core leading the way.',
      };
    }
    return {
      label: 'Win a Playoff Series',
      detail: 'Convert the rebuild into at least one playoff series victory.',
    };
  },
  requirementsFor(seasonIndex, _seasonsRemaining, totals) {
    if (seasonIndex <= 1) {
      return [
        requirement(
          'draft-infusion',
          'Add young talent',
          totals.totalDraftPicks >= 1 || totals.draftedYoungCoreCount >= 1,
          `${String(totals.totalDraftPicks)} draft pick(s) made by the user.`,
        ),
        requirement(
          'young-core',
          'Start a young core',
          totals.youngCoreCount >= 1 || totals.draftedYoungCoreCount >= 1,
          `${String(totals.youngCoreCount)} young core player(s), ${String(totals.draftedYoungCoreCount)} drafted by the user.`,
        ),
      ];
    }
    if (seasonIndex === 2) {
      return [
        requirement(
          'young-core',
          'Multi-player young core',
          totals.youngCoreCount >= 2 || totals.draftedYoungCoreCount >= 2,
          `${String(totals.youngCoreCount)} young core player(s), ${String(totals.draftedYoungCoreCount)} drafted by the user.`,
        ),
        requirement(
          'improvement',
          'Show improvement',
          totals.currentWins >= 28 || totals.playoffBerths >= 1,
          `${String(totals.currentWins)} wins this season.`,
        ),
      ];
    }
    if (seasonIndex === 3) {
      return [
        requirement(
          'young-core',
          'Young core intact',
          totals.youngCoreCount >= 2 || totals.draftedYoungCoreCount >= 2,
          `${String(totals.youngCoreCount)} young core player(s) on the roster.`,
        ),
        requirement(
          'playoff-push',
          'Playoff push',
          totals.playoffBerths >= 1 || totals.currentWins >= 40,
          `${String(totals.playoffBerths)} playoff berth(s), ${String(totals.currentWins)} wins this season.`,
        ),
      ];
    }
    return [
      requirement(
        'draft-foundation',
        'Draft-foundation core',
        totals.userDraftedRosterCount >= 1 || totals.draftedYoungCoreCount >= 1,
        `${String(totals.userDraftedRosterCount)} user-drafted player(s) on the roster.`,
      ),
      requirement(
        'series-win',
        'Win a playoff series',
        totals.seriesWins >= 1,
        `${String(totals.seriesWins)} playoff series win(s).`,
      ),
    ];
  },
  mandateMet(totals) {
    return (
      totals.seriesWins >= 1 &&
      (totals.userDraftedRosterCount >= 1 || totals.draftedYoungCoreCount >= 1)
    );
  },
  mandateEvidence(totals) {
    return `${String(totals.seriesWins)} playoff series win(s) with ${String(Math.max(totals.userDraftedRosterCount, totals.draftedYoungCoreCount))} drafted core piece(s)`;
  },
};

const BKN_RULE: HotSeatScenarioRule = {
  id: 'bkn-2013',
  label: '2013 Brooklyn Nets — Post-Boston Trade',
  shortLabel: 'Veteran Gamble.',
  description:
    'The post-Boston trade roster is built to win now: turn the veteran bet into an NBA Finals trip in four seasons.',
  corePlayers: [],
  buildThroughDraft: false,
  rebuildingGraceSeasons: 0,
  mandate: {
    kind: 'reach-finals',
    label: 'Reach the NBA Finals',
    description: 'Deliver an NBA Finals appearance from the post-Boston win-now roster.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: null,
    targetSeriesWins: null,
  },
  expectationFor(seasonIndex) {
    if (seasonIndex <= 1) {
      return {
        label: 'Win Now',
        detail: 'The veteran roster needs a playoff series win immediately.',
      };
    }
    if (seasonIndex === 2) {
      return {
        label: 'Deep Run',
        detail: 'Reach the conference finals or win 50+ games.',
      };
    }
    if (seasonIndex === 3) {
      return {
        label: 'Finals Push',
        detail: 'Reach the NBA Finals before the window closes.',
      };
    }
    return {
      label: 'Reach the NBA Finals',
      detail: 'Finish the mandate: reach the NBA Finals.',
    };
  },
  requirementsFor(seasonIndex, _seasonsRemaining, totals) {
    if (seasonIndex <= 1) {
      return [
        requirement(
          'series-win',
          'Win a playoff series',
          totals.seriesWins >= 1,
          `${String(totals.seriesWins)} playoff series win(s).`,
        ),
        requirement(
          'playoff-form',
          'Playoff-caliber regular season',
          totals.currentWins >= 42 || totals.playoffBerths >= 1,
          `${String(totals.currentWins)} wins and ${String(totals.playoffBerths)} playoff berth(s).`,
        ),
      ];
    }
    if (seasonIndex === 2) {
      return [
        requirement(
          'deep-run',
          'Reach the conference finals or win 50',
          totals.conferenceFinals >= 1 || totals.currentWins >= 50 || totals.finals >= 1,
          `${String(totals.conferenceFinals)} conference finals, ${String(totals.currentWins)} wins this season.`,
        ),
      ];
    }
    if (seasonIndex === 3) {
      return [
        requirement(
          'finals',
          'Reach the NBA Finals',
          finalsCount(totals) >= 1,
          `${String(finalsCount(totals))} Finals appearance(s), ${String(totals.titles)} title(s).`,
        ),
      ];
    }
    return [
      requirement(
        'finals',
        'Reach the NBA Finals',
        finalsCount(totals) >= 1,
        `${String(finalsCount(totals))} Finals appearance(s) against a target of 1.`,
      ),
    ];
  },
  mandateMet(totals) {
    return finalsCount(totals) >= 1;
  },
  mandateEvidence(totals) {
    return `${String(finalsCount(totals))} NBA Finals appearance(s), ${String(totals.titles)} title(s)`;
  },
};

const SAS_RULE: HotSeatScenarioRule = {
  id: 'sas-2023',
  label: '2023 San Antonio Spurs — Wembanyama Era',
  shortLabel: 'Keep Wembanyama. Win a Series.',
  description:
    'Keep Victor Wembanyama, build around him, and win a playoff series within four seasons.',
  corePlayers: [{ key: 'wembanyama', label: 'Victor Wembanyama', tokens: ['wembanyama'] }],
  buildThroughDraft: false,
  rebuildingGraceSeasons: 1,
  mandate: {
    kind: 'win-playoff-series',
    label: 'Keep Wembanyama, Win a Series',
    description: 'Keep Victor Wembanyama and win a playoff series in four seasons.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: null,
    targetSeriesWins: 1,
  },
  expectationFor(seasonIndex) {
    if (seasonIndex <= 1) {
      return {
        label: 'Develop the Core',
        detail: 'Keep Wembanyama and start adding young talent around him.',
      };
    }
    if (seasonIndex === 2) {
      return {
        label: 'Step Forward',
        detail: 'Push toward the playoff picture with Wembanyama on the roster.',
      };
    }
    if (seasonIndex === 3) {
      return {
        label: 'Playoff Basketball',
        detail: 'Make the playoffs or win a series with Wembanyama leading the way.',
      };
    }
    return {
      label: 'Win a Series',
      detail: 'Win a playoff series with Wembanyama still on the roster.',
    };
  },
  requirementsFor(seasonIndex, _seasonsRemaining, totals) {
    const results = [coreRequirement(SAS_RULE, totals)];
    if (seasonIndex <= 1) {
      results.push(
        requirement(
          'development',
          'Build around Wembanyama',
          totals.totalDraftPicks >= 1 || totals.youngCoreCount >= 2 || totals.currentWins >= 28,
          `${String(totals.totalDraftPicks)} draft pick(s), ${String(totals.youngCoreCount)} young core player(s).`,
        ),
      );
      return results;
    }
    if (seasonIndex === 2) {
      results.push(
        requirement(
          'step-forward',
          'Push toward the playoffs',
          totals.playoffBerths >= 1 || totals.currentWins >= 36 || totals.youngCoreCount >= 2,
          `${String(totals.currentWins)} wins this season.`,
        ),
      );
      return results;
    }
    if (seasonIndex === 3) {
      results.push(
        requirement(
          'playoff-ball',
          'Make the playoffs or win a series',
          totals.playoffBerths >= 1 || totals.seriesWins >= 1,
          `${String(totals.playoffBerths)} playoff berth(s), ${String(totals.seriesWins)} series win(s).`,
        ),
      );
      return results;
    }
    results.push(
      requirement(
        'series-win',
        'Win a playoff series',
        totals.seriesWins >= 1,
        `${String(totals.seriesWins)} playoff series win(s) against a target of 1.`,
      ),
    );
    return results;
  },
  mandateMet(totals) {
    return totals.coreRetained && totals.seriesWins >= 1;
  },
  mandateEvidence(totals) {
    if (!totals.coreRetained) {
      return `Wembanyama is no longer on the roster (${String(totals.seriesWins)} series win(s)).`;
    }
    return `${String(totals.seriesWins)} playoff series win(s) with Victor Wembanyama retained`;
  },
};

const NOTHING_RULE: HotSeatScenarioRule = {
  id: 'det-2023',
  label: '2023 Detroit Pistons — Start With Nothing',
  shortLabel: 'From Zero.',
  description:
    'Twelve 40-overall minimums, a clean cap sheet and every own pick: draft and spend your way to a playoff series win in four seasons.',
  corePlayers: [],
  buildThroughDraft: true,
  rebuildingGraceSeasons: 2,
  mandate: {
    kind: 'win-playoff-series',
    label: 'Win a Playoff Series From Nothing',
    description:
      'Turn a 40-overall roster into a playoff series win within four years through the draft and the cap room.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: null,
    targetSeriesWins: 1,
  },
  expectationFor(seasonIndex) {
    if (seasonIndex <= 1) {
      return {
        label: 'Survive the Bums',
        detail:
          'Twelve minimums will lose a lot. Add young talent in the draft and spend the room.',
      };
    }
    if (seasonIndex === 2) {
      return {
        label: 'First Real Pieces',
        detail:
          'Stack drafted young core pieces and show real improvement over the 40-overall year.',
      };
    }
    if (seasonIndex === 3) {
      return {
        label: 'Playoff Push',
        detail: 'Push into the playoff picture with the drafted core leading the way.',
      };
    }
    return {
      label: 'Win a Playoff Series',
      detail: 'Convert the rebuild into at least one playoff series victory.',
    };
  },
  requirementsFor(seasonIndex, _seasonsRemaining, totals) {
    if (seasonIndex <= 1) {
      return [
        requirement(
          'draft-infusion',
          'Add young talent',
          totals.totalDraftPicks >= 1 || totals.draftedYoungCoreCount >= 1,
          `${String(totals.totalDraftPicks)} draft pick(s) made by the user.`,
        ),
        requirement(
          'young-core',
          'Start a young core',
          totals.youngCoreCount >= 1 || totals.draftedYoungCoreCount >= 1,
          `${String(totals.youngCoreCount)} young core player(s), ${String(totals.draftedYoungCoreCount)} drafted by the user.`,
        ),
      ];
    }
    if (seasonIndex === 2) {
      return [
        requirement(
          'young-core',
          'Multi-player young core',
          totals.youngCoreCount >= 2 || totals.draftedYoungCoreCount >= 2,
          `${String(totals.youngCoreCount)} young core player(s), ${String(totals.draftedYoungCoreCount)} drafted by the user.`,
        ),
        requirement(
          'improvement',
          'Show improvement',
          totals.currentWins >= 26 || totals.playoffBerths >= 1,
          `${String(totals.currentWins)} wins this season.`,
        ),
      ];
    }
    if (seasonIndex === 3) {
      return [
        requirement(
          'young-core',
          'Young core intact',
          totals.youngCoreCount >= 2 || totals.draftedYoungCoreCount >= 2,
          `${String(totals.youngCoreCount)} young core player(s) on the roster.`,
        ),
        requirement(
          'playoff-push',
          'Playoff push',
          totals.playoffBerths >= 1 || totals.currentWins >= 40,
          `${String(totals.playoffBerths)} playoff berth(s), ${String(totals.currentWins)} wins this season.`,
        ),
      ];
    }
    return [
      requirement(
        'draft-foundation',
        'Draft-foundation core',
        totals.userDraftedRosterCount >= 1 || totals.draftedYoungCoreCount >= 1,
        `${String(totals.userDraftedRosterCount)} user-drafted player(s) on the roster.`,
      ),
      requirement(
        'series-win',
        'Win a playoff series',
        totals.seriesWins >= 1,
        `${String(totals.seriesWins)} playoff series win(s).`,
      ),
    ];
  },
  mandateMet(totals) {
    return (
      totals.seriesWins >= 1 &&
      (totals.userDraftedRosterCount >= 1 || totals.draftedYoungCoreCount >= 1)
    );
  },
  mandateEvidence(totals) {
    return `${String(totals.seriesWins)} playoff series win(s) with ${String(Math.max(totals.userDraftedRosterCount, totals.draftedYoungCoreCount))} drafted core piece(s)`;
  },
};

const SCENARIO_RULES: Readonly<Record<HotSeatScenarioId, HotSeatScenarioRule>> = {
  'okc-2012': OKC_RULE,
  'phi-2013': PHI_RULE,
  'bkn-2013': BKN_RULE,
  'sas-2023': SAS_RULE,
  'det-2023': NOTHING_RULE,
};

export function getHotSeatScenarioRule(scenarioId: string | undefined): HotSeatScenarioRule | null {
  if (scenarioId === undefined) return null;
  return (SCENARIO_RULES as Readonly<Record<string, HotSeatScenarioRule>>)[scenarioId] ?? null;
}

export function scenarioMandateFor(scenarioId: HotSeatScenarioId): HotSeatMandate {
  return { ...SCENARIO_RULES[scenarioId].mandate };
}

export function scenarioCoreStatus(
  rule: HotSeatScenarioRule | null,
  rosterNames: readonly string[],
): { retained: boolean; missing: string[] } {
  if (rule === null || rule.corePlayers.length === 0) return { retained: true, missing: [] };
  const normalized = rosterNames.map((name) => name.toLowerCase());
  const missing: string[] = [];
  for (const core of rule.corePlayers) {
    const present = normalized.some((name) => core.tokens.some((token) => name.includes(token)));
    if (!present) missing.push(core.label);
  }
  return { retained: missing.length === 0, missing };
}

/**
 * Whether the scenario's binding mandate can still be achieved within the
 * remaining future seasons (not counting the season just completed). Used to
 * keep early firing honest: only fire before the clock ends when there is no
 * meaningful mathematical path back into the mandate.
 */
export function scenarioMandateReachable(
  rule: HotSeatScenarioRule,
  totals: HotSeatRunTotals,
  remainingSeasons: number,
): boolean {
  if (rule.mandateMet(totals)) return true;
  if (remainingSeasons <= 0) return false;
  if (rule.corePlayers.length > 0 && !totals.coreRetained) return false;
  const mandate = rule.mandate;
  switch (mandate.kind) {
    case 'win-titles':
      return totals.titles + remainingSeasons >= (mandate.targetTitles ?? 1);
    case 'win-championship':
      return totals.titles + remainingSeasons >= 1;
    case 'win-playoff-series':
      return totals.seriesWins + remainingSeasons * 4 >= (mandate.targetSeriesWins ?? 1);
    case 'reach-finals':
      return totals.finals >= 1 || remainingSeasons >= 1;
    case 'reach-conference-finals':
      return totals.conferenceFinals >= 1 || remainingSeasons >= 1;
    case 'win-total':
      return totals.totalWins + remainingSeasons * 82 >= (mandate.targetWins ?? 0);
    case 'make-playoffs':
      return totals.playoffBerths + remainingSeasons >= (mandate.targetPlayoffs ?? 0);
  }
}
