import type { HotSeatCommand, HotSeatPhase, HotSeatState } from '@hoop-rush/data-contracts';

export type HotSeatWorkspaceSection = 'trade' | 'transition' | 'assets';
export type HotSeatPrimaryActionKind =
  'regular-season' | 'playoffs' | 'draft' | 'offseason' | 'progression' | 'next-season';

export interface HotSeatPhaseDescriptor {
  readonly id: HotSeatPhase;
  readonly label: string;
  readonly stepLabel: string;
  readonly next: HotSeatPhase | null;
  readonly primaryAction: HotSeatPrimaryActionKind;
  readonly defaultFrontOfficeSection: HotSeatWorkspaceSection;
  readonly commands: readonly HotSeatCommand['type'][];
}

const ROSTER_COMMANDS = [
  'set-hot-seat-rotation',
  'set-hot-seat-coaching',
  'set-hot-seat-health-settings',
  'set-hot-seat-rest',
] as const;
const TRADE_COMMANDS = [
  'execute-hot-seat-trade',
  'respond-hot-seat-incoming-offer',
  'edit-hot-seat-incoming-offer',
] as const;
const ROSTER_MOVE_COMMANDS = [
  'waive-hot-seat-player',
  'sign-hot-seat-free-agent',
  'convert-hot-seat-roster-slot',
] as const;
const AUTOMATION_COMMANDS = ['set-hot-seat-automation-settings'] as const;

export const HOT_SEAT_PHASE_DESCRIPTORS: readonly HotSeatPhaseDescriptor[] = [
  {
    id: 'regular-season',
    label: 'Regular season',
    stepLabel: 'Season',
    next: 'playoffs',
    primaryAction: 'regular-season',
    defaultFrontOfficeSection: 'trade',
    commands: [
      'advance-hot-seat-regular',
      ...TRADE_COMMANDS,
      ...ROSTER_COMMANDS,
      ...ROSTER_MOVE_COMMANDS,
      ...AUTOMATION_COMMANDS,
    ],
  },
  {
    id: 'playoffs',
    label: 'Playoffs',
    stepLabel: 'Playoffs',
    next: 'lottery-and-draft',
    primaryAction: 'playoffs',
    defaultFrontOfficeSection: 'assets',
    commands: ['advance-hot-seat-playoffs', ...ROSTER_COMMANDS, ...AUTOMATION_COMMANDS],
  },
  {
    id: 'lottery-and-draft',
    label: 'Lottery & Draft',
    stepLabel: 'Draft',
    next: 'options-extensions-fa',
    primaryAction: 'draft',
    defaultFrontOfficeSection: 'transition',
    commands: [
      'run-hot-seat-draft',
      'make-hot-seat-draft-pick',
      'reveal-hot-seat-lottery',
      'scout-hot-seat-prospect',
      'simulate-hot-seat-draft-picks',
      'execute-hot-seat-draft-trade',
      'invite-hot-seat-summer-league',
      'sign-hot-seat-udfa',
      ...ROSTER_COMMANDS,
      ...AUTOMATION_COMMANDS,
    ],
  },
  {
    id: 'options-extensions-fa',
    label: 'Offseason',
    stepLabel: 'Offseason',
    next: 'progression-and-retirements',
    primaryAction: 'offseason',
    defaultFrontOfficeSection: 'transition',
    commands: [
      'advance-hot-seat-offseason',
      'start-hot-seat-offseason',
      'decide-hot-seat-option',
      'offer-hot-seat-extension',
      'submit-hot-seat-free-agent-bid',
      'withdraw-hot-seat-free-agent-bid',
      'meet-hot-seat-free-agent',
      'advance-hot-seat-free-agency-day',
      'execute-hot-seat-sign-and-trade',
      'advance-hot-seat-offseason-step',
      'set-hot-seat-offseason-delegation',
      ...TRADE_COMMANDS,
      ...ROSTER_COMMANDS,
      ...ROSTER_MOVE_COMMANDS,
      ...AUTOMATION_COMMANDS,
    ],
  },
  {
    id: 'progression-and-retirements',
    label: 'Progression',
    stepLabel: 'Progress',
    next: 'next-season-setup',
    primaryAction: 'progression',
    defaultFrontOfficeSection: 'transition',
    commands: ['advance-hot-seat-progression', ...ROSTER_COMMANDS, ...AUTOMATION_COMMANDS],
  },
  {
    id: 'next-season-setup',
    label: 'Next season',
    stepLabel: 'Roll',
    next: 'regular-season',
    primaryAction: 'next-season',
    defaultFrontOfficeSection: 'transition',
    commands: ['advance-hot-seat-next-season', ...ROSTER_COMMANDS, ...AUTOMATION_COMMANDS],
  },
];

const DESCRIPTOR_BY_PHASE = new Map(
  HOT_SEAT_PHASE_DESCRIPTORS.map((descriptor) => [descriptor.id, descriptor] as const),
);

export function hotSeatPhaseDescriptor(phase: HotSeatPhase): HotSeatPhaseDescriptor {
  const descriptor = DESCRIPTOR_BY_PHASE.get(phase);
  if (descriptor === undefined) throw new Error(`unknown Hot Seat phase: ${phase}`);
  return descriptor;
}

export function phaseLabel(phase: HotSeatPhase): string {
  return hotSeatPhaseDescriptor(phase).label;
}

export interface HotSeatPhaseStep {
  readonly id: string;
  readonly label: string;
  readonly state: 'complete' | 'current' | 'upcoming';
}

function stepsFor(
  phases: readonly HotSeatPhase[],
  current: HotSeatPhase,
): readonly HotSeatPhaseStep[] {
  const currentIndex = phases.indexOf(current);
  return phases.map((phase, index) => ({
    id: phase,
    label: hotSeatPhaseDescriptor(phase).stepLabel,
    state:
      currentIndex < 0
        ? 'upcoming'
        : index < currentIndex
          ? 'complete'
          : index === currentIndex
            ? 'current'
            : 'upcoming',
  }));
}

const SEASON_LOOP_PHASES: readonly HotSeatPhase[] = [
  'regular-season',
  'playoffs',
  'lottery-and-draft',
  'options-extensions-fa',
  'progression-and-retirements',
  'next-season-setup',
];

const TRANSITION_PHASES: readonly HotSeatPhase[] = [
  'lottery-and-draft',
  'options-extensions-fa',
  'progression-and-retirements',
  'next-season-setup',
];

export function seasonLoopSteps(phase: HotSeatPhase): readonly HotSeatPhaseStep[] {
  return stepsFor(SEASON_LOOP_PHASES, phase);
}

export function seasonTransitionSteps(phase: HotSeatPhase): readonly HotSeatPhaseStep[] {
  return stepsFor(TRANSITION_PHASES, phase);
}

export function defaultFrontOfficeSectionFor(
  state: Pick<HotSeatState, 'phase' | 'season' | 'header'>,
): HotSeatWorkspaceSection {
  const descriptor = hotSeatPhaseDescriptor(state.phase);
  if (state.phase === 'regular-season') {
    return state.season.completedRegularSlots < state.header.tradeDeadlineSlot ? 'trade' : 'assets';
  }
  return descriptor.defaultFrontOfficeSection;
}

export function hotSeatPhaseCommands(phase: HotSeatPhase): readonly HotSeatCommand['type'][] {
  return hotSeatPhaseDescriptor(phase).commands;
}
