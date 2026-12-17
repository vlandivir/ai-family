import { mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";

export const OUTBOX_DIR = "outbox";
export const MAX_OUTBOX_FILES = 10;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const ATTACH_MANIFEST = "attach.json";

const photoExt = new Set([".jpg", ".jpeg", ".png", ".webp"]);

const allowedRoots = [
  "/var/lib/ai-family/workspace/",
  "/home/ai-family/.cursor/projects/",
];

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
    "Если бинарное копирование в песочнице заблокировано, создай в outbox файл attach.json вида:",
    '{"files":["/абсолютный/путь/к/фото.jpg"]}',
    "Пути только из workspace или Cursor assets.",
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

export function isAllowedAttachPath(filePath) {
  const resolved = resolve(filePath);
  return allowedRoots.some((root) => resolved.startsWith(root));
}

async function filesFromManifest(dir, { readFileFn = readFile, statFn = stat } = {}) {
  const manifestPath = join(dir, ATTACH_MANIFEST);
  let raw;
  try {
    raw = await readFileFn(manifestPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const listed = Array.isArray(parsed?.files) ? parsed.files : [];
  const files = [];
  for (const item of listed) {
    const path = resolve(String(item || ""));
    if (!isAllowedAttachPath(path)) continue;
    let info;
    try {
      info = await statFn(path);
    } catch {
      continue;
    }
    if (!info.isFile()) continue;
    const name = basename(path);
    const classified = classifyOutboxFile(name, info.size);
    if (!classified.kind) continue;
    files.push({
      path,
      name,
      size: info.size,
      kind: classified.kind,
      mimeType: classified.mimeType,
    });
    if (files.length >= MAX_OUTBOX_FILES) break;
  }
  return files;
}

export async function listOutboxFiles(cwd, {
  readdirFn = readdir,
  statFn = stat,
  readFileFn = readFile,
} = {}) {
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
    if (name.startsWith(".") || name === ATTACH_MANIFEST) continue;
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
  if (files.length >= MAX_OUTBOX_FILES) return files;
  for (const file of await filesFromManifest(dir, { readFileFn, statFn })) {
    if (files.some((item) => item.path === file.path)) continue;
    files.push(file);
    if (files.length >= MAX_OUTBOX_FILES) break;
  }
  return files;
}
