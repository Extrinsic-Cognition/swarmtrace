import http from 'node:http';
// nest-follow.mjs - WAIT ON THE NEST WITHOUT A POLL (Oct 16 2026). A one-shot tool that waits for an entry (canvas-say wait, wait --pencil)
// used to read /nest/log every second for as long as it waited: a timer at rest on the serving Mac's one thread, one per waiting agent,
// with no end (CLAUDE.md rule 7, "no task outlives its use"). Here the entries after `after` of the `types` asked come off the Nest's own
// stream (/nest/stream, the same door the glasses hold: nothing moves while nothing lands), the log read catches up what landed before the
// stream opened or after a gap, and every wait has a deadline. A Nest without the stream door (or a proxy that cuts it) gets the old poll. THE LOG RIDES THE STREAM (Nov 2 2026, ../THE-LOG-RIDES-THE-STREAM-LANDING.md): the followers for good ride here too; a drop reopens, the beat carries the cursor, a head below it is a Nest born again.
const SSE = /^text\/event-stream/;

/** Entries of `types` (comma list) after `after`, each handed to `onEntry(entry)` until it answers true (found). Resolves {found:true, after}
 *  or {timeout:true, after} after `timeoutMs` or once `signal` aborts. `fetchImpl` and `sleep` are injectable for the proof. */
export async function followNest({ nest, after = 0, types, refs, onEntry, timeoutMs = 600_000, signal, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), pageSize = 200 }) {
  const base = String(nest).replace(/\/$/, ''), deadline = Date.now() + timeoutMs, typed = types ? `&types=${encodeURIComponent(types)}` : '', narrowed = refs ? `&refs=${encodeURIComponent(refs)}` : '';
  const get = (p, ms = 10_000) => fetchImpl(`${base}${p}`, { signal: AbortSignal.timeout(ms) }).then((r) => r.json());
  if (!after) after = Number((await get('/nest/head')).seq) || 0;
  let streamless = false, rest = false;
  for (;;) {
    // What has landed already (before the first open, between two opens, or past a gap): the log, page by page.
    const from = after;
    for (;;) {
      const d = await get(`/nest/log?after=${after}&limit=${pageSize}${typed}`).catch(() => null);
      const page = d?.entries || [];
      if (Number(d?.seq) < after) { after = Number(d.seq); continue; }   // a head below the cursor: a Nest born again, followed from its head (the rite's RE-FOLLOW of Sept 30)
      for (const e of page) { after = Math.max(after, e.seq); if (await onEntry(e)) return { found: true, after }; }
      if (page.length < pageSize) { const edge = Number(d?.durable ?? d?.seq); if (!page.length && edge > after) after = edge; break; }   // never past a line in flight
    }
    const left = deadline - Date.now();
    if (left <= 0 || signal?.aborted) return { timeout: true, after };
    // The old poll where the Nest has no stream door; and a breath before reopening a stream that closed, dropped or gapped with nothing new
    // behind it (a Nest being born again, a gap that stands), so neither is asked in a tight loop.
    if (streamless || (rest && after === from)) { await sleep(Math.min(1000, left)); if (streamless) continue; }
    const live = await streamNest({ base, after, typed: typed + narrowed, fetchImpl, signal, ms: deadline - Date.now(), onBeat: (seq) => { after = Math.max(after, seq); }, onEntry: async (e) => { if (!e.hour) after = Math.max(after, e.seq); return onEntry(e); } });   // a line of the hour has no seq of its own
    if (live.found) return { found: true, after };
    if (live.unavailable) streamless = true;
    rest = !live.unavailable;   // a gap, a closed or dropped stream or the deadline: the loop above reads the log and decides
  }
}

async function streamNest({ base, after, typed, fetchImpl, ms, signal, onEntry, onBeat }) {
  const control = new AbortController(), timer = setTimeout(() => control.abort(), ms), stop = () => control.abort(); if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  try {
    const r = await fetchImpl(`${base}/nest/stream?after=${after}${typed}`, { headers: { accept: 'text/event-stream' }, signal: control.signal });
    if (!r.ok || !SSE.test(r.headers.get('content-type') || '') || !r.body) return r.status >= 500 ? { closed: true } : { unavailable: true };   // a Nest's own error is a drop
    const decoder = new TextDecoder(); let pending = '';
    for await (const bytes of r.body) {
      pending += decoder.decode(bytes, { stream: true }).replace(/\r\n/g, '\n');
      if (pending.length > 4_000_000) return { gap: true };   // a line past the Nest's own cap: take the log instead
      let at;
      while ((at = pending.indexOf('\n\n')) >= 0) {
        const lines = pending.slice(0, at).split('\n'); pending = pending.slice(at + 2);
        const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
        if (!data) continue;   // ": beat" and other comments
        if (lines.some((l) => /^event:\s*gap$/.test(l))) return { gap: true };   // the Nest could not replay from `after`: the log fills it
        if (lines.some((l) => /^event:\s*beat$/.test(l))) { const id = Number((lines.find((l) => l.startsWith('id:')) || '').slice(3)); if (id > 0) onBeat(id); continue; }   // every line to its id came
        let e; try { e = JSON.parse(data); } catch { continue; }
        if (e && Number.isSafeInteger(e.seq) && typeof e.type === 'string' && (await onEntry(e))) return { found: true };
      }
    }
    return { closed: true };
  } catch (error) {
    return control.signal.aborted ? { timeout: true } : { closed: true };   // a dropped connection: reopened after a breath
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

// THE RITE HEARS A SILENT STREAM (Dec 2 2026): ONE follower of the Nest's stream for every socket the rite holds (the bubble's four, the radio's,
// the journey's, the host's, the whiteboard's anchors). Before it, seven copies reopened only on an 'error' or a 'close': a stream gone silent without closing (a
// wedged Nest, a half-open socket) froze its follower for ever, the radio's word and every glass's face as they stood until the rite restarted, and nothing said so.
// The states: closed -> opening -> live (heard: the ms of the last event, a beat or an entry; after a silence a bare 200 is not the Nest heard) -> silent (nothing heard for QUIET_BEATS of the Nest's beats: a typed reader is beaten every
// 2 s, nest.mjs THE HEARTBEAT) -> closed, reopened `again` ms after; a non-200 is a close. opened() runs at each open (the read of what stands); on(entry, event, id)
// at each event that carries data, the beat too. The drop is said once and the return once with its count. The watchdog is the socket's own idle timer: armed only while a socket is open.
export const BEAT_MS = 2000, QUIET_BEATS = 10;   // 20 s, the bound the house's other followers of the Nest keep (harmony-blockd held.rs "the stream said nothing for 20 s"): on a loaded Mac a beat can be late by more than 10 s
export function follow({ url, on, opened = null, name = 'rite', log = () => {}, again = 5000, quiet = QUIET_BEATS * BEAT_MS }) {
  const S = { state: 'closed', heard: null, since: null, opens: 0, drops: 0, down: 0, why: null, req: null, timer: null, stopped: true };
  const live = () => { S.state = 'live'; S.heard = Date.now(); S.since = null; if (S.down) { log(`${name}: the Nest's stream is back after ${S.down} reopening(s)`); S.down = 0; } };
  function open() {
    if (S.stopped || S.req) return; S.state = 'opening';
    const req = S.req = http.get(new URL(typeof url === 'function' ? url() : url), { agent: false, headers: { accept: 'text/event-stream' } }, (r) => {
      if (r.statusCode !== 200) { r.resume(); return req.destroy(new Error(`the stream answered ${r.statusCode}`)); }
      S.opens++; if (S.since == null) live();   // after a silence only an event is the Nest heard, never a bare 200
      if (opened) try { opened(); } catch { /* its own */ }
      let buf = ''; r.setEncoding('utf8'); r.on('error', () => {});
      r.on('data', (d) => { buf += d; if (buf.length > 4_000_000) buf = buf.slice(-262144); let i;
        while ((i = buf.indexOf('\n\n')) >= 0) { const b = buf.slice(0, i); buf = buf.slice(i + 2); let ev = 'message', e = null, id = null; const data = [];
          for (const line of b.split('\n')) if (line.startsWith('id:')) id = Number(line.slice(3)); else if (line.startsWith('event:')) ev = line.slice(6).trim(); else if (line.startsWith('data:')) data.push(line.slice(5));
          if (!data.length) continue; if (S.state === 'live') S.heard = Date.now(); else live(); try { e = JSON.parse(data.join('\n')); } catch { /* no entry */ } try { on(e, ev, id); } catch { /* its own */ } } });
    });
    req.setTimeout(quiet, () => { S.state = 'silent'; S.since = S.heard; req.destroy(new Error(`nothing heard for ${quiet / 1000} s`)); });
    const closed = (x) => { if (S.req !== req) return; S.req = null; S.state = 'closed'; S.why = (x && x.message) || 'closed'; if (S.stopped) return; S.drops++;
      if (!S.down++) log(`${name}: the Nest's stream dropped; reopening every ${Math.round(again / 1000)} s (${S.why})`);
      clearTimeout(S.timer); S.timer = setTimeout(open, again); if (S.timer.unref) S.timer.unref(); };
    req.on('error', closed); req.on('close', closed);
  }
  return { start() { if (S.stopped) { S.stopped = false; open(); } return this; }, stop() { S.stopped = true; clearTimeout(S.timer); const r = S.req; S.req = null; S.state = 'closed'; try { if (r) r.destroy(); } catch { /* gone */ } },
    state: () => ({ state: S.state, heard: S.heard, since: S.since, opens: S.opens, drops: S.drops, down: S.down, why: S.why }) };
}
