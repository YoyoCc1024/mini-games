// 大震動時的光影：月光的影子順著岩壁往下滑，裂縫的光往上竄。岩壁不動，動的只有照在上面的光。
// 影子的位置直接跟著山升了多少走，所以山落回來，影子也回到原位。一秒最多兩三次明暗，不做快速閃爍。
export const SW = { swA: { value: 0 }, swO: { value: 0 }, ruA: { value: 0 }, ruP: { value: 0 }, wv: { value: 1e4 } }; // wv：撞擊傳到多高
export const packet = (y, p) => Math.pow(.5 + .5 * Math.sin((y - p) * .9), 5);
export function inject(s) {
  Object.assign(s.uniforms, SW);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSw;').replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec4 q=vec4(transformed,1.);
#ifdef USE_INSTANCING
q=instanceMatrix*q;
#endif
vSw=(modelMatrix*q).xyz; }`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSw;uniform float swA,swO,ruA,ruP,wv;').replace('#include <opaque_fragment>', `
if(swA>.001){ float y=vSw.y+vSw.x*.24+swO; float n=sin(y*1.35)+.5*sin(y*2.3+1.3)+.22*sin(y*5.1+vSw.x*1.7); outgoingLight*=mix(1.,mix(.42,1.2,smoothstep(-.3,.24,n)),swA); }
if(ruA>.001) outgoingLight+=diffuseColor.rgb*vec3(1.,.27,.07)*pow(.5+.5*sin((vSw.y-ruP)*.9),5.)*ruA*.2*smoothstep(wv,wv-4.,vSw.y);
#include <opaque_fragment>`);
}
export function lit(m) { m.onBeforeCompile = s => inject(s); return m; }
