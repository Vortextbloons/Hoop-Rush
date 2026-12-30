export type PlayerFaceSize = 'xs' | 'sm' | 'md' | 'court' | 'xl' | 'fill';

/** Shared face-frame sizing for PlayerFace and portrait fallbacks. */
export function playerFaceSizeClass(size: PlayerFaceSize): string {
  return size === 'xs'
    ? 'h-6 w-6 rounded-full text-[11px]'
    : size === 'sm'
      ? 'h-9 w-9 rounded-md text-xs'
      : size === 'court'
        ? 'h-12 w-12 rounded-full text-xs lg:h-14 lg:w-14 lg:text-sm'
        : size === 'xl'
          ? 'h-20 w-20 rounded-2xl text-xl md:h-24 md:w-24'
          : size === 'fill'
            ? 'h-full w-full rounded-[inherit]'
            : 'h-12 w-12 rounded-lg text-sm';
}
