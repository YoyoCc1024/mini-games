import numpy as np, subprocess, sys
SR=44100; x=np.fromfile('raw.f32','<f4')[:int(61.0*SR)]
# 1) 找出一直在響的共鳴線（石板的「噹」），壓回周圍的水準
N=4096;H=N//4;w=np.hanning(N)
F=np.array([np.fft.rfft(w*x[i:i+N]) for i in range(0,len(x)-N,H)])
L=np.sqrt((np.abs(F)**2).mean(0)); lg=np.log(L+1e-9)
def med(a,k): 
    p=np.pad(a,k,mode='edge'); return np.array([np.median(p[i:i+2*k+1]) for i in range(len(a))])
base=med(lg,45); g=np.exp(np.minimum(0,(base-.15-lg))*1.25); g=np.convolve(np.pad(g,2,mode='edge'),[.1,.2,.4,.2,.1],'valid')
f=np.fft.rfftfreq(N,1/SR)
pk=[(round(f[i]),round(20*np.log10(g[i]),1)) for i in range(1,len(g)-1) if g[i]<g[i-1] and g[i]<=g[i+1] and g[i]<.6]; print('壓掉的共鳴 Hz,dB',pk[:30])
g*=1/(1+(f/6500)**6)**.5*(f/90)**2/(1+(f/90)**2)   # 半速後約 3 kHz 以上和 45 Hz 以下收掉
F2=F*g; y=np.zeros(len(x)); 
for k,i in enumerate(range(0,len(x)-N,H)): y[i:i+N]+=w*np.fft.irfft(F2[k])
y/=1.5
# 2) 每 0.25 秒的響度和粗糙度
q=int(.25*SR); R=np.array([np.sqrt((y[i:i+q]**2).mean()) for i in range(0,len(y)-q,q)]); db=20*np.log10(R+1e-9)
print('響度 p5/50/95',np.percentile(db,[5,50,95]).round(1))
def rough(a): e=np.sqrt(np.convolve(a**2,np.ones(220)/220,'same')); return e.std()/e.mean()
# 3) 1.6 秒一段，照「響度＋粗糙」由細到粗排，挑 6 段
D=1.6; n=int(D*SR); C=[]
for s in np.arange(.5,60-D,.4):
    a=y[int(s*SR):int(s*SR)+n]; C.append((s,20*np.log10(np.sqrt((a**2).mean())),rough(a),np.abs(a).max()/np.sqrt((a**2).mean())))
C=np.array(C); z=lambda v:(v-v.mean())/v.std(); sc=z(C[:,1])+.6*z(C[:,2]); o=np.argsort(sc); used=[];
def pick(t):
    for j in sorted(range(len(o)),key=lambda j:abs(j/len(o)-t)):
        s=C[o[j]]; 
        if s[3]<14 and all(abs(s[0]-u)>D for u in used): used.append(s[0]); return s
P=[pick(t) for t in (.08,.28,.48,.68,.85,.97)]
for p in P: print('起點 %.1f 秒 響度 %.1f 粗糙 %.2f 峰值比 %.1f'%tuple(p))
# 4) 每段音量拉齊到緩升 5 dB，接起來（首尾 40 毫秒交疊）
X=int(.04*SR); out=np.zeros(0)
for k,p in enumerate(P):
    a=y[int(p[0]*SR):int(p[0]*SR)+n+X].copy(); a*=10**((-5+k)/20)*.1/np.sqrt((a**2).mean()); r=np.linspace(0,1,X)
    if len(out): out[-X:]=out[-X:]*np.sqrt(1-r)+a[:X]*np.sqrt(r); out=np.concatenate([out,a[X:]])
    else: out=a
out=np.tanh(out*1.6)/1.6; out*=.8/np.abs(out).max(); print('長度',len(out)/SR,'半速後',2*len(out)/SR)
out.astype('<f4').tofile('grind.f32')
