# 量一段 wav：多大聲、多少時間像白噪音（平坦度，1 是白噪音）、安靜的時候有多安靜。python3 tools/noisy.py a.wav b.wav …
import sys,numpy as np
for f in sys.argv[1:]:
    x=np.frombuffer(open(f,'rb').read()[44:],np.int16).reshape(-1,2).mean(1)/32768; n=1024; w=np.hanning(n); P=np.array([np.abs(np.fft.rfft(x[i:i+n]*w))**2 for i in range(0,len(x)-n,n)])+1e-12; q=np.fft.rfftfreq(n,1/32000)
    A=P*(q/1000)**1.2; lv=10*np.log10(A.sum(1)/n/n*8+1e-12); b=(q>200)&(q<7000); fl=np.exp(np.log(P[:,b]).mean(1))/P[:,b].mean(1); aud=lv>-62
    print('%-28s 峰%.2f 響度 中位%6.1f 前5%%%6.1f 最安靜10%%%6.1f | 聽得見時平坦度 %.3f，超過.25的時間 %2d%% | 3kHz以上占 %.3f'%(f[-28:],np.abs(x).max(),np.median(lv),np.percentile(lv,95),np.percentile(lv,10),fl[aud].mean() if aud.any() else 0,100*((fl>.25)&aud).mean(),P[:,q>3000].sum()/P[:,q>200].sum()))
    X=np.abs(np.fft.rfft(x))**2; Q=np.fft.rfftfreq(len(x),1/32000); print('   頻帶 '+' '.join('%s:%.0fdB'%(k,10*np.log10(X[(Q>=a)&(Q<z)].sum()/X.sum()+1e-9)) for k,a,z in [('<120',0,120),('120-400',120,400),('400-1.5k',400,1500),('1.5-4k',1500,4000),('4k+',4000,16000)]))
