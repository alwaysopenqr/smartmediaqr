import { DurableObject } from "cloudflare:workers";
import { applyCommand, EMPTY, type LiveState } from "../live/state";

export class LiveChannel extends DurableObject {
  private async load(): Promise<LiveState> { return (await this.ctx.storage.get<LiveState>("s")) ?? EMPTY; }
  async read(): Promise<LiveState> { return this.load(); }
  /** One command at a time: a Durable Object runs these in order, so two operators cannot both win. */
  async command(input: unknown) {
    const res = applyCommand(await this.load(), input, Date.now());
    if (res.ok) await this.ctx.storage.put("s", res.state);
    return res;
  }
}

