import numpy as np, cv2, json, sys
from PIL import Image, ImageFilter
W,H=1080,1920; K=.92; TOP=478; A='/home/claude/sortirovka24/app/frontend/'
bg=Image.open(A+'../../docs/wish-map-art/snow.webp').convert('RGB')
# the lantern and the snowman stand in front of the tree
a=cv2.cvtColor(np.asarray(bg),cv2.COLOR_RGB2BGR); m=np.full((H,W),cv2.GC_BGD,np.uint8)
m[1430:1860,30:250]=cv2.GC_PR_FGD; m[1505:1870,820:1078]=cv2.GC_PR_FGD
m[1560:1820,75:215]=cv2.GC_FGD; m[1470:1530,95:165]=cv2.GC_PR_FGD; cv2.ellipse(m,(955,1770),(80,75),0,0,360,int(cv2.GC_FGD),-1); cv2.ellipse(m,(955,1640),(55,60),0,0,360,int(cv2.GC_FGD),-1)
cv2.grabCut(a,m,None,np.zeros((1,65)),np.zeros((1,65)),6,cv2.GC_INIT_WITH_MASK)
f=Image.fromarray((((m==1)|(m==3))*255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
def bake(src,out,lit):
    t=Image.open(src); w,h=round(W*K),round(H*K); t=t.resize((w,h),Image.LANCZOS); s=Image.new('RGBA',(W,H)); at=((W-w)//2,TOP-round(408*K)); s.paste(t,at)
    p=np.asarray(s).astype(float)/255; p[...,:3]=np.clip(p[...,:3]**.86*1.06,0,1)
    b=np.asarray(bg).astype(float)/255
    sky=np.linspace(0,1,H)[:,None,None]; b=np.clip(b+np.array([.010,.025,.085])*(1-sky)**.6*1.0,0,1)                 # a blue, not a black night
    if lit:                                                 # the light of the garland in the air and on the snow
        g=cv2.GaussianBlur((p[...,:3]*p[...,3:]*(p[...,:3].sum(2,keepdims=True)>1.9)).astype(np.float32),(0,0),70); b=np.clip(b+g*np.array([1.5,1.2,.9])*1.5,0,1)
    sh=np.zeros((H,W),np.float32); cv2.ellipse(sh,(540,1812),(330,34),0,0,360,.6,-1); sh=cv2.GaussianBlur(sh,(0,0),26)[...,None]; b=b*(1-sh)
    o=b*(1-p[...,3:])+p[...,:3]*p[...,3:]
    if lit: q=cv2.GaussianBlur((o*(o.sum(2,keepdims=True)>2.0)*p[...,3:]).astype(np.float32),(0,0),9); o=1-(1-o)*(1-np.clip(q*np.array([1,.72,.35])*.9,0,1))
    k=np.asarray(f).astype(float)[...,None]/255; fr=np.asarray(bg).astype(float)/255; o=o*(1-k)+fr*k
    o+=np.random.default_rng(1).normal(0,.004,o.shape); im=Image.fromarray((np.clip(o,0,1)*255).astype(np.uint8)); im.save(A+'public/wishes/world/'+out,quality=80,method=6); return at
at=bake('/tmp/bl/on.png','tree-lit.webp',True)
im=np.asarray(Image.open('/tmp/bl/on.png').convert('RGB')).astype(float).sum(2); P=[]
for x,y,z in json.load(open('/tmp/bl/bulbs.json')):
    if 4<x<1075 and 4<y<1915 and im[y-3:y+4,x-3:x+4].max()>600: P.append((round(x*K+at[0]),round(y*K+at[1])))
print(len(P)); open(A+'src/lib/wishTreeLights.ts','w').write('/** The bulbs of the garland seen on the rendered tree (public/wishes/world/tree-lit.webp), in its pixels. */\nexport const TREE_LIGHTS: [number, number][] = '+json.dumps(P,separators=(',',':')).replace('],[','], [')+';\n')
import os
if os.path.exists('/tmp/bl/off.png'): bake('/tmp/bl/off.png','tree-dark.webp',False)
