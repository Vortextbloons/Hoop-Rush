import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

export const prerender = false;

/** Rewrite was absorbed into Franchise Universe historical challenges. */
export function load(): never {
  redirect(302, `${resolve('/franchise-universe')}?variant=historical`);
}
