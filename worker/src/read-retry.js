import { setTimeout as delay } from "node:timers/promises";

// Only reads are retried: replaying writes could create duplicate jobs/messages.
export async function readWithRetry(read, { sleep = delay, attempts = 3 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const transient = error instanceof TypeError ||
        ["TimeoutError", "AbortError"].includes(error.name) ||
        [408, 429, 500, 502, 503, 504].includes(error.status);
      if (!transient || attempt >= attempts) throw error;
      console.warn(`Supabase read attempt ${attempt} failed: ${networkErrorCode(error)}${error.status ? ` HTTP ${error.status}` : ""}; retrying`);
      await sleep(attempt * 1000);
    }
  }
}

export function networkErrorCode(error) {
  const codes = [error?.code, error?.cause?.code,
    ...(error?.cause?.errors || []).map((item) => item.code)]
    .filter((code) => typeof code === "string" && /^[A-Z0-9_]+$/.test(code));
  return [...new Set(codes)].join(", ") || error?.name || "Error";
}
