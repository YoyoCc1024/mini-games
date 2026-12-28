// Thin WebGL2 helpers.
import { FULL_VS } from './shaders.js';
export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); if (!gl) return null;
  const a = gl.getExtension('EXT_color_buffer_float'), b = gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('OES_texture_float_linear'); gl.getExtension('EXT_float_blend'); if (!a && !b) return null; return gl;
}
export function program(gl, vs, fs, label) {
  const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); p[t] = h; }
  gl.linkProgram(p); return { p, label, vs, fs, u: null };
}
export function compiled(gl, list) { const x = gl.getExtension('KHR_parallel_shader_compile'); return !x || list.every(P => P.u || gl.getProgramParameter(P.p, x.COMPLETION_STATUS_KHR)); } // finished in the background?
export function ready(gl, P) { // resolved lazily so that the browser may compile in parallel
  if (P.u) return P; if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) { const l = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map(t => gl.getShaderInfoLog(P.p[t])).join('\n') + gl.getProgramInfoLog(P.p); throw new Error('shader ' + P.label + ': ' + l); }
  P.u = {}; const n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(P.p, i); P.u[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(P.p, a.name); } return P;
}
export function texture(gl, w, h, ifmt, fmt, type, filter, data = null, mips = false) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); if (mips) gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, ifmt, w, h); else gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
}
export function target(gl, w, h, o = {}) { // colour target, half float by default
  const tex = o.tex ?? texture(gl, w, h, o.ifmt ?? gl.RGBA16F, o.fmt ?? gl.RGBA, o.type ?? gl.HALF_FLOAT, o.filter ?? gl.LINEAR, null, o.mips), fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  let rb = o.depth ?? null; if (rb === true) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); } if (rb) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | (rb ? gl.DEPTH_BUFFER_BIT : 0)); return { tex, fbo, rb, w, h };
}
export function freeTarget(gl, t, keepDepth) { if (!t) return; gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); if (t.rb && !keepDepth) gl.deleteRenderbuffer(t.rb); }
export const full = (gl, fs, label) => program(gl, FULL_VS, fs, label);
