// All GLSL. Positions are always relative to the camera, so nothing loses precision however far one walks.
// The caustics pass uses the differential-area idea of Evan Wallace's "WebGL Water" (MIT, 2011), rewritten for two kinds of light path.
import { M } from './materials.js';
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp samplerCube;
`;
export const FULL_VS = HEAD + `out vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;

const HASH = `
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
`;
// distance impostor: a small cube map that also knows how far everything is, so reflections line up with the room.
// The reflected ray is followed step by step until it passes behind what the map has seen; then the last open spot counts.
const ENV = `
uniform samplerCube uEnv,uEnvB; uniform vec3 uEnvC,uEnvD; uniform float uEnvOn,uEnvMix; // two maps, made a few steps apart: one slowly takes over from the other
vec3 envOf(samplerCube E,vec3 C,vec3 P, vec3 R, float rough, float fr, float fp){ // fr, fp: how fast ray and place change from one pixel to the next. Faster than the map can tell means softer, never sparkling
  float dl=clamp((rough-.12)*18.,0.,3.); // a dull surface sees soft outlines
  vec3 p=P-C,q; float a=0.,b=.3,l=1.,d=0.; bool hit=false; for(int i=0;i<9;i++){ q=p+R*b; l=length(q); d=textureLod(E,q,dl).a; if(l>d*1.035+.03){ hit=true; break; } a=b; b=b*1.75+.1; }
  if(hit){ for(int i=0;i<5;i++){ float m=.5*(a+b); q=p+R*m; l=length(q); d=textureLod(E,q,dl).a; if(l>d*1.035+.03) b=m; else a=m; } q=p+R*b; l=length(q); if(l-textureLod(E,q,0.).a>.25+.12*l) q=p+R*a; l=length(q); }
  float t=hit?b:40.; float lod=max(rough*9.*clamp(t/(t+.7),.25,1.),log2(max((fr*t+fp)/max(l,.2)*70.,1.)));
  return min(textureLod(E,q,min(lod,5.5)).rgb,vec3(16.))*uEnvOn;
}
vec3 envAt(vec3 P,vec3 R,float rough,float fr,float fp){ vec3 a=envOf(uEnv,uEnvC,P,R,rough,fr,fp); return uEnvMix>0.?mix(a,envOf(uEnvB,uEnvD,P,R,rough,fr,fp),uEnvMix):a; }
`;
const WIN = `
uniform vec4 uWin; // window centre x,z (camera relative), 1/size, water level y (camera relative)
uniform sampler2D uSurf; uniform sampler2D uCau; uniform float uLive; // uLive: 0 while the water is a perfect mirror
vec2 winUv(vec2 p){ return (p-uWin.xy)*uWin.z+.5; }
float winFade(vec2 uv){ vec2 e=abs(uv-.5); return 1.-smoothstep(.42,.49,max(e.x,e.y)); }
`;

// Where does a point under water appear to be? Finds the spot on the surface where the bent ray crosses (eye at the origin).
const SNELL = `
vec4 appear(vec3 p,float lvl){ // same ray, same ground position, only the height changes: the image never folds over itself
  float a=max(-lvl,.006),b=max(lvl-p.y,0.),D=length(p.xz); if(b<1e-4) return vec4(p,length(p)); float s=0.,s2=0.,c2=1.;
  for(int i=0;i<7;i++){ float q=1./sqrt(1.+s*s); s2=s*q*.7502; c2=sqrt(1.-s2*s2); float F=a*s+b*s2/c2-D, g=a+b*.7502*q*q*q/(c2*c2*c2); s=max(s-F/g,0.); }
  float q=1./sqrt(1.+s*s); s2=s*q*.7502; c2=sqrt(1.-s2*s2); return vec4(p.x,s>1e-4?-max(D/s,a):-(a+b*.7502),p.z,a/q+b/c2); }
`;
export const WORLD_VS = HEAD + SNELL + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUv; layout(location=3) in vec4 aL; layout(location=4) in vec4 aX; layout(location=5) in uint aM;
uniform mat4 uVP; uniform vec3 uOff; uniform float uMirror, uFlip; // uFlip=1: mirror everything in the plane y=uMirror
uniform vec4 uPup; uniform mat3 uRot; uniform float uDyn; uniform vec3 uCube[6]; uniform float uScale; uniform float uWarp; uniform float uLevels[4];
out float vD; out vec3 vPin; out vec3 vN; out vec2 vUvin; out vec3 vL; out vec3 vX; out float vF; flat out int vM; flat out int vW; // vF: how much of the light has come in from a much brighter place next door
void main(){
  vec3 p=aPos, n=aN; if(uDyn>.5){ p=uRot*p; n=normalize(uRot*n); }
  vec3 vP=p+uOff; vPin=vP; vN=n; vUvin=aUv; vL=aL.rgb; vX=aX.xyw; vM=int(aM); int wf=int(aX.z*255.+.5); vW=wf&7; vF=float(wf>>3)/31.; vF*=vF; if(uPup.z>0.) vF=1.-vF;
  if(uDyn>.5){ vec3 k=n*n; vec3 q=k.x*uCube[n.x>0.?0:1]+k.y*uCube[n.y>0.?2:3]+k.z*uCube[n.z>0.?4:5]; vL=pow(max(q/uScale,0.),vec3(.33333)); vX=vec3(0.,1.,0.); vW=0; vF=0.; }
  vec3 q=vP; vD=length(vP); if(uFlip>.5) q.y=2.*uMirror-q.y; else if(uWarp>.5&&vW>0){ float l=uLevels[vW-1]; if(l<.03&&vP.y<l){ vec4 a=appear(vP,l); q=a.xyz; vD=a.w; } } gl_Position=uVP*vec4(q,1.);
}`;

const TILE = `
uniform sampler2D uMat;
struct Mt{ vec4 a,b,c,d,e; };
Mt matl(int i){ Mt m; m.a=texelFetch(uMat,ivec2(0,i),0); m.b=texelFetch(uMat,ivec2(1,i),0); m.c=texelFetch(uMat,ivec2(2,i),0); m.d=texelFetch(uMat,ivec2(3,i),0); m.e=texelFetch(uMat,ivec2(4,i),0); return m; }
struct Sf{ vec3 alb; vec2 nt; vec2 nl; float rough; float spec; float gr; }; // nl: the lean of the whole tile, without its edges
float vn3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 a=i.xy+i.z*vec2(37.,17.),b=a+vec2(37.,17.); const vec2 e=vec2(1,0); return mix(mix(mix(h21(a),h21(a+e),f.x),mix(h21(a+e.yx),h21(a+1.),f.x),f.y),mix(mix(h21(b),h21(b+e),f.x),mix(h21(b+e.yx),h21(b+1.),f.x),f.y),f.z); }
vec3 grain(vec3 P, float w, inout vec3 alb){ // stone has no grain along its skin, it has one all the way through
  float a=clamp(1.6-w*60.,0.,1.),b=clamp(1.6-w*14.,0.,1.),c=clamp(1.6-w*4.,0.,1.); vec3 n=vec3(0.); alb*=1.+.10*(vn3(P*6.5)-.5)*c; if(b>0.){ alb*=1.+.13*(vn3(P*23.)-.5)*b; n+=(vec3(vn3(P*13.),vn3(P*13.+31.),vn3(P*13.+67.))-.5)*.085*b; } if(a>0.){ float g=vn3(P*88.); alb*=1.+(.20*(g-.5)-.22*smoothstep(.80,.95,g))*a; n+=(vec3(vn3(P*52.),vn3(P*52.+31.),vn3(P*52.+67.))-.5)*.17*a; } return n; }
Sf tiles(vec2 uv, Mt m, vec2 w, float edge, bool wall, float seed){
  Sf s; s.nt=s.nl=vec2(0.); s.rough=m.b.a; s.spec=1.; s.gr=0.; int pat=int(m.a.w+.5); vec2 size=m.a.xy; vec3 col=m.b.rgb;
  if(pat==4){ if(size.x>.5){ s.spec=.30; float k=edge>8.?1.:edge/2.55; s.alb=mix(m.c.rgb,col,smoothstep(.35,.95,k))*mix(.38,1.,k); return s; } // cut stone. edge carries what its folds and veins do to it; the grain comes later, see grain()
    float n=vnoise(uv*3.)*.5+vnoise(uv*11.)*.3+vnoise(uv*47.)*.2; s.alb=col*(.97+.05*n); s.spec=.25; return s; }
  if(pat==5||pat==7){ s.alb=col; if(pat==7){ float n=vnoise(uv*vec2(2.,9.)); s.nt=(vec2(n,vnoise(uv*7.+9.))-.5)*.02; } return s; }
  if(pat==8){ float f=abs(fract(uv.x/size.x)-.5)*size.x, c=clamp((.009-f)/max(w.x,1e-4)+.5,0.,1.); c=mix(c,.45,smoothstep(.4,1.2,w.x/size.x)); s.alb=mix(col,vec3(.03,.05,.06),c); s.gr=c; return s; }
  vec2 q=uv/size; if(pat==1) q.x+=.5*mod(floor(q.y),2.); vec2 id=floor(q), f=q-id; vec2 far=smoothstep(.35,1.1,w/size);
  float r=h21(id+seed*17.); vec2 r2=h22(id+seed*31.+7.);
  bool cope=!wall&&m.e.z>0.&&edge<m.e.z;
  if(pat==2) col=mix(mod(id.x+id.y,2.)<.5?col:m.c.rgb,mix(col,m.c.rgb,.5),max(far.x,far.y));
  else if(pat==3) col=mix(r2.x<.4?m.c.rgb:col,mix(col,m.c.rgb,.4),max(far.x,far.y));
  else if(pat==9){ float k=abs(fract(uv.y/m.e.x+.5)-.5)*m.e.x; col=mix(col,m.c.rgb,step(k,m.e.y*.5)); }
  if(wall&&pat!=9&&m.e.y>m.e.x&&uv.y>m.e.x&&uv.y<m.e.y) col=m.c.rgb;
  if(cope) col=m.c.rgb;
  vec2 d=min(f,1.-f)*size, hw=vec2(m.a.z*.5); if(!wall&&m.e.z>0.) d.x=min(d.x,abs(edge-m.e.z));
  vec2 cv=clamp((hw+w*.5-d)/w,vec2(0.),min(vec2(1.),2.*hw/w)); cv=mix(cv,2.*hw/size,far); float g=1.-(1.-cv.x)*(1.-cv.y);
  vec2 bv=(1.-clamp((d-hw)/m.e.w,0.,1.)); bv*=bv*clamp(1.6-w/m.e.w*.8,0.,1.); vec2 sg=sign(f-.5);
  float keep=1.-max(far.x,far.y), sm=smoothstep(.10,.42,max(w.x/size.x,w.y/size.y)); // a tile's own tilt, once too small to see, becomes softness
  s.nl=((r2-.5)*2.*m.d.a+(f-.5)*.012)*(1.-sm); s.nt=bv*sg*.55*(1.-g)+s.nl; s.rough+=.22*sm;
  col*=1.+(r-.5)*2.*m.c.a*keep; s.alb=mix(col,m.d.rgb,g); s.gr=g; s.rough=mix(s.rough,.75,g); s.spec=1.-.85*g;
  return s;
}
`;

// a child has been here with a wax crayon. uv: whole part = which drawing / which hand, fraction = place on the sheet
const SCRAWL = `
float seg(vec2 p,vec2 a,vec2 b){ vec2 q=p-a,r=b-a; return length(q-r*clamp(dot(q,r)/dot(r,r),0.,1.)); }
float box4(vec2 p,vec2 a,vec2 b,vec2 c,vec2 d){ return min(min(seg(p,a,b),seg(p,b,c)),min(seg(p,c,d),seg(p,d,a))); }
float scrawl(vec2 p,int k,float s){ vec2 q=p; p+=(vec2(vnoise(p*6.+s*9.),vnoise(p*6.+s*9.+31.))-.5)*.045; float d=9.;
  if(k==0){ d=min(min(seg(p,vec2(.18,.03),vec2(.2,.93)),seg(p,vec2(.2,.93),vec2(.79,.96))),seg(p,vec2(.79,.96),vec2(.82,.02))); d=min(d,abs(length(p-vec2(.68,.46))-.022)); d=min(d,seg(p,vec2(.1,.03),vec2(.9,.02))); }
  else if(k==1){ float n=6.+floor(h11(s*3.1)*27.); float row=floor((1.-p.y)*3.), g=floor(p.x*4.); float base=(row*4.+g)*5.; vec2 c=vec2(fract(p.x*4.),fract((1.-p.y)*3.)); for(int i=0;i<4;i++) if(base+float(i)<n){ float x=.16+.17*float(i)+(h21(vec2(base+float(i),s))-.5)*.07; d=min(d,seg(c*vec2(.25,.333),vec2(x+.02,.14)*vec2(.25,.333),vec2(x-.02,.86)*vec2(.25,.333))); } if(base+4.<n) d=min(d,seg(c*vec2(.25,.333),vec2(.05,.74)*vec2(.25,.333),vec2(.84,.24)*vec2(.25,.333))); }
  else if(k==2){ for(int i=0;i<3;i++){ vec2 h=h22(vec2(float(i)*7.+1.,s)); float a=h.x*6.283+float(i)*2.2; vec2 u=vec2(cos(a),sin(a)),c=vec2(.24+.26*float(i),.32+.36*h.y),e=c+u*.17; d=min(d,seg(p,c-u*.17,e)); vec2 v=vec2(-u.y,u.x); d=min(d,min(seg(p,e,e-u*.075+v*.06),seg(p,e,e-u*.08-v*.055))); } }
  else if(k==3){ float cd=mod(floor(s),32.), cols=floor(cd*.5), pool=mod(cd,2.); s=floor(s/32.); d=box4(p,vec2(.04,.05),vec2(.96,.06),vec2(.95,.94),vec2(.05,.93)); d=min(d,box4(p,vec2(.3,.4),vec2(.7,.4),vec2(.7,.72),vec2(.3,.72))); d=min(d,min(min(seg(p,vec2(.04,.05),vec2(.3,.4)),seg(p,vec2(.96,.06),vec2(.7,.4))),min(seg(p,vec2(.95,.94),vec2(.7,.72)),seg(p,vec2(.05,.93),vec2(.3,.72))))); for(int i=0;i<6;i++) if(float(i)<cols){ float x=.17+.66*(float(i)+.5)/cols; float y=.16+.12*abs(x-.5); d=min(d,min(seg(p,vec2(x-.017,.27),vec2(x-.017,.83)),seg(p,vec2(x+.017,.27),vec2(x+.017,.83)))); } if(pool>.5){ vec2 c=(p-vec2(.5,.23))*vec2(1.,2.1); d=min(d,abs(length(c)-.2)*.8); d=min(d,abs(p.y-.23-.012*sin(p.x*60.))+step(.13,abs(p.x-.5))); } vec2 f=vec2(.36,.15); d=min(d,abs(length(p-f-vec2(0.,.115))-.02)); d=min(d,seg(p,f+vec2(0.,.095),f+vec2(0.,.04))); d=min(d,min(seg(p,f+vec2(0.,.04),f+vec2(-.022,0.)),seg(p,f+vec2(0.,.04),f+vec2(.022,0.)))); d=min(d,seg(p,f+vec2(-.032,.07),f+vec2(.032,.074))); }
  else { for(int i=0;i<6;i++){ float x=.08+float(i)*.135,y=.1+float(i)*.125; d=min(d,min(seg(p,vec2(x,y),vec2(x+.135,y)),seg(p,vec2(x+.135,y),vec2(x+.135,y+.125)))); } }
  float grain=vnoise(q*70.+s)*.6+vnoise(q*190.)*.4; return .0125+.006*(vnoise(q*13.+s)-.5)-d-(grain-.35)*.012; }
`;
// variants: FULL (what you look at), REFL (planar mirror), CUBE (probe)
export const WORLD_FS = def => HEAD + `#define ${def}\n#define OBJ ${M.enamel}\n` + HASH + WIN + (def === 'FULL' ? ENV : '') + TILE + (def === 'CUBE' ? '' : SCRAWL) + `
in float vD; in vec3 vPin; in vec3 vN; in vec2 vUvin; in vec3 vL; uniform float uWarp; in vec3 vX; in float vF; flat in int vM; flat in int vW; uniform vec4 uPup; uniform vec3 uFull;
uniform float uScale; uniform float uLens; uniform vec3 uRight,uUp,uFwd; uniform vec4 uTan; /* uLens 1: only pixels whose lens is above the surface, 2: only below */ uniform vec3 uEye; uniform vec3 uTint; uniform vec4 uKey; uniform vec4 uKey2; // key light position, water level; blur, strength
uniform float uLevels[4]; uniform float uDim; uniform int uSunN; uniform vec4 uSun[16]; uniform float uClip, uClipS; uniform float uTime;
uniform sampler2D uWet; uniform vec4 uWetW; // footprints and drips around the walker
uniform vec4 uSlideWet; // sheet of water travelling with a rider
uniform float uSub,uDawn,uOccK; uniform vec4 uOcc[6]; uniform int uOccN; /* uDawn: a place that was not there yet when I looked begins dark, like the hole it fills */ // the bulk of the one thing in sight: it keeps light from what is beside it
float bulk(vec3 p,vec3 n){ float k=1.; for(int i=0;i<uOccN;i++){ vec3 d=uOcc[i].xyz-p; float r=uOcc[i].w,l2=dot(d,d); if(l2>r*r*64.) continue; float l=sqrt(l2),h=l/r,h2=h*h,nl=dot(n,d)/l,b=max(nl,0.)/max(h2,1.); if(h2*nl*nl<1.) b=max(b,pow(clamp(.5*(nl*h+1.)/max(h2,1.),0.,1.),1.5)); k*=1.-min(b,1.)*.86; } return k; }
layout(location=0) out vec4 oC;
const vec3 AB=vec3(.34,.052,.038);
float lent(float f){ float k=abs(uPup.z); if(k>.999) return f; if(uPup.w<1e8) return f>.3?.3*pow(f/.3,k):f; float c=uFull.x-.81; return f>.5?.5+c*(f-.5)/(f-.5+c):f; } // light from a much brighter place next door; in the halls a visit begins in it only stops short of white
float band(float x,float h,float p){ return smoothstep(h+p,h-p,abs(x)); }
float inBeam(vec3 P,int i,vec3 d){ // does the straight line towards the sun pass through this skylight, top and bottom?
  vec4 B=uSun[i*4+1],C=uSun[i*4+2],D=uSun[i*4+3]; float m=1.; for(int k=0;k<2;k++){ float y=k==0?B.y:D.x; float T=(y-P.y)/d.y; if(T<0.) return 0.; vec2 q=P.xz+d.xz*T-B.xz; vec2 l=vec2(C.z*q.x+C.w*q.y,C.z*q.y-C.w*q.x); float p=.012+T*.0065; m*=B.w>.5?smoothstep(C.x+p,C.x-p,length(l)):band(l.x,C.x,p)*band(l.y,C.y,p); } return m;
}
float cau(vec2 xz,float k,float lod){ if(uLive<=0.) return 1.; vec2 uv=winUv(xz); vec4 c=textureLod(uCau,uv,lod); return mix(1.,k<.5?c.r:c.g,winFade(uv)*uLive); }
#define vP PP
#define vUv UU
vec3 PP; vec2 UU;
void main(){
  PP=vPin; UU=vUvin;
#ifdef REFL
  if((vP.y-uClip)*uClipS<0.) discard;
#endif
#ifdef FULL
  if(uLens>.5){ float l0=vW>0?uLevels[vW-1]:-1e5; if(vP.y<l0){ vec2 n=(gl_FragCoord.xy*uTan.zw*2.-1.)*uTan.xy; vec3 e=(uFwd+uRight*n.x+uUp*n.y)*.05; vec2 u=winUv(e.xz); float h=uWin.w+textureLod(uSurf,u,0.).x*winFade(u)*uLive; bool below=e.y<h; if(below!=(uLens>1.5)) discard; } else if(uLens>1.5) discard; }
#endif
  vec3 N=normalize(vN); Mt m=matl(vM); vec3 q=vL*vL*vL*uScale; float pat=m.a.w; float dist=vD;
  const vec3 LW=vec3(.25,.6,.15); float ro=pat>9.5?.8:max(dot(m.b.rgb,LW),(pat>1.5&&pat<3.5)||pat>8.5?dot(m.c.rgb,LW):0.); // in a place far too bright the eye narrows for the walls, not for the lamps
  if(pat<5.5||pat>6.5){ float x=dot(q,LW)*ro*uPup.y,f=x*vF; if(x>1e-6){ float o=(x-f)*uPup.x; if(uFull.z>1.001){ float b=.55*(1.-exp((f-x)/.55))*min(1.,(uFull.z-1.)*4.); o/=uFull.y; o=uFull.y*pow(o,o<1.?uFull.z:1.+(uFull.z-1.)*1.5); o*=o; b*=b; o=sqrt(sqrt(o*o+b*b)); } /* b: but nothing in there looks darker than the same light would elsewhere */ q*=(o+lent(f))/x; } }
  if(pat>9.5){
#ifdef CUBE
    discard;
#else
    vec2 wh=floor(vUvin*.5), f=vUvin-wh*2.; float d=scrawl(f,int(wh.x),wh.y+.013); if(d<0.) discard; float sd=h11(floor(wh.y/32.)*3.7+wh.x); vec3 c=sd<.45?m.b.rgb:sd<.8?m.c.rgb:vec3(.12,.13,.14); oC=vec4(c*q*uTint*uDawn*exp(-dist*uDim),dist); return;
#endif
  }
  if(pat>5.5&&pat<6.5){ // a lamp
    vec3 c=q*vUv.y; oC=vec4(min(c,vec3(60.))*uDawn,dist); return; }
  vec3 V=normalize(vP-uEye); bool wall=abs(N.y)<.7; vec2 w=max(fwidth(vUv),vec2(1e-5));
  // the level of the water standing in this column, if any
  float lvl=vW>0?uLevels[vW-1]:-1e5; bool uw=vP.y<lvl; float dep=lvl-vP.y;
  float edge=vX.y>.995?9.:vX.y*2.55;
#ifdef CUBE
  vec3 alb=pat<3.5||pat>8.5?mix(m.b.rgb,m.c.rgb,pat==3.?.4:pat==2.?.5:0.):m.b.rgb; if(wall&&pat<8.5&&m.e.y>m.e.x&&vUv.y>m.e.x&&vUv.y<m.e.y) alb=m.c.rgb; vec3 Nb=N; Sf s; s.rough=.3; s.spec=0.; s.gr=0.;
#else
  vec3 px=dFdx(vPin),py=dFdy(vPin); vec2 ux=dFdx(vUvin),uy=dFdy(vUvin); vec3 T=normalize(px*uy.y-py*ux.y+1e-9), Bt=normalize(py*ux.x-px*uy.x+1e-9); float dt=sign(ux.x*uy.y-ux.y*uy.x); T*=dt; Bt*=dt; // tangent frame from the tile coordinates themselves
#ifdef FULL
  if(uWarp>.5&&uw&&lvl<0.){ vec2 nn=(gl_FragCoord.xy*uTan.zw*2.-1.)*uTan.xy; vec3 rd=normalize(uFwd+uRight*nn.x+uUp*nn.y); if(rd.y<-.004){ vec3 S=rd*(lvl/rd.y), t=refract(rd,vec3(0.,1.,0.),.7502); float k=dot(vPin-S,N)/dot(t,N); if(k>0.&&k<30.){ vec3 Q=S+t*k, dq=Q-vPin; if(dot(dq,dq)<4.){ PP=Q; UU=vUvin+vec2(dot(dq,T),dot(dq,Bt)); dep=lvl-Q.y; } } } } // the mesh is only bent at its corners; bend every pixel exactly
  w=max(fwidth(UU),vec2(1e-5));
#endif
  Sf s=tiles(vUv,m,w,edge,wall,float(vM)); vec3 alb=s.alb;
  vec3 Nb=normalize(N+T*s.nt.x+Bt*s.nt.y); if(pat==4.&&m.a.x>.5) Nb=normalize(N+grain(vP,max(length(px),length(py)),alb));
#endif
  // sunlight through skylights: exact edges, and through the real water surface
  vec3 sun=vec3(0.); float vis=vX.z;
  for(int i=0;i<uSunN;i++){ vec3 d=uSun[i*4].xyz; float I=uSun[i*4].w;
    if(uw){ vec3 r=normalize(vec3(d.x*.752,sqrt(max(1.-.5655*(1.-d.y*d.y),0.)),d.z*.752)); vec3 S=vP+r*(dep/r.y); float b=inBeam(S,i,d); if(b>0.) sun+=I*b*max(dot(Nb,r),0.)*vis*cau(S.xz,0.,0.)*exp(-AB*dep/r.y)*.97; }
    else { float b=inBeam(vP,i,d); if(b>0.) sun+=I*b*max(dot(Nb,d),0.)*vis;
      if(uSun[i*4+3].y>.5){ vec3 r=vec3(d.x,-d.y,d.z); float L=uSun[i*4+3].z; float t=(L-vP.y)/r.y; if(t>0.){ vec3 S=vP+r*t; float b2=inBeam(S,i,d); if(b2>0.) sun+=I*b2*max(dot(Nb,r),0.)*.075*cau(S.xz,1.,clamp(1.6-t*.35,0.,2.))*exp(-t*.05); } } } }
  // light that came by way of the water ripples when the water does
  float kf=vX.x; if(uLive>0.){ float h=vP.y-uWin.w; // under the moving sheet every light is gathered into a net, a lamp's sharply, the ceiling's softly
    if(uw){ if(abs(lvl-uWin.w)<.04){ float a=dep*.75, A=min(.56+.8*sqrt(kf),1.); vec2 S=vP.xz+mix(N.xz*(dep*.5+.05),(uKey.xz-vP.xz)*a/(max(uKey.y-lvl,.3)+a),smoothstep(0.,.05,kf)); q*=max(1.+A*(cau(S,0.,mix(1.15,uKey2.x*.25,A))-1.),.2); } }
    else if(h>0.&&h<9.){ float m=1.; if(kf>.004){ float ly=2.*uKey.w-uKey.y; float t=(uKey.w-ly)/(vP.y-ly); m+=min(kf*uKey2.y+.4*sqrt(kf),.9)*(cau(uKey.xz+(vP.xz-uKey.xz)*t,1.,uKey2.x)-1.); }
      float g=(1.-smoothstep(-.1,.45,N.y))*.42*exp(-h*.36)*smoothstep(9.,5.,h); if(g>.01) m+=g*(cau(vP.xz+N.xz*(h*.8+.12),1.,1.)-1.); q*=max(m,.25); } }
#ifndef CUBE
  if(uOccN>0&&vM<OBJ&&(pat<4.5||pat>7.5)) q*=mix(1.,bulk(vP,N),uOccK);
  q*=1.+clamp(dot(Nb-N,normalize(uKey.xyz-vP+vec3(0.,.4,0.)))*.7,-.35,.35);
#endif
  float wt=0.,pr=0.;
#ifdef FULL
  if(uw==false){ if(N.y>.5){ vec2 u=(vP.xz-uWetW.xy)*uWetW.z+.5; if(all(lessThan(abs(u-.5),vec2(.49)))&&abs(vP.y-uWetW.w)<.6) pr=wt=texture(uWet,u).r; }
    if(lvl>-1e4){ float up=-dep; wt=max(wt,smoothstep(.05,.0,up-.015*vnoise(vP.xz*9.+uWetW.xy*0.))); if(uLive>0.){ vec2 u=winUv(vP.xz+N.xz*.08); vec4 sf=texture(uSurf,u); wt=max(wt,smoothstep(.05,-.03,up-abs(sf.x)*1.5-sf.w*.5)*winFade(u)); } } }
  if(pat>6.5&&pat<7.5&&uSlideWet.w>0.){ float d=distance(vP,uSlideWet.xyz); wt=max(wt,uSlideWet.w*smoothstep(3.2,.3,d)); }
  alb*=mix(1.,.80,wt*(1.-.3*s.spec))*(1.-.30*pr); s.rough=mix(s.rough,.035,wt); s.spec=mix(s.spec,1.,wt); if(wt>.01) Nb=normalize(mix(Nb,N,wt*.75));
#endif
  vec3 lt=(q+sun)*uTint; { float x=dot(lt,LW)*ro*uPup.y; if(x>uPup.w) lt*=(uPup.w+(uFull.x-uPup.w)*(x-uPup.w)/(x+uFull.x-2.*uPup.w))/x; } vec3 col=alb*lt; // only a lamp is ever white: tiles close to one keep their joints
#ifdef FULL
  // a lamp mirrored in a wall stays one lamp: only from close by do the lean and the edges of single tiles bend it
  float ns=smoothstep(4.6,1.3,dist); vec2 rn=s.nl*mix(.1,1.,ns)+(s.nt-s.nl)*ns*ns; vec3 Nr=pat<4.5||pat>7.5?normalize(mix(N+T*rn.x+Bt*rn.y,N,wt*.75)):Nb; vec3 R0=reflect(V,Nr); float fr=length(fwidth(reflect(V,N))), fp=length(fwidth(vP)); if(wall) s.rough+=.07*(1.-ns)*(1.-wt);
#endif
#ifdef FULL
  if(!uw&&uSub<.5){ float nv=clamp(-dot(V,Nb),0.,1.); float F0=pat>4.5&&pat<5.5?.62:.045; float F=(F0+(1.-F0)*pow(1.-nv,5.)*(1.-s.rough*.75))*s.spec; if(F>.012){ vec3 R=R0; if(dot(R,N)<0.) R=normalize(R-N*dot(R,N)*1.02); vec3 e=envAt(vP+N*.02,R,s.rough,fr,fp); if(wall&&pat<4.5&&wt<.9){ // on a wall darker than what it mirrors the outline of a bright place would stand like a torn scrap: there it is only a sheen
      float le=dot(e,LW), kd=smoothstep(.07,.30,.05*le/(dot(col,LW)+.0004)); vec3 eb=textureLod(uEnv,vP-uEnvC+R*5.,4.).rgb; if(uEnvMix>0.) eb=mix(eb,textureLod(uEnvB,vP-uEnvD+R*5.,4.).rgb,uEnvMix); eb*=uEnvOn; eb/=1.+dot(eb,LW)*uPup.y; /* not followed step by step, so nothing in it can jump */ kd=max(kd,smoothstep(.07,.30,.05*dot(eb,LW)/(dot(col,LW)+.0004)))*(1.-wt)*(1.-smoothstep(2.5,6.,le))*(1.-smoothstep(.06,.15,dot(col,LW)*uPup.y)); e=mix(e,eb,kd); } if(wall&&pat<4.5) e/=1.+dot(e,vec3(.333))/mix(5.,60.,ns); col=mix(col,e*(pat>4.5&&pat<5.5?m.b.rgb*1.25:vec3(1.)),clamp(F,0.,1.)); } }
#endif
  oC=vec4(col*uDawn*exp(-dist*uDim),dist); // the air is clear; only in the halls too large to see across does the light give out
}`;

// ---- water simulation: r,g = long waves (height, speed); b,a = short waves ----
export const SIM_FS = HEAD + `
uniform sampler2D uS,uMask; uniform ivec2 uShift; uniform float uDt,uCell; uniform int uN; uniform vec4 uA[14]; uniform vec4 uB[14]; uniform float uFade;
out vec4 o; const int G=512;
vec4 at(ivec2 p){ p+=uShift; if(p.x<0||p.y<0||p.x>=G||p.y>=G) return vec4(0.); return texelFetch(uS,p,0); }
vec2 msk(vec2 p){ return textureLod(uMask,p/float(G),0.).rg; }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec2 fp=gl_FragCoord.xy; vec2 m=msk(fp); if(m.r<=0.){ o=vec4(0.); return; }
  vec4 c=at(p); float dep=clamp(m.g,.05,3.);
  // each neighbour contributes only as far as water really connects to it; otherwise it mirrors us (a wall)
  vec4 L=vec4(0.);
  #define NB(X,Y,W) { vec2 n=msk(fp+vec2(X,Y)); float k=n.r>0.?1.:0.; vec4 v=at(p+ivec2(X,Y)); L+=(v-c)*W*k; }
  NB(1,0,.6667) NB(-1,0,.6667) NB(0,1,.6667) NB(0,-1,.6667) NB(1,1,.1667) NB(-1,1,.1667) NB(1,-1,.1667) NB(-1,-1,.1667)
  float cl=min(6.2+3.6*dep,9.), cs=min(9.8*max(dep,.13),1.4); float r=uDt/(uCell*uCell);
  c.g+=cl*r*L.r; c.a+=cs*r*L.b;
  c.g*=exp(-uDt*mix(.26,.18,smoothstep(.1,.8,dep))); c.a*=exp(-uDt*.30);
  // surface tension and viscosity take the finest ripples first
  c.g+=L.g*.0035; c.a+=L.a*.0046;
  // and whatever moves too fast breaks: it is smoothed out where it stands
  vec2 br=smoothstep(vec2(.55),vec2(1.1),abs(c.ga)); c.ga+=L.ga*br*.11; c.rb+=L.rb*br*.11;
  vec2 pos=(fp-float(G)*.5)*uCell;
  for(int i=0;i<uN;i++){ vec4 a=uA[i],b=uB[i]; vec2 d=pos-a.xy; float r2=dot(d,d),R=a.z; if(r2>R*R*24.+1.2) continue; float RL=max(R,.28);
    float g1=exp(-r2/(R*R))/(R*R), g2=exp(-r2/(3.2*R*R))/(3.2*R*R), l1=exp(-r2/(RL*RL))/(RL*RL), l2=exp(-r2/(3.2*RL*RL))/(3.2*RL*RL);
    float hS=a.w*(g2-g1)*.318, hL=a.w*(l2-l1)*.318; c.r+=hL; c.b+=(hS-hL)*.9;
    float dS=dot(b.xy,d)*g1/(R*R)*.636, dL=dot(b.xy,d)*l1/(RL*RL)*.636; c.g+=dL; c.a+=(dS-dL)*.7; }
  c.r+=c.g*uDt; c.b+=c.a*uDt; c.rb*=exp(-uDt*.06);
  c.rb-=clamp(c.rb,-1.,1.)*0.; vec4 z=c; z=sign(c)*max(abs(c)-vec4(1.2e-5,4e-5,1.2e-5,4e-5)*uDt*60.*uFade,0.); // truly comes to rest
  vec2 e=abs(fp/float(G)-.5); float sp=smoothstep(.40,.5,max(e.x,e.y)); z*=1.-sp*.10; o=clamp(z,-1.2,1.2);
}`;
export const SURF_FS = HEAD + `
uniform sampler2D uS,uMask; uniform float uCell; out vec4 o;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec2 fp=gl_FragCoord.xy/512.; float c0=dot(texelFetch(uS,p,0).rb,vec2(1.)); vec4 c=texelFetch(uS,p,0);
  #define H(X,Y) (textureLod(uMask,fp+vec2(X,Y)/512.,0.).r>0.?dot(texelFetch(uS,clamp(p+ivec2(X,Y),ivec2(0),ivec2(511)),0).rb,vec2(1.)):c0)
  float m=textureLod(uMask,fp,0.).r; if(m<=0.){ // carry the surface a little way into the wall so that edges stay clean
    float s=0.,n=0.; for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ if(textureLod(uMask,fp+vec2(x,y)/512.,0.).r>0.){ s+=dot(texelFetch(uS,clamp(p+ivec2(x,y),ivec2(0),ivec2(511)),0).rb,vec2(1.)); n+=1.; } } o=vec4(n>0.?s/n:0.,0.,0.,0.); return; }
  float a=H(1,0)-H(-1,0), b=H(0,1)-H(0,-1); o=vec4(c0,a/(2.*uCell),b/(2.*uCell),abs(c.g)*.12+abs(c.a)*.12); }`;
// a sheet of light, bent by the surface, landing somewhere else: brightness is the ratio of the areas
export const CAU_VS = HEAD + `
uniform sampler2D uSurf; uniform float uSize,uBend; uniform int uNg; out vec2 vO;
void main(){ ivec2 c=ivec2(gl_VertexID%(uNg+1),gl_VertexID/(uNg+1)); vec2 u=vec2(c)/float(uNg); vec4 s=textureLod(uSurf,u,0.);
  vec2 g=s.yz; g*=1.+1.5*exp(-length(g)*45.); vO=u*uSize; vec2 p=u+g*uBend/uSize; gl_Position=vec4(p*2.-1.,0.,1.); }`;
export const CAU_FS = HEAD + `in vec2 vO; uniform float uTexel; uniform vec4 uCh; out vec4 o; void main(){ vec2 a=dFdx(vO),b=dFdy(vO); float k=abs(a.x*b.y-a.y*b.x)/(uTexel*uTexel); o=uCh*min(k,24.); }`;

// ---- the water surface, written into its own little buffer: normal.x, normal.z, distance, kind ----
export const WATER_VS = HEAD + `
layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform vec3 uOff; uniform float uNear; uniform vec2 uGrid; ` + WIN + `
out vec3 vP; void main(){ vec3 p; if(uNear>.5){ int nr=int(uGrid.x),na=int(uGrid.y); ivec2 c=ivec2(gl_VertexID%(na+1),gl_VertexID/(na+1)); float r=float(c.y)/float(nr); r=mix(r*.9,r*r*r*17.,r*r)+r*.5; float a=float(c.x)/float(na)*6.2831853; vec2 xz=vec2(cos(a),sin(a))*r; vec2 u=winUv(xz); float h=textureLod(uSurf,u,0.).x*winFade(u)*uLive; p=vec3(xz.x,uWin.w+h,xz.y); } else p=aPos+uOff; vP=p; gl_Position=uVP*vec4(p,1.); }`;
export const WATER_FS = HEAD + WIN + `
in vec3 vP; uniform float uNear,uKind,uPlan,uLit; uniform sampler2D uMask,uGlim; uniform vec3 uAt; out vec4 o; // uAt: where the eye is in the building, and the time. uLit, uGlim: how much light there is in this water (0..1, logarithmic)
// ripples too small for the simulation. They ride on real waves only: their height is the unrest of the water right there
vec2 fine(vec2 w,float t){ vec2 g=vec2(0.),d=vec2(.8,.6); float k=13.; for(int i=0;i<6;i++){ float p=dot(d,w)*k-t*sqrt(9.8*k+.00007*k*k*k)+1.9*sin(dot(w,vec2(-d.y,d.x))*k*.21+float(i)*2.4); g+=d*cos(p); d=mat2(-.7374,.6755,-.6755,-.7374)*d; k*=1.27; } return g; }
void main(){ vec2 u=winUv(vP.xz); vec2 e=abs(u-.5); bool in_=max(e.x,e.y)<.487&&texelFetch(uMask,ivec2(clamp(u,0.,.9999)*256.),0).r>-5.;
  if(uNear>.5){ if(!in_) discard; float sh=textureLod(uMask,u,0.).r; if(sh<-.13&&sh>-1.01) discard; vec4 s=textureLod(uSurf,u,0.); float f=winFade(u)*uLive,e=min(s.w*f,.12),l=length(vP); vec2 g=s.yz*f; g*=1.2+2.8*exp(-length(g)*45.); /* the eye notices the first tremor of a mirror most of all */ if(e>.0003) g+=fine(vP.xz+uAt.xy,uAt.z)*e*.42*smoothstep(15.,5.,l); o=vec4(-g,l,(uPlan>.5?1.:2.)+.49*texture(uGlim,u).r); }
  else { if(uKind>.5&&in_&&max(e.x,e.y)<.484&&length(vP.xz)<16.9) discard; // both sheets overlap by a hand's breadth, so no line is left between them
    o=vec4(0.,0.,length(vP),(uPlan>.5?1.:2.)+.49*uLit); } }`; // uPlan: this is the sheet the exact mirror belongs to

// ---- optics: put the water back into the picture ----
export const OPTICS_FS = HEAD + ENV + WIN + SNELL + `
in vec2 vUv; out vec4 o; uniform sampler2D uCol,uWat,uRef; uniform sampler2D uDepth; uniform mat4 uVP,uInv; uniform vec2 uRes; uniform vec4 uFog; uniform float uRefOn,uEyeIn,uRefSide; uniform vec3 uRight,uUp,uFwd; uniform vec2 uTan; uniform vec3 uGlow;
const vec3 AB=vec3(.34,.052,.038);
vec3 rayOf(vec2 uv){ vec2 n=(uv*2.-1.)*uTan; return normalize(uFwd+uRight*n.x+uUp*n.y); }
vec2 proj(vec3 p){ vec4 c=uVP*vec4(p,1.); return c.w>0.?c.xy/c.w*.5+.5:vec2(-1.); }
float schlick(float c,float n){ float a=(n-1.)/(n+1.); a*=a; return a+(1.-a)*pow(1.-c,5.); }
float fres(float ci){ float s2=(1.-ci*ci)*.5655; float ct=sqrt(max(1.-s2,0.)); float a=(ci-1.333*ct)/(ci+1.333*ct), b=(ct-1.333*ci)/(ct+1.333*ci); return .5*(a*a+b*b); }
vec3 skyOf(samplerCube E,vec3 C,vec3 P,vec3 T){ // the world above, seen from below: sharp where it is already in the picture, from the probe where it is not
  vec3 e=envOf(E,C,P,T,0.,0.,0.),p=P-C; float d=2.; for(int i=0;i<4;i++){ vec3 q=p+T*d; d=max(d+(textureLod(E,q,0.).a-length(q))*.9,.1); } vec3 X=P+T*d; vec2 u=proj(X),k=abs(u-.5); float m=max(k.x,k.y); if(m>.495) return e; vec4 s=texture(uCol,u); float r=length(X); return mix(e,s.rgb,(1.-smoothstep(.04,.14,abs(s.a-r)/r))*(1.-smoothstep(.45,.495,m))); }
vec3 sky(vec3 P,vec3 T){ vec3 a=skyOf(uEnv,uEnvC,P,T); return uEnvMix>0.?mix(a,skyOf(uEnvB,uEnvD,P,T),uEnvMix):a; }
vec3 mir(vec2 u,vec2 u0,vec3 alt){ vec4 s=texture(uRef,clamp(u,vec2(.002),vec2(.998))); if(s.a>600.) s=texture(uRef,u0); return s.a>600.?alt:s.rgb; } // a wave may point past the edge of the mirrored picture
float wade(float d,vec3 S){ return S.y>uWin.w-.03?min(d,.3):d; } // behind a crest that stands above the level there is room again, not more water
const vec3 LW=vec3(.25,.6,.15);
vec3 water(vec3 c,float d,float lit){ vec3 t=exp(-AB*d); return c*t+uFog.rgb*lit*(1.-t)*vec3(.35,.92,1.)*uFog.w; }
float litOf(float a){ return exp2(fract(a)/.49*20.-12.)/max(dot(uFog.rgb,LW),1e-5); } // light standing in that water, against the light where I am
float murk(vec3 c){ return mix(.12,1.,smoothstep(0.,.22,dot(c,LW)/max(dot(uFog.rgb,LW),1e-5))); } // under water a black opening stays black: no light hangs in front of it
void main(){
  vec4 sc=texture(uCol,vUv); vec4 w=texelFetch(uWat,ivec2(gl_FragCoord.xy),0); vec3 V=rayOf(vUv); // what the bent view would see beyond the rim of the screen is mirrored there, not drawn out into streaks
  if(sc.a>399.) for(int i=1;i<8;i++){ float k=float(i*i)*1.1/uRes.y; vec4 a=texture(uCol,vUv-vec2(0.,k)),b=texture(uCol,vUv+vec2(0.,k)); if(a.a<200.){ sc=a; break; } if(b.a<200.){ sc=b; break; } } // with the eye right at the waterline the bent picture can miss a sliver
  float tS=sc.a; vec3 col=sc.rgb;
  // which side of the surface is this pixel's bit of eye on?
  vec3 np=V*.05/dot(V,uFwd); bool in_=false; float line=1e3; if(uEyeIn>.5){ vec2 u=winUv(np.xz); float h=uWin.w+textureLod(uSurf,u,0.).x*winFade(u)*uLive; float px=.05*uTan.y*2./uRes.y; line=(np.y-h)/px; in_=line<0.; }
  vec3 N=normalize(vec3(w.x,1.,w.y)); if(w.a>.5&&w.z<tS+.02&&!(in_&&dot(V,N)<.0)){
    vec3 P=V*w.z;
    if(!in_){ if(dot(V,N)>-.01) N=normalize(N-V*(dot(V,N)+.012)); float ci=clamp(-dot(V,N),0.,1.); float F=fres(ci); vec3 T=refract(V,N,.7502);
      // the scene under a flat surface is already drawn where it appears; waves only shift it a little further
      vec4 r=sc; float len=wade(max(sc.a-w.z,0.),V*sc.a); if(abs(w.x)+abs(w.y)>2e-5){ vec3 Tf=refract(V,vec3(0.,1.,0.),.7502); float dp=len*max(-Tf.y,.1); for(int i=0;i<2;i++){ vec3 q=P+T*(dp/max(-T.y,.2)); vec2 u=proj(appear(q,P.y).xyz); if(u.x<-.5) break; u=clamp(1.-abs(1.-abs(u)),vec2(.001),vec2(.999)); vec4 s=texture(uCol,u); vec4 ww=texture(uWat,u); if(ww.a<.5||s.a<ww.z-.02) break; r=s; vec3 V2=rayOf(u); len=wade(max(s.a-ww.z,0.),V2*s.a); dp=len*sqrt(max(1.-.5655*(1.-V2.y*V2.y),.05)); } }
      vec3 under=water(r.rgb,len,litOf(w.a));
      vec3 R=reflect(V,N); R.y=max(R.y,.004); vec3 rf; float mk=w.a<1.9?uRefOn:0.; if(mk>0.){ float d=texture(uRef,vUv).a; d=d>160.?.3:max(d-w.z,.3); vec3 q2=P+R*d; vec2 u=proj(vec3(q2.x,2.*P.y-q2.y,q2.z)); u=mix(vUv,u,step(.00002,abs(w.x)+abs(w.y))); vec2 k=abs(u-.5); float ok=1.-smoothstep(.47,.5,max(k.x,k.y)); rf=mir(u,vUv,mix(uFog.rgb,sc.rgb,.7)); ok*=mk; if(ok<1.) rf=mix(envAt(P,R,0.,0.,0.),rf,ok); } else rf=envAt(P,R,0.,0.,0.); /* mk: another sheet of water becomes the exact mirror little by little */
      col=mix(under,rf,F);
    } else { // looking up at the surface from below: a round window to the air, a mirror everywhere else
      N=-N; if(dot(V,N)>-.01) N=normalize(N-V*(dot(V,N)+.012)); float ci=clamp(-dot(V,N),0.,1.); vec3 T=refract(V,N,1.333); vec3 R=reflect(V,N); R.y=min(R.y,-.004); float d=texture(uRef,vUv).a; d=d>160.?.3:max(d-w.z,.3); vec3 q2=P+R*d; vec2 u=proj(vec3(q2.x,2.*P.y-q2.y,q2.z)); vec2 k=abs(u-.5); float ok=1.-smoothstep(.46,.5,max(k.x,k.y)); vec3 rf=uRefOn>0.?mix(uFog.rgb,mir(u,vUv,sc.rgb),uRefOn):uFog.rgb; if(ok<1.) rf=mix(envAt(P,R,0.,0.,0.),rf,ok); rf=water(rf,d*.8,1.);
      if(dot(T,T)<.5) col=rf; else { float ct=clamp(-dot(T,N),0.,1.); float F=clamp(schlick(ct,1.333),0.,1.); col=mix(sky(P+vec3(0.,.03,0.),T)*.96,rf,F); } col=water(col,w.z,1.); in_=false; line=min(line,-9.); }
  }
  if(in_) col=water(col,min(tS,90.),murk(col));
  // the lens crossing the surface: a thin bright and dark meniscus
  if(uEyeIn>.5){ float a=abs(line); col*=1.-.55*exp(-a*a*.02); col+=uGlow*.12*exp(-pow((line-7.)*.22,2.)); }
  o=vec4(col,1.);
}`;

export const DOWN_FS = HEAD + `in vec2 vUv; uniform sampler2D uT; uniform vec2 uPx; uniform float uFirst; out vec4 o; vec3 s(vec2 d){ vec3 c=texture(uT,vUv+d*uPx).rgb; if(uFirst>.5) c=min(c,vec3(40.)); return c; }
void main(){ vec3 c=s(vec2(0.))*.25+(s(vec2(1,1))+s(vec2(-1,1))+s(vec2(1,-1))+s(vec2(-1,-1)))*.125+(s(vec2(2,0))+s(vec2(-2,0))+s(vec2(0,2))+s(vec2(0,-2)))*.0625; o=vec4(c,1.); }`;
export const UP_FS = HEAD + `in vec2 vUv; uniform sampler2D uT; uniform vec2 uPx; uniform float uK; out vec4 o; void main(){ vec3 c=vec3(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.); c+=texture(uT,vUv+vec2(x,y)*uPx).rgb*w; } o=vec4(c/16.*uK,1.); }`;
export const LUM_FS = HEAD + `uniform sampler2D uT,uPrev; uniform float uDt; uniform vec2 uBias; out vec4 o; void main(){ float s=0.,n=0.; vec3 av=vec3(0.); for(int y=0;y<9;y++)for(int x=0;x<9;x++){ vec2 u=(vec2(x,y)+.5)/9.; float w=exp(-3.*dot(u-.5,u-.5)); vec3 c=textureLod(uT,u,0.).rgb; float l=dot(c,vec3(.25,.6,.15)); s+=log(max(l,1e-5))*w; n+=w; av+=c/(l+.02*l+1e-5)*w; } float t=exp(s/n); av/=max(av.g,1e-4); vec4 pv=texelFetch(uPrev,ivec2(0),0); float p=pv.r; if(!(p>0.)) p=t; float k=t>p?1.15:p>.4?.8:.28; float v=exp(mix(log(p),log(t),1.-exp(-uDt*k))); vec2 ch=uBias.x>.5?av.rb:mix(pv.ba,av.rb,1.-exp(-uDt*.5));
  float G=max(pv.g,1.),w=clamp(pow(.006/t,1.5),1.,200.); G=exp(mix(log(G),log(w),1.-exp(-uDt*(w>G?.17:2.6)))); // where next to nothing can be seen the eyes slowly get used to it, and lose that at the first light
  o=vec4(uBias.x>.5?t:v,uBias.x>.5?1.:G,ch); }`;

export const FINAL_VS = HEAD + `out vec2 vUv; flat out vec3 vEx; flat out float vUsed; uniform sampler2D uLum; uniform float uGain; // exposure and white balance are the same for the whole picture
float key(float L){ return .47*pow(L/.35,.15)/L; }
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); vec4 lm=texelFetch(uLum,ivec2(0),0); float L=max(lm.r,1e-5); vec3 wb=pow(clamp(vec3(1./max(lm.b,.2),1.,1./max(lm.a,.2)),.6,1.8),vec3(.30)); wb/=dot(wb,vec3(.25,.6,.15));
  // halls look the way they always did; below them the eye opens only a little (dark stays dark), above them it cannot close far enough (bright hurts)
  float E=L<.55?key(.55)*min(pow(.55/L,.22),2.):L>1.8?key(1.8)*pow(1.8/min(L,6.),.42)*pow(6./max(L,6.),.84):key(L); vEx=wb*E*uGain; vUsed=lm.g; }`;
export const FINAL_FS = HEAD + HASH + `
in vec2 vUv; flat in vec3 vEx; flat in float vUsed; out vec4 o; uniform sampler2D uT,uBloom; uniform vec2 uRes; uniform float uTime,uDrip,uFade; uniform vec3 uFadeC,uDip; // uDip: how far under I am, how much I move, how far I have moved
const vec3 LW=vec3(.25,.6,.15);
vec3 tone(vec3 x){ // a clear film: a real black, a straight middle, whites that give way. Pale colours stay pale
  x*=1.16; if(vUsed>1.02){ float m=max(dot(x,LW),1e-8),k=max(1.,.028*(1.-exp(-vUsed*m/.028))/m); x=mix(vec3(.82,1.,1.12)*m*k,x*k,1./k); } // eyes used to the dark make out what was only black, never more than barely and without its colour; what could be seen before stays as it is
  vec3 v=max(.5*pow(max(x,1e-6)*2.,vec3(1.55))-.0012,0.); v=v*(1.+v/11.6)/(1.+v); float l=max(dot(x,LW),1e-6), y=max(.5*pow(l*2.,1.55)-.0012,0.); y=y*(1.+y/11.6)/(1.+y);
  float k=pow(min(y*1.15,1.),1.5); vec3 o=mix(x/l*y,v,.45+.55*k); float g=dot(o,LW); o=max(g+(o-g)*mix(.45,1.06,smoothstep(0.,.035,g)),0.); return mix(o*12.92,1.055*pow(o,vec3(.41667))-.055,step(.0031308,o)); }
vec3 at(vec2 uv){ return texture(uT,uv).rgb*vEx; }
float eye(vec3 c){ float y=dot(c,vec3(.3,.6,.1)); return y/(y+.42); } // close enough to the curve above to find edges with
void main(){
  vec2 uv=vUv; if(uDip.x>.001){ // water against the eye bends what I see: nearer in the middle, and swaying while I move
    vec2 a=vec2(uRes.x/uRes.y,1.),q=(uv-.5)*a; float rm=.25*dot(a,a); uv=.5+(uv-.5)*(1.-.085*uDip.x*(1.-dot(q,q)/rm)); uv+=uDip.x*uDip.y*.0055*vec2(sin(q.y*8.+uDip.z)+.5*sin(q.y*17.-uDip.z*1.7),cos(q.x*7.-uDip.z*.83)); }
  if(uDrip>.001){ // water running down the view after surfacing
    vec2 asp=vec2(uRes.x/uRes.y,1.); float sheet=smoothstep(.62,1.,uDrip); vec2 q=uv*asp; float n=vnoise(vec2(q.x*5.,q.y*1.6+uTime*2.2))-.5; uv.y+=n*.05*sheet; uv.x+=(vnoise(vec2(q.x*7.+4.,q.y*2.+uTime*1.7))-.5)*.035*sheet;
    for(int k=0;k<2;k++){ float sc=k==0?9.:17.; vec2 g=q*sc; float cx=floor(g.x); float r=h11(cx*1.7+float(k)*31.); float sp=.22+.5*r; float fall=uTime*sp*(.4+.6*smoothstep(.0,.6,uDrip))*3.; float y=g.y*.42+fall+r*9.; float cy=floor(y); vec2 rr=h22(vec2(cx,cy)+float(k)*7.); if(rr.x<uDrip*.9){ vec2 f=vec2(fract(g.x)-.5-(rr.y-.5)*.5,(fract(y)-.35)*1.5); f.x+=sin(y*5.+r*6.)*.07; float R=.16+.16*rr.y; float d=length(f*vec2(1.,.8)); float tail=smoothstep(.10,.0,abs(f.x))*step(0.,f.y)*smoothstep(1.,.0,f.y); float m=smoothstep(R,R*.4,d); uv+=-f/sc*m*1.5*vec2(1./asp.x,1.)+vec2(-f.x*tail*.35/sc,0.); } } }
  vec2 px=1./uRes; vec3 h=at(uv), c; float la=eye(h),ln=eye(at(uv+vec2(0.,px.y))),ls=eye(at(uv-vec2(0.,px.y))),le=eye(at(uv+vec2(px.x,0.))),lw=eye(at(uv-vec2(px.x,0.)));
  float mn=min(la,min(min(ln,ls),min(le,lw))),mxx=max(la,max(max(ln,ls),max(le,lw))); // smooth along edges, on tone-mapped colours
  if(mxx-mn>max(.045,mxx*.14)){ vec2 d=vec2(-(ln-ls),(le-lw)); d=d/max(length(d),1e-4)*px; c=(tone(at(uv+d*.5))+tone(at(uv-d*.5)))*.32+(tone(at(uv+d*1.4))+tone(at(uv-d*1.4)))*.18; } else c=tone(h);
  vec3 bl=texture(uBloom,uv).rgb*vEx*.3; vec3 bk=max(bl-vec3(.5),0.); c=1.-(1.-min(c,1.))*(1.-clamp(bk/(1.+bk)*.55,0.,1.));
  vec2 vg=vUv-.5; c*=1.-dot(vg,vg)*(.16+.55*uDip.x); c=mix(c,uFadeC,uFade);
  c+=(h21(gl_FragCoord.xy+fract(uTime*7.13)*61.)+h21(gl_FragCoord.yx+31.+fract(uTime*3.7)*17.)-1.)/255.; o=vec4(c,1.);
}`;
export const PROBE_FS = HEAD + `uniform sampler2D uSurf; uniform vec2 uPts[64]; out vec4 o; void main(){ vec2 u=uPts[int(gl_FragCoord.x)]; o=(u.x<=0.||u.y<=0.||u.x>=1.||u.y>=1.)?vec4(0.):textureLod(uSurf,u,0.); }`;
export const WET_FS = HEAD + `uniform sampler2D uT; uniform vec2 uShift; uniform float uKeep; uniform int uN; uniform vec4 uP[12]; uniform vec4 uQ[12]; in vec2 vUv; out vec4 o;
void main(){ vec2 u=vUv+uShift; float v=(u.x<0.||u.y<0.||u.x>1.||u.y>1.)?0.:texture(uT,u).r; v=max(v-uKeep,0.); for(int i=0;i<uN;i++){ vec2 d=vUv-uP[i].xy; vec2 l=vec2(d.x*uQ[i].x+d.y*uQ[i].y,d.y*uQ[i].x-d.x*uQ[i].y)/uP[i].z; float m; if(uQ[i].z>.5){ // a bare foot: heel, ball, toes
      float a=length((l-vec2(-.55,0.))/vec2(.42,.30)), b=length((l-vec2(.28,.03))/vec2(.46,.40)), c=length((l-vec2(-.12,.16*uQ[i].w))/vec2(.5,.16)); m=smoothstep(1.05,.85,min(min(a,b),c)); for(int k=0;k<5;k++){ float kk=float(k); vec2 t=vec2(.86-.07*kk*kk*.25,(.26-.135*kk)*uQ[i].w); m=max(m,smoothstep(1.1,.8,length((l-t)/(k==0?.125:.085)))); } } else m=smoothstep(1.,.75,length(l)); v=max(v,m*uP[i].w); } o=vec4(v,0.,0.,1.); }`;
export const COPY_FS = HEAD + `in vec2 vUv; uniform sampler2D uT; out vec4 o; void main(){ o=texture(uT,vUv); }`;
// falling drops
export const DROP_VS = HEAD + `layout(location=0) in vec4 aD; layout(location=1) in vec4 aV; uniform mat4 uVP; uniform vec3 uRight,uUp; out vec2 vQ; out vec3 vPp; out float vA; out float vB; void main(){ vB=aV.w; int k=gl_VertexID; vec2 q=vec2(k==1||k==2||k==4?1.:-1.,k==2||k==4||k==5?1.:-1.); vec3 v=aV.xyz; float sp=length(v),d=length(aD.xyz); vec3 al=sp>.01?v/sp:uUp; vec3 view=aD.xyz/d; vec3 sd=normalize(cross(al,view)); float st=1.+sp*.006/aD.w; // a falling drop smears into a thread
  vA=smoothstep(.22,.8,d)*(.25+.55/st); vec3 p=aD.xyz+(sd*q.x+al*q.y*st)*aD.w; vQ=q; vPp=p; gl_Position=uVP*vec4(p,1.); }`;
export const DROP_FS = HEAD + ENV + `in vec2 vQ; in vec3 vPp; in float vA; in float vB; uniform vec3 uRight,uUp,uFwd; out vec4 o; void main(){ float r=dot(vQ,vQ); if(r>1.) discard; float z=sqrt(1.-r); vec3 N=normalize(uRight*vQ.x+uUp*vQ.y-uFwd*z); vec3 V=normalize(vPp); vec3 T=refract(V,N,.75); vec3 c=min(envAt(vPp,T,.3,0.,0.),vec3(6.))*mix(.92,.55,r*r); vec3 R=reflect(V,N); float F=.03+.97*pow(1.-max(-dot(V,N),0.),5.); c=mix(c,min(envAt(vPp,R,.1,0.,0.),vec3(12.)),F*.6); if(vB>.5){ vec3 m=min(envAt(vPp,normalize(reflect(V,N)+vec3(0.,.35,0.)),.15,0.,0.),vec3(12.)); float e=smoothstep(.35,1.,r); o=vec4(m*(1.05+.9*e)+.02,vA*(.42+.55*e*e)*smoothstep(1.,.9,r)); } else o=vec4(c,vA*(1.-r*r*.6)); }`; // a bubble is all rim
