// FIDES information containment at the outbound door: label, gate, and receipt every request before it leaves the local node.
//
// Walks each chat body before crossing: every absolute path in a tool call or output is labelled by sensitivity level,
// L0 tool outputs are redacted (transformed with a notice rather than silently dropped), and every crossing emits a receipt.
// Levels (L0 Local/C3 never crosses, L1 Privileged/C2 crosses only when explicitly allowed, L2 Contextual/C1 crosses, L3 Public):
//   L0: secrets, envs, auth, receipts, ledgers, credential stores (~/.ssh, ~/.aws, ~/.gnupg, ~/.harmony, ~/.claude, ~/.codex), and raw traces.
//   L1: workspace docs and local project files.
//   L2: paths explicitly allowed via opts.allow or MEMBRANE_L2 (comma separated).
// Pure: membrane(chatBody, opts) -> { body, receipts, labels }. housePairs() alone reads the local alias list.
import os from 'node:os'; import fs from 'node:fs';

const HOME = process.env.HOME || os.homedir();
const L0 = [/\/secrets\//, /\.env(\.|$)/, /\/auth\.json$/, /\/receipts?(\.|\/)/, /\/ledgers?(\.|\/)/, /\/\.harmony\//, /\/\.claude\//, /\/\.codex\//, /\/\.ssh\//, /\/\.aws\//, /\/\.gnupg\//, /\.jsonl$/];
const L1 = [/\/docs\//, /\/src\//];
const L2_DEFAULT = (process.env.MEMBRANE_L2 || '').split(',').filter(Boolean);
const PATH_RX = /(?:\/Users|\/home)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./ -]*?(?=["'`\s:;,)\]}>]|$)/g;

export function levelOf(p, allow = []) {
  const clean = String(p).replace(/\/+$/, '');
  for (const a of [...L2_DEFAULT, ...allow]) if (a && (clean === a.replace(/\/+$/, '') || clean.startsWith(a.replace(/\/+$/, '') + '/'))) return 2;
  if (L0.some(rx => rx.test(clean))) return 0;
  if (L1.some(rx => rx.test(clean))) return 1;
  return 3;
}

export function pathsIn(text) {
  const out = new Set(); let m; PATH_RX.lastIndex = 0;
  for (const s of String(text || '').matchAll(PATH_RX)) { const p = s[0].replace(/[.,;:]+$/, ''); if (p.length > 8) out.add(p); }
  return [...out];
}

// The tool output's own path: the call that produced it names the file (a read, a cat, a grep over a dir). We pair outputs with
// their call by its id and take the paths of the call's arguments; the output body may also name paths (a grep prints them).
// fides(opts): that judge, one text for both wires (the chat's below, Claude's in lib/purse-messages.mjs membraneMessages) -> { call(id, text): a call's paths
// noted, withheld(id, text): the line said in place of an output that touches L0, or null, receipts(n, wire), labels }.
export function fides(opts = {}) {
  const allow = opts.allow || [], callPaths = new Map(), receipts = [], labels = { l0: new Set(), l1: new Set(), l2: new Set(), l3: new Set() };
  const note = (p) => { const l = levelOf(p, allow); labels['l' + l].add(p); return l; };
  return {
    labels, call: (id, text) => { const ps = pathsIn(text); ps.forEach(note); if (id) callPaths.set(id, ps); },
    withheld: (id, text) => {
      const own = callPaths.get(id) || [], inBody = pathsIn(text);
      if (Math.min(3, ...own.map(note), ...inBody.map(note)) !== 0 || opts.redact === false) return null;
      const culprits = [...new Set([...own, ...inBody])].filter(p => levelOf(p, allow) === 0).slice(0, 6);
      receipts.push({ kind: 'membrane.redact', level: 0, paths: culprits, bytes: String(text || '').length, call: id || null });
      return `[membrane: this tool output carried L0 content (${culprits.join(', ')}) and was withheld at the door. L0 never crosses. Work from your own copy and the paths the wish names.]`;
    },
    receipts: (n, wire) => [...receipts, { kind: 'membrane.allow', ...(wire ? { wire } : {}), l0: labels.l0.size, l1: [...labels.l1].slice(0, 20), l2: labels.l2.size, l3: [...labels.l3].slice(0, 10), messages: n }],
  };
}
export function membrane(chatBody, opts = {}) {
  const messages = Array.isArray(chatBody?.messages) ? chatBody.messages : [], j = fides(opts);
  const out = messages.map(m => {
    if (m && m.role === 'assistant' && Array.isArray(m.tool_calls)) { for (const c of m.tool_calls) j.call(c?.id, c?.function?.arguments); return m; }
    const line = m && m.role === 'tool' ? j.withheld(m.tool_call_id, m.content) : null;
    return line ? { ...m, content: line } : m;
  });
  return { body: { ...chatBody, messages: out }, receipts: j.receipts(messages.length), labels: { l0: [...j.labels.l0], l1: [...j.labels.l1], l2: [...j.labels.l2], l3: [...j.labels.l3] } };
}

// PSEUDONYMS: swaps local usernames, home paths, and machine names for aliases on outbound text/tool calls and restores them inbound.
// THE SCRUBBER NAMES NO ONE: this file is published openly, so it lists no names; each node's pairs live in
// ~/.harmony/purse-aliases.json {"real": "alias", ...}, and aliases carry a digit to avoid accidental collisions.
// THE SWAP MATCHES EVERY CASE and THE PROVIDERS GET EVERY FORM (Dec 3 2026): one pass, longest name first, in any case, a name of several words across any run of whitespace;
// the alias takes the case and the whitespace the text gave, and what is glued after a name of 4 or more goes with it (walkers, walker2). Where a name starts, by its
// length: 5 or more anywhere (xwalker, getWalkerConfig, the second of walkerwalker); 4 after a non-letter (my_boxy, 2boxy, \nboxy in a tool call's arguments), at a capital
// after a lowercase letter or an acronym (loadBoxy, HTTPBoxy) or after itself (boxyboxy); 3 or fewer a whole word (annex stays for ann). An alias of a name of 4 or more
// is revealed wherever it stands, so what went out comes back. THE PROVIDERS GET SCRUBBED WORDS (Dec 3 2026): housePairs() reads that list whole (HARMONY_ALIASES names
// another file, as names-guard.py reads it) or throws, and every caller sends nothing on a throw: no list, a list that cannot be read, one that is not {"real": "alias"}
// (ENOTPAIRS: a name or an alias empty, or not a string), one whose alias holds a name of the list (ESELF: a name mapped to itself, in any case, hides nothing), or one that
// names no one ({}: ENONAMES) never lets a name out.
const DEFAULT_ALIASES = () => { const i = process.argv.indexOf('--aliases'), r = (i >= 0 && process.argv[i + 1]) || process.env.MEMBRANE_ALIASES; if (!r) return []; try { const v = JSON.parse(r); return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.entries(v) : []; } catch { return []; } };
export const aliasMap = (extra = []) => [...DEFAULT_ALIASES(), ...extra].filter(([a, b]) => a && b && a !== b);
export function housePairs(file = process.env.HARMONY_ALIASES || HOME + '/.harmony/purse-aliases.json') { const list = JSON.parse(fs.readFileSync(file, 'utf8')), all = list && typeof list === 'object' && !Array.isArray(list) ? Object.entries(list) : null;
  const code = !all || all.some(([r, a]) => !r.trim() || typeof a !== 'string' || !a.trim()) ? 'ENOTPAIRS' : !all.length ? 'ENONAMES' : ((probe) => all.some(([, a]) => pseudonymise(a, probe).includes('\0')))(all.map(([r]) => [r, '\0'])) ? 'ESELF' : '';   // ESELF: the swap's own pattern finds a name of the list in an alias
  if (code) throw Object.assign(new Error({ ENOTPAIRS: 'the list is not {"real": "alias"}', ESELF: 'an alias holds a name of the list, so it hides nothing', ENONAMES: 'the list names no one' }[code]), { code });
  const hasHome = DEFAULT_ALIASES().some(([r]) => r === HOME) || all.some(([r]) => r === HOME);
  return aliasMap(hasHome ? all : [[HOME, '/Users/user0'], ...all]); }
const SEP = '(?:[\\s._-]|\\\\[nrt])*', SEPX = new RegExp('^' + SEP), esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ci = (s) => [...s.replace(/\s+/g, ' ')].map((c) => (c === ' ' ? SEP : c.toLowerCase() === c.toUpperCase() ? esc(c) : `[${c.toLowerCase()}${c.toUpperCase()}]`)).join('');   // a name in any case, its words across any whitespace, '.', '_', '-', a JSON escape or none (first last, first.last, first_last, FirstLast)
const caseOf = (m, to) => (!to || m === m.toLowerCase() ? to.toLowerCase() : m === m.toUpperCase() ? to.toUpperCase() : /^.[^A-Z]*$/.test(m) ? to[0].toUpperCase() + to.slice(1).toLowerCase() : to), cased = (m, f, to) => { if (!/\s/.test(f)) return caseOf(m, to); const fw = f.replace(/\s+/g, ' ').split(' '), tw = to.split(/\s+/); if (fw.length !== tw.length) return caseOf(m, to); let at = 0; return tw.map((x, i) => { const w = m.slice(at, (at += fw[i].length)), sep = i < tw.length - 1 ? m.slice(at).match(SEPX)[0] : ''; at += sep.length; return caseOf(w, x) + sep; }).join(''); };   // word by word by the listed form's own words: the case each word had and the separators the text gave
const bound = (f, n, dir) => (!/^\w/.test(f) || n >= (dir === 'in' ? 4 : 5) ? '' : n < 4 ? '(?<!(?<!\\\\)\\w)' : `(?:(?<![A-Za-z])|(?<=\\\\[A-Za-z])|(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=${ci(f)}))`) + ci(f) + (n < 4 && /\w$/.test(f) ? '\\b' : '');   // where a name starts and ends, by the real name's length
const built = new WeakMap(), swap = (text, pairs, dir) => { let b = built.get(pairs)?.[dir];   // one pass, longest FROM first; the pattern is built once a list and a way
  if (!b) { const ps = pairs.map(([a, z]) => (dir === 'out' ? [a, z, a] : [z, a, a])).sort((x, y) => y[0].length - x[0].length); b = { ps, exact: new Map(ps), rx: ps.length ? new RegExp(ps.map(([f, , r]) => `(${bound(f, r.length, dir)})`).join('|'), 'g') : null }; built.set(pairs, { ...built.get(pairs), [dir]: b }); }
  return b.rx ? String(text).replace(b.rx, (m, ...g) => b.exact.get(m) ?? cased(m, ...b.ps[g.findIndex((x) => x !== undefined)])) : String(text); };
export const pseudonymise = (text, pairs) => swap(text, pairs, 'out'), reveal = (text, pairs) => swap(text, pairs, 'in');
export const deep = (v, f) => (typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map((x) => deep(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [f(k), k === 'data' && v.type === 'base64' ? x : deep(x, f)])) : v);   // a seat's own content (a tool's input, result or schema): every key and string through f, base64 media whole by its type
// A chat message's text (a string, or its text parts) and its tool calls' arguments through f: each message of a body out, and the model's answer in, so codex runs real paths on this machine.
const textAndCalls = (m, f) => ({ ...m, ...(typeof m?.content === 'string' ? { content: f(m.content) } : Array.isArray(m?.content) ? { content: m.content.map((p) => (p?.type === 'text' && typeof p.text === 'string' ? { ...p, text: f(p.text) } : p)) } : {}), ...(Array.isArray(m?.tool_calls) ? { tool_calls: m.tool_calls.map((c) => ({ ...c, function: { ...c.function, arguments: f(c.function?.arguments || '') } })) } : {}) });
// Whole chat body out: every message's text and tool-call arguments, and the tools' descriptions and parameters (the wish quotes him by name).
export function pseudonymiseBody(chatBody, pairs) {
  const f = (t) => pseudonymise(t, pairs), tools = Array.isArray(chatBody.tools) ? chatBody.tools.map(t => ({ ...t, function: { ...t.function, description: f(t.function?.description || ''), ...(t.function?.parameters ? { parameters: deep(t.function.parameters, f) } : {}) } })) : chatBody.tools;
  return { ...chatBody, messages: (chatBody.messages || []).map((m) => textAndCalls(m, f)), ...(tools ? { tools } : {}) };
}
export const revealChoice = (choice, pairs) => (!choice || !choice.message ? choice : { ...choice, message: textAndCalls(choice.message, (t) => reveal(t, pairs)) });
