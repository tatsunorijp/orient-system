import { crc32 } from "node:zlib";
import { expect, test, vi } from "vitest";
import { imageType } from "../apps/api/src/modules/catalog/domain/image.ts";
import { admin, failure, query } from "./categories-fixture.ts";
import { env } from "./harness.ts";
import {
  animatedPng,
  animatedWebp,
  asset,
  bytes,
  call,
  effects,
  form,
  jpeg,
  losslessAlpha,
  media,
  none,
  png,
  progressive,
  transparentWebp,
  webp,
  withPut,
} from "./media-fixture.ts";

type FileBytes = Uint8Array<ArrayBuffer>;
function join(...parts: Uint8Array[]) {
  return Uint8Array.from(Buffer.concat(parts));
}

function change(source: FileBytes, p: number, ...values: number[]) {
  const file = source.slice();
  file.set(values, p);
  return file;
}

// Patch just the structural fields of tiny fixtures, never a decoded raster.
function dimensions(source: FileBytes, width: number, height: number) {
  const file = source.slice();
  const view = new DataView(file.buffer);
  if (source === png) {
    view.setUint32(16, width);
    view.setUint32(20, height);
    view.setUint32(29, crc32(file.subarray(12, 29)));
  } else if (source === jpeg || source === progressive) {
    const offset = Buffer.from(source).indexOf(
      Buffer.from([255, source === jpeg ? 192 : 194]),
    );
    view.setUint16(offset + 5, height);
    view.setUint16(offset + 7, width);
  } else if (source === losslessAlpha) {
    view.setUint32(21, 0x10000000 | ((height - 1) << 14) | (width - 1), true);
  } else {
    const start = Buffer.from(file).indexOf("VP8 ") + 8;
    view.setUint16(start + 6, width, true);
    view.setUint16(start + 8, height, true);
  }
  return file;
}

async function rejects(type: string, files: FileBytes[]) {
  const put = vi.fn(async () => {
    throw new Error("unexpected put");
  });
  const bucket = withPut(put);
  const before = await env.MEDIA.list();
  for (const [i, file] of files.entries()) {
    expect(imageType(file), type + " fixture " + i).toBeNull();
    await failure(
      await call("POST", media, form(file, type), { bucket }),
      422,
      "VALIDATION_ERROR",
    );
  }
  expect(put).not.toHaveBeenCalled();
  expect(await env.MEDIA.list()).toEqual(before);
  expect(
    await query(
      "SELECT count(*) FROM media_intents WHERE actor_id=?",
      admin.id,
    ).raw(),
  ).toEqual([[0]]);
  expect(await effects()).toEqual(none);
}

test.each([
  ["PNG", "image/png", png],
  ["baseline JPEG", "image/jpeg", jpeg],
  ["progressive JPEG", "image/jpeg", progressive],
  ["VP8", "image/webp", webp],
  ["VP8L", "image/webp", losslessAlpha],
] as const)(
  "MEDIA-02 %s inclusive side and area limits before reservation",
  async (_, type, source) => {
    const invalid = [
      [4097, 1],
      [1, 4097],
      [4000, 3001],
    ];
    if (source !== losslessAlpha) invalid.push([0, 1], [1, 0]);
    await rejects(
      type,
      invalid.map(([w, h]) => dimensions(source, w, h)),
    );
    for (const [w, h] of [
      [4096, 1],
      [1, 4096],
      [4000, 3000],
    ]) {
      const file = dimensions(source, w, h);
      const data = await asset(
        await call("POST", media, form(file, type, "wrong.gif")),
      );
      expect(await bytes(data.key)).toEqual(file);
    }
  },
);

function pngChunk(type: string, data = new Uint8Array(0)) {
  const bytes = new Uint8Array(12 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(Buffer.from(type), 4);
  bytes.set(data, 8);
  view.setUint32(8 + data.length, crc32(bytes.subarray(4, 8 + data.length)));
  return bytes;
}
test("MEDIA-02 APNG and conflicting or truncated PNG headers fail closed", async () => {
  const insert = (chunk: FileBytes) =>
    join(png.subarray(0, 33), chunk, png.subarray(33));
  await rejects("image/png", [
    animatedPng,
    ...["acTL", "fcTL", "fdAT"].map((type) => insert(pngChunk(type))),
    insert(pngChunk("IHDR", dimensions(png, 2, 2).slice(16, 29))),
    change(png, 33, 255, 255, 255, 255),
    change(png, 24, 1, 6),
    change(png, 25, 3),
    insert(pngChunk("b1dd")),
    insert(pngChunk("PLTE", Uint8Array.of(0, 0))),
    insert(join(pngChunk("IDAT"), pngChunk("tEXt"))),
    dimensions(png, 0xffffffff, 0xffffffff),
    png.slice(0, 23),
    png.slice(0, -1),
    join(png.subarray(0, -12), pngChunk("tEXt"), png.subarray(33)),
  ]);
  const palette = insert(pngChunk("PLTE", Uint8Array.of(255, 0, 0)));
  expect(imageType(change(palette, 25, 3))).toBe("image/png");
});

test("MEDIA-02 JPEG rejects multiple or malformed frames and contradictions even after scan data", async () => {
  const at = Buffer.from(jpeg).indexOf(Buffer.from([0xff, 0xc0]));
  const frame = dimensions(jpeg, 3, 4).slice(at, at + 19);
  const scan = Buffer.from(jpeg).indexOf(Buffer.from([0xff, 0xda]));
  const end = jpeg.slice(-2);
  await rejects("image/jpeg", [
    join(jpeg.slice(0, at), frame, jpeg.slice(at)),
    join(jpeg.slice(0, -2), frame, end),
    join(jpeg.slice(0, -2), Uint8Array.of(255, 220, 0, 4, 0, 2), end),
    change(jpeg, at + 2, 0, 8),
    change(jpeg, at + 9, 4),
    change(jpeg, at + 4, 0),
    change(jpeg, at + 1, 0xc5),
    change(jpeg, scan + 5, 9),
    change(jpeg, scan + 7, 1),
    change(jpeg, at + 11, 0),
    change(jpeg, at + 13, 1),
    join(jpeg.slice(0, at + 7), end),
    join(jpeg.slice(0, scan + 14), end),
    progressive.slice(0, -1),
  ]);
  expect(
    imageType(join(jpeg.slice(0, -2), Uint8Array.of(255, 0, 255, 208, 1), end)),
  ).toBe("image/jpeg");
});

function riff(...chunks: Uint8Array[]) {
  const file = join(webp.slice(0, 12), ...chunks);
  new DataView(file.buffer).setUint32(4, file.length - 8, true);
  return file;
}

test("MEDIA-02 VP8X agrees with exactly one static frame and rejects all animation signals", async () => {
  const header = transparentWebp.slice(12, 30);
  const plain = change(header, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  const lossless = losslessAlpha.slice(12);
  const lossy = webp.slice(12);
  const extra = (type: string) => join(Buffer.from(type), new Uint8Array(4));
  await rejects("image/webp", [
    animatedWebp,
    change(animatedWebp, 20, 0),
    change(transparentWebp, 20, 0x12),
    change(transparentWebp, 20, 0),
    ...["ANIM", "ANMF"].map((type) => riff(plain, lossy, extra(type))),
    riff(plain, lossy, lossy),
    riff(plain, plain, lossy),
    riff(plain),
    riff(change(plain, 12, 1), lossy),
    riff(change(header, 15, 2), lossless),
    riff(change(header, 14, 1), lossless),
    riff(header, lossy),
    riff(change(plain, 12, 255, 15, 0, 255, 15, 0), lossy),
    riff(header, transparentWebp.slice(30, 44), lossless),
    change(webp, 20, 0x51),
    change(webp, 23, 0),
    change(losslessAlpha, 24, 0x20),
    change(losslessAlpha, 20, 0),
    change(webp, 16, 255, 255, 255, 255),
    riff(change(lossy.slice(0, 18), 4, 10)),
    riff(change(lossless.slice(0, 14), 4, 5)),
    riff(plain, lossy, Uint8Array.of(1)),
  ]);
  for (const file of [
    riff(header, lossless),
    riff(plain, lossy),
    riff(
      change(plain, 12, 159, 15, 0, 183, 11, 0),
      dimensions(webp, 4000, 3000).slice(12),
    ),
  ]) {
    const data = await asset(
      await call("POST", media, form(file, "image/webp")),
    );
    expect(await bytes(data.key)).toEqual(file);
  }
});

test("MEDIA-02 unsupported source formats have no business effects", async () => {
  await rejects(
    "image/png",
    [
      "GIF89a",
      "<svg/>",
      "\0\0\0\u0018ftypheic",
      "\0\0\0\u0018ftypheif",
      "\0\0\0\u0018ftypavif",
    ].map((text) => new TextEncoder().encode(text)),
  );
});

test("MEDIA-02 unsupported and misleading MIME have no business effects", async () => {
  const before = await env.MEDIA.list();
  for (const type of [
    "image/gif",
    "image/svg+xml",
    "image/heic",
    "image/heif",
    "image/avif",
    "image/webp",
    "image/jpeg",
  ]) {
    await failure(
      await call("POST", media, form(png, type)),
      422,
      "VALIDATION_ERROR",
    );
  }
  expect(await env.MEDIA.list()).toEqual(before);
  expect(
    await query("SELECT * FROM media_intents WHERE actor_id=?", admin.id).raw(),
  ).toEqual([]);
  expect(await effects()).toEqual(none);
});
