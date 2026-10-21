export type DailyFunnel = {
  project_id: string; day: string; segment: string;
  processed: number; accepted: number; discarded: number; rechecked: number; errors: number;
};

export function funnelDays(rows: DailyFunnel[], segment: string, now = new Date()) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Belgrade", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  // Calendar arithmetic at UTC noon keeps the date stable across DST changes.
  const end = new Date(`${date}T12:00:00Z`);
  return Array.from({ length: 14 }, (_, index) => {
    const day = new Date(end.getTime() - index * 86400000).toISOString().slice(0, 10);
    const total = { day, processed: 0, accepted: 0, discarded: 0, rechecked: 0, errors: 0 };
    for (const row of rows.filter(row => row.segment === segment && row.day === day)) {
      for (const key of ["processed", "accepted", "discarded", "rechecked", "errors"] as const) total[key] += row[key];
    }
    return total;
  });
}

export function isHouseEvent(event: { source_url: string; details: { scenario?: string } | null }) {
  if (event.details?.scenario) return event.details.scenario === "houses";
  if (/\/(prodaja-kuca|izdavanje-kuca)\//i.test(event.source_url)) return true;
  try {
    const url = new URL(event.source_url);
    return /(^|\.)cityexpert\.rs$/.test(url.hostname) && url.searchParams.get("ptId") === "2";
  } catch { return false; }
}
