"""A real fir tree for the map of wishes: 1080x1920, 1 unit = 200 px, transparent film. argv: scale samples out lights(0/1)"""
import bpy, sys, json, numpy as np
from math import *
scale, samples, out, lit = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], int(sys.argv[4])
rng = np.random.default_rng(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
def mesh(name, v, f, mats, idx=None, smooth=False):
    m = bpy.data.meshes.new(name); m.from_pydata(v.tolist() if hasattr(v,'tolist') else v, [], f.tolist() if hasattr(f,'tolist') else f)
    for x in mats: m.materials.append(x)
    if idx is not None: m.polygons.foreach_set('material_index', idx)
    if smooth: m.polygons.foreach_set('use_smooth', [True]*len(m.polygons))
    m.update(); return m
def mat(name, col, rough=.5, emit=None, power=0, sheen=0, trans=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col,1); b.inputs['Roughness'].default_value = rough
    if emit: b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=power
    return m
def needle_mat():
    m = mat('needle',(.02,.09,.045),.42); nt=m.node_tree; b=nt.nodes['Principled BSDF']
    info=nt.nodes.new('ShaderNodeObjectInfo'); ramp=nt.nodes.new('ShaderNodeValToRGB')
    e=ramp.color_ramp.elements; e[0].color=(.012,.062,.04,1); e[1].color=(.05,.15,.06,1)
    nt.links.new(info.outputs['Random'],ramp.inputs[0]); nt.links.new(ramp.outputs[0],b.inputs['Base Color'])
    return m
NEEDLE, BARK, SNOW = needle_mat(), mat('bark',(.07,.04,.025),.9), mat('snow',(.82,.88,.96),.55)
def frame(d):
    d=d/np.linalg.norm(d,axis=-1,keepdims=True); up=np.zeros_like(d); up[...,2]=1
    s=np.cross(d,up); s/=np.linalg.norm(s,axis=-1,keepdims=True)+1e-9; u=np.cross(s,d); return d,s,u
def spray(seed, dense, nl):
    """One branch 1 unit long along +X with twigs, needles and snow."""
    g=np.random.default_rng(seed); segs=[]
    main=lambda t: np.array([t, .03*sin(t*5+seed), -.10*sin(t*pi*.8)+.10*t*t])
    N=11
    for i in range(N): segs.append((main(i/N),main((i+1)/N),.012*(1-i/N*.7)))
    twigs=[]
    for i in range(24):
        t=.10+.88*(i/23)+g.uniform(-.015,.015); side=1 if i%2 else -1; L=(.46*(1-t)**.75+.07)*g.uniform(.8,1.15); a=side*radians(g.uniform(42,58)); rise=g.uniform(-.12,.16)
        p=main(min(t,1)); d=np.array([cos(a),sin(a),rise]); q=p+d*L+np.array([0,0,-.02]); segs.append((p,q,.005)); twigs.append((p,q))
        n=int(L/.075)
        for k in range(1,n):
            u=k/n; s2=1 if k%2 else -1; b=a+s2*radians(g.uniform(35,52)); l2=L*.42*(1-u)+.045
            p2=p+(q-p)*u; q2=p2+np.array([cos(b),sin(b),rise+g.uniform(-.2,.2)])*l2; segs.append((p2,q2,.003)); twigs.append((p2,q2))
    V=[];F=[];I=[];n0=0
    for p,q,r in segs:                                   # bark: thin three-sided sticks
        d,s,u=frame((q-p)[None]); s=s[0];u=u[0]
        ring=[(cos(a)*s+sin(a)*u) for a in (0,2.094,4.189)]
        V+= [p+x*r for x in ring]+[q+x*r*.6 for x in ring]
        for k in range(3): F.append((n0+k,n0+(k+1)%3,n0+3+(k+1)%3,n0+3+k)); I.append(1)
        n0+=6
    A=np.array([s[0] for s in segs]);B=np.array([s[1] for s in segs]); L=np.linalg.norm(B-A,axis=1); cnt=np.maximum(4,(L*dense)).astype(int)
    which=np.repeat(np.arange(len(segs)),cnt); m=len(which); t=g.random(m)[:,None]; P=A[which]*(1-t)+B[which]*t
    d,s,u=frame(B[which]-A[which]); a=g.random(m)[:,None]*2*pi
    out_=np.cos(a)*s+np.sin(a)*u*.75; dirn=d*g.uniform(.45,1.0,(m,1))+out_; dirn/=np.linalg.norm(dirn,axis=1,keepdims=True)
    w=np.cross(dirn,g.normal(size=(m,3))); w/=np.linalg.norm(w,axis=1,keepdims=True); l=nl*g.uniform(.7,1.2,(m,1)); wd=nl*.055
    nv=np.stack([P-w*wd,P+w*wd,P+dirn*l+w*wd*.35,P+dirn*l-w*wd*.35],1).reshape(-1,3); base=n0+np.arange(m)[:,None]*4
    V=np.concatenate([np.array(V),nv]); F=[tuple(x) for x in F]+[tuple(x) for x in (base+np.arange(4)).tolist()]; I+= [0]*m
    # snow lying on the twigs
    n0=len(V); sv=[];ph=[(cos(a)*sin(b),sin(a)*sin(b),cos(b)) for b in (pi*.28,pi*.55,pi*.8) for a in np.arange(7)*2*pi/7]
    for p,q in twigs+[(main(i/9),main((i+1)/9)) for i in range(9)]:
        if g.random()>.40: continue
        for _ in range(max(1,int(np.linalg.norm(q-p)/.05))):
            c=p+(q-p)*g.uniform(.15,1); r=nl*g.uniform(.22,.62); d=(q-p)/np.linalg.norm(q-p); yaw=atan2(d[1],d[0]); ex=g.uniform(1.2,2.2)
            pts=[(0,0,1)]+ph+[(0,0,-1)]; jit=g.uniform(.8,1.2,len(pts))
            for (x,y,z),j in zip(pts,jit):
                x,y,z=x*r*ex*j,y*r*j,z*r*.62*j+nl*.28; sv.append((c[0]+x*cos(yaw)-y*sin(yaw),c[1]+x*sin(yaw)+y*cos(yaw),c[2]+z))
            for k in range(7):
                k2=(k+1)%7; F.append((n0,n0+1+k,n0+1+k2)); 
                for rr in (0,7): F.append((n0+1+rr+k,n0+8+rr+k,n0+8+rr+k2,n0+1+rr+k2))
                F.append((n0+15+k,n0+22,n0+15+k2)); I+=[2]*4
            n0+=23
    V=np.concatenate([V,np.array(sv)]) if sv else V
    return mesh(f'spray{seed}',V,F,[NEEDLE,BARK,SNOW],I)
big=[spray(i,620,.062) for i in range(1,5)]; mid=[spray(i,430,.095) for i in range(11,14)]; small=[spray(i,260,.17) for i in range(21,24)]
TOP,H,R=7.36,5.85,2.16                                # tip height above the bottom of the frame, height and radius of the crown
def radius(h): return R*(h**.86)*(1-.24*h**9)+.03         # h: 0 at the tip, 1 at the lowest branches
def put(me,loc,rot,s):
    o=bpy.data.objects.new('b',me); o.location=loc; o.rotation_euler=rot; o.scale=(s,)*3; S.collection.objects.link(o); return o
rows=46; az=0
for i in range(rows):
    h=.012+.988*(i/(rows-1))**1.02; z=TOP-H*h; n=int(5+13*h**.8)
    for k in range(n):
        az=k*2*pi/n+i*2.4+rng.uniform(-.18,.18); L=radius(h)*rng.uniform(.86,1.1)
        if i%6==3: L*=1.09
        pitch=radians(np.interp(h,[0,.12,.45,.9,1],[-62,-34,-6,9,24])+rng.uniform(-7,7))
        me=(small if L<.55 else mid if L<1.15 else big); me=me[rng.integers(len(me))]
        put(me,(.02*cos(az),.02*sin(az),z),(rng.uniform(-.25,.25),pitch,az),L)
for k in range(6): put(small[k%3],(0,0,TOP-.12-.03*k),(0,radians(-80+4*k),k*1.05),.30)
bpy.ops.mesh.primitive_cone_add(vertices=20,radius1=.17,radius2=.01,depth=TOP-.35,location=(0,0,.45+(TOP-.35)/2)); bpy.context.object.data.materials.append(BARK)
# garland
pts=[]; turns=12.5; n=760
for i in range(n):
    h=.03+.95*(i/n)**.62; a=turns*2*pi*h**.92; r=radius(h)*rng.uniform(.80,.99); pts.append((r*cos(a),r*sin(a),TOP-H*h-.05+rng.uniform(-.06,.05)+.06*sin(a*9)))
warm=mat('bulb',(1,.8,.4),.4,(1,.42,.09),0 if not lit else 95)
bpy.ops.mesh.primitive_uv_sphere_add(segments=10,ring_count=6,radius=.0135); bulb=bpy.context.object; bulb.data.materials.append(warm); bm=bulb.data; bpy.data.objects.remove(bulb)
for p in pts: put(bm,p,(0,0,0),1)
def area(loc,target,size,power,col):
    l=bpy.data.lights.new('a','AREA'); l.size=size; l.energy=power; l.color=col; o=bpy.data.objects.new('a',l); o.location=loc; S.collection.objects.link(o)
    from mathutils import Vector; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
area((-5,4.5,10),(0,0,4),3,900,(.55,.72,1)); area((6,3,8),(0,0,3.5),3,500,(.6,.7,1)); area((-2.5,-9,8.5),(0,0,4),6,230,(.5,.66,1))
area((-2.6,-1.6,1.2),(0,0,2.2),.3,55,(1,.55,.2))
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.03,.06,.16,1); w.node_tree.nodes['Background'].inputs[1].default_value=.55
cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',cam); S.collection.objects.link(co); S.camera=co
D=30.; co.location=(0,-D,4.8); co.rotation_euler=(pi/2,0,0); cam.sensor_fit='VERTICAL'; cam.sensor_height=24; cam.lens=24*D/9.6
S.render.engine='CYCLES'; c=S.cycles; c.device='CPU'; c.samples=samples; c.use_denoising=True; c.max_bounces=5; c.diffuse_bounces=3; c.sample_clamp_indirect=4; c.use_adaptive_sampling=True
S.render.film_transparent=True; S.render.resolution_x=1080; S.render.resolution_y=1920; S.render.resolution_percentage=scale
S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.65
S.render.image_settings.file_format='PNG'; S.render.image_settings.color_mode='RGBA'; S.render.filepath=out
k=lambda p:(round(540+p[0]*200*D/(D+p[1])),round(960-(p[2]-4.8)*200*D/(D+p[1])))
json.dump([[*k(p),round(p[1],2)] for p in pts],open('/tmp/bl/bulbs.json','w'))
bpy.ops.render.render(write_still=True)
