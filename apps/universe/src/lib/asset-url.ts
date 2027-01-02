import { asset } from '$app/paths';
import type { AssetPath } from '$app/types';

/** Resolve a staged static asset path (with or without a leading slash). */
export function staticAsset(url: string): string {
  return asset(url.replace(/^\//, '') as AssetPath);
}
