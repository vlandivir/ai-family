import assert from "node:assert/strict";
import { test } from "node:test";
import { funnelDays, isHouseEvent } from "../lib/scan-summary.ts";

test("funnel totals combine projects but exclude houses and unknown types", () => {
  const rows = [
    {project_id:"a",day:"2026-10-21",segment:"apartments",processed:10,accepted:3,discarded:7,rechecked:9,errors:1},
    {project_id:"b",day:"2026-10-21",segment:"apartments",processed:2,accepted:1,discarded:1,rechecked:1,errors:0},
    {project_id:"a",day:"2026-10-21",segment:"houses",processed:99,accepted:99,discarded:0,rechecked:99,errors:0},
    {project_id:"a",day:"2026-10-21",segment:"unknown",processed:99,accepted:99,discarded:0,rechecked:99,errors:0},
  ];
  const days = funnelDays(rows, "apartments", new Date("2026-10-21T12:00:00Z"));
  assert.equal(days.length,14);
  assert.deepEqual(days[0],{day:"2026-10-21",processed:12,accepted:4,discarded:8,rechecked:10,errors:1});
  assert.equal(days[1].processed,0);
  assert.equal(days.at(-1).day,"2026-10-08");
});

test("funnel uses Belgrade days at midnight and across winter DST transition", () => {
  assert.equal(funnelDays([], "apartments", new Date("2026-10-20T22:30:00Z"))[0].day,"2026-10-21");
  const days=funnelDays([], "apartments",new Date("2026-10-26T00:00:00Z"));
  assert.equal(days[0].day,"2026-10-26");
  assert.equal(days[1].day,"2026-10-25");
  assert.equal(new Set(days.map(d=>d.day)).size,14);
});

test("house journal uses explicit scenario as well as historical house URLs", () => {
  assert.equal(isHouseEvent({source_url:"https://cityexpert.rs/prodaja-nekretnina/beograd/123/house",details:{scenario:"houses"}}),true);
  assert.equal(isHouseEvent({source_url:"https://4zida.rs/prodaja-kuca/beograd/id",details:null}),true);
  assert.equal(isHouseEvent({source_url:"https://4zida.rs/prodaja-stanova/beograd/id",details:null}),false);
  assert.equal(isHouseEvent({source_url:"https://cityexpert.rs/prodaja-nekretnina/beograd?ptId=2",details:null}),true);
});
