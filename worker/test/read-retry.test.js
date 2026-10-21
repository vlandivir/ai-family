import assert from "node:assert/strict";
import { test } from "node:test";
import { readWithRetry, networkErrorCode } from "../src/read-retry.js";

test("read retries connection failures and transient HTTP errors", async () => {
  let calls = 0;
  const waits = [];
  const result = await readWithRetry(async () => {
    calls++;
    if (calls === 1) throw new TypeError("fetch failed");
    if (calls === 2) throw Object.assign(new Error("unavailable"), { status: 503 });
    return ["job"];
  }, { sleep: async ms => waits.push(ms) });
  assert.deepEqual(result, ["job"]);
  assert.deepEqual(waits, [1000, 2000]);
});

test("read stops after three failures and does not retry permanent errors", async () => {
  for (const [error, expected] of [[new TypeError("fetch failed"), 3],
    [Object.assign(new Error("unauthorized"), { status: 401 }), 1],
    [new SyntaxError("invalid JSON"), 1]]) {
    let calls = 0;
    await assert.rejects(readWithRetry(async () => { calls++; throw error; }, { sleep: async () => {} }), e => e === error);
    assert.equal(calls, expected);
  }
});

test("network diagnostics contain codes without request URLs or credentials", () => {
  const error = new TypeError("fetch failed https://secret.invalid", { cause:
    Object.assign(new Error("secret"), { code: "ETIMEDOUT", errors: [{ code: "ENETUNREACH" }] }) });
  assert.equal(networkErrorCode(error), "ETIMEDOUT, ENETUNREACH");
});
