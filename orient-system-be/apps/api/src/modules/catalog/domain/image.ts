import type { MediaAsset } from "./models.ts";

export type ImageInfo = Pick<MediaAsset, "contentType" | "sizeBytes"> & {
  sha256: string;
};
export type StoredImage = ImageInfo & { key: string; generation: string };

export function imageUrl(origin: string, key: string) {
  return origin + "/api/v1/public/media/" + key;
}

function tag(bytes: Uint8Array, offset: number, marker: string) {
  for (let i = 0; i < marker.length; i++)
    if (bytes[offset + i] !== marker.charCodeAt(i)) return false;
  return true;
}

function png(bytes: Uint8Array, view: DataView) {
  // IHDR, one or more data chunks, terminal IEND. Skip the chunk CRCs.
  if (
    bytes.length < 58 ||
    view.getUint32(8) !== 13 ||
    !tag(bytes, 12, "IHDR") ||
    !view.getUint32(16) ||
    !view.getUint32(20) ||
    bytes[26] ||
    bytes[27] ||
    bytes[28] > 1
  )
    return false;
  const depth = bytes[24],
    color = bytes[25];
  if (
    ![0, 2, 3, 4, 6].includes(color) ||
    ![1, 2, 4, 8, 16].includes(depth) ||
    (depth < 8 && color !== 0 && color !== 3) ||
    (depth === 16 && color === 3)
  )
    return false;
  let data = false;
  for (let p = 33; p + 12 <= bytes.length;) {
    const size = view.getUint32(p);
    if (tag(bytes, p + 4, "IDAT") && size > 0) data = true;
    if (tag(bytes, p + 4, "IEND"))
      return data && size === 0 && p + 12 === bytes.length;
    p += size + 12;
  }
  return false;
}

// A WebP frame can be top level or nested once in an animation frame (ANMF).
function webpChunks(
  bytes: Uint8Array,
  view: DataView,
  offset: number,
  end: number,
  nested = false,
): boolean {
  let frame = false;
  let animated = false;
  for (let p = offset; p + 8 <= end;) {
    const size = view.getUint32(p + 4, true),
      start = p + 8;
    const next = start + size + (size % 2);
    if (next > end) return false;
    if (tag(bytes, p, "VP8L")) {
      if (size <= 5 || bytes[start] !== 0x2f || bytes[start + 4] >= 32)
        return false;
      frame = true;
    } else if (tag(bytes, p, "VP8 ")) {
      if (
        size <= 10 ||
        !tag(bytes, start + 3, "\x9d\x01\x2a") ||
        !(view.getUint16(start + 6, true) & 0x3fff) ||
        !(view.getUint16(start + 8, true) & 0x3fff)
      )
        return false;
      frame = true;
    } else if (tag(bytes, p, "VP8X")) {
      if (nested || p !== offset || size !== 10) return false;
      animated = !!(bytes[start] & 2);
    } else if (tag(bytes, p, "ANMF")) {
      if (
        !animated ||
        size <= 16 ||
        !webpChunks(bytes, view, start + 16, start + size, true)
      )
        return false;
      frame = true;
    }
    if (next === end) return frame;
    p = next;
  }
  return false;
}

function jpeg(bytes: Uint8Array, view: DataView) {
  const end = bytes.length - 2;
  if (!tag(bytes, end, "\xff\xd9")) return false;
  let frame = false;
  for (let p = 2; p + 4 < end;) {
    if (bytes[p++] !== 255) return false;
    while (bytes[p] === 255) p++;
    if (p + 3 >= end) return false;
    const marker = bytes[p++];
    const size = view.getUint16(p);
    if (size < 2 || p + size >= end) return false;
    // Start of frame with dimensions and a complete component table.
    if (
      marker >= 0xc0 &&
      marker <= 0xc3 &&
      size >= 11 &&
      size === 8 + 3 * bytes[p + 7] &&
      view.getUint16(p + 3) > 0 &&
      view.getUint16(p + 5) > 0
    )
      frame = true;
    // First start of scan must be followed by image data before EOI.
    if (marker === 0xda)
      return frame && size >= 8 && size === 6 + 2 * bytes[p + 2];
    p += size;
  }
  return false;
}

// Structural checks only. Never decompress attacker-controlled pixel data.
export function imageType(bytes: Uint8Array): MediaAsset["contentType"] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (tag(bytes, 0, "\x89PNG\r\n\x1a\n") && png(bytes, view))
    return "image/png";
  if (tag(bytes, 0, "\xff\xd8") && jpeg(bytes, view)) return "image/jpeg";
  if (
    tag(bytes, 0, "RIFF") &&
    tag(bytes, 8, "WEBP") &&
    view.getUint32(4, true) === bytes.length - 8 &&
    webpChunks(bytes, view, 12, bytes.length)
  )
    return "image/webp";
  return null;
}
