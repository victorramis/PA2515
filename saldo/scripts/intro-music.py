# Bakgrundsmusik till introfilmen, syntetiserad med numpy (inga upphovsrätter).
# Användning: python3 intro-music.py ut.wav [längd i s] [tid för logotypens klockslag i s]
import sys, wave, numpy as np
sr=44100; T=float(sys.argv[2]) if len(sys.argv)>2 else 73.5; HIT=float(sys.argv[3]) if len(sys.argv)>3 else None; N=int(sr*T); rng=np.random.default_rng(7)
L=np.zeros(N); R=np.zeros(N)
mid=lambda m: 440*2**((m-69)/12)
bpm=76; beat=60/bpm; chord_len=8*beat  # två takter
prog=[[50,57,61,64,66],[47,54,57,62,66],[43,50,57,59,62,66],[45,52,57,59,64]]  # Dmaj7, Bm7, Gmaj9, Asus
t_all=np.arange(N)/sr
def add(start,dur,sig_fn,pan=0.0,gain=1.0):
    a=int(start*sr); b=min(N,a+int(dur*sr))
    if a>=N: return
    t=np.arange(b-a)/sr; s=sig_fn(t)*gain
    L[a:b]+=s*np.sqrt((1-pan)/2); R[a:b]+=s*np.sqrt((1+pan)/2)
def env(t,att,rel,dur):
    e=np.minimum(1,t/att); e*=np.clip((dur-t)/rel,0,1); return e
chords=[]; t=0.0; k=0
while t<T:
    c=prog[k%4] if t<T-chord_len*1.2 else prog[0]
    d=chord_len if t<T-chord_len*1.2 else T-t
    chords.append((t,d,c)); t+=d; k+=1
for (st,d,c) in chords:
    dd=d+2.5
    for j,m in enumerate(c):
        f=mid(m+12 if m<52 else m)
        for det,pan in ((-0.0035,-0.6),(0.0035,0.6)):
            ff=f*(1+det); ph=rng.uniform(0,6.28)
            def pad(t,ff=ff,ph=ph,dd=dd):
                s=sum(np.sin(2*np.pi*ff*n*t+ph*n)/n**1.6 for n in range(1,6))
                lfo=1+0.15*np.sin(2*np.pi*0.13*t+ph)
                return s*lfo*env(t,2.2,2.5,dd)
            add(st,dd,pad,pan,0.045)
    root=mid(c[0]-12)
    add(st,dd,lambda t,dd=dd,f=root:(np.sin(2*np.pi*f*t)+0.25*np.sin(4*np.pi*f*t))*env(t,0.8,2.0,dd),0,0.16)
# mjuk klockarpeggio efter öppningen
for (st,d,c) in chords:
    if st<5.0 or st>T-6: continue
    notes=[m+12 for m in c]+[c[2]+24]
    pattern=[0,2,1,3,2,4 if len(notes)>4 else 3,1,2]
    for i in range(16):
        tt=st+i*beat/2
        if tt>st+d-0.1: break
        m=notes[pattern[i%8]%len(notes)]; f=mid(m)
        vel=0.6+0.4*rng.random()
        add(tt,2.5,lambda t,f=f:(np.sin(2*np.pi*f*t)+0.3*np.sin(2*np.pi*2.01*f*t)*np.exp(-t*6))*np.exp(-t*2.2)*np.minimum(1,t/0.004),rng.uniform(-0.5,0.5),0.05*vel)
# klockslag när logotypen landar: ett ljust ackord (D-dur) med långt efterklang
if HIT is not None:
    for j,m in enumerate([62,66,69,74,78,81]):
        f=mid(m)
        add(HIT+j*0.035,6,lambda t,f=f:(np.sin(2*np.pi*f*t)+0.4*np.sin(2*np.pi*2.0*f*t)*np.exp(-t*3)+0.15*np.sin(2*np.pi*3.01*f*t)*np.exp(-t*5))*np.exp(-t*0.9)*np.minimum(1,t/0.003),(j-2.5)/4,0.055)
    add(HIT,4,lambda t:np.sin(2*np.pi*mid(38)*t)*np.exp(-t*1.2)*np.minimum(1,t/0.01),0,0.2)
# enkel rymd: några utspridda ekon
def verb(x):
    y=x.copy()
    for dl,g in ((0.137,0.32),(0.211,0.26),(0.293,0.2),(0.379,0.15),(0.53,0.1)):
        n=int(dl*sr); y[n:]+=g*x[:-n]
    return y
L2=verb(L); R2=verb(R)
fade=np.ones(N); fi=int(2.5*sr); fo=int(5*sr)
fade[:fi]=np.linspace(0,1,fi)**2; fade[-fo:]=np.linspace(1,0,fo)**1.5
st=np.stack([L2*fade,R2*fade],1); st/=np.abs(st).max()*1.12
w=wave.open(sys.argv[1],'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
w.writeframes((st*32767).astype(np.int16).tobytes()); w.close()
