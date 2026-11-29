import { loadAsset } from './index.ts';
import { portraitLibrarySchema, type PortraitLibrary } from '../portraits.ts';

export const PORTRAIT_LIBRARY_LABEL = 'Portrait library';

/** Loads the portrait manifest. Entries stay relative to the manifest's directory. */
export function loadPortraitLibrary(url: string, init?: RequestInit): Promise<PortraitLibrary> {
  return loadAsset(url, portraitLibrarySchema, PORTRAIT_LIBRARY_LABEL, undefined, init);
}
