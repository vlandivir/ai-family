import type { ScanQueueStatus, ScanEvent } from "@/lib/data";
import { funnelDays, type DailyFunnel } from "@/lib/scan-summary";

const scenarios: Record<string, string> = { rental: "Аренда", living: "Квартиры", newbuild: "Новостройки", houses: "Дома" };
const actions: Record<string, string> = { search_page: "Поиск объявлений", candidate: "Проверка ссылки", recheck: "Повторная проверка", analyze: "Разбор нового объявления" };
const results: Record<string, string> = {
  started: "Начато", finished: "Завершено", scanned: "Страница проверена", no_listing_links: "Ссылки не найдены",
  http_error: "Ошибка HTTP", fetch_error: "Сайт не ответил", over_budget: "Выше бюджета", pending: "В очереди",
  removed: "Объявление снято", price_unknown: "Цена не найдена", price_changed: "Цена изменилась", unchanged: "Без изменений",
  processed: "Карточка обработана", failed: "Разбор не удался", excluded: "Отброшено", reference: "Только ориентир",
  not_listing: "Не объявление", updated: "Объект изменился",
};
function time(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Belgrade", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function ApartmentFunnel({ rows }: { rows: DailyFunnel[] }) {
  const days = funnelDays(rows, "apartments");
  const today = days[0];
  const unknown = rows.filter(row => row.segment === "unknown").reduce((sum, row) => sum + row.processed + row.rechecked + row.errors, 0);
  return <section id="apartments" className="scan-section" aria-label="Воронка квартир по дням">
    <div className="scan-heading"><div><p className="eyebrow">КВАРТИРЫ / РЕЗУЛЬТАТЫ</p><h2>Воронка по дням</h2><p>Аренда, покупка и новостройки · последние 14 дней · время Белграда</p></div></div>
    <div className="queue-card">
      <div className="funnel-today" aria-label="Сегодня">
        <div><span>Новых обработано сегодня</span><strong>{today.processed}</strong></div>
        <div><span>Отброшено</span><strong>{today.discarded}</strong></div>
        <div className="funnel-accepted"><span>Принято</span><strong>{today.accepted}</strong></div>
        <div><span>Перепроверено</span><strong>{today.rechecked}</strong></div>
      </div>
      <p className="scan-note">Принято — подходит или подходит с оговоркой. Отброшено — не прошло отбор, выше бюджета, только ориентир или не объявление. Считаем уникальные ссылки за день; ошибки показываем отдельно.</p>
      <div className="funnel-table-wrap"><table className="funnel-table"><thead><tr><th>День</th><th>Новых обработано</th><th>Отброшено</th><th>Принято</th><th>Перепроверено</th><th>Ошибки</th></tr></thead><tbody>
        {days.map(day => <tr key={day.day}><th scope="row">{new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Belgrade", day: "2-digit", month: "short" }).format(new Date(`${day.day}T12:00:00Z`))}{day.day === today.day && <small> сегодня</small>}</th><td>{day.processed}</td><td>{day.discarded}</td><td className="funnel-accepted">{day.accepted}</td><td>{day.rechecked}</td><td className={day.errors ? "scan-error" : ""}>{day.errors}</td></tr>)}
      </tbody></table></div>
      {unknown > 0 && <p className="scan-note">Ещё {unknown} записей за этот период без определённого типа объекта. Они не включены в воронку квартир. История восстановлена из журнала и сохранённых карточек.</p>}
    </div>
  </section>;
}

export function QueuePanel({ statuses, segment }: { statuses: ScanQueueStatus[]; segment: "apartments" | "houses" }) {
  const houses = segment === "houses";
  return <section className="queue-section" aria-label={houses ? "Очередь домов" : "Очередь квартир"}>
    <div className="scan-heading"><div><p className="eyebrow">{houses ? "ДОМА" : "КВАРТИРЫ"} / ОЧЕРЕДЬ</p><h2>{houses ? "Фоновая очередь домов" : "Текущая очередь квартир"}</h2><p>{houses ? "Известные дома проверяются раз в неделю. Новые дома идут впереди старых, после квартир." : "Квартиры обрабатываются первыми. Повторные проверки — раз в сутки."}</p></div></div>
    {statuses.length ? statuses.map(status => {
      const group = status.segments?.[segment];
      if (!group) return <p className="scan-empty" key={status.project_id}>Ожидаем раздельную статистику от worker.</p>;
      return <article className="queue-card" key={status.project_id}>
        <div className="queue-card-head"><div><strong>{houses ? "Дома · фоновый мониторинг" : status.projectName}</strong><small>Обновлено {time(status.updated_at)}</small></div><span>{group.total} в расписании</span></div>
        <div className="queue-metrics"><span><b>{group.new}</b> новых в очереди</span><span><b>{group.existing}</b> повторных проверок</span><span><b>{group.ready}</b> готовы сейчас</span><span><b>{group.waiting}</b> ждут срока или квоты</span><span><b>{houses ? status.house_used : status.apartment_used}/{houses ? status.house_limit : status.apartment_limit}</b> попыток новых разборов сегодня</span></div>
        {group.activeTask?.url && <div className="queue-active"><strong>Сейчас проверяется:</strong> <a href={group.activeTask.url} target="_blank" rel="noopener noreferrer">{scenarios[group.activeTask.scenario || ""] || "объявление"}</a></div>}
        {group.searchRemaining > 0 && <div className="queue-active">Осталось страниц поиска: {group.searchRemaining}</div>}
        <div className="queue-groups">{[["По типу", group.byScenario], ["По источнику", group.bySource]].map(([title, groups]) => <div key={title as string}><h3>{title as string}</h3>{Object.entries(groups as typeof group.bySource).map(([name, count]) => <p key={name}><strong>{scenarios[name] || name}</strong><span>{count.ready} готовы · {count.waiting} ждут<br />{count.new} новых · {count.existing} повторных</span></p>)}</div>)}</div>
      </article>;
    }) : <p className="scan-empty">Статистика появится после запуска обхода.</p>}
  </section>;
}

export function ScanLog({ events, houses = false }: { events: ScanEvent[]; houses?: boolean }) {
  return <section className="scan-section" aria-label={houses ? "Журнал домов" : "Журнал квартир"}>
    <div className="scan-heading"><div><p className="eyebrow">{houses ? "ДОМА" : "КВАРТИРЫ"} / ОБХОД</p><h2>Журнал проверки объявлений</h2><p>Последние действия {houses ? "по домам" : "по квартирам"} из общего журнала.</p></div><span>{events.length} записей</span></div>
    <div className="scan-list">{events.length ? events.map(event => {
      const failed = Boolean(event.error) || ["failed", "fetch_error", "http_error"].includes(event.result);
      return <article className="scan-entry" key={event.id}>
        <time dateTime={event.created_at}>{time(event.created_at)}</time>
        <div className="scan-entry-main"><div className="scan-entry-label"><strong>{actions[event.action] || event.action}</strong><span>{event.projectName}</span></div><small>{event.action === "search_page" ? "Агент поиска" : "Агент проверки"}</small>
          {/^https?:\/\//i.test(event.source_url) ? <a href={event.source_url} target="_blank" rel="noopener noreferrer">{event.source_url}</a> : <span>{event.source_url}</span>}
          {event.error && <p className="scan-error">{event.error}</p>}{event.details?.reason && <small>{event.details.reason}</small>}
          {event.details?.foundCount != null && <small>Найдено: {event.details.foundCount} · добавлено: {event.details.queuedCount || 0}</small>}
        </div><div className="scan-entry-result"><span className={failed ? "scan-failed" : "scan-ok"}>{results[event.result] || event.result}</span>{event.http_status != null && <small>HTTP {event.http_status}</small>}</div>
      </article>;
    }) : <p className="scan-empty">Записи появятся после следующего обхода.</p>}</div>
  </section>;
}
