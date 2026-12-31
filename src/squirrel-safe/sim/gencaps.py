import math
import os; P=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../cad/')
caps=[('cap1','紅色轉盤帽','#c8432f'),('cap2','黃色轉盤帽','#dda32c'),('cap3','藍綠色轉盤帽','#2f8a86'),('cap4','紫色轉盤帽','#8a4a78')]
S=0.62
def m(v): return '%.2f mm'%(v)
sym=[]
r0=9.3
# shapes drawn upright, top of the picture toward the rim
def sk(i):
    a=math.radians(-6+60*i); x,y=r0*math.cos(a),r0*math.sin(a)
    return f"  frame sign_{i} = place(origin: [{r0} mm * cos({-6+60*i} deg), {r0} mm * sin({-6+60*i} deg), top_z], z: [0, 0, 1], x: [sin({-6+60*i} deg), -cos({-6+60*i} deg), 0])\n"
def body(i):
    s=S; q=lambda v:'%.2f mm'%(v*s)
    return [
f"""nut = circle(r: {q(3.6)}, center: [0, {q(-1.1)}]) + polygon([[{q(-2)}, {q(-4)}], [{q(2)}, {q(-4)}], [0, {q(-5.9)}]]) - rect({q(10)}, {q(5)}, center: [0, {q(2.6)}])
    cap = ellipse({q(9.6)}, {q(5.6)}, center: [0, {q(1.9)}]) - rect({q(12)}, {q(4)}, center: [0, {q(-0.9)}])
    stem = rect({q(1.9)}, {q(2.2)}, center: [0, {q(5)}])
    outline = nut + cap + stem""",
f"""blade = path([0, {q(-4.4)}], arc([0, {q(5.8)}], radius: {q(5.7)}, way: ccw), arc([0, {q(-4.4)}], radius: {q(5.7)}, way: ccw))
    stem = rect({q(1.7)}, {q(2.6)}, center: [0, {q(-5)}])
    rib = stroke([[0, {q(-3)}], [0, {q(3.4)}]], width: {q(1.3)})
    outline = blade - rib + stem""",
f"""cap = circle(r: {q(5.4)}) - rect({q(13)}, {q(6.4)}, center: [0, {q(-3)}])
    stem = rect({q(3.6)}, {q(6)}, center: [0, {q(-2.4)}], corner: {q(1.2)})
    outline = cap + stem""",
f"""outline = circle(r: {q(5.4)}) - circle(r: {q(4.7)}, center: [{q(2.6)}, {q(1.2)}])""",
f"""pad = ellipse({q(6.6)}, {q(5.2)}, center: [0, {q(-2.1)}])
    toe_a = circle(r: {q(1.35)}, center: [{q(-4.3)}, {q(1.4)}])
    toe_b = circle(r: {q(1.5)}, center: [{q(-1.75)}, {q(3.9)}])
    toe_c = circle(r: {q(1.5)}, center: [{q(1.75)}, {q(3.9)}])
    toe_d = circle(r: {q(1.35)}, center: [{q(4.3)}, {q(1.4)}])""",
f"""head = ellipse({q(7.4)}, {q(6.2)}, center: [0, {q(-2.3)}])
    ear_a = slot(from: [{q(-1.8)}, 0], to: [{q(-2.5)}, {q(4.6)}], width: {q(2.2)})
    ear_b = slot(from: [{q(1.8)}, 0], to: [{q(2.5)}, {q(4.6)}], width: {q(2.2)})
    outline = head + ear_a + ear_b"""][i]
names=['acorn','leaf','mushroom','moon','paw','rabbit']
for f,t,c in caps:
    s=f'''partdown 3
part "{t}" {{
  material "PLA"
  color "{c}"
  made by print(walls: 3, infill: 15)
  or made by print(walls: 3, infill: 15), material "PETG"

  param cap_r = 16.5 mm in 15..17 mm "帽子半徑"
  param gap = 0.15 mm in 0.05..0.2 mm "六角孔間隙（單邊）"

  // 從這裡量：z = 0 是上蓋的頂面。帽簷留在 11.4 以上，四葉草和珠子才轉得過去。
  let top_z = 19.4 mm

  // 圓帽：頂面朝下列印，斜邊 45 度以內，不用支撐。
  sketch dome on xz {{
    half = path([0, 11.6 mm], line([cap_r - 1.2 mm, 11.6 mm]), arc([cap_r, 12.8 mm], center: [cap_r - 1.2 mm, 12.8 mm], way: ccw), line([cap_r, 14.8 mm]), line([cap_r - 3.4 mm, 18.6 mm]), line([cap_r - 4.2 mm, top_z]), line([0, top_z]))
  }}
  crown = revolve(dome, axis: y)
  sketch hollow on xz {{
    half = polygon([[8.4 mm, 11 mm], [cap_r - 2 mm, 11 mm], [cap_r - 2 mm, 14.4 mm], [cap_r - 3.7 mm, 16.4 mm], [8.4 mm, 16.4 mm]])
  }}
  gills = cut(hollow, axis: y)

  // 六角套筒：切成六瓣，套上轉軸時會撐開一點再扣住。
  sketch boss_plan on xy(0.8 mm) {{ outline = circle(r: 7.7 mm) }}
  boss = extrude(boss_plan, 12 mm)
  sketch socket_plan on xy(0.8 mm) {{ outline = ngon(6, across: 12 mm + 2 * gap) }}
  socket = cut(socket_plan, depth: 10.6 mm, from: -10.4 mm)
  sketch groove_half on xz {{ half = polygon([[0, 1.2 mm], [5.9 mm, 1.2 mm], [6.5 mm, 2 mm], [6.5 mm, 2.9 mm], [5.9 mm, 3.8 mm], [0, 3.8 mm]]) }}
  groove = cut(groove_half, axis: y)
  // 套筒口的斜邊，讓六角柱自己找到位置。
  sketch lead_half on xz {{ half = polygon([[0, 0.7 mm], [7.1 mm, 0.7 mm], [6 mm, 1.8 mm], [0, 1.8 mm]]) }}
  lead = cut(lead_half, axis: y)
  sketch slit_plan on xy(0.7 mm) {{ slits = turn(spin(rect(9 mm, 1.6 mm, center: [4.5 mm, 0]), count: 6), 30 deg) }}
  slits = cut(slit_plan, depth: 9.4 mm, from: -9.4 mm)

'''
    for i in range(6): s+=f"  // {['橡實','葉子','蘑菇','月亮','腳印','兔子'][i]}\n"+sk(i)+f"  sketch {names[i]}_plan on sign_{i} {{\n    {body(i)}\n  }}\n  {names[i]} = cut({names[i]}_plan, depth: 0.4 mm)\n"
    s+='''
  frame seat = place(origin: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0])
  frame print_bed = place(crown.top, at: [0, 0])
}
'''
    open(P+f+'.part.txt','w').write(s)
