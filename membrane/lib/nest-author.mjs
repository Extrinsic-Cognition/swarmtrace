// lib/nest-author.mjs · WHAT AN AUTHOR OF THE NEST HOLDS: the bytes it signs, its key, its signature. Stdlib only; nothing runs at rest.
//
// These were nest.mjs's own lines until Oct 14 2026: canonical, flatten, bodyOf and signEntry word for word, the keys folder and loadKey with the
// folder made a word of its own (below). Why they have a file: nest.mjs is the Nest's whole server, and every seat's hand on the Nest
// (nest-client.mjs) took loadKey and signEntry out of it, so a process that signs one entry loaded the server and the 25 files only the server
// imports. Harmony is such a process: three of its files named nest.mjs for these names alone, which made 26 of the 105 house files it loaded,
// and the new Mac's follow job kills Harmony when a pulled file is one it loads (tools/house-follow/LANDING.md has the count).
// Measured on the serving Mac that day (the quickest of five): a hand's load, nest-client.mjs and all it imports, is 8.5 ms of CPU; with nest.mjs
// behind it, it was 45 ms, 27 house files and 461 KB of source read, three awaited imports at the top of the server.
//
// THE SERVER IS TO RUN THESE SAME FUNCTIONS: nest.mjs imports this file and exports canonical, bodyOf, loadKey and signEntry as it always did, so
// its other importers change nothing. That import is a commit of its own, after the one that made this file; until it has landed nest.mjs holds
// its own copy of each line, and this file's test holds the two equal. Which of the two stands in a tree: read nest.mjs for this file's name.
//
// THE KEYS FOLDER, AND WHEN IT IS READ. keysDir() is the one place that says where a seat's key lies. Each reader fixes its folder ONCE, AT ITS OWN
// LOAD, as nest.mjs always did: KEYS_DIR below is this file's reading, the folder of a hand; the server's is the one nest.mjs takes when IT loads.
// The two moments differ in a process that loads a hand first and sets up a Nest of its own after (lib/harmony-canvas-nest.test.mjs does), which is
// why the server does not borrow this file's reading. And the guard at the top of harmony-aiolos.mjs (the house's own modules load only after a copy
// has moved its home) holds for this file as it held for nest.mjs: load it before the move and a copy holds the house's own keys.
//
// KEEP IT SMALL: this file imports node's built-ins and nothing else (its test holds that). One import of a house file here and every seat's hand
// loads it again.
// The same rule is also written out again, as copies their own tests hold equal to the Nest's, in harmony-mac/runtime/lib/nest-sign.mjs,
// lib/nest-join.mjs, lib/take-record/src, scene-hub/src/nest-bridge.mjs and harmony-app/tools/nest-join.
// Test: node --test tools/harmony-mesh/lib/nest-author.test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPrivateKey, sign as edSign } from 'node:crypto';

/** Where a seat's key file lies: NEST_KEYS, else the home's .harmony/nest. Answered for the moment it is asked. */
export const keysDir = () => process.env.NEST_KEYS || path.join(os.homedir(), '.harmony/nest');
/** This file's own reading, taken once, at its load: the folder a hand's key comes from. */
export const KEYS_DIR = keysDir();

export const canonical = (o) => JSON.stringify(o, Object.keys(flatten(o)).sort());
function flatten(o, out = {}, p = '') { if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) { out[k] = 1; flatten(o[k], out, p); } else if (Array.isArray(o)) o.forEach(v => flatten(v, out, p)); return out; }
/** The bytes an author signs and the chain hashes: the entry without server-assigned fields. */
export const bodyOf = (e) => canonical({ seat: e.seat, type: e.type, payload: e.payload ?? null, cause: e.cause ?? [], blobs: e.blobs ?? [], key: e.key ?? null, t: e.t ?? null });

/** A seat's key as `nest.mjs keygen` wrote it in `dir` ({seat, key: the SPKI DER in hex, private_pem, created}), or null when the seat has none there. */
export function loadKeyFrom(dir, seat) { const f = path.join(dir, `${seat}.key.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }
/** The same, from the folder this file fixed at its load. */
export function loadKey(seat) { return loadKeyFrom(KEYS_DIR, seat); }
export function signEntry(e, rec) { const b = Buffer.from(bodyOf({ ...e, key: rec.key })); return edSign(null, String(rec.key).length === 5228 ? Buffer.concat([Buffer.from('harmony-sign/1\0\0\x0charmony:nest', 'latin1'), b]) : b, createPrivateKey(rec.private_pem)).toString('hex'); }
