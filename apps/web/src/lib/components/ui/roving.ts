export function nextOption(
  event: KeyboardEvent,
  options: readonly { disabled?: boolean }[],
  current: number,
) {
  const enabled = options.flatMap((option, i) => (option.disabled ? [] : [i]));
  const index = enabled.indexOf(current);
  if (index < 0) return;
  const moves: Record<string, number> = {
    ArrowRight: index + 1,
    ArrowLeft: index - 1,
    Home: 0,
    End: enabled.length - 1,
  };
  const target = moves[event.key];
  if (typeof target !== 'number') return;
  event.preventDefault();
  return enabled[(target + enabled.length) % enabled.length];
}
