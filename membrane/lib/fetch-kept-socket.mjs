// fetch-kept-socket.mjs — A FETCH ON A KEPT CONNECTION IS WRITTEN AT ONCE (Oct 14 2026, tools/harmony-mesh/LANDING-FETCH-KEPT-SOCKET.md).
// Node 26.7.0, the serving Mac's, bundles undici 8.9.0. From 8.8.0 until 8.10.0 its client holds a request bound for a socket kept alive from an
// earlier answer until an UNREF'D setImmediate has run (scheduleIdleSocketValidation: a turn of the loop to read a close the server may have sent;
// nodejs/undici#5600, mended upstream in 8.10.0 by #5606; the new Mac's Node 26.11 bundles 8.11.2). An unref'd immediate does not keep the loop's
// poll from waiting, so a fetch issued anywhere but an I/O callback (a setImmediate's continuation, a timer's, a handle's close, a child's close)
// waits for the next unrelated wake-up of the process before its request is written: 8 ms to 0.8 s on the serving Mac, 2.4 s seen. The same fetch
// from an I/O callback or a tick of one is written in the same turn (0.1 ms). mendKeptSockets() puts one refed immediate that runs nothing beside
// every dispatch of the process's global dispatcher (the one fetch takes when it is given none): the poll does not wait, and the check phase that
// runs undici's validation comes at once. Only where the bundled undici holds requests so (holds); once a process; what a fetch sends and what it
// is answered are unchanged. Cost: one empty immediate a request, run in the turn that runs the validation; nothing at rest.
const DISPATCHER = Symbol.for('undici.globalDispatcher.2'), MENDED = Symbol.for('harmony.fetch-kept-socket');
const nothing = () => {};

/** holds(version): the bundled undici holds a kept socket's request behind an unref'd immediate (8.8.x and 8.9.x) */
export function holds(version = process.versions.undici) {
  const m = /^(\d+)\.(\d+)\.\d+/.exec(String(version || ''));
  return !!m && Number(m[1]) === 8 && Number(m[2]) >= 8 && Number(m[2]) < 10;
}

/** mendKeptSockets(): true when the global dispatcher's dispatch has its refed immediate beside it (now or before), false where nothing holds */
export function mendKeptSockets({ version = process.versions.undici } = {}) {
  if (!holds(version)) return false;
  if (!globalThis[DISPATCHER]) void globalThis.Headers;   // reading Headers loads Node's undici, which sets the global dispatcher (fetch loads it at its first call)
  const agent = globalThis[DISPATCHER];
  if (!agent || typeof agent.dispatch !== 'function') return false;
  if (agent[MENDED]) return true;
  const dispatch = agent.dispatch;
  agent.dispatch = function dispatchWritten(opts, handler) { const r = dispatch.call(this, opts, handler); setImmediate(nothing); return r; };
  agent[MENDED] = true;
  return true;
}
