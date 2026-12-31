"""Small rendered things: the shine of a glass ball, its gold cap, a piece of track, a locomotive and a wagon. argv: what samples"""
import bpy, sys, numpy as np
from math import *
from mathutils import Vector
what, samples = sys.argv[1], int(sys.argv[2])
rng=np.random.default_rng(3); bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene
def mat(name,col,rough=.5,metal=0,emit=None,power=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    if emit: b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=power
    return m
def box(loc,size,m,bev=.0,rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc,rotation=rot); o=bpy.context.object; o.scale=size; bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(m)
    if bev: b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=4; [setattr(p,'use_smooth',True) for p in o.data.polygons]
    return o
def area(loc,size,power,col,target=(0,0,0)):
    l=bpy.data.lights.new('a','AREA'); l.size=size; l.energy=power; l.color=col; o=bpy.data.objects.new('a',l); o.location=loc; o.visible_camera=False; S.collection.objects.link(o); o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); return o
def world(col,k):
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; b=w.node_tree.nodes['Background']; b.inputs[0].default_value=(*col,1); b.inputs[1].default_value=k
def camera(loc,target,width,w,h):
    c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.sensor_fit='HORIZONTAL'; c.ortho_scale=width; o=bpy.data.objects.new('c',c); S.collection.objects.link(o); S.camera=o; o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); S.render.resolution_x=w; S.render.resolution_y=h
def go(name,transparent=True,exposure=0.):
    S.render.engine='CYCLES'; c=S.cycles; c.device='CPU'; c.samples=samples; c.use_denoising=True; c.max_bounces=6; S.render.film_transparent=transparent
    S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=exposure
    S.render.image_settings.file_format='PNG'; S.render.image_settings.color_mode='RGBA' if transparent else 'RGB'; S.render.filepath=f'/tmp/bl/{name}.png'; bpy.ops.render.render(write_still=True)
def ball(loc,size):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,radius=1,location=loc); o=bpy.context.object; o.scale=size; o.data.materials.append(SNOW); [setattr(p,'use_smooth',True) for p in o.data.polygons]
def drift(L,side):                                     # snow lying along the edges of the roof
    o=box((side*.545,.03,2.02),(.40,L-.3,.2),SNOW,.09); o.modifiers['b'].segments=6
    m=o.modifiers.new('r','REMESH'); m.mode='VOXEL'; m.voxel_size=.03; m.use_smooth_shade=True
    t=bpy.data.textures.new('n','CLOUDS'); t.noise_scale=.42; d=o.modifiers.new('d','DISPLACE'); d.texture=t; d.strength=.16; d.mid_level=.55
    k=o.modifiers.new('s','SMOOTH'); k.iterations=6
GOLD=mat('gold',(1,.62,.18),.22,1); SNOW=mat('snow',(.85,.9,.97),.6)
def lights_around(n=70):
    for i in range(n):
        a=rng.uniform(0,2*pi); z=rng.uniform(-1.3,2.4); r=rng.uniform(4,7); bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=8,radius=rng.uniform(.08,.34),location=(r*cos(a),r*sin(a),z)); bpy.context.object.visible_camera=False; bpy.context.object.data.materials.append(WARM if rng.random()>.25 else COOL)
if what=='shine':
    WARM=mat('w',(0,0,0),1,0,(1,.55,.2),26); COOL=mat('c',(0,0,0),1,0,(.55,.75,1),20)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96,ring_count=64,radius=.5); o=bpy.context.object; [setattr(p,'use_smooth',True) for p in o.data.polygons]; o.data.materials.append(mat('black',(0,0,0),.06))
    lights_around(); area((-3.4,-3.2,4.2),3.4,1100,(.8,.9,1)); area((3.8,-1.6,-1.6),2.2,260,(1,.7,.4)); world((.02,.04,.1),.6); camera((0,-10,0),(0,0,0),1.04,512,512); go('shine',False,.2)
if what=='cap':
    WARM=mat('w',(0,0,0),1,0,(1,.55,.2),26); COOL=mat('c',(0,0,0),1,0,(.55,.75,1),20); lights_around(90)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=.11,depth=.09,location=(0,0,.045)); o=bpy.context.object; o.data.materials.append(GOLD); [setattr(p,'use_smooth',True) for p in o.data.polygons]
    for i in range(24): a=i*2*pi/24; box((.112*cos(a),.112*sin(a),.045),(.012,.012,.085),GOLD,.004,(0,0,a))
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.105,location=(0,0,.085)); o=bpy.context.object; o.scale=(1,1,.32); o.data.materials.append(GOLD); [setattr(p,'use_smooth',True) for p in o.data.polygons]
    bpy.ops.mesh.primitive_torus_add(major_radius=.052,minor_radius=.010,location=(0,0,.165),rotation=(pi/2,0,0),major_segments=48); o=bpy.context.object; o.data.materials.append(GOLD); [setattr(p,'use_smooth',True) for p in o.data.polygons]
    area((-3,-4,4),2,500,(1,.95,.85)); area((3,-3,1),1.5,200,(1,.8,.5)); world((.1,.12,.2),.8); camera((0,-10,1.2),(0,0,.105),.27,208,208); go('cap')
E30=radians(36)
def from_front(width,w,h,target): d=20; camera((0,-d*cos(E30),d*sin(E30)+target[2]),target,width,w,h)
def night(): 
    area((-6,3,9),5,900,(.55,.7,1)); area((5,-6,7),5,420,(.6,.72,1)); world((.05,.09,.22),.7)
if what=='track':                                     # one sleeper step, gauge 1
    WOOD=mat('wood',(.11,.06,.035),.8); STEEL=mat('steel',(1,.74,.36),.2,1,(1,.55,.16),.9); night()
    for i in range(-4,5):
        y=i*.42+rng.uniform(-.01,.01); box((0,y,0),(1.62,.2,.12),WOOD,.02)
        for k in range(16): ball((rng.uniform(-.74,.74),y+rng.uniform(-.05,.05),.055),(rng.uniform(.06,.17),rng.uniform(.04,.075),rng.uniform(.014,.03)))
        for k in range(26): ball((rng.uniform(-.85,.85),y+.21+rng.uniform(-.05,.05),-.05),(rng.uniform(.08,.2),rng.uniform(.05,.1),rng.uniform(.02,.05)))
    for s in (-1,1): box((s*.5,0,.15),(.05,12,.10),STEEL,.012); box((s*.5,0,.07),(.12,12,.02),STEEL)
    area((0,-7,2.6),2,420,(1,.6,.22),(0,0,0)); from_front(2.36,472,round(472*.42*3*sin(E30)/2.36),(0,0,.0)); go('track',True,.4)
if what in('loco','wagon'):
    night(); GLOW=mat('glow',(1,.7,.3),.5,0,(1,.45,.12),4); SKY=mat('sky',(1,.7,.3),.5,0,(1,.45,.12),3.2); LAMP=mat('lamp',(1,1,1),.4,0,(1,.86,.55),60); DARK=mat('dark',(.02,.025,.035),.5); L=3.0 if what=='loco' else 3.2
    BODY=mat('body',(.42,.02,.035) if what=='loco' else (.012,.07,.33),.26); BODY.node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value=.7; TRIM=mat('trim',(.95,.72,.3),.3,.8)
    box((0,0,1.18),(1.62,L,1.72),BODY,.2); box((0,0,.24),(1.36,L-.2,.34),DARK,.06); box((0,0,.62),(1.65,L*.995,.07),TRIM,.02)
    for s in (-1,1):
        for i in range(5): y=(i-2)*L/5.4; box((s*.812,y,1.42),(.03,L/7.2,.52),GLOW,.01)
    for s_ in (-1,1): drift(L,s_)
    box((0,.05,2.06),(.62,L-.5,.05),TRIM,.02)
    for i in range(3): box((0,.05+(i-1)*(L-.6)/3,2.09),(.46,(L-.6)/3-.12,.05),SKY,.02)     # warm windows in the roof
    f=-L/2
    if what=='loco':
        for s in (-1,1): box((s*.36,f-.005,1.62),(.58,.05,.46),mat('glass',(.02,.03,.05),.05),.03); box((s*.36,f-.012,1.55),(.5,.045,.26),mat('in',(1,.7,.3),.5,0,(1,.5,.15),2.2),.02)
        for x,z,r in ((-.5,.86,.115),(.5,.86,.115),(0,2.02,.13)):
            bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=r*1.35,depth=.08,location=(x,f-.03,z),rotation=(pi/2,0,0)); bpy.context.object.data.materials.append(TRIM)
            bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=r,depth=.1,location=(x,f-.04,z),rotation=(pi/2,0,0)); bpy.context.object.data.materials.append(LAMP)
        box((0,f-.02,1.16),(1.3,.04,.09),TRIM,.02); box((0,f-.12,.3),(1.5,.24,.26),mat('buf',(.3,.02,.03),.4),.06)
        for s in(-1,1): box((s*.46,f-.27,.32),(.22,.1,.22),DARK,.05)
        box((0,f-.2,.10),(1.44,.12,.22),TRIM,.03); area((0,f-2.4,2.4),1.2,70,(1,.75,.45),(0,f,1))
    else: box((0,f-.02,1.2),(.5,.05,1.1),DARK,.03)
    from_front(2.2,440,784,(0,0,.92)); go(what,True,.55)

if what=='star':
    GLOWS=mat('g',(1,.50,.06),.2,.9,(1,.42,.03),.28); v=[(0,0,-0)]; 
    pts=[(cos(i*pi/5+pi/2)*(1 if i%2==0 else .43),0,sin(i*pi/5+pi/2)*(1 if i%2==0 else .43)) for i in range(10)]
    me=bpy.data.meshes.new('s'); me.from_pydata([(0,-.34,0),(0,.34,0)]+pts,[],[(0,2+(i+1)%10,2+i) for i in range(10)]+[(1,2+i,2+(i+1)%10) for i in range(10)]); o=bpy.data.objects.new('s',me); S.collection.objects.link(o); me.materials.append(GLOWS)
    b=o.modifiers.new('b','BEVEL'); b.width=.025; b.segments=3
    WARM=mat('w',(0,0,0),1,0,(1,.55,.2),14); COOL=mat('c',(0,0,0),1,0,(.55,.75,1),10); lights_around(60)
    area((-4,-6,5),3,900,(1,.92,.75)); area((4,-5,-2),3,350,(1,.7,.4)); world((.2,.16,.12),.8); camera((0,-12,.0),(0,0,0),2.2,300,300); go('star')
