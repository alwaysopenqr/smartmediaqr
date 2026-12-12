// Measures the scan path from wherever this runs: time to the full response, per kind of code, interleaved
// so a drifting network affects every kind alike. Usage: bun scripts/perf/scan-speed.ts <scan base url> <rounds> <label=path>...
// It measures this machine's network too. It is not a phone on 4G; say so when quoting the numbers.
const [base, roundsArg, ...targets] = process.argv.slice(2);
if (!base || !targets.length) { console.error("usage: scan-speed.ts <base> <rounds> label=/path ..."); process.exit(2); }
const rounds = Number(roundsArg) || 60;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1 smqr-perf";
const kinds = targets.map((t) => { const i = t.indexOf("="); return { label: t.slice(0, i), path: t.slice(i + 1), ms: [] as number[], status: new Set<number>(), bytes: 0, timing: new Set<string>() }; });
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!; };
for (const k of kinds) await (await fetch(base + k.path, { headers: { "user-agent": UA }, redirect: "manual" })).arrayBuffer(); // warm the connection and the stores
for (let i = 0; i < rounds; i++) for (const k of kinds) {
  const t0 = performance.now();
  const r = await fetch(base + k.path, { headers: { "user-agent": UA }, redirect: "manual" });
  const body = await r.arrayBuffer();
  k.ms.push(performance.now() - t0); k.status.add(r.status); k.bytes = body.byteLength;
  const st = r.headers.get("server-timing"); if (st) k.timing.add(st.replace(/[\d.]+/g, "n"));
}
console.log(`${rounds} rounds, interleaved, one warm-up each, from ${process.env.SMQR_PERF_FROM ?? "this machine"}`);
console.log("kind".padEnd(16), "status".padEnd(8), "bytes".padStart(7), "p50".padStart(6), "p95".padStart(6), "max".padStart(6));
for (const k of kinds) console.log(k.label.padEnd(16), [...k.status].join(",").padEnd(8), String(k.bytes).padStart(7), pct(k.ms, 50).toFixed(0).padStart(6), pct(k.ms, 95).toFixed(0).padStart(6), Math.max(...k.ms).toFixed(0).padStart(6));
export {};
