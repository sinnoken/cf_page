import math,re
import os; P=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../cad/')
f=lambda v:('%.3f'%v).rstrip('0').rstrip('.')
def pt(p): return '[%s mm, %s mm, %s mm]'%tuple(f(c) if abs(c)>1e-9 else '0' for c in p)
def run(name,sec,pts,rad,comment='',elbow='elbow'):
    """straight cuts along floor points, a round pocket at every inner corner; the section's origin is rad above the floor"""
    s='  // '+comment+'\n' if comment else ''
    for k,(p,q) in enumerate(zip(pts,pts[1:])):
        n=name if len(pts)==2 else '%s_%d'%(name,k+1)
        p=tuple(round(c,3) for c in (p[0],p[1],p[2]+rad)); q=tuple(round(c,3) for c in (q[0],q[1],q[2]+rad)); d=[q[i]-p[i] for i in range(3)]
        s+='  frame %s_mouth = place(origin: %s, z: [%s, %s, %s], x: [%s, %s, 0])\n'%(n,pt(p),*(f(c) for c in d),f(-d[1]),f(d[0]))
        s+='  sketch %s_section on %s_mouth { outline = %s() }\n'%(n,n,sec)
        s+='  %s = cut(%s_section, along: [%s, %s])\n'%(n,n,pt(p),pt(q))
        if k: s+=corner(name+'_corner_%d'%k,pts[k],elbow)
    return s
def corner(n,p,elbow='elbow'):
    return '  frame %s_axis = place(origin: [%s mm, %s mm, 0], z: [0, -1, 0], x: [1, 0, 0])\n  sketch %s_half on %s_axis { half = %s(%s mm) }\n  %s = cut(%s_half, axis: y)\n'%(n,f(p[0]),f(p[1]),n,n,elbow,f(p[2]),n,n)
# ---- tray
s=open(P+'tray.part.txt').read()
a=s.index("  // 「對」的珠子："); b=s.index("  // 四個定位孔")
D1=(10.822,31.416);D2=(-31.416,10.822);D3=(-10.822,-31.416);D4=(31.416,-10.822)
import bisect
YS=[(-60,23.7),(-40.5,26.2),(-12,29.9),(4,32.7),(14,34.7),(19,36.9)]
def ramp(y):
    for (y0,z0),(y1,z1) in zip(YS,YS[1:]):
        if y<=y1: return z0+(z1-z0)*(y-y0)/(y1-y0)
def back(p,q,d=3.5):
    L=math.hypot(q[0]-p[0],q[1]-p[1]); k=d/L; return tuple(p[i]-(q[i]-p[i])*k for i in range(3))
t="""  // 「對」的珠子：從隔壁那個洞掉進滾珠槽，每個轉盤一個入口。
  // why: 四條槽一前一後從側邊接進同一條直線。側槽的槽底比主線高 5 mm 以上，珠子像小瀑布一樣掉進主線；一樣高的話，兩顆珠子會互相頂住、卡住不動。
  let bowl = formula(floor, is: path([0, floor], arc([pipe_r, floor + pipe_r], center: [0, floor + pipe_r], way: ccw), line([7.6 mm, floor + pipe_r + 1.8 mm]), line([7.6 mm, top_z + 2 mm]), line([0, top_z + 2 mm])))
  let elbow = formula(floor, is: path([0, floor], arc([pipe_r, floor + pipe_r], center: [0, floor + pipe_r], way: ccw), line([pipe_r, top_z + 2 mm]), line([0, top_z + 2 mm])))
  // 槽底是半圓，上面開口。帶平底的列印珠也停不住。
  let groove = formula(is: circle(r: pipe_r) + rect(2 * pipe_r, 32 mm, center: [0, 16 mm]))
"""
H={'back':[(*D1,42.5),(0,19,ramp(19)),(0,14,ramp(14)),(0,4,ramp(4)),(0,-12,ramp(-12)),(0,-38,ramp(-38)),(9.6,-50.8,ramp(-38)-2.115)],
 'right':[(*D4,42.5),(15.5,-1,40.2),(3,3.6,38.6)],
 'left':[(*D2,42.5),(-15.5,1,40.2),(-3,-6.2,38.4)],
 'front':[(*D3,36.5),(-0.5,-40.5,34.8)]}
for n in ('back','left','front','right'):
    q=H[n]; st=back(q[0],q[1]); H[n]=[st]+q[1:]
    for k,(x,y,fl) in (('drop',q[0]),('end',st)):
        t+="  frame %s_%s_axis = place(origin: [%s mm, %s mm, 0], z: [0, -1, 0], x: [1, 0, 0])\n  sketch %s_%s_half on %s_%s_axis { half = bowl(%s mm) }\n  %s_%s = cut(%s_%s_half, axis: y)\n"%(n,k,f(x),f(y),n,k,n,k,f(fl),n,k,n,k)
t+=run('main_ramp','groove',H['back'],5.8,'主線：從後面一路往前，通到量表。有珠子匯入的地方比較陡。')
t+=run('right_arm','groove',H['right'],5.8,'右邊的先接進來，坡度平緩。')
t+=run('left_arm','groove',H['left'],5.8,'左邊的往前 13 mm 再接。')
t+=run('front_arm','groove',H['front'],5.8,'最前面的最後接。')
for n in ('left',): t+=corner(n+'_lip',H[n][-1])
t+="""  // 花苞中心投下來的珠子落在主線正上方，一定算「對」。
  sketch hub_half on xz { half = bowl(33 mm) }
  hub_bowl = cut(hub_half, axis: y)

  // 底面的隧道：「錯」的珠子從托盤底下通過。
  // why: 屋頂兩側切 45 度斜角，中間只剩 8 mm 要懸空，不用支撐。
  let tunnel = formula(is: polygon([[-8 mm, -15 mm], [8 mm, -15 mm], [8 mm, 7 mm], [4 mm, 11 mm], [-4 mm, 11 mm], [-8 mm, 7 mm]]))
"""
def turn(name,x,y,fl): return "  frame %s_axis = place(origin: [%s mm, %s mm, 0], z: [0, -1, 0], x: [1, 0, 0])\n  sketch %s_half on %s_axis { half = polygon([[0, 0], [8 mm, 0], [8 mm, %s mm], [4 mm, %s mm], [0, %s mm]]) }\n  %s = cut(%s_half, axis: y)\n"%(name,f(x),f(y),name,name,f(fl+7),f(fl+11),f(fl+11),name,name)
sl=0.1444
rear=lambda y,y0,z0:z0+sl*(y-y0)
DZ=1.0; ex=lambda y:5.55+0.125*(y+60.4) if y<=-36 else 8.6+0.22*(y+36); LT=(-16.6,-15,13.9); RT=(16,-24.5,16.85); CT=(0,-25,ex(-25)); RE=(3.5,-36.5,14.4); RW=(-6,-45.62,10.4)
t+=run('tunnel_left','tunnel',[(-15.4,27.5,rear(27.5,LT[1],LT[2])),LT],0,'左邊的隧道，往前斜斜接到中央。')
t+=turn('tunnel_left_turn',*LT)
t+=run('tunnel_left_slant','tunnel',[LT,(1.6,-26,ex(-25)-0.3)],0)
t+=run('tunnel_right','tunnel',[(16,27.5,rear(27.5,RT[1],RT[2])),RT],0,'右邊的隧道多往前走一段，才從側邊接過去。')
t+=turn('tunnel_right_turn',*RT).replace('[8 mm, %s mm], [4 mm, %s mm]'%(f(RT[2]+7),f(RT[2]+11)),'[8 mm, %s mm], [2.2 mm, %s mm]'%(f(RT[2]+5.2),f(RT[2]+11)))
t+="  // 尖一點的屋頂，才不會碰到上面的主線。\n  let tunnel_slim = formula(is: polygon([[-8 mm, -15 mm], [8 mm, -15 mm], [8 mm, 5.2 mm], [2.2 mm, 11 mm], [-2.2 mm, 11 mm], [-8 mm, 5.2 mm]]))\n"
t+=run('tunnel_right_slant','tunnel_slim',[RT,(4.5,-35.54,14.6)],0)
t+=run('tunnel_right_fall','tunnel_slim',[(5.5,-34.58,14.78),RW],0)
t+="  let tunnel_thin = formula(is: polygon([[-6.4 mm, -15 mm], [6.4 mm, -15 mm], [6.4 mm, 6.8 mm], [2.2 mm, 11 mm], [-2.2 mm, 11 mm], [-6.4 mm, 6.8 mm]]))\n"
t+=run('tunnel_middle','tunnel_thin',[(0,-18,ex(-18)),(0,-38,ex(-38))],0)+'\n'
s=s[:a]+t+s[b:]
s=s.replace('nose = rect(63.3 mm, 24 mm, center: [25.25 mm, -32.3 mm], corner: 1.5 mm)','nose = rect(64.7 mm, 24 mm, center: [24.55 mm, -32.3 mm], corner: 1.5 mm)')
s=s.replace('底面 z = 17，頂面 z = 42.5，轉盤底面在 z = 43','底面 z = 19，頂面 z = 53，轉盤底面在 z = 53.5').replace('let low_z = 17 mm','let low_z = 19 mm').replace('let top_z = 42.5 mm','let top_z = 53 mm').replace('origin: [axis_at, axis_at, 43 mm]','origin: [axis_at, axis_at, 53.6 mm]').replace('cut(miss_plan, depth: 40 mm)','cut(miss_plan, depth: 48 mm)').replace('center: [24.55 mm, -32.3 mm]','center: [24.55 mm, -32.6 mm]')
open(P+'tray.part.txt','w').write(s)
# ---- base
s=open(P+'base.part.txt').read()
a=s.index("  // 「錯」的珠子的兩條滑道"); b=s.index("  // 托盤坐在這些小柱子上")
def wall(name,p,q,w=15,up=5.2):
    """solid under one straight lane piece, top at the groove's centre height"""
    L=math.hypot(q[0]-p[0],q[1]-p[1]); dx,dy=(q[0]-p[0]),(q[1]-p[1])
    return "  frame %s_side = place(origin: [%s mm, %s mm, 0], z: [%s, %s, 0], x: [%s, %s, 0])\n  sketch %s_plan on %s_side { side = polygon([[0, 1 mm], [%s mm, 1 mm], [%s mm, %s mm], [0, %s mm]]) }\n  %s = extrude(%s_plan, %s mm, both: true)\n"%(name,f(p[0]),f(p[1]),f(dy),f(-dx),f(dx),f(dy),name,name,f(L),f(L),f(q[2]+up),f(p[2]+up),name,name,f(w))
def post(name,p): return "  sketch %s_plan on xy(1 mm) { outline = circle(r: 7.5 mm, center: [%s mm, %s mm]) }\n  %s = extrude(%s_plan, %s mm)\n"%(name,f(p[0]),f(p[1]),name,name,f(p[2]+5.2-1))
LL=[(-15.4,26,rear(26,LT[1],LT[2])),LT,CT]; RR=[(16,26,rear(26,RT[1],RT[2])),RT,RE]
t="""  // 「錯」的珠子的兩條滑道。左邊那條彎進中線直通出口，右邊那條往前多走一段，再從側邊落下來。
  // why: 右邊的槽底高 5 mm，珠子像小瀑布一樣掉進中線。一樣高的話，兩顆珠子會互相頂住、卡在裡面。
  let miss_c = 5.8 mm
"""
t+=wall('lane_l1',LL[0],LL[1])+post('lane_l_post',LL[1])+wall('lane_l2',LL[1],LL[2])+wall('lane_r1',RR[0],RR[1])+post('lane_r_post',RR[1])+wall('lane_r2',RR[1],(1.3,-38.61,13.98),up=4.9)+post('lane_c_post',LL[2])+wall('lane_c',LL[2],(0,-36,ex(-36)))+wall('lane_d',(0,-36,ex(-36)),(0,-46,ex(-46)))+"  // 右邊的珠子從高 5 mm 的地方落下來，對面這道牆把它擋住。\n  sketch lane_stop_plan on xy(1 mm) { outline = rect(5 mm, 13 mm, center: [-5.8 mm, -39 mm]) }\n  lane_stop = extrude(lane_stop_plan, 17.9 mm)\n\n"
s=s[:a]+t+s[b:]
a=s.index("  // 「錯」的滑道槽底是半圓"); b=s.index("  // 量表：一條斜斜的管")
c=lambda p:(p[0],p[1],p[2]+5.8)
t="  // 滑道的槽底是半圓，斜度約 8 度。\n"
t+="  let round_end = formula(floor, is: path([0, floor], arc([miss_c, floor + miss_c], center: [0, floor + miss_c], way: ccw), line([miss_c, floor + miss_c + 3 mm]), line([0, floor + miss_c + 3 mm])))\n"
t+="  let open_lane = formula(is: circle(r: miss_c) + rect(2 * miss_c, 9 mm, center: [0, 4.5 mm]))\n  let open_end = formula(floor, is: path([0, floor], arc([miss_c, floor + miss_c], center: [0, floor + miss_c], way: ccw), line([miss_c, floor + miss_c + 9 mm]), line([0, floor + miss_c + 9 mm])))\n"
def lane(name,pts):
    o=''
    for k,(p,q) in enumerate(zip(pts,pts[1:])):
        o+=run('%s_%d'%(name,k+1),'open_lane',[p,q],5.8)
        if k: o+=corner(name+'_corner_%d'%k,pts[k],'open_end')
    return o
t+=lane('lane_left',[(-15.4,24,rear(24,LT[1],LT[2])),LT,CT])
t+=run('lane_open','open_lane',[(0,-25,ex(-25)),(0,-36,ex(-36)),(0,-43.5,ex(-43.5))],5.8,elbow='open_end')
t+="  let pit = formula(floor, is: path([0, floor], arc([miss_c, floor + miss_c], center: [0, floor + miss_c], way: ccw), line([miss_c, 28 mm]), line([0, 28 mm])))\n"+corner('lane_turn',CT,'open_end')+corner('lane_pit',(1.8,-38,ex(-38)+0.4),'pit')
t+=lane('lane_right',[(16,24,rear(24,RT[1],RT[2])),RT,(2.4,-37.56,14.25)])
t+="  // 從樹樁正面出口滾進收珠槽。\n  let exit_shape = formula(is: circle(r: miss_c) + polygon([[-miss_c, 0], [miss_c, 0], [miss_c, 1.3 mm], [miss_c - 3.4 mm, 4.7 mm], [3.4 mm - miss_c, 4.7 mm], [-miss_c, 1.3 mm]]))\n"
t+=run('exit_lane','exit_shape',[(0,-42,ex(-42)),(0,-46,ex(-46)),(0,-66.5,ex(-66.5))],5.8,elbow='round_end')+"\n"
s=s[:a]+t+s[b:]
# gauge runs on to x=-19.6, chest ends at -19.5
s=s.replace("[-9.9 mm, gauge_y, gauge_floor(-9.9 mm) + gauge_r]","[-20 mm, gauge_y, gauge_floor(-20 mm) + gauge_r]").replace("chest = cut(chest_door, depth: 52.5 mm, from: -52.5 mm)","chest = cut(chest_door, depth: 42.5 mm, from: -42.5 mm)")
a=s.index("  frame hit_axis"); b=s.index("  sketch hit_half")
s=s[:a]+"  frame hit_axis = place(origin: [%s mm, %s mm, 0], z: [0, -1, 0], x: [1, 0, 0])\n"%(f(D3[0]),f(D3[1]))+s[b:]
s=s.replace("half = path([0, 31.3 mm], arc([5.8 mm, 37.1 mm], center: [0, 37.1 mm], way: ccw), line([7.6 mm, 38.9 mm])","half = path([0, 36.5 mm], arc([5.8 mm, 42.3 mm], center: [0, 42.3 mm], way: ccw), line([7.6 mm, 44.1 mm])")
s=s.replace("polygon([[-21.3 mm, -37.6 mm], [-20 mm, -36.7 mm], [-18.7 mm, -37.6 mm]])","polygon([[-31.5 mm, -37.6 mm], [-30 mm, -36.55 mm], [-28.5 mm, -37.6 mm]])")
i=s.index("  // 四個小窗，一顆珠子一個")
s=s[:i]+run('hit_lane','hit_shape',[back((*D3,36.5),(-0.5,-40.5,34.8)),(-0.5,-40.5,34.8)],5.8)+"\n"+s[i:]
s=s.replace("rect(51.5 mm, 23 mm, center: [-32.75 mm, -47.5 mm]","rect(50.1 mm, 23 mm, center: [-33.45 mm, -47.5 mm]")
# trough: lowest a little right of the middle, so balls roll clear of the exit
a=s.index("  // 收珠槽，往中間低。"); b=s.index("  // 抽屜的隧道，尖拱頂")
s=s[:a]+'''  // 收珠槽：中間偏右最低，珠子滾過來排好，不會堵在出口前面。
  let dish_r = 9 mm
  let dish = [[0.6 mm, -70 mm, 3.9 mm + dish_r], [27 mm, -70 mm, 1.2 mm + dish_r], [50 mm, -70 mm, 6.8 mm + dish_r]]
  trough_a = cut(along: [dish[0], dish[1]], d: 2 * dish_r)
  trough_b = cut(along: [dish[1], dish[2]], d: 2 * dish_r)
  let half_ball = formula(x, z, is: path([x, z - dish_r], arc([x, z + dish_r], center: [x, z], way: ccw)))
  sketch trough_low on xz(70 mm) { half = half_ball(27 mm, 1.2 mm + dish_r) }
  trough_mid = cut(trough_low, axis: y, at: 27 mm)
  sketch trough_end on xz(70 mm) { half = half_ball(0.6 mm, 3.9 mm + dish_r) }
  trough_left = cut(trough_end, axis: y, at: 0.6 mm)
  sketch trough_end_r on xz(70 mm) { half = half_ball(50 mm, 6.8 mm + dish_r) }
  trough_right = cut(trough_end_r, axis: y, at: 50 mm)

'''+s[b:]
open(P+'base.part.txt','w').write(s)
# ---- drawer
s=open(P+'base.part.txt').read()
s=s.replace('let top_z = 73.4 mm','let top_z = 83.9 mm').replace('let block_z = 42.5 mm','let block_z = 53 mm')
s=s.replace('line([7.6 mm, 44 mm]), line([0, 44 mm])','line([7.6 mm, 55 mm]), line([0, 55 mm])')
s=s.replace('pillars = extrude(pillar_plan, 16 mm)','pillars = extrude(pillar_plan, 18 mm)').replace('sketch peg_plan on xy(16.5 mm)','sketch peg_plan on xy(18.5 mm)')
s=s.replace('sketch post_low on xy(42 mm)','sketch post_low on xy(52.5 mm)').replace('sketch post_mid on xy(53 mm)','sketch post_mid on xy(63.5 mm)')
i=s.index('  frame entry_mouth'); j=s.index('  // 前左轉盤的「對」落點')
e="  let hit_shape = formula(is: circle(r: 5.8 mm) + rect(11.6 mm, 32 mm, center: [0, 16 mm]))\n  let entry_pocket = formula(floor, is: path([0, floor], arc([miss_c, floor + miss_c], center: [0, floor + miss_c], way: ccw), line([miss_c, block_z + 2 mm]), line([0, block_z + 2 mm])))\n"
k=s.index('  sketch slot_plan'); k2=s.index('\n',s.index('shutter_slot = ',k))+1
s=s[:k]+'''  // why: 出口前面的溝做淺一點，珠子才不會卡在小閘門的溝裡。
  sketch slot_plan on xy(top_z + 1 mm) { outline = rect(41.6 mm, 3.8 mm, center: [28.8 mm, -half - 1.7 mm]) }
  shutter_slot = cut(slot_plan, depth: top_z + 1 mm - 3.3 mm)
  sketch slot_plan_b on xy(top_z + 1 mm) { outline = rect(20 mm, 3.8 mm, center: [-1.6 mm, -half - 1.7 mm]) }
  shutter_slot_b = cut(slot_plan_b, depth: top_z + 1 mm - 5.9 mm)
'''+s[k2:]
i=s.index('  frame entry_mouth'); j=s.index('  // 前左轉盤的「對」落點')
s=s[:i]+e+run('entry','hit_shape',[(2.25,-41,ramp(-38)-0.4-0.49),(10.5,-52,ramp(-38)-0.4-2.3)],5.8,'主線最後往右彎，走到量表上方，珠子落下 7 mm 進量表、往右滾，後面的珠子不會把前面的壓在牆上。上面開口。')+corner('entry_end',(10.5,-52,ramp(-38)-0.4-2.3),'entry_pocket')+'''  // 落下的直井：一路開到量表中心高，珠子不會卡在屋頂邊緣。
  sketch entry_well_plan on xy(block_z + 1 mm) { outline = circle(r: 5.8 mm, center: [6 mm, -52 mm]) + rect(4.8 mm, 11.6 mm, center: [8.4 mm, -52 mm]) + circle(r: 5.8 mm, center: [10.8 mm, -52 mm]) }
  entry_well = cut(entry_well_plan, depth: block_z + 1 mm - 24 mm)
'''+s[j:]
open(P+'base.part.txt','w').write(s)
d=open(P+'drawer.part.txt').read()
d=d.replace("let back_x = -9.9 mm","let back_x = -19.9 mm").replace("body = extrude(door_plan, 50.5 mm)","body = extrude(door_plan, 40.5 mm)")
d=d.replace("hollow = cut(room_plan, depth: 40.6 mm, from: -40.6 mm)","hollow = cut(room_plan, depth: 30.6 mm, from: -30.6 mm)").replace("sketch taper_a on yz(-17 mm)","sketch taper_a on yz(-27 mm)").replace("sketch taper_b on yz(-11.9 mm)","sketch taper_b on yz(-21.9 mm)")
a=d.index("  // 珠子推的地方"); b=d.index("  // 側板切出")
d=d[:a]+"""  // 伸進量表的長鼻子：四顆珠子排成一列時，剛好把它頂出去。
  // why: 鼻子做長，抽屜拉開後最後一顆珠子還留在量表裡，不會掉進抽屜的隧道。
  sketch nose_plan on yz(back_x - 0.5 mm) { outline = circle(r: 4.2 mm, center: [-52 mm, 25.2 mm]) }
  nose = extrude(nose_plan, 14.4 mm)
  // why: 鼻尖的面往下斜，珠子推上來時會被壓在槽底，不會往上爬。
  sketch nose_face on xz(60 mm) { cut_off = polygon([[-8.5 mm, 20 mm], [-6 mm, 30 mm], [-4 mm, 30 mm], [-4 mm, 20 mm]]) }
  nose_tip = cut(nose_face, depth: 20 mm)

"""+d[b:]
open(P+'drawer.part.txt','w').write(d)
