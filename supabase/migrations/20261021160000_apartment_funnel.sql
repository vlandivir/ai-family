alter table public.scan_queue_status
  add column segments jsonb not null default '{}'::jsonb;

-- Count unique listing URLs per Belgrade day, never the paired start/finish log lines.
-- Older events have no scenario: recover it from the saved card or an explicit URL type.
create view public.scan_daily_funnel with (security_invoker = true) as
with catalog_candidates as (
  select l.project_id, l.created_at, l.details->>'category' as category,
    regexp_replace(regexp_replace(split_part(split_part(u.url, '?', 1), '#', 1), '^https?://(www\.)?', ''), '/$', '') as url
  from public.listings l
  cross join lateral jsonb_array_elements_text(jsonb_build_array(l.source_url) || l.source_urls) u(url)
  where u.url is not null
), catalog_urls as (
  select distinct on (project_id, url) project_id, url, category
  from catalog_candidates
  order by project_id, url, created_at desc
), classified as (
  select e.*,
    (e.created_at at time zone 'Europe/Belgrade')::date as day,
    regexp_replace(regexp_replace(split_part(split_part(e.source_url, '?', 1), '#', 1), '^https?://(www\.)?', ''), '/$', '') as url_key,
    case
      when coalesce(e.details->>'scenario', l.details->>'category', c.category) = 'houses'
        or e.source_url ~* '/(prodaja-kuca|izdavanje-kuca)/' then 'houses'
      when coalesce(e.details->>'scenario', l.details->>'category', c.category) in ('rental', 'living', 'newbuild')
        or e.source_url ~* '/(prodaja-stanova|izdavanje-stanova|novogradnja)/' then 'apartments'
      else 'unknown'
    end as segment
  from public.scan_events e
  left join public.listings l on l.id = e.listing_id
  left join catalog_urls c on c.project_id = e.project_id and c.url =
    regexp_replace(regexp_replace(split_part(split_part(e.source_url, '?', 1), '#', 1), '^https?://(www\.)?', ''), '/$', '')
  where e.created_at >= (((now() at time zone 'Europe/Belgrade')::date - 13)::timestamp at time zone 'Europe/Belgrade')
    and e.action in ('analyze', 'recheck')
    and e.result <> 'started'
), deduplicated as (
  select distinct on (project_id, day, segment, url_key, action) *
  from classified
  order by project_id, day, segment, url_key, action,
    -- Keep the detailed inner recheck result instead of its generic finish wrapper.
    (result = 'finished'), (result in ('failed', 'http_error', 'fetch_error')), created_at desc, id desc
)
select project_id, day, segment,
  count(*) filter (where action = 'analyze' and result in ('processed', 'updated', 'unchanged', 'excluded', 'reference', 'over_budget', 'not_listing'))::int as processed,
  count(*) filter (where action = 'analyze' and (details->>'decision' in ('fit', 'conditional')
    or (not (details ? 'decision') and result in ('processed', 'updated', 'unchanged'))))::int as accepted,
  count(*) filter (where action = 'analyze' and (result in ('excluded', 'reference', 'over_budget', 'not_listing')
    or details->>'decision' in ('excluded', 'reference')))::int as discarded,
  count(*) filter (where action = 'recheck' and result not in ('failed', 'http_error', 'fetch_error'))::int as rechecked,
  count(*) filter (where result in ('failed', 'http_error', 'fetch_error'))::int as errors
from deduplicated
group by project_id, day, segment;

revoke all on public.scan_daily_funnel from anon, authenticated;
grant select on public.scan_daily_funnel to service_role;
