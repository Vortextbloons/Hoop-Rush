/**
 * League-level presentational compositions: save/history shelves plus the
 * foundation mode placeholders (kept working, re-exported for existing
 * route imports).
 */
export { default as SaveShelf } from './SaveShelf.svelte';
export { default as HistoryList } from './HistoryList.svelte';
export type { HistoryListItem, SaveShelfItem } from './types.ts';
export { default as ModePlaceholder } from './ModePlaceholder.svelte';
export { default as UtilityPlaceholder } from './UtilityPlaceholder.svelte';
