// A seat's hand on the Nest: append, move a ref by compare-and-swap, put and get blobs, follow the log. Node, stdlib.
// The browser and the phones speak the same six routes with fetch; this is the same thing with a key attached.
// The key and the signature are lib/nest-author.mjs's, never nest.mjs's: that file is the Nest's whole server, and until Oct 14 2026 a hand that
// signs one entry loaded its 27 files for two functions (Harmony among the hands, killed on the new Mac for each of their commits).
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { blake3Hex } from './lib/blake3.mjs';   // THE NAME IS BLAKE3 (Oct 29 2026)
import { loadKey, signEntry } from './lib/nest-author.mjs';
import { mendKeptSockets } from './lib/fetch-kept-socket.mjs';
import { followNest } from './lib/nest-follow.mjs';

// Every hand's reads after a timer (follow's tick, a retry) are written at once on Node 26.7: lib/fetch-kept-socket.mjs, for the whole process.
mendKeptSockets();

export class NestClient {
  constructor(url, seat, { key = loadKey(seat) } = {}) { this.url = url.replace(/\/$/, ''); this.seat = seat; this.key = key; }
  sign(e) { if (!this.key) return e; const withKey = { ...e, seat: this.seat, key: this.key.key }; return { ...withKey, sig: signEntry(withKey, this.key) }; }
  async head() { return (await fetch(this.url + '/nest/head')).json(); }
  async append(type, payload, { cause = [], blobs = [], t = null } = {}) {
    const r = await fetch(this.url + '/nest/append', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(this.sign({ seat: this.seat, type, payload, cause, blobs, t })) });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status, ...j }); return j.entry;
  }
  async ref(name) { return (await (await fetch(`${this.url}/nest/ref/${name}`)).json()).ref; }
  /** Move a ref only if it is still at `expect` (the rev you read). Throws 409 with `current` when someone else won. */
  async cas(name, value, expect, { cause = [], signal } = {}) {
    const body = this.sign({ seat: this.seat, type: 'ref', payload: { name, value, rev: (expect ?? 0) + 1 }, cause, blobs: [], t: null });
    const r = await fetch(`${this.url}/nest/ref/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value, expect, seat: this.seat, key: body.key, sig: body.sig, cause }), ...(signal === undefined ? {} : { signal }) });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status, ...j }); return j.ref;
  }
  async putBlob(bufferOrPath) {
    const buf = Buffer.isBuffer(bufferOrPath) ? bufferOrPath : fs.readFileSync(bufferOrPath);
    const hash = createHash('sha256').update(buf).digest('hex'), b3 = await blake3Hex(buf).catch(() => null);   // THE NAME IS BLAKE3: both names said, the Nest checks both
    const r = await fetch(this.url + '/nest/blob', { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-sha256': hash, ...(b3 ? { 'x-blake3': b3 } : {}) }, body: buf });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j;
  }
  async getBlob(hash) { const r = await fetch(`${this.url}/nest/blob/${hash}`); if (!r.ok) throw new Error(`blob ${hash.slice(0, 12)}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
  /** The log after a cursor: a seq of this Nest, or the vector of origins 'place:count,...' (THE NEST IS HOLY, Oct 23 2026, THE-NEST-IS-HOLY.md piece 4: each origin's
   *  lines after its count, in the answering Nest's order, on whatever Nest answers). */
  async log(after = 0, limit = 500) { return (await this.logAnswer(after, limit)).entries; }
  /** The whole answer of the log: entries, seq, durable, and `origins`, the Nest's vector at its durable edge. */
  async logAnswer(after = 0, limit = 500) { return (await fetch(`${this.url}/nest/log?after=${encodeURIComponent(String(after))}&limit=${limit}`)).json(); }
  /** Follow the log from `after` (a seq; 0: from the head), calling onEntry for each new entry, forever (or until the returned stop() is called), off the Nest's stream (THE LOG RIDES
   *  THE STREAM, Nov 2 2026, lib/nest-follow.mjs; `types` and `refs` narrow it), where the log was read every `everyMs`; a vector reader rides /nest/stream?after=<vector> (nest-wire.mjs). */
  follow(onEntry, { after = 0, everyMs = 1000, types, refs } = {}) {
    const ac = new AbortController(), take = (e) => { try { onEntry(e); } catch {} return false; };   // a throw in onEntry never stops the follow, as on the poll
    void (async () => { for (let seq = after; !ac.signal.aborted;) { const r = await followNest({ nest: this.url, after: seq, types, refs, signal: ac.signal, timeoutMs: 6 * 3600e3, onEntry: take }).catch(() => null); if (r) seq = r.after; else await new Promise((ok) => setTimeout(ok, everyMs)); } })();
    return () => ac.abort();
  }
}
