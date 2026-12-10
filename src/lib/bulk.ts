// Many placements from one CSV: a 12-station TV buy, 40 billboard faces.
// Reading the file is pure and all-or-nothing: one bad row and nothing is created.
import { splitCsvLine } from "./airings";
import type { MediaProfile } from "../qr/matrix";
import { InputError, MEDIA_FIELDS, MEDIA_LABEL } from "./domain";

export const BULK = { maxRows: 200, maxBytes: 100_000, batch: 8 };
export interface BulkRow { name: string; media: MediaProfile; details: Record<string, string> }
export interface BulkPlan { rows: BulkRow[]; ignoredColumns: string[]; counts: { media: MediaProfile; label: string; n: number }[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const NAME = /^(name|placement|placement_name)$/, MEDIA_COL = /^(media|medium|type|placement_type)$/;
const MEDIA_WORD: Record<string, MediaProfile> = { tv: "tv", television: "tv", print: "print", magazine: "print", newspaper: "print", ooh: "ooh", billboard: "ooh", outdoor: "ooh", out_of_home: "ooh", billboard_ooh: "ooh", other: "other" };
const EXTRA: Record<string, string> = { network: "station", station: "station", length: "spot_length", spot: "spot_length", flight_dates: "flight", on_sale_date: "on_sale", page: "position", size: "ad_size", lat_lng: "latlng", latitude_longitude: "latlng", face: "location" };

/** Column heading (normalised) to detail key. A heading matches a field's key or its label on the form. */
function columnKeys(): Map<string, string> {
  const m = new Map<string, string>(Object.entries(EXTRA));
  for (const fields of Object.values(MEDIA_FIELDS)) for (const f of fields) { m.set(norm(f.key), f.key); m.set(norm(f.label), f.key); }
  return m;
}

export const bulkKey = (media: string, name: string) => `${media}|${name.trim().toLowerCase()}`;

/**
 * Reads a CSV (commas or tabs, first row names the columns). Needs a "name"
 * column; "media" is needed unless `defaultMedia` says what every row is.
 */
export function parseBulkPlacements(text: string, defaultMedia?: MediaProfile | null): BulkPlan {
  if (typeof text !== "string" || !text.trim()) throw new InputError("Paste the list or choose a CSV file.");
  if (text.length > BULK.maxBytes) throw new InputError(`That file is too large. Upload up to ${BULK.maxRows} placements at a time.`);
  // No trim before splitting: a tab-separated row may end in empty cells.
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  // A sheet pasted from a spreadsheet is tab-separated and may hold commas inside cells.
  const delim = lines[0]!.includes("\t") ? "\t" : ",";
  const head = splitCsvLine(lines[0]!, delim), keys = columnKeys();
  const nameCol = head.findIndex((h) => NAME.test(norm(h))), mediaCol = head.findIndex((h) => MEDIA_COL.test(norm(h)));
  if (nameCol < 0) throw new InputError('The first row must name the columns, and one of them must be "name".');
  if (mediaCol < 0 && !defaultMedia) throw new InputError('Add a "media" column (TV, print, billboard or other), or choose one kind for every row.');
  const detailCols = head.map((h, i) => (i === nameCol || i === mediaCol ? null : keys.get(norm(h)) ?? null));
  const ignoredColumns = head.filter((h, i) => i !== nameCol && i !== mediaCol && !detailCols[i] && h);
  const body = lines.slice(1);
  if (!body.length) throw new InputError("The file has a header but no placements.");
  if (body.length > BULK.maxRows) throw new InputError(`That file has more than ${BULK.maxRows} placements. Split it and upload each part.`);
  const rows: BulkRow[] = [], problems: string[] = [], seen = new Set<string>();
  body.forEach((line, i) => {
    const cells = splitCsvLine(line, delim), n = i + 2, name = (cells[nameCol] ?? "").slice(0, 160).trim();
    const word = mediaCol >= 0 ? norm(cells[mediaCol] ?? "") : "";
    const media = word ? MEDIA_WORD[word] : defaultMedia ?? undefined;
    if (!name) return void problems.push(`Row ${n} has no name.`);
    if (!media) return void problems.push(word ? `Row ${n}: "${(cells[mediaCol] ?? "").slice(0, 40)}" is not TV, print, billboard or other.` : `Row ${n} has no media.`);
    const key = bulkKey(media, name);
    if (seen.has(key)) return void problems.push(`Row ${n} repeats "${name.slice(0, 60)}".`);
    seen.add(key);
    const allowed = new Set(MEDIA_FIELDS[media].map((f) => f.key)), details: Record<string, string> = {};
    detailCols.forEach((k, c) => { const v = (cells[c] ?? "").slice(0, 200).trim(); if (k && v && allowed.has(k)) details[k] = v; });
    rows.push({ name, media, details });
  });
  if (problems.length) throw new InputError(`${problems.slice(0, 5).join(" ")}${problems.length > 5 ? ` And ${problems.length - 5} more.` : ""} Nothing was created.`);
  const counts = (Object.keys(MEDIA_LABEL) as MediaProfile[]).map((media) => ({ media, label: MEDIA_LABEL[media], n: rows.filter((r) => r.media === media).length })).filter((c) => c.n > 0);
  return { rows, ignoredColumns, counts };
}
