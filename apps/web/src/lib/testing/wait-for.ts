export async function waitFor(callback: () => void | Promise<void>): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    try {
      await callback();
      return;
    } catch (error) {
      lastError = error;
      await Promise.resolve();
    }
  }
  throw lastError;
}
