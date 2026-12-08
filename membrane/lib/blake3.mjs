// blake3.mjs · THE NAME IS BLAKE3 (Oct 29 2026, lane/the-name-is-blake3): the Nest's hand on the name of a blob, by the one law module (harmony-scene.wasm,
//   blake3Hex(bytes) -> Promise<64 hex>                          the name of the bytes
//   blake3Hasher() -> Promise<{ update(bytes), finish() -> hex, close() }>   streaming, for a PUT that arrives in pieces (nest.mjs)
//   blake3Ready() -> Promise<boolean>                              false where the module is not in this tree (an old checkout): callers then name by sha256 alone
// THE NEST SHIPS ITS NAME (Oct 29 2026, lane/the-nest-ships-its-name): this file holds the module's hash doors itself, with node's own modules alone. The Nest's
// release carries only modules from the Nest's folders (stage-mac-nest.py APPROVED), and the first cut of this file reached the doors through the page's
// body-wasm.mjs: the stage refused it at 02:07:12Z ("unapproved module outside Nest: harmony-app/ui/intro/room/body-wasm.mjs") and the Nest stayed on
// 01:13's code. The module rides the release as an asset, at the path it has in the house (stage-mac-nest.py ASSETS); the page's doors stay in body-wasm.mjs,
// the same doors of the same bytes, so a page and the Nest give a blob the same name (tests/the-nest-ships-its-name.test.mjs holds the two to each other).
// COST: the module instantiated once a process (346 KB of wasm), 1 MiB of its memory for the copy an update makes, one page cut in slots for the hashers
// open at once (a slot ~2 KB, a closed hasher's slot taken again); nothing at rest.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const WASM = fileURLToPath(new URL('../../../harmony-app/ui/intro/room/wasm/harmony-scene.wasm', import.meta.url));
export const BLAKE3 = /^[0-9a-f]{64}$/;
const PAGE = 65536, CHUNK = 1 << 20;   // a wasm page; the most one update copies into the module's memory at a time
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
let apiP = null;
async function api() {
  if (!apiP) apiP = (async () => {
    const { instance: { exports: x } } = await WebAssembly.instantiate(await readFile(WASM), {});
    if (typeof x.scene_blake3_init !== 'function') throw new Error('harmony-scene.wasm: no BLAKE3 doors (a module older than the name)');
    const mem = x.memory, size = x.scene_blake3_size(), align = Math.max(8, x.scene_blake3_align());
    const SLOT = Math.ceil((size + 32) / align) * align;   // a hasher's state, then its 32 bytes out
    // regions past the module's own memory (the hash doors never grow it): the copy buffer once, then a page at a time cut in slots
    const take = (n) => { const at = mem.buffer.byteLength; mem.grow(Math.ceil(n / PAGE)); return at; };
    const buf = take(CHUNK), slots = [];
    const slot = () => {
      if (!slots.length) { const at = take(PAGE); for (let s = at + PAGE - SLOT; s >= at; s -= SLOT) slots.push(s); }
      return slots.pop();
    };
    const hex32 = (at) => { const u = new Uint8Array(mem.buffer, at, 32); let h = ''; for (let i = 0; i < 32; i++) h += HEX[u[i]]; return h; };
    function hasher() {
      const state = slot(), out = state + size;
      x.scene_blake3_init(state);
      let open = true;
      return {
        update(bytes) {
          if (!open) throw new Error('the hasher is closed');
          const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
          for (let i = 0; i < u.length; i += CHUNK) {   // a call runs to its end before another starts: one buffer serves every hasher
            const n = Math.min(CHUNK, u.length - i);
            new Uint8Array(mem.buffer, buf, n).set(u.subarray(i, i + n)); x.scene_blake3_update(state, buf, n);
          }
        },
        finish() { if (!open) throw new Error('the hasher is closed'); x.scene_blake3_finish(state, out); return hex32(out); },   // the state kept: more may follow
        close() { if (!open) return; open = false; slots.push(state); },
      };
    }
    return {
      blake3Hex(bytes) { const h = hasher(); try { h.update(bytes); return h.finish(); } finally { h.close(); } },
      blake3Hasher: hasher,
    };
  })().catch((e) => { apiP = null; throw e; });
  return apiP;
}
export async function blake3Ready() { try { await api(); return true; } catch { return false; } }
export async function blake3Hex(bytes) { return (await api()).blake3Hex(bytes); }
export async function blake3Hasher() { return (await api()).blake3Hasher(); }
