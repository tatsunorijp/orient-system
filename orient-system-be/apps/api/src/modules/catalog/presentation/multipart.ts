import {
  maxMediaBytes,
  maxMultipartBytes,
} from "../../../../../../packages/catalog/values.ts";
import { HttpError } from "../../../shared/http.ts";
import { imageType } from "../domain/image.ts";

function invalid(): never {
  throw new HttpError("VALIDATION_ERROR");
}
function oversized(): never {
  throw new HttpError("FILE_TOO_LARGE");
}

async function bounded(request: Request) {
  if (!request.body) return invalid();
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxMultipartBytes);
  let length = 0;
  try {
    if (Number(request.headers.get("Content-Length")) > maxMultipartBytes)
      oversized();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, length);
      if (length + value.length > maxMultipartBytes) oversized();
      bytes.set(value, length);
      length += value.length;
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    if (error instanceof HttpError) throw error;
    return invalid();
  } finally {
    reader.releaseLock();
  }
}

// Exactly one part. Scan only CR candidates, with a maximum 70-byte boundary.
// Views share the bounded backing store, including the slice sent to R2.
function find(bytes: Uint8Array, marker: Uint8Array, start: number) {
  for (
    let i = bytes.indexOf(marker[0], start);
    i >= 0;
    i = bytes.indexOf(marker[0], i + 1)
  ) {
    if (marker.every((v, j) => bytes[i + j] === v)) return i;
  }
  return -1;
}
const encode = (text: string) => new TextEncoder().encode(text);

export async function multipart(request: Request) {
  const type = request.headers.get("Content-Type") ?? "";
  if (type.split(";", 1)[0].trim().toLowerCase() !== "multipart/form-data")
    throw new HttpError("UNSUPPORTED_MEDIA_TYPE");
  const match =
    /^multipart\/form-data\s*;\s*boundary=(?:"([a-z0-9'()+_,./:=? -]{1,70})"|([a-z0-9'+_.-]{1,70}))$/i.exec(
      type,
    );
  if (!match) invalid();
  const boundary = match[1] ?? match[2];
  if (boundary.endsWith(" ")) invalid();
  const bytes = await bounded(request);
  const opening = encode("--" + boundary + "\r\n");
  if (!opening.every((v, i) => bytes[i] === v)) invalid();
  const end = find(
    bytes.subarray(0, opening.length + 8192 + 4),
    encode("\r\n\r\n"),
    opening.length,
  );
  if (end < 0) invalid();
  const lines = new TextDecoder()
    .decode(bytes.subarray(opening.length, end))
    .split("\r\n");
  if (lines.length !== 2) invalid();
  const disposition = lines.find(
    (line) =>
      /^Content-Disposition:[ \t]*form-data;[ \t]*name="([^"]+)";[ \t]*filename="[^"\r\n\0]+"$/i.exec(
        line,
      )?.[1] === "file",
  );
  const declared = lines.find((line) =>
    /^Content-Type:[ \t]*image\/(jpeg|png|webp)$/i.test(line),
  );
  if (!disposition || !declared) invalid();
  const delimiter = encode("\r\n--" + boundary);
  const stop = find(bytes, delimiter, end + 4);
  if (stop < 0) invalid();
  const tail = bytes.subarray(stop + delimiter.length);
  if (
    (tail.length !== 2 && tail.length !== 4) ||
    tail[0] !== 45 ||
    tail[1] !== 45 ||
    (tail.length === 4 && (tail[2] !== 13 || tail[3] !== 10))
  )
    invalid();
  const file = bytes.subarray(end + 4, stop);
  if (file.length > maxMediaBytes) oversized();
  const contentType = imageType(file);
  if (
    !contentType ||
    contentType !== declared.split(":")[1].trim().toLowerCase()
  )
    invalid();
  return { file, contentType };
}
