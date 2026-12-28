// The page never plans anything itself, so walking never has to wait for thinking. One worker goes ahead of the visitor,
// decides what is worth having and sends the drawings; here they are put back together and looked up.
import { Space, inShape } from './space.js';

const make = url => { try { return new Worker(url, { type: 'module' }); } catch { return new Worker(URL.createObjectURL(new Blob([`import ${JSON.stringify(String(url))}`], { type: 'text/javascript' })), { type: 'module' }); } }; // some frames only take workers from a blob
export function helper(url) { // the code is already in the page (see index.html); if a browser will not start a helper from that, it fetches its own copy
  let w, log = []; const h = { busy: 0, onmessage: null, onerror: null, postMessage(m, t) { log?.push([m, t]); w.postMessage(m, t); } }, start = u => { w = make(u); w.onmessage = e => { log = null; h.onmessage?.(e); }; w.onerror = e => { if (log && String(u).startsWith('blob:')) { start(new URL('js/worker.js', document.baseURI)); for (const m of log) w.postMessage(...m); } else h.onerror?.(e); }; }; start(url); return h;
}

const KEYS = ['id', 'type', 'x', 'z', 'yaw', 'W', 'c', 's', 'link', 'lb', 'box', 'prims', 'ladders', 'doors', 'ducks', 'suns', 'key', 'dim', 'blur', 'ripple', 'amb', 'odd', 'host', 'occ', 'rails', 'form'];
export function pack(S) { // everything a body, an ear and a lamp need, nothing that only builders need
  const o = {}; for (const k of KEYS) o[k] = S[k]; o.waters = S.waters.map(w => ({ W: w.W, b: w.b, bb: w.bb, poly: w.poly, shape: w.shape, lit: w.lit, t: w.t })); o.slides = S.slides.map(q => ({ line: q.line, len: q.len, R: q.R, open: q.open })); return o;
}
function unpack(o) { Object.setPrototypeOf(o, Space.prototype); for (const w of o.waters) Object.assign(w, inShape(w.shape)); for (const q of o.slides) q.S = o; return o; }

export class Remote {
  constructor(seed, url) {
    this.name = 'gen'; this.seed = seed; this.known = new Map(); this.list = []; this.gone = []; this.busy = false; this.fresh = false; this.w = helper(url); this.w.postMessage({ src: 'gen', seed, nav: 1, force: window.POOL_FORCE });
    this.w.onmessage = e => { const d = e.data; if (d.guests) { for (const o of d.odds) this.known.set(o.id, unpack(o)); const S = this.known.get(d.guests); if (S) S.guests = d.odds.map(o => o.id); this.fresh = true; return; } if (d.space) { this.known.set(d.space.id, unpack(d.space)); this.fresh = true; return; } if (d.error) { console.error('nav', d.error); this.busy = false; return; } this.busy = false; this.list = d.list; this.near = new Set(d.near); if (this.known.size > 150) this.prune(); if (d.at) this.open?.(d.at); };
  }
  begin(at, saved, see) { this.busy = true; return new Promise((r, no) => { this.open = r; this.w.onerror = e => no(new Error(e.message || 'worker')); this.w.postMessage({ go: at ?? null, saved, see, gone: [] }); }); }
  want(p) { if (!this.busy) { this.busy = true; this.w.postMessage({ p: { x: p.x, y: p.y, z: p.z }, cur: this.cur?.(), see: this.sight?.(), gone: this.gone.splice(0) }); } return this.list; }
  prune() { const keep = new Set(this.list); for (const [id, S] of this.known) { const h = S.host ?? id; if (!keep.has(h) && !this.near.has(h) && !this.held?.(h)) { this.known.delete(id); if (!S.odd) this.gone.push(id); } } }
  space(id) { return this.known.get(id); }
  ready(id) { return this.known.get(id)?.guests !== undefined; } // is it known what stands in there?
  around(x, y, z, r) { const o = []; for (const S of this.known.values()) if (S.inside(x, y, z, r)) o.push(S); return o; }
}
