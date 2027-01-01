import {
  maxImageSide,
  maxImagePixels,
} from "../../../../../../packages/catalog/values.ts";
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

// Only multiply bounded positive integers, even for 32-bit PNG fields.
function validSize(width: number, height: number) {
  return (
    width > 0 &&
    width <= maxImageSide &&
    height > 0 &&
    height <= maxImageSide &&
    width * height <= maxImagePixels
  );
}

function png(bytes: Uint8Array, view: DataView) {
  // IHDR, one or more data chunks, terminal IEND. Skip the chunk CRCs.
  if (
    bytes.length < 58 ||
    view.getUint32(8) !== 13 ||
    !tag(bytes, 12, "IHDR") ||
    !validSize(view.getUint32(16), view.getUint32(20)) ||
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
  let palette = false;
  let data = false;
  let dataStarted = false;
  let dataEnded = false;
  for (let p = 33; p + 12 <= bytes.length;) {
    const size = view.getUint32(p);
    const next = p + size + 12;
    if (next > bytes.length) return false;
    const type = p + 4;
    for (let i = type; i < type + 4; i++) {
      const letter = bytes[i] | 0x20;
      if (letter < 97 || letter > 122) return false;
    }
    if (tag(bytes, type, "IDAT")) {
      dataStarted = true;
      if (dataEnded || (color === 3 && !palette)) return false;
      if (size) data = true;
    } else {
      if (dataStarted) dataEnded = true;
      if (tag(bytes, type, "IEND"))
        return data && size === 0 && next === bytes.length;
      if (tag(bytes, type, "PLTE")) {
        if (
          palette ||
          dataStarted ||
          color === 0 ||
          color === 4 ||
          !size ||
          size % 3 ||
          size > 768 ||
          (color === 3 && size > 3 * 2 ** depth)
        )
          return false;
        palette = true;
      } else if (
        // Reject duplicate IHDR and other unknown critical chunks, plus APNG
        // chunks even when the animation control chunk is missing.
        !(bytes[type] & 0x20) ||
        tag(bytes, type, "acTL") ||
        tag(bytes, type, "fcTL") ||
        tag(bytes, type, "fdAT")
      )
        return false;
    }
    p = next;
  }
  return false;
}

function uint24(view: DataView, offset: number) {
  return view.getUint16(offset, true) + view.getUint8(offset + 2) * 65536;
}

function webp(bytes: Uint8Array, view: DataView) {
  let canvas: { width: number; height: number; alpha: boolean } | undefined;
  let alpha = false;
  let frame = false;
  for (let p = 12; p + 8 <= bytes.length;) {
    const size = view.getUint32(p + 4, true),
      start = p + 8;
    const next = start + size + (size % 2);
    if (next > bytes.length || (size % 2 && bytes[next - 1] !== 0))
      return false;
    const lossless = tag(bytes, p, "VP8L");
    if (tag(bytes, p, "ANIM") || tag(bytes, p, "ANMF")) return false;
    if (tag(bytes, p, "VP8X")) {
      if (p !== 12 || size !== 10 || bytes[start] & 2) return false;
      const width = uint24(view, start + 4) + 1,
        height = uint24(view, start + 7) + 1;
      if (!validSize(width, height)) return false;
      canvas = { width, height, alpha: !!(bytes[start] & 0x10) };
    } else if (tag(bytes, p, "ALPH")) {
      if (!canvas?.alpha || alpha || frame || size < 2) return false;
      const compression = bytes[start] & 3;
      if (
        compression > 1 ||
        (!compression && size !== 1 + canvas.width * canvas.height)
      )
        return false;
      alpha = true;
    } else if (tag(bytes, p, "VP8 ") || lossless) {
      if (frame) return false;
      let width: number, height: number;
      if (lossless) {
        // Lossless encodes two 14-bit dimensions minus one, followed by
        // an alpha hint and three version bits. Alpha is part of the frame.
        if (
          alpha ||
          size <= 5 ||
          bytes[start] !== 0x2f ||
          bytes[start + 4] >= 32
        )
          return false;
        const bits = view.getUint32(start + 1, true);
        width = 1 + (bits & 0x3fff);
        height = 1 + ((bits >>> 14) & 0x3fff);
      } else {
        // A still lossy frame must be a visible key frame.
        if (
          size <= 10 ||
          (bytes[start] & 0x11) !== 0x10 ||
          !tag(bytes, start + 3, "\x9d\x01\x2a") ||
          uint24(view, start) >>> 5 > size - 10 ||
          (canvas && canvas.alpha !== alpha)
        )
          return false;
        width = view.getUint16(start + 6, true) & 0x3fff;
        height = view.getUint16(start + 8, true) & 0x3fff;
      }
      if (
        !validSize(width, height) ||
        (canvas && (canvas.width !== width || canvas.height !== height))
      )
        return false;
      frame = true;
    } else if (p === 12) return false;
    if (next === bytes.length) return frame;
    p = next;
  }
  return false;
}

// Find the next marker without interpreting the entropy-coded data. Escaped
// FF bytes and restart markers belong to the current scan.
function scanEnd(bytes: Uint8Array, start: number) {
  let p = start;
  while (p < bytes.length) {
    const marker = bytes.indexOf(0xff, p);
    if (marker < 0) return -1;
    p = marker + 1;
    while (bytes[p] === 0xff) p++;
    const code = bytes[p++];
    if (code !== 0 && !(code >= 0xd0 && code <= 0xd7))
      return marker > start ? marker : -1;
  }
  return -1;
}

function jpeg(bytes: Uint8Array, view: DataView) {
  let components: Set<number> | undefined;
  let scanned = false;
  for (let p = 2; p < bytes.length;) {
    if (bytes[p++] !== 0xff) return false;
    while (bytes[p] === 0xff) p++;
    const marker = bytes[p++];
    if (marker === 0xd9) return scanned && p === bytes.length;
    // Reject additional SOI, standalone markers and dimension redefinition (DNL).
    if (
      marker < 0xc0 ||
      (marker >= 0xd0 && marker <= 0xd8) ||
      marker === 0xdc ||
      p + 2 > bytes.length
    )
      return false;
    const size = view.getUint16(p);
    if (size < 2 || p + size > bytes.length) return false;
    if (marker <= 0xcf && marker !== 0xc4 && marker !== 0xcc) {
      if (
        components ||
        marker > 0xc3 ||
        size < 11 ||
        size !== 8 + 3 * bytes[p + 7] ||
        !validSize(view.getUint16(p + 5), view.getUint16(p + 3))
      )
        return false;
      const precision = bytes[p + 2];
      if (
        marker === 0xc3
          ? precision < 2 || precision > 16
          : precision !== 8 && (marker === 0xc0 || precision !== 12)
      )
        return false;
      components = new Set();
      for (let i = p + 8; i < p + size; i += 3) {
        const horizontal = bytes[i + 1] >>> 4,
          vertical = bytes[i + 1] & 15;
        if (
          components.has(bytes[i]) ||
          !horizontal ||
          horizontal > 4 ||
          !vertical ||
          vertical > 4 ||
          bytes[i + 2] > 3
        )
          return false;
        components.add(bytes[i]);
      }
    }
    if (marker === 0xda) {
      if (
        !components ||
        size < 8 ||
        size !== 6 + 2 * bytes[p + 2] ||
        bytes[p + 2] > 4
      )
        return false;
      for (let i = p + 3; i < p + size - 3; i += 2) {
        if (!components.has(bytes[i])) return false;
        for (let j = p + 3; j < i; j += 2)
          if (bytes[j] === bytes[i]) return false;
      }
      p = scanEnd(bytes, p + size);
      if (p < 0) return false;
      scanned = true;
    } else p += size;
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
    webp(bytes, view)
  )
    return "image/webp";
  return null;
}
