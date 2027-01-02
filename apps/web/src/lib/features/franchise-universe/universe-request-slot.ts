/**
 * One-shot deep-link request slot: a pending payload plus a monotonic
 * counter owned by the caller (the controller's `$state` field, bumped via
 * `onPost`). `post` stores the payload and bumps the counter so watchers
 * wake; the payload is handed out exactly once via `consumeOnce`
 * (counter-guarded, for consumers that poll on the counter) or `take`
 * (plain drain).
 */
export class UniverseRequestSlot<T> {
  readonly #onPost: () => void;
  #pending: T | null = null;
  #consumed = 0;
  #request = 0;

  constructor(onPost: () => void) {
    this.#onPost = onPost;
  }

  post(value: T): void {
    this.#pending = value;
    this.#request += 1;
    this.#onPost();
  }

  /** Returns the pending value exactly once per post; null when already consumed. */
  consumeOnce(): T | null {
    if (this.#request <= this.#consumed) return null;
    this.#consumed = this.#request;
    const value = this.#pending;
    this.#pending = null;
    return value;
  }

  /** Drains the pending value without touching the consumed counter. */
  take(): T | null {
    const value = this.#pending;
    this.#pending = null;
    return value;
  }
}
