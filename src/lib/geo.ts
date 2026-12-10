// Billboard faces by position, without a base map: enough to see which side
// of town the scans come from. No tile provider, no outside request.

export interface LatLng { lat: number; lng: number }

/** "33.6846, -117.8265" (comma, space or semicolon between). Null when it is not a place on Earth. */
export function parseLatLng(input: string | undefined | null): LatLng | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(input ?? "");
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null;
}

const KM_PER_DEG = 111.32;

/**
 * Places points in a W x H box, north up, true to shape at their latitude
 * (east-west shrunk by cos(latitude)). Returns pixel positions and how many
 * kilometres one pixel covers, for a scale bar.
 */
export function layoutPoints(points: LatLng[], W: number, H: number, pad: number): { xy: { x: number; y: number }[]; kmPerPx: number } {
  if (!points.length) return { xy: [], kmPerPx: 0 };
  const midLat = (Math.min(...points.map((p) => p.lat)) + Math.max(...points.map((p) => p.lat))) / 2, k = Math.cos((midLat * Math.PI) / 180);
  const xs = points.map((p) => p.lng * k * KM_PER_DEG), ys = points.map((p) => p.lat * KM_PER_DEG);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  // Never zoom in past about half a kilometre across: faces a street apart should look close.
  const spanX = Math.max(0.5, Math.max(...xs) - Math.min(...xs)), spanY = Math.max(0.5, Math.max(...ys) - Math.min(...ys));
  const kmPerPx = Math.max(spanX / (W - 2 * pad), spanY / (H - 2 * pad));
  return { xy: points.map((_, i) => ({ x: W / 2 + (xs[i]! - cx) / kmPerPx, y: H / 2 - (ys[i]! - cy) / kmPerPx })), kmPerPx };
}

/** A round length for a scale bar no wider than `maxPx`, in miles or kilometres. */
export function scaleBar(kmPerPx: number, maxPx: number, unit: "mi" | "km"): { px: number; label: string } {
  const per = unit === "mi" ? kmPerPx / 1.609344 : kmPerPx, max = per * maxPx;
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500];
  const pick = [...steps].reverse().find((s) => s <= max) ?? steps[0]!;
  return { px: pick / per, label: `${pick} ${unit}` };
}
