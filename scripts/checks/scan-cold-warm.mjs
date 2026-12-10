const B = "https://smartmediaqr-scan-staging.calm-snow-089c.workers.dev";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1 smqr-monitor";
const codes = ["/XLBtv1?geo=Irvine|CA", "/ITAtv1", "/DIYtv1", "/BKGtv1?geo=Seattle|WA", "/EVTtv1", "/Ab3dE9"];
const time = async (p) => { const s = performance.now(); const r = await fetch(B + p, { headers: { "user-agent": UA } }); await r.text(); return performance.now() - s; };
const q = (t, x) => [...t].sort((a, b) => a - b)[Math.min(t.length - 1, Math.floor(x * t.length))].toFixed(0);
const cold = []; for (const c of codes) cold.push(await time(c));
const warm = []; for (let i = 0; i < 120; i++) warm.push(await time(codes[i % codes.length]));
console.log(JSON.stringify({ cold: { n: cold.length, each: cold.map((x) => x.toFixed(0)), p50: q(cold, 0.5), max: q(cold, 1) }, warm: { n: warm.length, p50: q(warm, 0.5), p95: q(warm, 0.95), max: q(warm, 1) } }));
