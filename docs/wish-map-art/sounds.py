"""The sounds of the wish map: three pieces of music and three effects, all synthesised here."""
import numpy as np, subprocess, sys
SR=44100; g=np.random.default_rng(24)
hz=lambda n: 440*2**((n-69)/12)
def tone(n,dur,parts,attack=.004,detune=0):
    t=np.arange(int(dur*SR))/SR; f=hz(n)*2**(detune/1200); y=sum(a*np.exp(-t*d)*np.sin(2*np.pi*f*r*t+p) for r,a,d,p in parts); y*=np.minimum(1,t/attack); y*=np.minimum(1,(dur-t)/.05); return y
celesta=lambda n,v=1,dur=2.6: v*tone(n,dur,[(1,.8,2.2,0),(2,.10,3.2,0),(4,.22,5.5,.3),(6.2,.05,12,0),(9.1,.03,20,0)])
bell=lambda n,v=1,dur=4.5: v*tone(n,dur,[(1,.7,.95,0),(1.003,.35,.8,1),(2.0,.30,1.5,0),(2.76,.20,2.2,0),(4.07,.12,3.4,0),(5.4,.07,5.5,0),(8.2,.03,9,0)],.002)
def pad(notes,dur,v=.1):
    t=np.arange(int(dur*SR))/SR; y=np.zeros((len(t),2))
    for n in notes:
        for c in (0,1):
            for d in (-6,0,7):
                f=hz(n)*2**((d+(c*2-1)*2)/1200); w=1+.002*np.sin(2*np.pi*.17*t+n+c); ph=2*np.pi*np.cumsum(f*w)/SR
                y[:,c]+=np.sin(ph+n+d)+.28*np.sin(2*ph+d)+.09*np.sin(3*ph)
    e=np.clip(t/1.6,0,1)*np.clip((dur-t)/1.8,0,1); e=e*e*(3-2*e); return v*y*e[:,None]/len(notes)/3
class Mix:
    def __init__(s,sec): s.y=np.zeros((int(sec*SR),2)); s.wet=np.zeros_like(s.y)
    def add(s,at,x,pan=0,send=.35):
        i=int(at*SR); x=np.asarray(x)
        if x.ndim==1: x=np.stack([x*np.sqrt((1-pan)/2),x*np.sqrt((1+pan)/2)],1)*1.41
        k=min(len(x),len(s.y)-i)
        if k>0: s.y[i:i+k]+=x[:k]; s.wet[i:i+k]+=x[:k]*send
    def out(s,name,peak=.8,fade=.0,rate='96k'):
        L=int(3.4*SR); t=np.arange(L)/SR; ir=g.normal(size=(L,2))*np.exp(-t*2.1)[:,None]; ir=lp(ir,5200); ir[:int(.012*SR)]=0; ir/=np.sqrt((ir**2).sum(0))
        n=len(s.y); N=1<<int(np.ceil(np.log2(n+L))); w=np.fft.irfft(np.fft.rfft(s.wet,N,0)*np.fft.rfft(ir,N,0),N,0)[:n]
        y=s.y+w*1.0; y=np.tanh(y/np.abs(y).max()*1.15); y*=peak/np.abs(y).max()
        if fade: k=int(fade*SR); y[-k:]*=np.linspace(1,0,k)[:,None]**1.5
        subprocess.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-b:a',rate,'-map_metadata','-1',f'/tmp/snd/{name}.mp3'],input=y.astype('<f4').tobytes(),check=True)
def lp(x,f,hp=0):
    X=np.fft.rfft(x,axis=0); q=np.fft.rfftfreq(len(x),1/SR); H=1/np.sqrt(1+(q/f)**6)
    if hp: H=H*(1-1/np.sqrt(1+(q/hp)**6))
    return np.fft.irfft(X*(H[:,None] if x.ndim>1 else H),len(x),0)
def jingle(v=.1):                                        # sleigh bells
    n=int(.28*SR); t=np.arange(n)/SR; y=sum(np.sin(2*np.pi*f*t+g.uniform(0,6))*np.exp(-t*g.uniform(16,34))*g.uniform(.4,1) for f in g.uniform(4200,9800,16)); return v*y/7*np.minimum(1,t/.003)
def chimes(m,at,notes,step,v): 
    for i,n in enumerate(notes): m.add(at+i*step+g.uniform(0,step*.3),bell(n,v*(.6+.4*g.random()),3),g.uniform(-.8,.8),.7)
# harmony: C – Am – F – G, then C – Em – F – C ; the wishes ring in C major pentatonic, so they always agree
CH=[[48,55,64,67,72],[45,52,60,64,69],[41,53,57,60,65],[43,50,59,62,67],[48,55,64,67,72],[40,52,59,64,67],[41,53,57,60,69],[48,55,60,64,72]]
def tree():
    bar=2.25; m=Mix(8*bar+5); b=bar/3
    tune=[[76,79,84],[81,84,76],[77,81,84],[83,79,74],[84,79,76],[79,83,88],[81,77,84],[84,None,None]]
    for i,c in enumerate(CH):
        m.add(i*bar,pad(c[1:],bar+1.8,.17),send=.4); m.add(i*bar,celesta(c[0]+12,.20),-.2)
        for k in (1,2): 
            for n in c[2:4]: m.add((i*3+k)*b,celesta(n+12,.09),.25)
        for k,n in enumerate(tune[i]):
            if n: m.add((i*3+k)*b,celesta(n,.36),.1,.5); m.add((i*3+k)*b,celesta(n+12,.10),.3,.6)
        for k in range(6): m.add((i*6+k)*b/2,jingle(.34 if k%2==0 else .17),.4*(-1)**k,.25)
    chimes(m,8*bar-.2,[84,88,91,96,100,103],.09,.05); m.out('tree',.55,2.5); return 8*bar
def sky():
    bar=3.4; m=Mix(8*bar+5)
    for i,c in enumerate(CH):
        m.add(i*bar,pad([n for n in c]+[c[2]+12],bar+2.6,.28),send=.6)
        arp=[c[1]+12,c[2]+12,c[3]+12,c[4]+12,c[3]+24,c[4]+12,c[3]+12,c[2]+12]
        for k,n in enumerate(arp): m.add(i*bar+k*bar/8,celesta(n,.13+.05*(k==0)),.7*np.sin(k*.9+i),.8)
        if i%2: chimes(m,i*bar+bar*.55,list(g.permutation([91,96,98,100,103])),.12,.045)
        m.add(i*bar,bell(c[4]+24,.06,4),-.5,.9)
    m.out('sky',.55,2.5); return 8*bar
def rails():
    bar=2.4; m=Mix(8*bar+5)
    def wheel(v): n=int(.11*SR); t=np.arange(n)/SR; return v*(lp(g.normal(size=n),900,90)*np.exp(-t*42)*5+.5*np.sin(2*np.pi*78*t)*np.exp(-t*34))
    for i,c in enumerate(CH):
        m.add(i*bar,pad(c[1:],bar+1.8,.19),send=.4)
        for k in range(4):                                 # ту-дух, ту-дух
            at=i*bar+k*bar/4
            for d,v in ((0,.20),(.13,.13)): m.add(at+d,wheel(v),.25*(-1)**k,.2)
        run=[c[1]+12,c[2]+12,c[3]+12,c[4]+12,c[3]+12,c[4]+12,c[2]+24,c[4]+12]
        for k,n in enumerate(run): m.add(i*bar+k*bar/8,celesta(n,.22 if k%2==0 else .14),.5*np.sin(k+i),.5)
    n=int(1.9*SR); t=np.arange(n)/SR
    def horn(d): e=np.clip(t/.18,0,1)*np.clip((d-t)/.35,0,1); f=1-.012*np.exp(-t*7); return lp(sum(np.sin(2*np.pi*hz(k)*np.cumsum(f)/SR)+.35*np.sin(4*np.pi*hz(k)*np.cumsum(f)/SR) for k in (64,67,72))*e,1500)*.028
    m.add(.9,horn(.55),-.6,1.6); m.add(1.65,horn(1.3),-.6,1.6)
    m.out('rails',.55,2.5); return 8*bar
def fly():                                                 # a wish flies up: a breath of air and rising sparks
    m=Mix(2.4); n=int(1.15*SR); t=np.arange(n)/SR; x=g.normal(size=n); y=np.zeros(n)
    for f,c in ((900,.12),(1800,.35),(3200,.6),(5600,.85)): y+=lp(x,f*1.25,f*.8)*np.exp(-((t/1.15-c)/.2)**2)
    m.add(0,y*.22,0,.4)
    sc=[72,74,76,79,81,84,86,88,91,93,96,98,100]
    for i in range(20): u=i/19; m.add(.02+.95*u,bell(sc[int(u*8)+int(g.integers(0,4))]+12,.05*(.4+u),.7),g.uniform(-.8,.8),.6)
    m.out('fly',.5,.5)
def ding():                                                # C6; the page plays it higher or lower for each wish
    m=Mix(4.2); m.add(0,bell(84,.5)); m.add(.0,celesta(96,.16),.2); 
    for i in range(9): m.add(.03+i*.045,bell(int(g.choice([96,98,100,103,105,108])),.045*(1-i/10),1),g.uniform(-.8,.8),.6)
    m.out('ding',.75,1)
def finale():
    m=Mix(6); 
    for i,n in enumerate([60,64,67,72,76,79,84,88,91,96]): m.add(i*.055,bell(n,.20,5),-.7+.15*i,.6)
    for i in range(46): m.add(.5+2.6*(i/46)**1.3,bell(int(g.choice([96,98,100,103,105,108,110,112])),.05*(1-i/60),1.2),g.uniform(-.9,.9),.7)
    m.add(0,pad([48,60,64,67,72],4,.6),send=.6); m.out('finale',.7,1.5)
print(dict(tree=tree(),sky=sky(),rails=rails())); fly(); ding(); finale()
