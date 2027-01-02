import { HttpError } from "../../../shared/http.ts";

export async function boundedBytes(request: Request, maxBytes: number) {
  if (!request.body) throw new HttpError("VALIDATION_ERROR");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    if (Number(request.headers.get("Content-Length")) > maxBytes)
      throw new HttpError("FILE_TOO_LARGE");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, length);
      if (length + value.length > maxBytes)
        throw new HttpError("FILE_TOO_LARGE");
      bytes.set(value, length);
      length += value.length;
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    if (error instanceof HttpError) throw error;
    throw new HttpError("VALIDATION_ERROR");
  } finally {
    reader.releaseLock();
  }
}
