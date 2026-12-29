export class FakeWorker<TPosted = unknown> {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: TPosted[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.posted.push(message as TPosted);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: unknown): void {
    this.onmessage?.({ data: message } as MessageEvent<unknown>);
  }

  crash(event: ErrorEvent = new Event('error') as ErrorEvent): void {
    this.onerror?.(event);
  }

  asWorker(): Worker {
    return this as unknown as Worker;
  }
}
