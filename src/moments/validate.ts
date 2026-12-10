import { marketById } from "./markets";
import { ACTION_KEYS, LIMITS, type Moment, type Result } from "./types";

/** Checked before anything is published. A moment that fails is not written. */
export function validateMoment(m: Moment): string[] {
  const errors: string[] = [];
  const text = (v: unknown, max: number, what: string, required = true) => {
    if (v == null || v === "") { if (required) errors.push(`${what} is missing`); return; }
    if (typeof v !== "string" || v.length > max) errors.push(`${what} must be text of at most ${max} characters`);
  };
  const link = (v: string | undefined, what: string, opts: { demo?: boolean; tel?: boolean } = {}) => {
    if (v == null) return;
    if (opts.demo && m.synthetic && /^demo:[\w ,.'-]{1,60}$/.test(v)) return;
    if (opts.tel && /^tel:\+?[0-9-]{7,20}$/.test(v)) return;
    try { const u = new URL(v); if (u.protocol !== "https:" || u.username || u.password || v.length > 2000) throw 0; } catch { errors.push(`${what} must be an https address`); }
  };
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(m.id ?? "")) errors.push("id must be 4 to 64 letters, digits, - or _");
  if (!Number.isInteger(m.version) || m.version < 1) errors.push("version must be a positive whole number");
  if (!["active", "paused", "retired"].includes(m.status)) errors.push("status is not one of active, paused, retired");
  if (!["find_nearby", "visit_featured", "shop", "book", "learn", "save"].includes(m.action)) errors.push("action is not a known type");
  text(m.label, LIMITS.label, "label");
  text(m.campaign?.title, LIMITS.name, "campaign title");
  text(m.subject?.canonical, LIMITS.name, "subject");
  if (!(m.timeRange?.startSec >= 0 && m.timeRange.endSec > m.timeRange.startSec)) errors.push("time range must start at 0 or later and end after it starts");
  link(m.evergreen?.url, "evergreen link");
  text(m.evergreen?.label, LIMITS.label, "evergreen label", !!m.evergreen);
  link(m.originalReference?.url, "original reference link");
  text(m.deal?.text, LIMITS.text, "deal text", !!m.deal);
  const markets = Object.entries(m.markets ?? {});
  if (markets.length > LIMITS.markets) errors.push(`at most ${LIMITS.markets} markets`);
  if (m.local && markets.length === 0) errors.push("a local moment needs at least one market");
  const seen = new Set<string>();
  const result = (r: Result, where: string) => {
    if (!/^[A-Za-z0-9_-]{2,40}$/.test(r.id ?? "")) errors.push(`${where}: result id is invalid`);
    if (seen.has(r.id)) errors.push(`${where}: result id ${r.id} is used twice`);
    seen.add(r.id);
    text(r.name, LIMITS.name, `${where}: name`);
    text(r.item?.name, LIMITS.name, `${where}: item`);
    text(r.item?.detail, LIMITS.text, `${where}: item detail`, false);
    text(r.source, LIMITS.name, `${where}: source`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.verifiedOn ?? "")) errors.push(`${where}: verified date must be YYYY-MM-DD`);
    try { new Intl.DateTimeFormat("en-US", { timeZone: r.timeZone }); } catch { errors.push(`${where}: unknown time zone`); }
    if (!r.photo?.palette?.every((c) => /^#[0-9a-f]{3,8}$/i.test(c))) errors.push(`${where}: photo colours must be hex`);
    for (const [k, v] of Object.entries(r.actions ?? {})) {
      if (!(ACTION_KEYS as readonly string[]).includes(k)) errors.push(`${where}: ${k} is not a known action`);
      link(v, `${where}: ${k} link`, { demo: true, tel: k === "call" });
    }
    for (const v of Object.values(r.actionLabels ?? {})) text(v, 40, `${where}: button text`);
    text(r.matchLabel, 30, `${where}: match label`, false);
    text(r.removedNote, 120, `${where}: removed note`, false);
    for (const spans of Object.values(r.hours ?? {})) for (const [o, c] of spans ?? []) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(o) || !/^([01]\d|2[0-4]):[0-5]\d$/.test(c) || o >= c) errors.push(`${where}: hours ${o} to ${c} are not valid`);
    }
  };
  for (const [id, rs] of markets) {
    if (!marketById(id)) errors.push(`market ${id} is not supported`);
    if (rs.length > LIMITS.results) errors.push(`market ${id}: at most ${LIMITS.results} results`);
    rs.forEach((r) => result(r, `${id}/${r.id}`));
  }
  (m.results ?? []).forEach((r) => result(r, `results/${r.id}`));
  if (m.sponsored) {
    text(m.sponsored.disclosure, LIMITS.text, "sponsored: the creator's disclosure");
    for (const [id, rs] of Object.entries(m.sponsored.markets ?? {})) {
      if (!marketById(id)) errors.push(`sponsored market ${id} is not supported`);
      if (rs.length > LIMITS.sponsored) errors.push(`sponsored market ${id}: at most ${LIMITS.sponsored}`);
      rs.forEach((r) => result(r, `sponsored/${id}/${r.id}`));
    }
    if ((m.sponsored.results ?? []).length > LIMITS.sponsored) errors.push(`sponsored: at most ${LIMITS.sponsored}`);
    (m.sponsored.results ?? []).forEach((r) => result(r, `sponsored/${r.id}`));
  }
  if (JSON.stringify(m).length > LIMITS.momentBytes) errors.push("the moment is too large");
  return errors;
}
