import { readWithRetry } from "./read-retry.js";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is empty`);
  return value;
}

async function rest(path, { method = "GET", body, prefer } = {}) {
  const request = async () => {
    const response = await fetch(`${required("SUPABASE_URL")}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: required("SUPABASE_SERVICE_ROLE_KEY"),
        authorization: `Bearer ${required("SUPABASE_SERVICE_ROLE_KEY")}`,
        "content-type": "application/json",
        prefer: prefer || "return=representation",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    if (!response.ok) throw Object.assign(new Error(text || response.statusText), { status: response.status });
    return text ? JSON.parse(text) : null;
  };
  return method === "GET" ? readWithRetry(request) : request();
}

export function dbGet(path) {
  return rest(path);
}

export function dbInsert(table, row) {
  return rest(table, { method: "POST", body: row });
}

export function dbUpsert(table, row, onConflict) {
  const suffix = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : "";
  return rest(`${table}${suffix}`, { method: "POST", body: row, prefer: "resolution=merge-duplicates,return=representation" });
}

export function dbPatch(path, row) {
  return rest(path, { method: "PATCH", body: row });
}
