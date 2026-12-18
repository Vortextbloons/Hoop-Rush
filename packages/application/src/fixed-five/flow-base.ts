import type { FixedFiveFlowContext } from './session.ts';

export class FixedFiveFlowBase<
  TDeps extends { roomId: string },
  THost extends { context(): FixedFiveFlowContext },
> {
  protected readonly deps: TDeps;
  protected readonly host: THost;

  constructor(deps: TDeps, host: THost) {
    this.deps = deps;
    this.host = host;
  }

  protected get roomId(): string {
    return this.deps.roomId;
  }

  protected get room() {
    return this.host.context().room;
  }

  protected get assets() {
    return this.host.context().assets;
  }

  protected get commands() {
    return this.host.context().commands;
  }

  protected get selfId() {
    return this.host.context().selfId;
  }

  protected get phase() {
    return this.host.context().phase;
  }
}
