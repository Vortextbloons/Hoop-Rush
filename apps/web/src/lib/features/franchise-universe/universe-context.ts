import { getContext, setContext } from 'svelte';
import type { UniverseController } from './universe-controller.svelte.js';

const UNIVERSE_CONTROLLER = Symbol('hot-seat-controller');

export function provideUniverseController(getController: () => UniverseController): void {
  setContext(UNIVERSE_CONTROLLER, getController);
}

export function useUniverseController(): UniverseController {
  const getController = getContext<(() => UniverseController) | undefined>(UNIVERSE_CONTROLLER);
  if (getController === undefined) {
    throw new Error('Franchise Universe controller context is not available');
  }
  return getController();
}

/**
 * Transitional alias while the web OverviewStakes variant file (owned by
 * the FU-improvements thread) still references the old name. Remove once
 * that file adopts useUniverseController.
 *
 * @deprecated Use useUniverseController.
 */
export const useHotSeatController = useUniverseController;
