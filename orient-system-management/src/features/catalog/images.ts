import { isMediaType, maxMediaBytes } from "../../shared/api/catalog";

function invalid(): never {
  throw new Error("Invalid product image");
}

// Inspect container dimensions and animation controls before allocating a
// raster. Both the input length and the number of chunks are bounded.
async function inspect(blob: Blob, original: boolean) {
  if (!blob.size || blob.size > (original ? 20 * 1024 * 1024 : maxMediaBytes))
    invalid();
  const bytes = new DataView(await blob.arrayBuffer());
  const byte = (i: number) => bytes.getUint8(i);
  const tag = (i: number) =>
    String.fromCharCode(byte(i), byte(i + 1), byte(i + 2), byte(i + 3));
  const le24 = (i: number) => bytes.getUint16(i, true) + byte(i + 2) * 65536;
  const length = bytes.byteLength;
  const dimensions = (width: number, height: number, type: string) => {
    const side = original ? 8192 : 4096;
    if (
      !width ||
      !height ||
      width > side ||
      height > side ||
      width * height > (original ? 32_000_000 : 12_000_000) ||
      (blob.type && blob.type !== type)
    )
      invalid();
    return { width, height, type };
  };
  if (
    bytes.getUint32(0) === 0x89504e47 &&
    bytes.getUint32(4) === 0x0d0a1a0a &&
    tag(12) === "IHDR"
  ) {
    const info = dimensions(
      bytes.getUint32(16),
      bytes.getUint32(20),
      "image/png",
    );
    for (let i = 8, count = 0; i + 12 <= length && count < 16384; count++) {
      const kind = tag(i + 4);
      if (["acTL", "fcTL", "fdAT"].includes(kind)) invalid();
      i += 12 + bytes.getUint32(i);
      if (kind === "IEND" && i === length) return info;
    }
  }
  if (
    tag(0) === "RIFF" &&
    tag(8) === "WEBP" &&
    bytes.getUint32(4, true) + 8 === length
  ) {
    let frame, canvas;
    for (let i = 12, count = 0; i + 8 <= length && count < 16384; count++) {
      const kind = tag(i),
        size = bytes.getUint32(i + 4, true),
        start = i + 8;
      i = start + size + (size % 2);
      if (i > length || kind === "ANIM" || kind === "ANMF") invalid();
      if (kind === "VP8X") {
        if (size !== 10 || byte(start) & 2) invalid();
        canvas = dimensions(
          1 + le24(start + 4),
          1 + le24(start + 7),
          "image/webp",
        );
      }
      if (kind === "VP8L") {
        const bits = bytes.getUint32(start + 1, true);
        frame = dimensions(
          1 + (bits & 16383),
          1 + ((bits >>> 14) & 16383),
          "image/webp",
        );
      }
      if (kind === "VP8 ")
        frame = dimensions(
          bytes.getUint16(start + 6, true) & 16383,
          bytes.getUint16(start + 8, true) & 16383,
          "image/webp",
        );
    }
    if (
      frame &&
      (!canvas ||
        (canvas.width === frame.width && canvas.height === frame.height))
    )
      return frame;
  }
  if (bytes.getUint16(0) === 0xffd8) {
    for (let i = 2, count = 0; i + 4 <= length && count < 16384; count++) {
      if (byte(i++) !== 255) invalid();
      while (byte(i) === 255) i++;
      const marker = byte(i++),
        size = bytes.getUint16(i);
      if (size < 2 || i + size > length || marker === 0xda) invalid();
      if ([0xc0, 0xc1, 0xc2].includes(marker))
        return dimensions(
          bytes.getUint16(i + 5),
          bytes.getUint16(i + 3),
          "image/jpeg",
        );
      i += size;
    }
  }
  return invalid();
}

async function decode(blob: Blob, original: boolean, signal: AbortSignal) {
  const info = await inspect(blob, original);
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: "from-image",
  });
  if (
    signal.aborted ||
    !(
      (bitmap.width === info.width && bitmap.height === info.height) ||
      (bitmap.width === info.height && bitmap.height === info.width)
    )
  ) {
    bitmap.close();
    invalid();
  }
  return bitmap;
}
export async function verifyPreview(blob: Blob, signal: AbortSignal) {
  const bitmap = await decode(blob, false, signal);
  bitmap.close();
  return blob;
}
function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, quality),
  );
}
export async function optimizeImage(source: Blob, signal: AbortSignal) {
  const bitmap = await decode(source, true, signal);
  const canvas = document.createElement("canvas");
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) invalid();
    let best: Blob | undefined;
    for (const target of [1600, 1200, 900, 680]) {
      const scale = Math.min(1, target / longest);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let type = "image/webp";
      for (const quality of [0.88, 0.79, 0.7]) {
        signal.throwIfAborted();
        let blob = await encode(canvas, type, quality);
        if (type === "image/webp" && blob?.type !== type) {
          const pixels = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          ).data;
          const alpha = pixels.some(
            (value, index) => index % 4 === 3 && value !== 255,
          );
          type = alpha ? "image/png" : "image/jpeg";
          blob = await encode(canvas, type, quality);
        }
        if (!blob || !isMediaType(blob.type)) invalid();
        if (blob.size <= maxMediaBytes) {
          if (!best || blob.size < best.size) best = blob;
          if (blob.size <= 300_000 || blob.type === "image/png") break;
        }
        if (blob.type === "image/png") break;
      }
      // Go below 1200 only to meet the hard byte limit.
      if (
        best &&
        (best.size <= 300_000 ||
          target <= 1200 ||
          longest <= 1200 ||
          best.type === "image/png")
      )
        break;
      if (longest <= target && longest <= 680) break;
    }
    signal.throwIfAborted();
    if (!best) return invalid();
    return await verifyPreview(best, signal);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}
