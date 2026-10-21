import assert from "node:assert/strict";
import { test } from "node:test";
import { heartbeatProblem, queueProblem, healthTransition } from "../src/health.js";

const now = Date.parse("2026-09-27T12:00:00Z");
const ago = (minutes) => new Date(now - minutes * 60_000).toISOString();

test("intermittent Supabase failures never send alert or recovery", () => {
  let state = { problem: null, sentAt: null };
  for (const problem of ["Supabase unavailable", null, "Supabase unavailable", null]) {
    const next = healthTransition(state, problem, { networkFailure: Boolean(problem), now });
    assert.equal(next.alertDue, false);
    assert.equal(next.recoveryDue, false);
    state = next.state;
  }
});

test("persistent outage alerts once and requires two successful checks to recover", () => {
  let state = { problem: null, sentAt: null };
  for (let i = 1; i <= 4; i++) {
    const next = healthTransition(state, "Supabase unavailable", { networkFailure: true, now });
    assert.equal(next.alertDue, i === 3);
    state = next.state;
  }
  let next = healthTransition(state, null, { now });
  assert.equal(next.recoveryDue, false);
  next = healthTransition(next.state, "Supabase unavailable", { networkFailure: true, now });
  assert.equal(next.recoveryDue, false);
  next = healthTransition(next.state, null, { now });
  assert.equal(next.recoveryDue, false);
  next = healthTransition(next.state, null, { now });
  assert.equal(next.recoveryDue, true);
  assert.equal(next.state.problem, null);
  assert.equal(healthTransition(next.state, null, { now }).recoveryDue, false);
});

test("worker failure alerts immediately and legacy state recovers without flapping", () => {
  assert.equal(healthTransition({}, "worker missing", { now }).alertDue, true);
  const legacy = { problem: "fetch failed", sentAt: new Date(now).toISOString() };
  const first = healthTransition(legacy, null, { now });
  assert.equal(first.recoveryDue, false);
  assert.equal(healthTransition(first.state, null, { now }).recoveryDue, true);
  assert.equal(healthTransition(legacy, "fetch failed", { now: now + 61 * 60_000 }).alertDue, true);
});

test("startup requires a current heartbeat from the new worker process", () => {
  assert.equal(heartbeatProblem({ pid: 42, at: ago(0) }, now, 42), null);
  assert.match(heartbeatProblem({ pid: 41, at: ago(0) }, now, 42), /запуск/);
  assert.match(heartbeatProblem({ pid: 42, at: ago(2) }, now, 42), /устарел/);
});

test("queue alert distinguishes idle backlog from an active agent", () => {
  const queued = { status: "queued", created_at: ago(11), not_before: ago(11) };
  assert.match(queueProblem([queued], now), /очереди/);
  assert.equal(queueProblem([queued, { status: "running", created_at: ago(11), started_at: ago(5) }], now), null);
  assert.match(queueProblem([{ status: "running", created_at: ago(45), started_at: ago(41) }], now), /40 минут/);
  assert.equal(queueProblem([{ ...queued, not_before: new Date(now + 60_000).toISOString() }], now), null);
});
