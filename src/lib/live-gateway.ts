import type { LiveGateway, OperatorLive } from "./service";

/**
 * Reaches a live channel on the scan Worker over its own routes. `send` is
 * the service binding's fetch on a deployed Worker (two Workers on one
 * account cannot call each other's public address) and plain fetch elsewhere.
 * The write key goes in the Authorization header, never in a URL.
 */
export function httpLiveGateway(send: (req: Request) => Promise<Response>, base: string): LiveGateway {
  const url = (id: string) => `${base.replace(/\/$/, "")}/live/c/${id}`;
  const auth = (key: string) => ({ authorization: `Bearer ${key}` });
  return {
    async read(channelId, writeKey) {
      const res = await send(new Request(url(channelId), { headers: auth(writeKey) }));
      if (!res.ok) throw new Error(`live read ${res.status}`);
      return (await res.json()) as OperatorLive;
    },
    async command(channelId, writeKey, body) {
      const res = await send(new Request(url(channelId), { method: "POST", headers: { ...auth(writeKey), "content-type": "application/json" }, body: JSON.stringify(body) }));
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; state?: OperatorLive } | null;
      // 409 (someone acted first) and 422 (refused) both carry the true state; anything else is a failure to reach the channel.
      if (!j?.state || ![200, 409, 422].includes(res.status)) throw new Error(`live command ${res.status}`);
      return { ok: res.status === 200, conflict: res.status === 409, error: j.error, state: j.state };
    },
  };
}
