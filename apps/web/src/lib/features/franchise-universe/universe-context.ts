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
