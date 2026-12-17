import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";

export const OUTBOX_DIR = "outbox";
export const MAX_OUTBOX_FILES = 10;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

const photoExt = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export function outboxPath(cwd) {
  return join(cwd, OUTBOX_DIR);
}

export async function prepareOutbox(cwd) {
  const dir = outboxPath(cwd);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  return dir;
}

export function outboxInstruction(dir) {
  return [
    "Чтобы отправить файл вложением в Telegram, скопируй или сохрани его в эту папку:",
    dir,
    "Поддерживаются фото (jpg/png/webp до 10 МБ) и другие файлы до 50 МБ, не больше 10 файлов за ответ.",
    "Ссылки file:// и markdown-картинки в Telegram не доходят — нужна именно папка outbox.",
  ].join("\n");
}

function mimeFor(name) {
  const ext = extname(name).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".pdf") return "application/pdf";
  return "application/octet-stream";
}

export function classifyOutboxFile(name, size) {
  const ext = extname(name).toLowerCase();
  if (photoExt.has(ext) && size <= MAX_PHOTO_BYTES) {
    return { kind: "photo", mimeType: mimeFor(name) };
  }
  if (size <= MAX_DOCUMENT_BYTES) {
    return { kind: "document", mimeType: mimeFor(name) };
  }
  return { kind: null, reason: "too_large" };
}

export async function listOutboxFiles(cwd, { readdirFn = readdir, statFn = stat } = {}) {
  const dir = outboxPath(cwd);
  let names;
  try {
    names = await readdirFn(dir);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const files = [];
  for (const name of names.sort()) {
    if (name.startsWith(".")) continue;
    const path = join(dir, name);
    let info;
    try {
      info = await statFn(path);
    } catch {
      continue;
    }
    if (!info.isFile()) continue;
    const classified = classifyOutboxFile(name, info.size);
    if (!classified.kind) continue;
    files.push({
      path,
      name: basename(name),
      size: info.size,
      kind: classified.kind,
      mimeType: classified.mimeType,
    });
    if (files.length >= MAX_OUTBOX_FILES) break;
  }
  return files;
}
