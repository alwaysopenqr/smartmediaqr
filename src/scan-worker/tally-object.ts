import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { bucketKey, parseKey, TALLY, type TallyPoint, type TallyRow } from "../tally/buckets";

/** One campaign's hourly counts. Written after a scan is answered; read only by the dashboard. */
export class Tally extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.storage.sql.exec("create table if not exists buckets (hour text not null, k text not null, n integer not null, primary key (hour, k))");
  }
  async add(hour: string, p: TallyPoint): Promise<void> {
    const sql = this.ctx.storage.sql, k = bucketKey(p);
    const had = sql.exec("update buckets set n = n + 1 where hour = ? and k = ? returning n", hour, k).toArray().length > 0;
    if (had) return;
    const rows = Number(sql.exec("select count(*) c from buckets").one().c);
    if (rows >= TALLY.maxRowsPerCampaign) return; // full: existing buckets keep counting, new kinds are not added
    sql.exec("insert into buckets (hour, k, n) values (?, ?, 1) on conflict (hour, k) do update set n = n + 1", hour, k);
  }
  async read(sinceHour: string): Promise<TallyRow[]> {
    const out: TallyRow[] = [];
    for (const r of this.ctx.storage.sql.exec("select hour, k, n from buckets where hour >= ? order by hour", sinceHour)) {
      const row = parseKey(String(r.hour), String(r.k), Number(r.n));
      if (row) out.push(row);
    }
    return out;
  }
}

/**
 * Reached only over a service binding from the app Worker (never from the
 * internet): the dashboard checks who is asking before it calls this.
 */
export class Internal extends WorkerEntrypoint<{ TALLY?: DurableObjectNamespace<Tally> }> {
  async tally(campaignId: string, sinceHour: string): Promise<TallyRow[]> {
    if (!this.env.TALLY || !/^[0-9a-f-]{36}$/.test(campaignId) || !/^\d{4}-\d\d-\d\dT\d\d$/.test(sinceHour)) return [];
    return this.env.TALLY.get(this.env.TALLY.idFromName(campaignId)).read(sinceHour);
  }
}
