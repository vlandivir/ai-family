#!/usr/bin/env node
// Standalone probe: public URLs only, no worker imports, credentials, queue writes or notifications.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const [manifestPath, obscuraPath, outputDir, methodsArg = "direct,obscura", waitArg = "5"] = process.argv.slice(2);
if (!manifestPath || !obscuraPath || !outputDir) throw Error('Usage: node source-access-probe.mjs targets.json /path/to/obscura output-dir [direct,obscura|obscura] [settle-seconds]');
const methods = methodsArg.split(',');
const settleSeconds = Number(waitArg);
if (!methods.length || methods.some(method => !['direct', 'obscura'].includes(method)) || !Number.isFinite(settleSeconds) || settleSeconds < 0 || settleSeconds > 20) throw Error('Invalid methods or settle-seconds');
const targets = JSON.parse(await readFile(manifestPath, 'utf8'));
await mkdir(outputDir, { recursive: true, mode: 0o700 });
const results = [], lastRequest = new Map();
const intervalMs = 60_000;
const jobs = methods.flatMap(method => targets.map((target, index) => ({ target, method, index })));
function summarize(html, baseUrl) {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || null;
  let challenge = null;
  if (/just a moment|attention required|access denied|request rejected/i.test(title || '')) challenge = /cloudflare/i.test(html) ? 'Cloudflare' : 'access_denied';
  if (html.length < 15000 && /captcha-delivery\.com|please enable js and disable/i.test(html)) challenge = 'DataDome';
  const links = new Set();
  for (const match of html.matchAll(/\bhref\s*=\s*(["'])(.*?)\1/gi)) {
    try {
      const url = new URL(match[2].replace(/&amp;/gi, '&'), baseUrl);
      if (!/^https?:$/.test(url.protocol)) continue;
      const host = url.hostname.replace(/^www\./, '');
      const isListing = host === '4zida.rs' ? /\/(?:prodaja-stanova|prodaja-kuca)\/.+\/[a-f0-9]{16,}$|\/novogradnja\/.+\/\d+$/.test(url.pathname)
        : host === 'cityexpert.rs' ? /\/(?:prodaja|izdavanje)-nekretnina\/.+\/\d{3,}\/.+/.test(url.pathname)
        : host === 'nekretnine.rs' ? /\/oglasi\/\d+\/?$/.test(url.pathname)
        : host === 'halooglasi.com' ? /\/nekretnine\/.+\/\d{5,}\/?$/.test(url.pathname)
        : host === 'oglasi.rs' ? /\/oglas\/.+/.test(url.pathname)
        : host === 'estitor.com' ? /\/id-\d+\/?$/.test(url.pathname)
        : host === 'nadjidom.com' ? /\/details\/\d+\//.test(url.pathname) : false;
      if (isListing) { url.search = ''; url.hash = ''; links.add(url.toString().replace('://www.', '://')); }
    } catch {}
  }
  let priceEur = null;
  function findOffer(node) {
    if (!node || typeof node !== 'object') return;
    if ((Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).includes('Offer') && String(node.priceCurrency || 'EUR').toUpperCase() === 'EUR') {
      const price = Number(node.price); if (price >= 20000 && price <= 5000000) priceEur ??= price;
    }
    for (const value of Object.values(node)) if (value && typeof value === 'object') findOffer(value);
  }
  for (const match of html.matchAll(/<script\b[^>]*\btype\s*=\s*(["'])application\/ld\+json\1[^>]*>([\s\S]*?)<\/script>/gi)) try { findOffer(JSON.parse(match[2])); } catch {}
  const readable = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  const pageError = /Došlo je do greške!/i.test(readable) ? 'site_render_error' : null;
  return { title, htmlBytes: Buffer.byteLength(html), challenge, pageError, listingLinks: links.size, priceEur };
}
async function obscuraFetch(url, stem) {
  const htmlPath = join(outputDir, `${stem}.html`), logPath = join(outputDir, `${stem}.log`);
  return new Promise(resolve => {
    const child = spawn('nice', ['-n', '10', obscuraPath, 'fetch', url, '--stealth', '--wait', String(settleSeconds), '--timeout', '30', '--dump', 'html', '--output', htmlPath], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '', timedOut = false;
    const collect = data => { if (log.length < 100000) log += data.toString(); };
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 40_000 + settleSeconds * 1000);
    child.on('error', async error => { clearTimeout(timer); resolve({ error: error.message }); });
    child.on('close', async (exitCode, signal) => {
      clearTimeout(timer); await writeFile(logPath, log, {mode:0o600});
      let html = ''; try { html = await readFile(htmlPath, 'utf8'); } catch {}
      const loadedUrl = log.match(/Page loaded: (https?:\/\/\S+) - /)?.[1];
      resolve({ exitCode, signal, ...(timedOut ? { error: 'process_timeout' } : {}), finalUrl: loadedUrl || url, ...summarize(html, loadedUrl || url) });
    });
  });
}
while (jobs.length) {
  let index = jobs.findIndex(job => Date.now() >= (lastRequest.get(job.target.source) || 0) + intervalMs);
  if (index < 0) {
    const due = Math.min(...jobs.map(job => (lastRequest.get(job.target.source) || 0) + intervalMs));
    await new Promise(resolve => setTimeout(resolve, Math.min(5000, Math.max(1, due - Date.now())))); continue;
  }
  const { target, method, index: targetIndex } = jobs.splice(index, 1)[0];
  const startedAt = new Date().toISOString(), start = Date.now();
  lastRequest.set(target.source, start);
  const stem = `${String(targetIndex).padStart(2, '0')}-${target.source}-${target.kind}-${method}`;
  console.log(JSON.stringify({ event: 'started', source: target.source, kind: target.kind, method, remaining: jobs.length }));
  let outcome;
  try {
    if (method === 'direct') {
      const response = await fetch(target.url, { headers: { 'user-agent': 'ai-family-scan/1.0', accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      const html = await response.text(); await writeFile(join(outputDir, `${stem}.html`), html, {mode:0o600});
      outcome = { httpStatus: response.status, finalUrl: response.url, ...summarize(html, response.url) };
    } else outcome = await obscuraFetch(target.url, stem);
  } catch (error) { outcome = { error: `${error.name}: ${error.message}`, cause: error.cause?.code || null }; }
  // Count cooldown from completion, as the worker does, without reading or mutating its state.
  lastRequest.set(target.source, Date.now());
  const result = { ...target, method, startedAt, durationMs: Date.now() - start, ...outcome }; results.push(result);
  await writeFile(join(outputDir, 'results.json'), JSON.stringify(results, null, 2), {mode:0o600});
  console.log(JSON.stringify({ event: 'finished', ...result, remaining: jobs.length }));
}
console.log(JSON.stringify({ event: 'complete', requests: results.length, sources: [...new Set(targets.map(target => target.source))] }));
