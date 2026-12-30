import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

export const prerender = false;

/** Rewrite was absorbed into MyNBA historical challenges. */
export function load(): never {
  redirect(302, `${resolve('/mynba')}?variant=historical`);
}
