# 把挑好的 CC0 錄音接成一條，存成 js/clips.js。python3 tools/sprite.py 錄音庫 kenney資料夾
import subprocess,sys,base64,json,numpy as np
L,K=sys.argv[1:3]; SR=32000
B=L+'/75-cc0-breaking-falling-hit-sfx/bfh1_'; R=L+'/80-CC0-RPG-SFX/'; W=L+'/40-cc0-water-splash-slime-sfx/'; M=L+'/25-CC0-mud-sfx/mud_'; C=L+'/80-CC0-creature-SFX/'; C2=L+'/80-CC0-creature-sfx-2/'; A=K+'/Audio/'
P={'rock':[B+'rock_falling_01',B+'rock_falling_02',R+'stones_01',R+'stones_02',R+'stones_03',R+'stones_04',L+'/100-cc0-sfx-2/sfx100v2_stones_03',R+'item_stone_01'],'crack':[B+'rock_breaking_01',B+'hit_06',B+'hit_08'],
'thud':[A+'impactMining_%03d'%i for i in range(5)]+[A+'impactPunch_heavy_%03d'%i for i in (0,1,3)],'foot':[A+'footstep_concrete_%03d'%i for i in range(5)],
'mud':[M+x for x in ('04','14','18','19','25')]+[W+'splash_09',W+'splash_10',W+'slime_16'],'bub':[W+'bubble_01',W+'bubble_02',M+'11'],
'voice':[C+'monster_04',C+'monster_07',C2+'monster_09',C2+'monster_20',C2+'roar_06',R+'creature_roar_02'],'whoosh':[L+'/Micro Pack - Organic Wooshes/'+x for x in ('Swish 2.wav','Swish 3.wav','Swish 4.wav')]}
def load(f):
    if not f.endswith('.wav'): f+='.ogg'
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True,check=True).stdout,np.float32).copy()
    a=np.nonzero(np.abs(x)>np.abs(x).max()*.012)[0]; x=x[max(0,a[0]-32):a[-1]+1]; n=min(len(x),640); x[-n:]*=np.linspace(1,0,n)
    X=np.fft.rfft(x); f_=np.fft.rfftfreq(len(x),1/SR); X*=1/np.sqrt(1+(f_/6500)**4); x=np.fft.irfft(X,len(x)); return x/np.abs(x).max()*.85 # 磨掉最尖的高音
out=[np.zeros(SR//10)]; idx={}; t=SR//10
for k,fs in P.items():
    idx[k]=[]
    for f in fs: x=load(f); idx[k].append([round(t/SR,4),round(len(x)/SR,4)]); out+= [x,np.zeros(int(SR*.12))]; t+=len(x)+int(SR*.12)
# 冒泡的長聲
x=load(W+'loop_bubbles_02'); idx['ooze']=[[round(t/SR,4),round(len(x)/SR,4)]]; out.append(x); t+=len(x)
y=np.concatenate(out).astype(np.float32); mp3=subprocess.run(['ffmpeg','-v','error','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-b:a','80k','-f','mp3','-'],input=y.tobytes(),capture_output=True,check=True).stdout
open('js/clips.js','w').write('// 真的錄音，全部是 CC0（可自由使用）。來源：rubberduck 的石頭、泥水、怪物錄音，Kenney 的 Impact Sounds，Ben Burnes 的 Organic Wooshes。由 tools/sprite.py 產生\nexport const AT = '+json.dumps(idx)+';\nexport const CLIPS = "'+base64.b64encode(mp3).decode()+'";\n'); print(round(t/SR,1),'秒',len(mp3)//1024,'KB',{k:len(v) for k,v in idx.items()})
