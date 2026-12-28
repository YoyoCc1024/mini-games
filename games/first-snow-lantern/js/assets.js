// Shared asset loader. The page host can't serve binary files directly, so every
// binary asset ships as <name>.b64.json = {"mime": "...", "data": "<base64>"}.
const cache = new Map();

async function fetchJSON(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('asset ' + url + ' ' + res.status);
  if (!onBytes || !res.body) return res.json();
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; onBytes(n); }
  const buf = new Uint8Array(n); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}
function b64ToBytes(s) {
  const bin = atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Load assets/<name>.b64.json → { mime, bytes:Uint8Array }. Cached. */
export function loadBytes(name, onBytes) {
  if (!cache.has(name)) cache.set(name, fetchJSON('./assets/' + name + '.b64.json', onBytes).then(j => ({ mime: j.mime, bytes: b64ToBytes(j.data) })));
  return cache.get(name);
}

/** Image asset → THREE.Texture (repeat wrapping, mipmaps, anisotropy). opts: { srgb, repeat:[x,y], anisotropy } */
export async function loadTexture(THREE, name, opts = {}) {
  const { mime, bytes } = await loadBytes(name);
  const blob = new Blob([bytes], { type: mime });
  let img;
  try { img = await createImageBitmap(blob, { imageOrientation: 'flipY' }); }
  catch (e) { img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(blob); }); }
  const tex = new THREE.Texture(img);
  if (img instanceof ImageBitmap) tex.flipY = false; // already flipped
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  tex.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = opts.anisotropy || 4;
  tex.needsUpdate = true;
  return tex;
}

/** glb asset → parsed gltf via GLTFLoader */
export async function loadGLB(GLTFLoader, name) {
  const { bytes } = await loadBytes(name);
  return new Promise((ok, bad) => new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), './', ok, bad));
}
