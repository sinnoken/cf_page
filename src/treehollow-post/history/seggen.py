"""Writes the six trunk-segment part files."""
HEAD='''partdown 3
part "%(title)s" {
  material "PLA"
  color "%(color)s"
  made by print(walls: 3, infill: 15)
  or made by print(walls: 3, infill: 15), material "PETG"

  param bore = 14.5 mm in 14..14.5 mm "滑道內徑"
  param gap = 0.35 mm in 0.2..0.5 mm "接合間隙（單邊）"
  param slot_w = 8 mm in 6..9 mm "觀察縫寬度"

  // 六個門排在半徑 18.5 的圓上，0 號門朝正面 (-Y)，由上往下看逆時針數。
  let ring_r = 18.5 mm
  let pitch = 44 mm
  // why: 管壁 2.25 mm（五道線寬）。1.8 mm 時單指 60 N 壓在觀察縫一側，安全係數只有 2.2。
  let vine_d = bore + 4.5 mm
  let ports = ring(center: [0, 0], d: 2 * ring_r, count: 6, start: -90 deg)
  // 珠子從垂直慢慢轉進斜坡，再慢慢轉回垂直。
  let ease = formula(x, b, is: min(max(x, 0 mm), b) * min(max(x, 0 mm), b) / 2 + b * max(x - b, 0 mm))
  let turned = formula(z, from, to, b, c, is: 180 deg * (ease(z - from, b) / b - ease(z - to + c, c) / c) / (to - from - (b + c) / 2))
  // 取點時兩端較密，曲線才會從垂直平順開始。
  let along = formula(s, from, to, is: from + (to - from) * (s - 0.09 * sin(360 deg * s)))
  let around = formula(r, t, a, z, is: [r * cos(a) - t * sin(a), r * sin(a) + t * cos(a), z])
'''
SWAP='''  // 兩條交換的藤蔓像繩子一樣互繞半圈：over 走外側，under 走內側。
  let mid_r = ring_r * cos(30 deg)
  // why: 離底 1 到 3 mm 才起彎，藤蔓最底下才不會擦到下面那節的杯口。
  let swing = formula(z, is: turned(z, 2.8 mm, 45 mm, 10.5 mm, 11.5 mm))
  let dip = formula(z, is: turned(z, 1 mm, 44.5 mm, 11 mm, 11 mm))
  let over_r = formula(z, is: mid_r + 10.1 mm * sin(swing(z)))
  let over_t = formula(z, is: -ring_r / 2 * cos(swing(z)))
  let under_r = formula(z, is: mid_r - 6.2 mm * sin(dip(z)))
  let under_t = formula(z, is: ring_r / 2 * (0.95 * cos(dip(z)) + 0.05 * cos(3 * dip(z))))
  let over_at = formula(z, a, is: around(over_r(z), over_t(z), a, z))
  let under_at = formula(z, a, is: around(under_r(z), under_t(z), a, z))
'''
WHIRL='''  // 六條藤蔓一起繞過一扇門，中段略微外鼓，讓相鄰滑道保有壁厚。離底 2.4 mm 才起彎，不擦到下面的杯口。
  let way = %(way)d
  let wind = formula(z, is: turned(z, 2.4 mm, 45.2 mm, 11 mm, 11 mm))
  let whirl_a = formula(z, is: way * (wind(z) / 3 - 30 deg))
  let whirl_r = formula(z, is: ring_r + 2 mm * sin(wind(z)))
  let whirl_t = formula(z, is: whirl_r(z) * sin(whirl_a(z)))
  let whirl_at = formula(z, a, is: around(whirl_r(z) * cos(whirl_a(z)), whirl_t(z), a, z))
'''
FOOT='''
  // 花形底座：平底直接貼床列印，也是插進下一節杯口的公頭。
  sketch foot_plan on xy { petals = spin(circle(r: 10 mm, center: [0, -ring_r]), count: 6) }
  foot = extrude(foot_plan, 5 mm)
  // 倒角避開第一層外擴，也方便對準插入。
  foot_edge = chamfer(edges(foot.bottom, foot.sides), 0.6 mm)
'''
CUP='''
  // 45 度喇叭口托住杯口，不用支撐。
  sketch cup_plan on xy(pitch) {
    petals = spin(circle(r: 12.1 mm, center: [0, -ring_r]), count: 6)
    core = circle(r: 6.5 mm)
    outline = petals - core
  }
  sketch flare_low on xy(pitch - 2.1 mm) { petals = spin(circle(r: 10 mm, center: [0, -ring_r]), count: 6) }
  sketch flare_high on xy(pitch) { petals = spin(circle(r: 12.1 mm, center: [0, -ring_r]), count: 6) }
  flare = loft([flare_low, flare_high])
  cup = extrude(cup_plan, 4 mm)
  // 正面的樹瘤：凸點告訴你這是哪一節、哪一面朝前。
  sketch knot_low on xy(pitch - 8.5 mm) { ring = circle(r: 9.55 mm, center: @KNOT@) }
  sketch knot_mid on xy(pitch - 4 mm) { ring = circle(r: 12.1 mm, center: [0, -ring_r]) }
  knot_foot = loft([knot_low, knot_mid])
  knot = extrude(knot_mid, 8 mm)
'''
SEAT='''
  // 杯口：上一節的花形底座坐進來，六個角度都合。
  sketch seat_plan on xy(pitch + 4 mm) {
    petals = spin(circle(r: 10 mm + gap, center: [0, -ring_r]), count: 6)
    core = circle(r: 14 mm)
    outline = petals + core
  }
  seat = cut(seat_plan, depth: 4 mm)
'''
MOUTH='''  // 入口倒角：上下兩節就算錯開一點，珠子也不會卡在邊上。
  mouths = hole(seat.floor, at: ports, d: bore - 1 mm, depth: 1.5 mm, countersink_d: bore + 1.8 mm)
'''
EXIT='''  // 出口也倒一點角，第一層外擴才不會把洞口擠小。
  exits = hole(foot.bottom, at: ports, d: bore - 1 mm, depth: 1.5 mm, countersink_d: bore + 1 mm)
'''
def frame(name,deg):
    return f'''  frame {name} = place(origin: [40 mm * cos({deg} deg), 40 mm * sin({deg} deg), 0], z: [cos({deg} deg), sin({deg} deg), 0], x: [-sin({deg} deg), cos({deg} deg), 0])
'''
N_BODY=9; N_CUT=9
def dots(n):
    rows={1:[(0,43.9)],2:[(-11,43.9),(11,43.9)],3:[(-22,43.9),(0,43.9),(22,43.9)],
          4:[(-11,45.7),(11,45.7),(-11,42.1),(11,42.1)],
          5:[(-22,45.7),(0,45.7),(22,45.7),(-11,42.1),(11,42.1)],
          6:[(-22,45.7),(0,45.7),(22,45.7),(-22,42.1),(0,42.1),(22,42.1)]}[n]
    return rows
def segment(title,color,n,pairs=(),whirl=0):
    s=HEAD%dict(title=title,color=color)
    used={p for a in pairs for p in (a,(a+1)%6)}
    straight=[] if whirl else [p for p in range(6) if p not in used]
    if pairs: s+=SWAP
    if whirl: s+=WHIRL%dict(way=whirl)
    s+=FOOT
    # vines
    if straight:
        s+='\n  // 沒有參與交換的藤蔓直直往下，管壁再厚 0.25 mm：直的縫最怕手指壓。\n  sketch calm_plan on xy {\n'+''.join(f'    vine_{p} = circle(d: vine_d + 0.5 mm, center: ports[{p}])\n' for p in straight)+'  }\n  calm = extrude(calm_plan, pitch)\n'
    if pairs:
        s+='\n'
        for k,a in enumerate(pairs):
            m=60*a+30-90
            s+=f'''  // {a} 號門和 {(a+1)%6} 號門互換。
  sketch over_root_{a} on xy {{ disc = circle(d: vine_d, center: ports[{a}]) }}
  over_{a} = sweep(over_root_{a}, along: spline(plot(s, from: 0, to: 1, count: {N_BODY}, at: over_at(along(s, 0 mm, 46 mm), {m} deg))))
  sketch under_root_{a} on xy {{ disc = circle(d: vine_d, center: ports[{(a+1)%6}]) }}
  under_{a} = sweep(under_root_{a}, along: spline(plot(s, from: 0, to: 1, count: {N_BODY}, at: under_at(along(s, 0 mm, 46 mm), {m} deg))))
'''
    if whirl:
        # bottom port 0 -> top port 0+whirl ; mid angle = -90 + 30*whirl
        m=-90+30*whirl
        s+=f'''
  sketch vine_root on xy {{ disc = circle(d: vine_d + 0.5 mm, center: ports[0]) }}
  vine = sweep(vine_root, along: spline(plot(s, from: 0, to: 1, count: {N_BODY}, at: whirl_at(along(s, 0 mm, 46 mm), {m} deg))))
  vines = spin(vine, count: 6, about: z)
'''
    if whirl:
        # top port 0 belongs to the vine whose bottom is port -whirl
        mm=-90-30*whirl
        knot=f"[whirl_r(pitch - 8.5 mm) * cos(whirl_a(pitch - 8.5 mm) + {mm} deg), whirl_r(pitch - 8.5 mm) * sin(whirl_a(pitch - 8.5 mm) + {mm} deg)]"
    else:
        knot="[under_r(pitch - 8.5 mm) * cos(-60 deg) - under_t(pitch - 8.5 mm) * sin(-60 deg), under_r(pitch - 8.5 mm) * sin(-60 deg) + under_t(pitch - 8.5 mm) * cos(-60 deg)]"
    s+=CUP.replace('@KNOT@',knot)
    s+='  sketch dot_plan on xy(pitch) { disc = circle(d: 1 mm) }\n'.replace('  sketch dot_plan on xy(pitch) { disc = circle(d: 1 mm) }\n','')
    # bores
    s+='\n  // 滑道：比 12 mm 的珠子大 2.5 mm。\n'
    if straight:
        s+='  sketch calm_bore_plan on xy {\n'+''.join(f'    bore_{p} = circle(d: bore, center: ports[{p}])\n' for p in straight)+'  }\n  calm_bores = cut(calm_bore_plan)\n'
    for a in pairs:
        m=60*a+30-90
        s+=f'''  sketch over_mouth_{a} on xy(-2 mm) {{ disc = circle(d: bore, center: ports[{a}]) }}
  over_bore_{a} = cut(over_mouth_{a}, along: spline(plot(s, from: 0, to: 1, count: {N_CUT}, at: over_at(along(s, -2 mm, 47 mm), {m} deg))))
  sketch under_mouth_{a} on xy(-2 mm) {{ disc = circle(d: bore, center: ports[{(a+1)%6}]) }}
  under_bore_{a} = cut(under_mouth_{a}, along: spline(plot(s, from: 0, to: 1, count: {N_CUT}, at: under_at(along(s, -2 mm, 47 mm), {m} deg))))
'''
    if whirl:
        m=-90+30*whirl
        s+=f'''  sketch bore_mouth on xy(-2 mm) {{ disc = circle(d: bore, center: ports[0]) }}
  whirl_bore = cut(bore_mouth, along: spline(plot(s, from: 0, to: 1, count: {N_CUT}, at: whirl_at(along(s, -2 mm, 47 mm), {m} deg))))
  whirl_bores = spin(whirl_bore, count: 6, about: z)
'''
    s+=EXIT
    # slots
    s+='\n  // 觀察縫：看得到珠子跑，但 8 mm 的縫珠子出不來。\n'
    for a in pairs:
        m=60*a+30-90
        s+=frame(f'look_{a}',m)
        s+=f'''  sketch over_slot_plan_{a} on look_{a} {{ outline = slot(from: [over_t(13.3 mm), 13.3 mm], to: [over_t(32.3 mm), 32.3 mm], width: slot_w) }}
  over_slot_{a} = cut(over_slot_plan_{a}, depth: 19 mm)
  sketch under_slot_plan_{a} on look_{a} {{
    low = slot(from: [8.6 mm, 10.8 mm], to: [9.8 mm, 13.6 mm], width: slot_w - 1 mm)
    high = slot(from: [-9.4 mm, 32.8 mm], to: [-10 mm, 32 mm], width: slot_w - 2 mm)
  }}
  under_slot_{a} = cut(under_slot_plan_{a}, depth: 24 mm)
'''
    for p in straight:
        s+=frame(f'look_{p}',60*p-90)
        s+=f'''  sketch calm_slot_plan_{p} on look_{p} {{ outline = slot(from: [0, 13.3 mm], to: [0, 32.3 mm], width: slot_w) }}
  calm_slot_{p} = cut(calm_slot_plan_{p}, depth: 22 mm)
'''
    if whirl:
        m=-90+30*whirl
        s+=frame('look',m)
        s+=f'''  sketch slot_plan on look {{ outline = slot(from: [whirl_t(13.3 mm), 13.3 mm], to: [whirl_t(32.3 mm), 32.3 mm], width: slot_w) }}
  whirl_slot = cut(slot_plan, depth: 21 mm)
  whirl_slots = spin(whirl_slot, count: 6, about: z)
'''
    # dots
    s+=f'\n  // {n} 個凸點。\n'
    for i,(ang,z) in enumerate(dots(n)):
        s+=f'''  frame dot_seat_{i} = place(origin: [11.5 mm * sin({ang} deg), -ring_r - 11.5 mm * cos({ang} deg), {z} mm], z: [sin({ang} deg), -cos({ang} deg), 0], x: [cos({ang} deg), sin({ang} deg), 0])
  sketch dot_plan_{i} on dot_seat_{i} {{ disc = circle(d: 2.3 mm) }}
  dot_{i} = extrude(dot_plan_{i}, 1.4 mm)
'''
    s+=SEAT+MOUTH
    s+='''
  frame foot_seat = place(foot.bottom, at: [0, 0], x: [1, 0, 0])
  frame cup_seat = place(origin: [0, 0, pitch], z: [0, 0, 1], x: [1, 0, 0])
  frame print_bed = place(foot.bottom, at: [0, 0])
}
'''
    return s
KINDS={
 'trunk1':dict(title='① 單結',color='#c8773f',n=1,pairs=(0,)),
 'trunk2':dict(title='② 鄰結',color='#7d8f56',n=2,pairs=(0,2)),
 'trunk3':dict(title='③ 對結',color='#d9a441',n=3,pairs=(0,3)),
 'trunk4':dict(title='④ 滿結',color='#a8503f',n=4,pairs=(0,2,4)),
 'trunk5':dict(title='⑤ 右旋',color='#5f8a8b',n=5,whirl=-1),
 'trunk6':dict(title='⑥ 左旋',color='#8a6d8f',n=6,whirl=1),
}
if __name__=='__main__':
    import sys,os
    out=sys.argv[1]; os.makedirs(out,exist_ok=True)
    for k,v in KINDS.items(): open(f'{out}/{k}.part.txt','w').write(segment(**v))
