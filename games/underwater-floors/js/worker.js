// Two kinds of helper share this file: one that plans ahead of the visitor, and some that build. Each derives every
// space from the same rules, so between them only names travel.
import { buildSpace } from './build.js';
import { pack } from './nav.js';
let src = null, ahead = null, sent = new Set(), told = new Set(), ask = []; const q = [];
async function init(m) { if (m.src === 'area1') { const [{ area1 }, { staticSource }] = await Promise.all([import('./area1.js'), import('./world.js')]); src = staticSource(area1(), 'area1'); } else { const { makeSource } = await import('./plan.js'); src = makeSource(m.seed, m.force); } for (const d of q.splice(0)) take(d); }
function take(d) { try { if (d.id) { const S = src.space(d.id), r = buildSpace(S, src.others(d.id), { get: src.space, guests: d.guests?.map(q => src.plan.odd0(q)) }); r.first = !!src.plan?.first(d.id); postMessage(r, [r.vb, r.ib]); } else plan(d); } catch (e) { postMessage({ id: d.id, error: String(e && e.stack || e) }); } }
function plan(d) { // the visitor is here. What should exist, and what does the page not know yet?
  for (const id of d.gone) { sent.delete(id); told.delete(id); } const first = d.go !== undefined, at = first ? d.go ?? src.start(d.saved) : d.p, seen = first && d.see?.length ? d.see.filter(id => src.plan.exists(id)) : [], list = seen.length ? seen : src.want(at, d.cur, d.see), near = seen.length ? seen : src.plan.spacesNear(at.x, at.y + 1, at.z, 22).map(S => S.id); // what is in sight where a visit begins is known already; the rest is thought about while that is being built
  for (const id of new Set([...near, ...list])) if (!sent.has(id)) { sent.add(id); postMessage({ space: pack(src.space(id)) }); } postMessage({ list, near, at: first ? at : null }); ask = [...new Set([...list, ...near])].filter(id => !told.has(id)); while (ask.length && src.plan.bare(ask[0])) tell(ask.shift()); if (!musing) { musing = true; setTimeout(muse, 0); } ahead = src.plan.warm(at.x, at.y + 1, at.z);
}
let musing = false; const tell = id => { told.add(id); let odds = []; try { odds = src.plan.oddsOf(id).map(o => pack(src.plan.odd0(o))); } catch (e) { console.error(e); } postMessage({ guests: id, odds }); }; // what stands in a place is decided after the place itself
function muse() { const t = performance.now(); try { while (ask.length && performance.now() - t < 12) tell(ask.shift()); while (ahead && !ask.length && performance.now() - t < 12) if (ahead.next().done) ahead = null; } catch (e) { console.error(e); ahead = null; } if (ahead || ask.length) setTimeout(muse, 4); else musing = false; } // think a few rooms further while nobody asks
onmessage = e => { if (e.data.src) init(e.data); else if (src) take(e.data); else q.push(e.data); };
