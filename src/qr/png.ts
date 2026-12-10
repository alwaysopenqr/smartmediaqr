import type { Pixels } from "./render";

// A small PNG writer and reader (8-bit RGBA, no interlace) on the platform's
// own deflate streams, so the same code runs in Workers and in Node.

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
  return new Uint8Array(await out.arrayBuffer());
}
function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

export async function encodePng(px: Pixels): Promise<Uint8Array> {
  const stride = px.width * 4;
  const raw = new Uint8Array((stride + 1) * px.height); // filter byte 0 before each row
  for (let y = 0; y < px.height; y++) raw.set(px.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, px.width); v.setUint32(4, px.height);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit, RGBA
  const parts = [new Uint8Array(SIG), chunk("IHDR", ihdr), chunk("IDAT", await pipe(raw, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Reads PNGs of the kind encodePng writes (8-bit RGBA, filter 0, not interlaced). */
export async function decodePngPixels(png: Uint8Array): Promise<Pixels> {
  if (SIG.some((b, i) => png[i] !== b)) throw new Error("not a PNG");
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let width = 0, height = 0;
  const idat: Uint8Array[] = [];
  for (let o = 8; o < png.length; ) {
    const len = view.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const body = png.subarray(o + 8, o + 8 + len);
    if (view.getUint32(o + 8 + len) !== crc32(png.subarray(o + 4, o + 8 + len))) throw new Error(`PNG ${type} chunk is corrupt`);
    if (type === "IHDR") {
      width = view.getUint32(o + 8); height = view.getUint32(o + 12);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error("unsupported PNG kind");
    } else if (type === "IDAT") idat.push(body);
    o += 12 + len;
  }
  const joined = new Uint8Array(idat.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of idat) { joined.set(p, o); o += p.length; }
  const raw = await pipe(joined, new DecompressionStream("deflate"));
  const stride = width * 4;
  if (raw.length !== (stride + 1) * height) throw new Error("PNG size mismatch");
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    if (raw[y * (stride + 1)] !== 0) throw new Error("unsupported PNG filter");
    data.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), y * stride);
  }
  return { data, width, height };
}
