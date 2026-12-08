// swarmtrace-sanitize.test.mjs · THE DROP IS SANITIZED IN THE NEST: the pass is deterministic and whole; the receipt is the publisher's shape; the ref is written once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeText, receiptValue, stand, REF, SCHEMA, WORDS, sha256 } from './swarmtrace-sanitize.mjs';
import { validReceipt, SANITIZED_REF } from './swarmtrace-register.mjs';
import { readFileSync } from 'node:fs';

test('the pass withholds what never crosses and keeps the work: L0 paths whole, homes as ~/, key blocks, tokens, secret fields, emails, LAN addresses, device ids; a sha256 stays; twice the same', () => {
  const src = [
    'read /Users/ada-lovelace/.harmony/nest/mac.key.json and /Users/ada-lovelace/code-ec/house/tools/harmony-mesh/nest.mjs',
    'the trace /Users/grace_hopper/.claude/projects/x/y.jsonl held it; sha256 ' + 'a'.repeat(64),
    '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIA\n-----END PRIVATE KEY-----',
    'key sk-abcdefghijklmnopqrstuvwxyz0123 and AKIAABCDEFGHIJKLMNOP and ghp_abcdefghijklmnopqrstuvwxyz0123456789 and xoxb-123456789-abcdef',
    '{"private_pem": "-----BEGIN", "token": "t0k3n", "api_key": "k"}',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def',
    'write to ada@example.com from 192.168.1.20 and 169.254.145.205 and 10.0.0.7; the iPad 00008101-000A1B2C3D4E5F60',
    'public 8.8.8.8 and the docs ~/code-ec/ec-workspace/docs/x.md',
  ].join('\n');
  const r = sanitizeText(src), t = r.text;
  assert.ok(!/ada-lovelace|grace_hopper/.test(t), 'no user name crosses');
  assert.ok(t.includes(`read ${WORDS.paths} and ~/code-ec/house/tools/harmony-mesh/nest.mjs`), t.split('\n')[0]);
  assert.ok(t.includes(`the trace ${WORDS.paths} held it; sha256 ${'a'.repeat(64)}`), 'the trace withheld, the hash kept');
  assert.ok(t.includes(WORDS.keys) && !/BEGIN PRIVATE/.test(t));
  assert.equal((t.match(/\[withheld: a secret\]/g) || []).length, 4 + 3 + 1, 'four tokens, three fields, one bearer');
  assert.ok(t.includes(WORDS.emails) && !/example\.com/.test(t));
  assert.equal((t.match(/\[withheld: a LAN address\]/g) || []).length, 3); assert.ok(t.includes('8.8.8.8'), 'a public address stays');
  assert.ok(t.includes(WORDS.udids) && !/00008101/.test(t));
  assert.deepEqual(r.withheld, { paths: 2, homes: 1, keys: 1, secrets: 8, emails: 1, lan: 3, udids: 1 }); assert.equal(r.n, 16);
  assert.deepEqual(sanitizeText(src), r, 'deterministic');
  assert.deepEqual(sanitizeText('nothing private here, ~/code-ec/house'), { text: 'nothing private here, ~/code-ec/house', withheld: { paths: 0, homes: 0, keys: 0, secrets: 0, emails: 0, lan: 0, udids: 0 }, n: 0 });
  assert.equal(sanitizeText('a swarm copy /Users/x/swarm/run/a.txt', { allow: ['/Users/x/swarm/run'] }).text, 'a swarm copy ~/swarm/run/a.txt', 'level 2: kept, the home pseudonymised');
});

test('the receipt is the publisher\'s shape (swarmtrace-register.mjs validReceipt) and the ref is written once, signed by the client\'s seat; dry writes nothing; the day\'s record passes with nothing withheld', async () => {
  const bytes = Buffer.from('# a trace\nread /Users/me/.harmony/x.json and ~/code-ec/house/a.mjs\n');
  const store = new Map(), puts = [], client = { seat: 'proof-mac', putBlob: async (b) => { puts.push(sha256(b)); return { ok: true }; }, ref: async (n) => store.get(n) || null, cas: async (n, v, expect) => { const cur = store.get(n); if ((cur ? cur.rev : 0) !== expect) throw Object.assign(new Error('rev'), { status: 409 }); const next = { rev: expect + 1, value: v, seat: 'proof-mac', ts: Date.now() }; store.set(n, next); return next; } };
  const d = await stand({ bytes, name: '/x/trace.md', client, dry: true }); assert.equal(d.written, false); assert.equal(puts.length, 0); assert.equal(store.size, 0);
  const r = await stand({ bytes, name: '/x/trace.md', client });
  assert.equal(r.written, true); assert.equal(r.rev, 1); assert.equal(r.ref, REF(r.sha256)); assert.equal(REF, SANITIZED_REF); assert.ok(r.ref.length <= 80 && /^[A-Za-z0-9_.:/-]{1,80}$/.test(r.ref), `the ref fits the Nest's door: ${r.ref}`); assert.equal(r.sha256, sha256(r.out)); assert.deepEqual(puts, [r.sha256]);
  assert.equal(r.out.toString(), '# a trace\nread [withheld: a private path] and ~/code-ec/house/a.mjs\n'); assert.equal(r.value.schema, SCHEMA); assert.equal(r.value.source.sha256, sha256(bytes)); assert.equal(r.value.file, 'trace.md'); assert.equal(r.withheld.paths, 1);
  const stored = store.get(r.ref), item = { sha256: r.sha256, sanitized: { ref: r.ref, rev: stored.rev, seat: stored.seat, ts: stored.ts } };
  assert.equal(validReceipt(item), true, 'what swarmtrace-publish.mjs receiptFromNest reads is a whole receipt');
  const again = await stand({ bytes, name: '/x/trace.md', client }); assert.equal(again.written, false); assert.equal(again.stood, true); assert.equal(again.rev, 1); assert.equal(puts.length, 1, 'once');
  const rec = readFileSync(new URL('./fixtures/a-days-record.md', import.meta.url)); const day = sanitizeText(rec.toString('utf8'));
  assert.equal(day.n, 0, `the day's record: nothing withheld (${JSON.stringify(day.withheld)})`); assert.equal(day.text, rec.toString('utf8'));
  assert.equal(receiptValue({ sha256: 'a'.repeat(64), bytes: 1, source: { sha256: 'b'.repeat(64), bytes: 2 }, file: 'f.md', withheld: {}, seat: 's', at: 'now' }).law, 'tools/harmony-mesh/swarmtrace-sanitize.mjs (membrane.mjs levels: L0 never crosses)');
});
