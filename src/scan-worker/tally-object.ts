import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { bucketKey, countsAsVisit, parseKey, TALLY, type MinuteRows, type TallyPoint, type TallyRow } from "../tally/buckets";

/** One campaign's hourly counts. Written after a scan is answered; read only by the dashboard. */
export class Tally extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.storage.sql.exec("create table if not exists buckets (hour text not null, k text not null, n integer not null, primary key (hour, k))");
    ctx.storage.sql.exec("create table if not exists minutes (minute text not null, code text not null, n integer not null, primary key (minute, code))");
    ctx.storage.sql.exec("create table if not exists meta (k text primary key, v text not null)");
  }
  /** `at` is a UTC minute; its first 13 characters are the hour bucket. */
  async add(at: string, p: TallyPoint): Promise<void> {
    const sql = this.ctx.storage.sql, k = bucketKey(p), hour = at.slice(0, 13);
    if (countsAsVisit(p)) this.addMinute(at, p.code.slice(0, 12));
    const had = sql.exec("update buckets set n = n + 1 where hour = ? and k = ? returning n", hour, k).toArray().length > 0;
    if (had) return;
    const rows = Number(sql.exec("select count(*) c from buckets").one().c);
    if (rows >= TALLY.maxRowsPerCampaign) return; // full: existing buckets keep counting, new kinds are not added
    sql.exec("insert into buckets (hour, k, n) values (?, ?, 1) on conflict (hour, k) do update set n = n + 1", hour, k);
  }
  private addMinute(minute: string, code: string): void {
    const sql = this.ctx.storage.sql;
    sql.exec("insert into meta (k, v) values ('since', ?) on conflict (k) do nothing", minute);
    const had = sql.exec("update minutes set n = n + 1 where minute = ? and code = ? returning n", minute, code).toArray().length > 0;
    if (had) return;
    // About once in 200 new minutes, drop minutes older than the window.
    if (Math.random() < 0.005) sql.exec("delete from minutes where minute < ?", new Date(Date.now() - TALLY.minuteDays * 86_400_000).toISOString().slice(0, 16));
    if (Number(sql.exec("select count(*) c from minutes").one().c) >= TALLY.maxMinuteRows) return;
    sql.exec("insert into minutes (minute, code, n) values (?, ?, 1) on conflict (minute, code) do update set n = n + 1", minute, code);
  }
  async readMinutes(sinceMinute: string): Promise<MinuteRows> {
    const sql = this.ctx.storage.sql;
    const since = sql.exec("select v from meta where k = 'since'").toArray()[0]?.v;
    const rows = sql.exec("select minute, code, n from minutes where minute >= ? order by minute", sinceMinute).toArray().map((r) => ({ minute: String(r.minute), code: String(r.code), n: Number(r.n) }));
    return { since: since ? String(since) : null, rows };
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
  async minutes(campaignId: string, sinceMinute: string): Promise<MinuteRows> {
    if (!this.env.TALLY || !/^[0-9a-f-]{36}$/.test(campaignId) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(sinceMinute)) return { since: null, rows: [] };
    return this.env.TALLY.get(this.env.TALLY.idFromName(campaignId)).readMinutes(sinceMinute);
  }
}
