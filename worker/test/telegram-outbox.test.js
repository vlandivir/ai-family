import assert from "node:assert/strict";
import { after, test } from "node:test";
import { sendDocumentFile, sendPhotoFile } from "../src/telegram/poll.js";

const originalFetch = globalThis.fetch;
const originalToken = process.env.TELEGRAM_BOT_TOKEN;

after(() => {
  globalThis.fetch = originalFetch;
  if (originalToken == null) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = originalToken;
});

test("sendPhotoFile uploads local bytes as sendPhoto", async () => {
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  let method;
  let form;
  globalThis.fetch = async (url, options) => {
    method = String(url).split("/").at(-1);
    form = options.body;
    return { json: async () => ({ ok: true, result: { message_id: 9 } }) };
  };

  await sendPhotoFile(-100, "/tmp/x.jpg", 3, 42, {
    bytes: Buffer.from("jpeg"),
    fileName: "shot.jpg",
    mimeType: "image/jpeg",
  });

  assert.equal(method, "sendPhoto");
  assert.equal(form.get("chat_id"), "-100");
  assert.equal(form.get("message_thread_id"), "3");
  assert.equal(form.get("reply_parameters"), JSON.stringify({
    message_id: 42,
    allow_sending_without_reply: true,
  }));
  assert.ok(form.get("photo"));
});

test("sendDocumentFile uploads local bytes as sendDocument", async () => {
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  const methods = [];
  globalThis.fetch = async (url) => {
    methods.push(String(url).split("/").at(-1));
    return { json: async () => ({ ok: true, result: {} }) };
  };

  await sendPhotoFile(-1, "/tmp/a.jpg", null, 7, { bytes: Buffer.from("a"), fileName: "a.jpg" });
  await sendDocumentFile(-1, "/tmp/b.pdf", null, 7, { bytes: Buffer.from("b"), fileName: "b.pdf" });
  assert.deepEqual(methods, ["sendPhoto", "sendDocument"]);
});
