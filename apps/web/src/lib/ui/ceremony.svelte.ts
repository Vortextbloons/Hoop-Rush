import { prefersReducedMotion } from './motion.ts';

export interface CeremonyStep {
  readonly id: string;
  /** Human label used for progress dots / screen-reader labels. */
  readonly label?: string;
  /** Per-step autoplay hold in ms. Falls back to the deck's `holdMs`. */
  readonly holdMs?: number;
}

export type CeremonyStepsSource = readonly CeremonyStep[] | (() => readonly CeremonyStep[]);

export interface CeremonyDeckOptions {
  /** Steps may be static or reactive (getter) for queues that grow over time. */
  steps: CeremonyStepsSource;
  /** Default per-step hold in ms when a step omits `holdMs` (default 5000). */
  holdMs?: number;
  /** Start autoplaying from `start()` when motion is allowed (default true). */
  autoPlay?: boolean;
  /** Override OS reduced-motion detection (useful for tests/previews). */
  reducedMotion?: boolean;
  /** `'toggle-play'` (default) or `'next'` for Space when focus is not interactive. */
  spaceAction?: 'toggle-play' | 'next' | 'none';
  /** Fired once when the deck finishes or skips to its recap/finish state. */
  onFinish?: () => void;
  /** Fired whenever the active step or step count changes. */
  onStepChange?: (index: number, step: CeremonyStep | null) => void;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, summary, label, [contenteditable], [role="button"], [role="link"], [role="textbox"], [role="slider"], [role="spinbutton"], [data-ceremony-ignore-keys]';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  return target.closest(INTERACTIVE_SELECTOR) !== null;
}

/**
 * Rune-driven slide/queue controller for ceremonies (Awards Night, Lottery
 * Stage, Draft Pick Theater). Owns index/queue stepping, per-step autoplay,
 * manual override (any manual step pauses autoplay), skip-to-recap/finish
 * state, replay, keyboard handling, timer cleanup, and reduced-motion
 * fallback (autoplay stays off, holds are step-driven).
 *
 * Call during component initialisation; the autoplay timer is an `$effect`
 * so it is cleared automatically when the component is destroyed.
 */
export function useCeremonyDeck(options: CeremonyDeckOptions) {
  const reducedMotion = options.reducedMotion ?? prefersReducedMotion();
  const readSteps = (): readonly CeremonyStep[] =>
    typeof options.steps === 'function' ? options.steps() : options.steps;

  let index = $state(0);
  let finished = $state(false);
  let playing = $state(false);

  const steps = $derived(readSteps());
  const total = $derived(steps.length);
  const current = $derived(steps[index] ?? null);
  const isFirst = $derived(index <= 0);
  const isLast = $derived(total > 0 && index >= total - 1);
  const isFinished = $derived(finished);
  const isPlaying = $derived(playing && !finished && !reducedMotion && total > 0);

  let notifiedKey = '';

  $effect(() => {
    const key = `${String(index)}:${current?.id ?? ''}:${String(total)}:${finished ? '1' : '0'}`;
    if (key === notifiedKey) return;
    notifiedKey = key;
    options.onStepChange?.(index, current);
  });

  $effect(() => {
    if (total > 0 && index > total - 1) {
      index = total - 1;
    }
  });

  $effect(() => {
    if (!playing || finished || reducedMotion || total === 0) return;
    const step = current;
    if (step === null) return;
    const hold = step.holdMs ?? options.holdMs ?? 5000;
    if (hold <= 0) return;
    const lastIndex = total - 1;
    const timer = setTimeout(() => {
      if (index >= lastIndex) {
        finish();
      } else {
        index += 1;
      }
    }, hold);
    return () => clearTimeout(timer);
  });

  function finish(): void {
    if (finished) return;
    playing = false;
    finished = true;
    options.onFinish?.();
  }

  function pause(): void {
    playing = false;
  }

  function play(): void {
    if (reducedMotion || finished || total === 0) return;
    playing = true;
  }

  function togglePlay(): void {
    if (playing) pause();
    else play();
  }

  function start(startOptions: { index?: number; autoPlay?: boolean } = {}): void {
    finished = false;
    index = clamp(startOptions.index ?? 0, 0, Math.max(total - 1, 0));
    const shouldAutoPlay = startOptions.autoPlay ?? options.autoPlay ?? true;
    playing = shouldAutoPlay && !reducedMotion && total > 0;
  }

  function replay(): void {
    start({ index: 0, autoPlay: true });
  }

  function reset(): void {
    playing = false;
    finished = false;
    index = 0;
  }

  function next(): void {
    if (finished || total === 0) return;
    playing = false;
    if (index >= total - 1) {
      finish();
      return;
    }
    index += 1;
  }

  function prev(): void {
    if (total === 0 || index <= 0) return;
    playing = false;
    finished = false;
    index -= 1;
  }

  function goTo(target: number): void {
    if (total === 0) return;
    const nextIndex = clamp(target, 0, total - 1);
    playing = false;
    finished = false;
    index = nextIndex;
  }

  function skipToRecap(): void {
    playing = false;
    finish();
  }

  function dispose(): void {
    playing = false;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (isInteractiveTarget(event.target)) return;
    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        next();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        prev();
        break;
      case 'Home':
        event.preventDefault();
        goTo(0);
        break;
      case 'End':
        event.preventDefault();
        goTo(total - 1);
        break;
      case ' ':
      case 'Spacebar': {
        const action = options.spaceAction ?? 'toggle-play';
        if (action === 'none') break;
        event.preventDefault();
        if (action === 'next') next();
        else togglePlay();
        break;
      }
      default:
        break;
    }
  }

  return {
    get index() {
      return index;
    },
    get steps() {
      return steps;
    },
    get total() {
      return total;
    },
    get current() {
      return current;
    },
    get isFirst() {
      return isFirst;
    },
    get isLast() {
      return isLast;
    },
    get isFinished() {
      return isFinished;
    },
    get isPlaying() {
      return isPlaying;
    },
    get reducedMotion() {
      return reducedMotion;
    },
    start,
    replay,
    reset,
    next,
    prev,
    goTo,
    play,
    pause,
    togglePlay,
    skipToRecap,
    dispose,
    handleKeydown,
  };
}

export type CeremonyDeck = ReturnType<typeof useCeremonyDeck>;
