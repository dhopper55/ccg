// Image dimensions from the first bytes of a JPEG / PNG / WebP / GIF, for eBay's photo rule:
// eBay refuses a listing when any photo is under 500 px on its longest side ("Picture Policy",
// seen 2026-12-04 on pedals with 450x450 and 202x202 photos). Only the start of each file is
// fetched (Range request), which is enough for every format here.

import type { Env } from '../env.js';

export type ImageSize = { width: number; height: number };

function readJpeg(b: Uint8Array): ImageSize | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const marker = b[i + 1];
    // SOF0..SOF15, except DHT (C4), JPG (C8), DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    const length = (b[i + 2] << 8) | b[i + 3];
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

export function readImageSize(b: Uint8Array): ImageSize | null {
  if (b.length < 30) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return readJpeg(b);
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
  const riff = String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
  if (riff) {
    const chunk = String.fromCharCode(...b.slice(12, 16));
    if (chunk === 'VP8X') return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (chunk === 'VP8L') {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8 ') return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  return null;
}

// null when the size can't be read (the photo is then kept — eBay has the final say).
// Our own /api/img/<key> photos are read straight from R2: a Worker fetching its own site
// doesn't come back through the route (the filter silently kept every photo, 2026-12-04).
export async function fetchImageSize(url: string, env?: Env): Promise<ImageSize | null> {
  try {
    const parsed = new URL(url);
    if (env?.CUSTOM_ITEMS_BUCKET && parsed.pathname.startsWith('/api/img/')) {
      const key = decodeURIComponent(parsed.pathname.slice('/api/img/'.length));
      const object = await env.CUSTOM_ITEMS_BUCKET.get(key, { range: { offset: 0, length: 131072 } });
      if (!object) return null;
      return readImageSize(new Uint8Array(await object.arrayBuffer()));
    }
  } catch {
    // fall through to a normal fetch
  }
  try {
    const response = await fetch(url, { headers: { Range: 'bytes=0-131071' } });
    if (!response.ok && response.status !== 206) return null;
    const buffer = new Uint8Array(await response.arrayBuffer());
    return readImageSize(buffer.slice(0, 131072));
  } catch {
    return null;
  }
}
