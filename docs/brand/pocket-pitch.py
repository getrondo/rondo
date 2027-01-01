"""Original Rondo tabletop. From repo root, use bpy 5.3.0 with Python 3.13.
Run python docs/brand/pocket-pitch.py to bake the original reference render. The landing stills now come from the live scene.
"""
import math
import tempfile
from pathlib import Path
import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.threads_mode = 'FIXED'
scene.render.threads = 4
scene.render.film_transparent = True
scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 94
output = Path(tempfile.mkdtemp(prefix="rondo-reference-"))
scene.render.filepath = str(output / 'pitch.webp')
scene.world = bpy.data.worlds.new('Evening')
scene.world.color = (.28, .18, .31)
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

def material(name, color, metal=0, glow=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = .36
    p.inputs['Emission Color'].default_value = (*color, 1)
    p.inputs['Emission Strength'].default_value = glow
    return m

clay = material('Enamel', (.52,.065,.016),.36)
metal = material('Bronze', (.53,.25,.07),.78)
dark = material('Steel', (.038,.018,.036),.6)
chalk = material('Chalk', (.98,.87,.61))
net = material('Cotton', (.66,.55,.39))
light = material('Amber', (1,.36,.065),0,3)
bulb = material('Bulb', (1,.66,.29),0,10)
grass = material('Baize', (.05,.22,.115))
nodes = grass.node_tree.nodes
link = grass.node_tree.links.new
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .95
texture = nodes.new('ShaderNodeTexNoise')
texture.inputs['Scale'].default_value = 260
ramp = nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].position = .3
ramp.color_ramp.elements[0].color = (.002,.035,.027,1)
ramp.color_ramp.elements[1].position = .67
ramp.color_ramp.elements[1].color = (.026,.19,.107,1)
link(texture.outputs['Fac'], ramp.inputs[0])
wave = nodes.new("ShaderNodeTexWave")
wave.inputs["Scale"].default_value = 2
wave.wave_profile = "SAW"
mix = nodes.new("ShaderNodeMixRGB")
mix.blend_type = "MULTIPLY"
mix.inputs[2].default_value = (.58,.7,.76,1)
link(wave.outputs[0],mix.inputs[0])
link(ramp.outputs[0],mix.inputs[1])
link(mix.outputs[0],shader.inputs["Base Color"])
bump = nodes.new('ShaderNodeBump')
bump.inputs['Distance'].default_value = .025
link(texture.outputs['Fac'], bump.inputs['Height'])
link(bump.outputs[0], shader.inputs['Normal'])

def box(x,y,z,w,d,h,m,r=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    obj = bpy.context.object
    obj.dimensions = (w,d,h)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    obj.data.materials.append(m)
    if r:
        bevel = obj.modifiers.new('Round','BEVEL')
        bevel.width = r
        bevel.segments = 6
        obj.modifiers.new('Normals','WEIGHTED_NORMAL')
    return obj

def line(m,r,*points,loop=False):
    curve = bpy.data.curves.new('Line','CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = r
    curve.bevel_resolution = 3
    path = curve.splines.new('POLY')
    path.points.add(len(points)-1)
    for vertex,point in zip(path.points,points):
        vertex.co = (*point,1)
    path.use_cyclic_u = loop
    curve.materials.append(m)
    scene.collection.objects.link(bpy.data.objects.new('Line',curve))

def circle(x,y,r,width):
    line(chalk,width,*[(x+r*math.cos(i*math.pi/60),y+r*math.sin(i*math.pi/60),.005) for i in range(120)],loop=True)

box(0,0,-.52,10.45,7.05,.42,dark,.19)
box(0,0,-.39,10.51,7.11,.32,metal,.15)
box(0,0,-.34,10.54,7.14,.28,clay,.13)
box(0,0,-.245,10.56,7.16,.11,light,.053)
box(0,0,-.19,10.6,7.2,.26,dark,.12)
box(0,0,-.122,10.49,7.09,.21,metal,.10)
box(0,0,-.09,10.34,6.94,.18,grass,.087)
line(chalk,.023,(-4.46,-3,0),(4.46,-3,0),(4.46,3,0),(-4.46,3,0),loop=True)
line(chalk,.023,(0,-3,0),(0,3,0))
circle(0,0,1.005,.023)
circle(0,0,.033,.03)
for side in [-1,1]:
    x = 4.46*side
    back = 4.99*side
    for depth,width in [(1.39,1.68),(.52,.98)]:
        edge = x-depth*side
        line(chalk,.021,(x,-width,0),(edge,-width,0),(edge,width,0),(x,width,0))
    circle(3.47*side,0,.034,.027)
    for n in range(1,8):
        z = n*.095
        line(net,.007,(x,-.74,z),(back,-.74,z),(back,.74,z),(x,.74,z))
    for n in range(17):
        y = -.74+n*.0925
        line(net,.007,(back,y,0),(back,y,.76),(x,y,.76))
    for n in range(1,6):
        a = x+side*n*.088
        line(net,.007,(a,-.74,0),(a,-.74,.76),(a,.74,.76),(a,.74,0))
    for a in [x,back]:
        line(chalk,.041,(a,-.74,0),(a,-.74,.76),(a,.74,.76),(a,.74,0))
    for y in [-.74,.74]:
        line(chalk,.033,(x,y,.76),(back,y,.76))
    for y in [-3.08,3.08]:
        line(chalk,.018,(x,y,0),(x,y,.52))
        box(x+side*.142,y,.44,.28,.036,.16,clay,.014)
    a = side*3.82
    box(a,3.26,.08,.51,.36,.16,metal,.045)
    for dx in [-.155,.155]:
        line(dark,.045,(a+dx,3.26,0),(a+dx,3.26,2.77))
    for n in range(7):
        line(metal,.022,(a+.155*(-1)**n,3.26,.15+n*.35),(a-.155*(-1)**n,3.26,.5+n*.35))
    box(a,3.26,2.94,1.48,.24,.89,dark,.08)
    box(a,3.14,2.94,1.39,.06,.82,metal,.028)
    for i in range(5):
        for j in range(3):
            box(a+.265*(i-2),3.08,2.94+.25*(j-1),.213,.10,.197,bulb,.048)

def aim(obj,target):
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()

for pos,power,color,size in [((-4,-5,9),1050,(1,.82,.59),6),((5,2,7),850,(1,.69,.43),4),((-2,6,4),900,(1,.38,.16),4)]:
    bpy.ops.object.light_add(type='AREA',location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.color = color
    lamp.data.size = size
    aim(lamp,(0,0,0))
bpy.ops.object.camera_add(location=(6,-17,15))
camera = bpy.context.object
aim(camera,(0,0,.96))
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 13.45
scene.camera = camera
bpy.ops.render.render(write_still=True)

# Camera-facing turned pieces. The CSS anchor sits at the centre of the base.
for obj in list(scene.objects):
    if obj.type in {'MESH','CURVE'}:
        bpy.data.objects.remove(obj,do_unlink=True)
scene.render.resolution_x = scene.render.resolution_y = 192
camera.data.ortho_scale = 1.25
aim(camera,(0,0,.395))
def turn(profile,m):
    points = []
    faces = []
    for row,(radius,z) in enumerate(profile):
        for i in range(96):
            a = i*math.pi/48
            points.append((radius*math.cos(a),radius*math.sin(a),z))
            if row:
                b = (row-1)*96
                j = (i+1)%96
                faces.append((b+i,b+j,b+j+96,b+i+96))
    mesh = bpy.data.meshes.new('Turned piece')
    mesh.from_pydata(points,[],faces)
    mesh.materials.append(m)
    for poly in mesh.polygons:
        poly.use_smooth = True
    scene.collection.objects.link(bpy.data.objects.new('Piece',mesh))

team = material('Lacquer',(.92,.048,.009),.12)
turn([(0,0),(.38,0),(.414,.024),(.42,.075),(.416,.096),(.406,.11),(.37,.13),(0,.13)],dark)
turn([(.413,.047),(.423,.06),(.421,.085),(.413,.095)],metal)
turn([(0,.12),(.39,.12),(.403,.145),(.39,.18),(.37,.199),(.30,.22),(.26,.26),(.20,.35),(.168,.46),(.17,.57),(0,.57)],team)
turn([(.25,.275),(.224,.315)],chalk)
turn([(.184,.414),(.17,.46)],metal)
bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=32,radius=.238,location=(0,0,.657))
bpy.context.object.data.materials.append(team)
bpy.ops.object.shade_smooth()
for name,color in [('red',(.92,.048,.009)),('white',(1,.89,.65))]:
    team.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*color,1)
    scene.render.filepath = str(output / (name + '.webp'))
    bpy.ops.render.render(write_still=True)
