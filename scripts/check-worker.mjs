#!/usr/bin/env node
import { heartbeatPath, heartbeatProblem, queueProblem, readJson, writeJson, healthTransition } from "../worker/src/health.js";
import { dbGet } from "../worker/src/db.js";
import { networkErrorCode } from "../worker/src/read-retry.js";

const mode = process.argv[2] || "monitor";
const heartbeat = await readJson(heartbeatPath);
if (mode === "startup") {
  const pid = Number(process.argv[3]);
  if (!Number.isInteger(pid) || pid <= 0) throw new Error("Expected worker PID");
  const problem = heartbeatProblem(heartbeat, Date.now(), pid);
  if (problem) throw new Error(problem);
  console.log(`Worker heartbeat is current (PID ${pid})`);
  process.exit(0);
}
if (mode !== "monitor") throw new Error("Usage: check-worker.mjs [startup PID|monitor]");

const statePath = process.env.WORKER_ALERT_STATE_PATH || "/var/lib/ai-family/worker-alert-state.json";
let problem = heartbeatProblem(heartbeat);
let networkFailure = false;
if (!problem) {
  try {
    process.kill(heartbeat.pid, 0);
  } catch {
    problem = "процесс worker не найден";
  }
}
if (!problem) {
  try {
    problem = queueProblem(await dbGet(
      "agent_jobs?source=eq.telegram&status=in.(queued,running)&select=id,status,created_at,started_at,not_before&order=created_at.asc&limit=1000",
    ));
  } catch (error) {
    networkFailure = true;
    problem = "не удалось проверить очередь: Supabase недоступен";
    console.error(`Queue check failed after retries: ${networkErrorCode(error)}${error.status ? ` HTTP ${error.status}` : ""}`);
  }
}

const previous = await readJson(statePath) || { problem: null, sentAt: null };
const { alertDue, recoveryDue, state } = healthTransition(previous, problem, { networkFailure });
if (alertDue || recoveryDue) {
  const explicit = process.env.TELEGRAM_ALERT_CHAT_ID;
  const allowed = (process.env.TELEGRAM_ALLOWED_USER_IDS || "").split(",").map((id) => id.trim()).filter(Boolean);
  const chatId = explicit || (allowed.length === 1 ? allowed[0] : null);
  if (!chatId) throw new Error("Set TELEGRAM_ALERT_CHAT_ID for worker health notifications");
  if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is empty");
  const message = problem
    ? `⚠️ ai-family: ${problem}. Проверь worker и очередь задач.`
    : "✅ ai-family: worker и очередь снова работают.";
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: message }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok || !(await response.json()).ok) throw new Error("Telegram health notification failed");
  await writeJson(statePath, state);
  console.log(problem ? `Health alert sent: ${problem}` : "Health recovery sent");
} else {
  await writeJson(statePath, state);
  console.log(problem ? `Health issue (${state.failures} consecutive checks): ${problem}` : "Worker and queue healthy");
}
