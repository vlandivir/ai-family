import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  MAX_PHOTO_BYTES,
  classifyOutboxFile,
  listOutboxFiles,
  outboxInstruction,
  prepareOutbox,
} from "../src/outbox.js";

const dirs = [];
after(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), "outbox-"));
  dirs.push(dir);
  return dir;
}

test("classifyOutboxFile prefers photo for small images", () => {
  assert.deepEqual(classifyOutboxFile("shot.jpg", 1000), { kind: "photo", mimeType: "image/jpeg" });
  assert.deepEqual(classifyOutboxFile("shot.PNG", 1000), { kind: "photo", mimeType: "image/png" });
  assert.equal(classifyOutboxFile("huge.jpg", MAX_PHOTO_BYTES + 1).kind, "document");
  assert.equal(classifyOutboxFile("notes.pdf", 2000).kind, "document");
  assert.equal(classifyOutboxFile("too-big.bin", 60 * 1024 * 1024).kind, null);
});

test("prepareOutbox clears previous files", async () => {
  const cwd = await tempDir();
  const first = await prepareOutbox(cwd);
  await writeFile(join(first, "old.jpg"), Buffer.from("old"));
  const second = await prepareOutbox(cwd);
  assert.equal(second, first);
  assert.deepEqual(await listOutboxFiles(cwd), []);
});

test("listOutboxFiles returns sorted photos and documents", async () => {
  const cwd = await tempDir();
  const dir = await prepareOutbox(cwd);
  await writeFile(join(dir, "b-doc.pdf"), Buffer.from("%PDF"));
  await writeFile(join(dir, "a-photo.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
  await mkdir(join(dir, "subdir"));
  await writeFile(join(dir, ".hidden"), Buffer.from("x"));

  const files = await listOutboxFiles(cwd);
  assert.deepEqual(files.map((file) => [file.name, file.kind]), [
    ["a-photo.jpg", "photo"],
    ["b-doc.pdf", "document"],
  ]);
  assert.match(outboxInstruction(dir), /outbox/);
});

test("listOutboxFiles resolves attach.json paths and skips the manifest", async () => {
  const cwd = await tempDir();
  const dir = await prepareOutbox(cwd);
  const photo = "/var/lib/ai-family/workspace/contexts/25f041aad3f90feb/outbox-ref-test.jpg";
  const files = await listOutboxFiles(cwd, {
    readdirFn: async () => ["attach.json"],
    statFn: async (path) => {
      if (path.endsWith("attach.json")) return { isFile: () => true, size: 20 };
      if (path === photo) return { isFile: () => true, size: 4 };
      const error = new Error("missing");
      error.code = "ENOENT";
      throw error;
    },
    readFileFn: async () => JSON.stringify({ files: [photo, "/etc/passwd"] }),
  });
  assert.deepEqual(files.map((file) => [file.name, file.kind, file.path]), [
    ["outbox-ref-test.jpg", "photo", photo],
  ]);
});
