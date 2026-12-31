import { getContext, setContext } from 'svelte';
import type { HotSeatController } from './universe-controller.svelte.js';

const HOT_SEAT_CONTROLLER = Symbol('hot-seat-controller');

export function provideHotSeatController(getController: () => HotSeatController): void {
  setContext(HOT_SEAT_CONTROLLER, getController);
}

export function useHotSeatController(): HotSeatController {
  const getController = getContext<(() => HotSeatController) | undefined>(HOT_SEAT_CONTROLLER);
  if (getController === undefined) {
    throw new Error('Hot Seat controller context is not available');
  }
  return getController();
}
