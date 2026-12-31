import json, html, math, random, subprocess, itertools, os
from icons import ICON
HERE=os.path.dirname(os.path.abspath(__file__))
D=json.load(open(HERE+'/../spec/missions.json')); SYM=D['symbols']; CAPS=[c['name'] for c in D['caps']]; RU=D['rules']; MS=D['missions']
INK='#1d2738'; ACC='#b0561f'; MID='#5b6474'; PALE='#e9ecf0'
def ic(k,mm,c=INK,cls=''): return f'<svg class="ic {cls}" style="width:{mm}mm;height:{mm}mm" viewBox="0 0 24 24" fill="{c}">{ICON[k]}</svg>'
def star(mm,fill='none',stroke=INK,w=1.2):
    p=' '.join(f'{12+(10.6 if i%2==0 else 4.7)*math.sin(math.pi*i/5):.2f},{12.8-(10.6 if i%2==0 else 4.7)*math.cos(math.pi*i/5):.2f}' for i in range(10))
    return f'<svg class="ic" style="width:{mm}mm;height:{mm}mm" viewBox="0 0 24 24"><polygon points="{p}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linejoin="round"/></svg>'

# ---------- worked example: night 1, red + yellow, two free balls in the centre ----------
EX=[((0,0),1,'只有一個是橡實，還不知道是哪一個。'),
    ((0,1),0,'兩個都錯，所以紅不是橡實。那第 1 次對的就是黃：<b>黃是橡實</b>。'),
    ((3,0),1,'對的是黃，所以紅不是月亮。紅只剩葉子、蘑菇、腳印、兔子。'),
    ((5,0),2,'量表滿了，兩個都對！用了 4 次，剛好在第 1 晚的星星線以內。')]
def check_example():
    left=list(itertools.product(range(6),repeat=2)); states=[]
    for g,a,_ in EX:
        left=[c for c in left if sum(x==y for x,y in zip(c,g))==a]; states.append(left)
    assert len(states[0])==10 and {0}<={c[0] for c in states[0]} and {0}<={c[1] for c in states[0]} # one of them is the acorn, either could be
    assert all((c[0]==0)!=(c[1]==0) for c in states[0])
    assert {c[1] for c in states[1]}=={0} and 0 not in {c[0] for c in states[1]}
    assert sorted(c[0] for c in states[2])==[1,2,4,5] and {c[1] for c in states[2]}=={0}
    assert states[3]==[(5,0)]
    m=MS[0]; assert m['dials']==2 and len(EX)==m['star']<=m['pass']
    return [len(s) for s in states], states[2]
EXN,EX3=check_example()

# ---------- pictures ----------
def night(w,h,scene=True,seed=3,title='',sub=''):
    R=random.Random(seed); s=f'<svg class="night" style="width:{w}mm;height:{h}mm" viewBox="0 0 {w} {h}">'
    hill=f'C{w*.2:.1f} {h-6.5},{w*.36:.1f} {h-2.4},{w*.5:.1f} {h-5.6}S{w*.8:.1f} {h-9.5},{w} {h-6.5}'
    s+=f'<path d="M0 0V{h-3.4}{hill}V0z" fill="{INK}"/>'
    for _ in range(int(w*h/85)):
        x,y,r=R.uniform(2,w-2),R.uniform(2,h-8),R.choice([.22,.3,.3,.45])
        if scene and (w-62<x<w-6 and y>h-27) : continue
        if x<84 and 6<y<27: continue
        s+=f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="#fff"/>'
    if scene:
        s+=f'<g transform="translate({w-88} 4.500) scale(.36)" fill="#fff">{ICON[3]}</g>'
        x0=w-40; y0=h-5.2
        # tail first, behind the stump
        s+=f'<path d="M{x0+9} {y0}c7 .8 12.500-2.600 12.300-9.200-.1-4.200-3-6.300-2.700-9.300.2-2.300 2.300-3.400 4.100-2.500-.7-3.300-5.300-4.300-8.300-1.400-3.600 3.500-1 7.200-1.300 10.800-.3 3.600-2.600 5.600-5.600 6.200z" fill="#f3b562"/><path d="M{x0+13.5} {y0-2.4}c3.500-1.500 4.800-4.600 4.100-8.200-.5-2.600-1.600-4.400-1.300-7" fill="none" stroke="{INK}" stroke-width=".35" stroke-linecap="round" opacity=".6"/>'
        s+=f'<path d="M{x0-16.5} {y0+.8}c3.200-.4 4.300-2.600 4.300-6.200V{y0-13}h24.400v7.600c0 3.600 1.100 5.800 4.300 6.200-3.300.7-6.200.4-8.300-.7-2.400 1.100-5 1.100-7.300.1-2.600 1-5.500.9-8 0-2.700 1.100-6 1.300-9.400.6z" fill="#8b94a3"/>'
        for dx,l in ((-3.2,7.5),(1.2,5),(5.2,8),(9,5.5)): s+=f'<path d="M{x0+dx} {y0-1.6}c.4-2 .1-4 .2-{l}" stroke="{INK}" stroke-width=".35" fill="none" stroke-linecap="round" opacity=".5"/>'
        s+=f'<path d="M{x0-10} {y0-.3}v-5.200a2.600 2.600 0 0 1 5.200 0v5.200z" fill="#f3b562"/><circle cx="{x0-5.8}" cy="{y0-2.900}" r=".38" fill="{INK}"/>'
        s+=f'<rect x="{x0-13.4}" y="{y0-14.8}" width="26.800" height="2.100" rx="1" fill="#fff"/>'
        for dx,sc in ((-9.2,1),(-3.2,.8),(3.2,.8),(9.2,1)):
            s+=f'<g transform="translate({x0+dx} {y0-14.7}) scale({sc})"><path d="M-.9 .1c.3-1 .2-1.800.1-2.600h1.600c-.1.800-.2 1.600.1 2.600z" fill="#c9cfd8"/><path d="M-3.300-2.300c0-2.500 1.700-3.700 3.300-3.700s3.300 1.200 3.300 3.700z" fill="#fff"/><circle cx="-1.200" cy="-3.700" r=".5" fill="{INK}"/><circle cx="1.100" cy="-4.100" r=".4" fill="{INK}"/></g>'
        for px,py in ((w*.52,h-2.4),(w*.553,h-3.7),(w*.586,h-2.8),(w*.619,h-4.2),(w*.652,h-3.4),(w*.685,h-4.8)):
            s+=f'<g transform="translate({px:.1f} {py:.1f}) rotate(76) scale(.095)" fill="{MID}">{ICON[4]}</g>'
    if title: s+=f'<text x="7" y="{h*.5:.2f}" font-family="Noto Serif CJK TC" font-weight="700" font-size="9.200" fill="#fff" letter-spacing=".25">{title}</text>'
    if sub: s+=f'<text x="7.400" y="{h*.5+6.9:.2f}" font-family="Noto Sans CJK TC" font-size="3.900" fill="#fff">{sub}</text>'
    return s+'</svg>'

def topview():
    """from above, front at the bottom. geometry from spec.md: dials at +-28.6, ball holes at radius 22.45, clover turns 45 deg counter-clockwise"""
    def pips(n,cx,cy,r,step,a0=None,R=None):
        if R is None: return ''.join(f'<circle cx="{cx+(i-(n-1)/2)*step:.2f}" cy="{cy:.2f}" r="{r}" fill="{INK}"/>' for i in range(n))
        return ''.join(f'<circle cx="{cx+R*math.cos(math.radians(a0+(i-(n-1)/2)*step)):.2f}" cy="{cy+R*math.sin(math.radians(a0+(i-(n-1)/2)*step)):.2f}" r="{r}" fill="{INK}"/>' for i in range(n))
    s='<svg class="top" viewBox="-77 -63 164 153">'
    s+=f'<path d="M-46 60C-40 91 40 91 46 60z" fill="#fff" stroke="{INK}" stroke-width="1.100"/>'
    s+=f'<rect x="-60" y="-61" width="120" height="121" rx="15" fill="{PALE}" stroke="{INK}" stroke-width="1.300"/>'
    s+=f'<rect x="-73" y="37" width="14" height="19" rx="2.500" fill="{ACC}"/>'
    s+=f'<path d="M60 52c12 3 23-1 21-11-1.500-8-12-7-11.500-.5" fill="none" stroke="{ACC}" stroke-width="5" stroke-linecap="round"/>'
    # the gate: seven wooden planks
    s+=''.join(f'<rect x="{-12+9*i+.45:.2f}" y="58.800" width="8.100" height="6.200" rx=".9" fill="{MID}" stroke="{INK}" stroke-width=".7"/>' for i in range(7))
    s+=f'<g fill="#fff" stroke="{INK}" stroke-width="1.100">'+''.join(f'<circle cx="{x}" cy="{y}" r="12.600"/>' for x,y in ((21,0),(-21,0),(0,21),(0,-21)))+'</g><circle r="17" fill="#fff"/>'
    for i,((x,y),n) in enumerate(zip(((1,-1),(-1,-1),(-1,1),(1,1)),CAPS)):
        cx,cy=x*32,y*31
        s+=f'<circle cx="{cx}" cy="{cy}" r="16.500" fill="{INK}"/><text x="{cx}" y="{cy+4.4}" class="cap">{i+1} {n}</text>'+pips(i+1,cx,y*53,2.1,6.6)
        a=math.degrees(math.atan2(y,x)); s+=f'<path d="M24.500 0l-6.200-3.600v7.200z" transform="translate({cx} {cy}) rotate({a})" fill="{ACC}"/>'
    for q in range(4):
        P=lambda r,a: (r*math.cos(math.radians(-90*q-a)),r*math.sin(math.radians(-90*q-a)))
        (ax,ay),(bx,by),(cx,cy)=P(21.5,33),P(26,38),P(26.4,46); t=math.degrees(math.atan2(cy-by,cx-bx))
        s+=f'<path d="M{ax:.2f} {ay:.2f}Q{bx:.2f} {by:.2f} {cx:.2f} {cy:.2f}" fill="none" stroke="{ACC}" stroke-width="1.700"/><path d="M-.6-2.900L4.200 0-.6 2.900z" transform="translate({cx:.2f} {cy:.2f}) rotate({t:.1f})" fill="{ACC}"/>'
    for i,(x,y) in enumerate(((1,0),(0,-1),(-1,0),(0,1))):
        s+=f'<circle cx="{x*20}" cy="{y*20}" r="6.800" fill="#fff" stroke="{INK}" stroke-width=".9"/><text x="{x*20}" y="{y*20+3.3}" class="hole">{i+1}</text>'+pips(i+1,x*21,y*21,1.15,21,math.degrees(math.atan2(y,x)),9.9)
    s+=f'<circle r="6.200" fill="{ACC}"/><circle r="2.900" fill="#fff"/>'
    s+=f'<text x="14" y="75" class="lab" style="text-anchor:middle">小閘門</text><text x="-19" y="75" class="lab" style="text-anchor:middle">托盤</text>'
    s+=f'<text x="-75" y="69" class="lab">抽屜</text><text x="64" y="69" class="lab">尾巴</text>'
    return s+'</svg>'

def sec(t): return f'<h2>{t}</h2>'
def rules_page():
    steps=[('轉','小閘門放到底，尾巴在原位。把每個轉盤轉到你想猜的圖案，對準盒角的箭頭，要落進「喀」一聲的位置。'),
           ('放','四葉草的洞旁邊也有點數。點數和轉盤相同的那個洞，就是測那個轉盤的。放 1 到 4 顆珠子，放幾顆都算一次。放得少，知道得少，但比較好推理。'),
           ('落','把四葉草慢慢逆時針轉到底，珠子一起落下，再轉回來。'),
           ('看','掀起小閘門。猜對的珠子排在量表上，猜錯的滾到托盤。先數一數：量表加托盤，要和放下去的一樣多。數目對了，再把圖案和量表的數字記下來。量表只告訴你對了幾個，不告訴你是哪幾個。'),
           ('收','拉出尾巴，量表上的珠子也滾回托盤，再把尾巴推回原位。')]
    st=''.join(f'<li><b class="num">{i+1}</b><p><b>{a}</b>　{t}</p></li>' for i,(a,t) in enumerate(steps))
    six='<p class="six">'+''.join(f'<span>{ic(k,4.8)}{n}</span>' for k,n in enumerate(SYM))+'</p>'
    rows=''.join(f'<tr><td class="c">{i+1}</td><td class="c">{ic(g[0],6)}</td><td class="c">{ic(g[1],6)}</td><td class="c">{a+2}</td><td class="c"><b>{a}</b></td><td>{t}</td></tr>' for i,(g,a,t) in enumerate(EX))
    r3={c[0] for c in EX3}; y3={c[1] for c in EX3}
    def cell(k,pos): 
        if pos=={k}: return f'<td><svg viewBox="0 0 10 10" class="mk"><circle cx="5" cy="5" r="3.900" fill="none" stroke="{ACC}" stroke-width="1.500"/></svg></td>'
        return '<td></td>' if k in pos else f'<td><svg viewBox="0 0 10 10" class="mk"><path d="M1.500 1.500l7 7M8.500 1.500l-7 7" stroke="{INK}" stroke-width="1.100" stroke-linecap="round"/></svg></td>'
    grid='<table class="mini"><tr><th></th><th>紅</th><th>黃</th></tr>'+''.join(f'<tr><th>{ic(k,4.6)}</th>{cell(k,r3)}{cell(k,y3)}</tr>' for k in range(6))+'</table>'
    return f'''<section class="page rules">{night(190,31,title='健忘松鼠的保險箱',sub='一個人玩，8 歲以上')}
<p class="goal"><b>目標</b>猜出四個轉盤的密碼，讓尾巴把抽屜推開。準備紙和筆，邊玩邊記。</p>
<div class="two"><div class="l">
{sec('轉盤和密碼')}<p>四個轉盤是 1 紅、2 黃、3 青、4 紫，旁邊的點數就是號碼。每個轉盤可以轉到六個圖案：</p>{six}<p>每個轉盤底下藏著一顆彈珠，彈珠停在哪個圖案，那就是這個轉盤的密碼。不同轉盤的密碼可以一樣。</p>
{sec('開局')}<p>拿出所有珠子，把下一張任務紙條放進抽屜關好，確認四顆螺絲都鎖緊。雙手按住上蓋和尾巴，整個保險箱倒過來搖 5 秒，再放正。現在沒有人知道密碼，包括你。第 24 晚沒有下一張，抽屜要放什麼由你決定。</p>
{sec('每一次')}<ol class="steps">{st}</ol>
{sec('少了珠子？')}<p>先用手在盒子左邊輕輕敲兩下，珠子有時會互相卡住，敲了就掉下來，照常算。還是少一顆的話，這次不算，也不要記；把四個轉盤慢慢各轉一圈，珠子就會自己掉出來，再重試一次。</p>
</div><div class="r"><div class="fig">{topview()}<p>從正上方看，下面是正面。<br>正中央是花苞，四個洞那一圈是四葉草，量表在小閘門後面。</p></div>
{sec('開鎖')}<p>量表排滿四顆時，把尾巴往裡推到底，抽屜就會被頂出一小截，再用手拉開。少一顆，尾巴就推不到。</p><p>裡面的紙條是下一晚的任務，過關了再打開。「兩道鎖」要連開兩次，第一次打開先別看紙條，放回去再搖。</p>
{sec('有把握時')}<p>不掀小閘門，直接推尾巴。打開了，多得一顆星；沒打開，多算一次。</p>
{sec('只用兩個或三個轉盤的夜晚')}<p>用 1、2 號，或 1、2、3 號。每次先從花苞中央的洞投珠子補滿四顆：用兩個轉盤投兩顆，用三個投一顆。它們一定會排進量表，所以量表的數字要先扣掉它們，才是你猜對的數目。</p>
{sec('過關')}<p>紙條上寫著兩個數字。在過關線以內打開抽屜就過關；在星星線以內打開，再得一顆星。超過過關線，還是可以把它打開，明晚再挑戰同一張。算點數的夜晚，花苞投的珠子不算點。</p></div></div>
<div class="ex">{sec('怎麼推理：第 1 晚的例子')}<p>只用 1 紅、2 黃，每次先從花苞投兩顆。右邊是第 3 次之後的刪去表：叉是不可能，圈是確定。</p>
<div class="exb"><table class="try"><tr><th>次</th><th>紅</th><th>黃</th><th>量表</th><th>扣掉 2 顆</th><th>想一想</th></tr>{rows}</table>{grid}</div></div>
<p class="warn"><b>警告</b>小珠子和彈珠有窒息危險，8 歲以上，不要讓 3 歲以下幼兒接觸。玩完數好 4 顆珠子，收進有蓋的盒子。不要用磁鐵珠或鉛珠。</p></section>'''

def strip(m):
    r=RU[m['rule']]; u=m['unit']; n=m['n']; d=m['dials']; R=random.Random(n); pts=[]
    while len(pts)<13:
        x,y=R.uniform(2,42),R.uniform(1.4,12.6)
        if not(9.5<x<34.5 and 2<y<12): pts.append((x,y))
    snow=''.join(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{R.choice([.2,.28,.4])}" fill="#fff"/>' for x,y in pts)
    chips=''.join(f'<i>{i+1}</i>' for i in range(d)); free=f'<span>花苞投 {4-d} 顆</span>' if d<4 else ''
    return f'''<div class="strip"><div class="tab"><svg viewBox="0 0 44 14">{snow}</svg><b><small>第</small>{n}<small>晚</small></b></div>
<div class="in"><h3>{m['title']}<small>第 {n} 晚</small></h3><p class="story">{m['story']}</p>
<div class="dials"><b>轉盤</b>{chips}{free}</div><p class="rule"><b>{r['name']}</b>　{r['text']}</p>
<div class="lines"><div><span>過關線</span><p><b>{m['pass']}</b>{u}</p></div><div><span>{star(3.6,ACC,ACC)}星星線</span><p><b>{m['star']}</b>{u}</p></div></div></div></div>'''
def rollpic():
    f=f'fill="{INK}"'; l=f'fill="#fff" stroke="{INK}" stroke-width=".35"'
    a=f'<rect x="1" y="1" width="8" height="13" {l}/><rect x="1" y="1" width="8" height="3" {f}/><path d="M.2 4H9.800" stroke="{ACC}" stroke-width=".5" stroke-dasharray="1 .7"/><path d="M11 2.400c2.600.2 2.600 4.200.3 4.600" fill="none" stroke="{ACC}" stroke-width=".5"/><path d="M12.200 5.900l-1.700 1.200 1.900.8z" fill="{ACC}"/>'
    b=f'<g transform="translate(19 0)"><path d="M1 1.500h8v8.500H1z" {l}/><path d="M-1.500 11.800H11.500" stroke="{ACC}" stroke-width="1.100" stroke-linecap="round"/><rect x="1" y="9.600" width="8" height="4.400" rx="1.900" {l}/><path d="M12.500 13.300c1.800-1.500 1.800-4 .3-5.700" fill="none" stroke="{ACC}" stroke-width=".5"/><path d="M12.100 8.800l.2-2 1.600 1.200z" fill="{ACC}"/></g>'
    c=f'<g transform="translate(40 0)"><rect x="0" y="4.500" width="13" height="6" rx="2.600" {f}/><ellipse cx="12.200" cy="7.500" rx="1.100" ry="2.700" fill="#fff" stroke="{INK}" stroke-width=".35"/><text x="5.800" y="9.200" font-family="Noto Serif CJK TC" font-weight="700" font-size="4.600" fill="#fff" text-anchor="middle">2</text></g>'
    return f'<svg class="roll" viewBox="0 0 54 15">{a}{b}{c}</svg>'
def strips_page(ms):
    a,b=ms[0]['n'],ms[-1]['n']
    # cut lines sit on the strip edges, crop ticks outside the block
    x0,y0,w,h=17,24.5,44,88; g=''
    for i in range(5): g+=f'<path d="M{x0+i*w} {y0-1.5}V{y0+3*h}" />'
    for j in range(4): g+=f'<path d="M{x0-3} {y0+j*h}H{x0+4*w+3}"/>'
    return f'''<section class="page strips"><div class="hd"><h1>任務紙條 {a}–{b}</h1><p>沿實線剪下。虛線往後摺，號碼就翻到背面；從另一頭繞著鉛筆把字捲進裡面，捲緊再抽掉鉛筆。紙捲長 4.4 公分，粗細要小於 1.6 公分。字故意倒著印，免得剪的時候偷看到，請家人幫忙剪更好。</p>{rollpic()}</div>
<div class="grid">{''.join(strip(m) for m in ms)}</div><svg class="cut" viewBox="0 0 210 297">{g}</svg></section>'''

def moon(n,r=2.6):
    # phase: new-ish on night 1, full on 12/13, thin again on 24
    p=(n-.5)/24; k=math.cos(2*math.pi*p); wax=p<.5
    rx=abs(k)*r; big=k<0
    # lit half on the right while waxing
    sw=1 if wax else 0; inner=(sw if big else 1-sw)
    return f'<svg class="moon" style="width:7mm;height:7mm" viewBox="-3 -3 6 6"><circle r="{r}" fill="{INK}"/><path d="M0 {-r}A{r} {r} 0 0 {sw} 0 {r}A{rx:.2f} {r} 0 0 {inner} 0 {-r}z" fill="#fff"/><circle r="{r}" fill="none" stroke="{INK}" stroke-width=".28"/></svg>'
def record_page():
    c=''.join(f'<div class="nt"><div class="t"><b>{m["n"]}</b>{moon(m["n"])}</div><div class="ps"><span><i class="box"></i></span>過關</div><div class="ps"><span>{star(11.5,"none",INK,.8)}</span>星星線</div><div class="ps"><span>{star(7.5,"none",INK,1.150)}</span>有把握</div><div class="us">用了<u></u>{m["unit"]}</div></div>' for m in MS)
    return f'''<section class="page rec">{night(190,31,seed=8,title='二十四個晚上',sub='過關就打勾，得到星星就塗滿')}<div class="ng">{c}</div><p class="ft">大星星：在星星線以內打開。小星星：有把握時不掀小閘門，直接推尾巴就打開。</p></section>'''

def log_page(rows=12,games=3):
    six=lambda: ''.join(ic(k,4.3,'#4a5262') for k in range(6))
    def game(i):
        h='<div class="lr lh"><span class="n">次</span>'+''.join(f'<span class="d">{i+1} {c}</span>' for i,c in enumerate(CAPS))+'<span class="b">放幾顆<small>不算花苞</small></span><span class="b">對幾個<small>已扣花苞</small></span></div>'
        r=''.join(f'<div class="lr"><span class="n">{k+1}</span>'+f'<span class="d">{six()}</span>'*4+'<span class="b"></span><span class="b"></span></div>' for k in range(rows))
        g='<table class="eg"><tr><th></th>'+''.join(f'<th>{c}</th>' for c in CAPS)+'</tr>'+''.join(f'<tr><th>{ic(k,4.6)}</th><td></td><td></td><td></td><td></td></tr>' for k in range(6))+'</table>'
        return f'<div class="game"><div class="lt">{h}{r}</div><div class="side"><div class="f big">第<u></u>晚</div><div class="f">過關線<u></u></div><div class="f">星星線<u></u></div>{g}<div class="sum">算點數</div></div></div>'
    return f'''<section class="page log"><div class="hd"><h1>推理紀錄</h1><p>可以影印。圈出你猜的圖案，沒放珠子的轉盤留白。只用兩個或三個轉盤的夜晚，量表的數字先扣掉花苞投的珠子，再寫進「對幾個」。右邊的刪去表：不可能就打叉，確定就畫圈。十二列不夠寫，就接著寫下一格。</p></div>{''.join(game(i) for i in range(games))}</section>'''

CSS=f'''@page{{size:210mm 297mm;margin:0}}*{{box-sizing:border-box;margin:0;padding:0}}
html{{-webkit-print-color-adjust:exact;print-color-adjust:exact}}body{{font:10pt/1.58 "Noto Sans CJK TC";color:{INK};line-break:strict}}
.page{{width:210mm;height:297mm;position:relative;overflow:hidden;break-after:page;padding:10mm}}.page:last-child{{break-after:auto}}
.ic{{display:inline-block;vertical-align:middle;flex:none}}.night{{display:block}}b{{font-weight:700}}
h1,h2,h3{{font-family:"Noto Serif CJK TC";font-weight:700}}
/* rules */
.rules{{font-size:10pt;line-height:1.5}}.rules p{{text-wrap:pretty}}.goal{{margin-top:1.800mm;font-size:11pt}}.goal b{{font:700 12.5pt/1 "Noto Serif CJK TC";color:{ACC};margin-right:2.500mm}}
.two{{display:grid;grid-template-columns:97mm 1fr;column-gap:7mm}}
h2{{font-size:12.5pt;line-height:1.2;margin:2.300mm 0 .8mm}}.r p+p{{margin-top:.8mm}}
.six{{display:flex;justify-content:space-between;margin:.8mm 0}}.six span{{display:flex;align-items:center;gap:.7mm;white-space:nowrap}}
.steps{{list-style:none}}.steps li{{display:flex;gap:2.400mm;margin-bottom:.7mm}}.num{{flex:none;width:5.200mm;height:5.200mm;border-radius:50%;background:{ACC};color:#fff;font:700 10pt/5.100mm "Noto Serif CJK TC";text-align:center}}
.steps p b{{font:700 11.5pt/1 "Noto Serif CJK TC"}}
.fig{{display:flex;align-items:flex-end;gap:2mm;margin-top:3mm}}.fig p{{flex:1;padding-bottom:8mm;text-wrap:wrap}}.top{{width:60mm;flex:none;display:block}}.top .cap{{font:700 11.500px "Noto Serif CJK TC";fill:#fff;text-anchor:middle}}.top .hole{{font:700 9.600px "Noto Serif CJK TC";fill:{INK};text-anchor:middle}}.top .lab{{font:9.700px "Noto Sans CJK TC";fill:{INK}}}
.ex{{margin-top:2.400mm;border-top:.3mm solid {INK}}}.exb{{display:flex;gap:7mm;margin-top:.8mm;align-items:flex-start}}
table{{border-collapse:collapse}}.try{{flex:1}}.try th{{font-weight:500;text-align:left;border-bottom:.2mm solid {MID};padding:0 1mm .4mm;white-space:nowrap}}.try td{{border-bottom:.15mm solid #c3c9d2;padding:.45mm 1mm;vertical-align:middle;line-height:1.4}}.try .c{{text-align:center;font-size:11pt}}.try th:not(:last-child){{text-align:center}}
.mini th{{font-weight:500;width:7.500mm;height:5.600mm;text-align:center;line-height:1}}.mini tr:first-child th{{height:5mm}}.mini td{{border:.2mm solid {MID};width:9mm;height:5.600mm;text-align:center;line-height:0}}.mk{{width:3.900mm;height:3.900mm}}
.warn{{position:absolute;left:10mm;right:10mm;bottom:9mm;border:.5mm solid {ACC};padding:1.200mm 3mm;font-size:10.5pt;line-height:1.4}}.warn b{{color:{ACC};margin-right:2.500mm;font-size:11.5pt}}
/* strips */
.hd{{display:flex;align-items:center}}.hd h1{{white-space:nowrap;flex:none}}
.strips{{padding:0}}.strips .hd{{position:absolute;left:14mm;top:8.500mm;width:182mm;height:14mm;gap:4mm}}.strips .hd h1{{font-size:14pt;width:21mm;white-space:normal;line-height:1.25}}.strips .hd p{{flex:1;font-size:8.5pt;line-height:1.5}}.roll{{width:46mm;flex:none}}
.grid{{position:absolute;left:17mm;top:24.500mm;display:grid;grid-template-columns:repeat(4,44mm);grid-auto-rows:88mm}}
.strip{{width:44mm;height:88mm;position:relative;overflow:hidden}}.tab{{position:absolute;inset:0 0 auto 0;height:14mm;background:{INK}}}.tab svg{{position:absolute;inset:0;width:44mm;height:14mm}}.tab b{{position:absolute;inset:0;text-align:center;font:700 24pt/13.600mm "Noto Serif CJK TC";color:#fff}}.tab small{{font:500 9.500pt "Noto Serif CJK TC";margin:0 1.600mm;position:relative;top:-.9mm}}
.in{{position:absolute;left:0;top:14mm;width:44mm;height:74mm;transform:rotate(180deg);padding:3mm 2.600mm 2.200mm;display:flex;flex-direction:column}}
.strip::after{{content:"";position:absolute;left:0;right:0;top:14mm;border-top:.25mm dashed {ACC}}}
h3{{font-size:12.6pt;line-height:1.2;white-space:nowrap;display:flex;justify-content:space-between;align-items:baseline}}h3 small{{font:500 8.5pt/1.3 "Noto Sans CJK TC";color:{ACC}}}
.story{{font:500 8.800pt/1.5 "Noto Serif CJK TC";margin-top:1.600mm;text-wrap:pretty}}
.dials{{margin-top:auto;display:flex;align-items:center;font-size:8.5pt;line-height:1.2;white-space:nowrap}}.dials b{{font-weight:500;margin-right:1.300mm}}.dials i{{flex:none;width:3.900mm;height:3.900mm;border-radius:50%;background:{INK};color:#fff;font:700 8.5pt/3.800mm "Noto Sans CJK TC";text-align:center;margin-right:.6mm}}.dials span{{margin-left:auto}}
.rule{{text-wrap:pretty;font-size:8.5pt;line-height:1.46;margin-top:1.100mm}}
.lines{{display:grid;grid-template-columns:1fr 1.15fr;margin-top:1.300mm;border-top:.2mm solid {MID};padding-top:1.300mm;font-size:8.5pt;line-height:1}}.lines div+div{{border-left:.2mm solid {MID};padding-left:2.500mm}}.lines span{{display:flex;align-items:center;height:3.600mm}}.lines .ic{{margin-right:.7mm}}.lines p{{height:5.600mm;display:flex;align-items:baseline;margin-top:.4mm}}.lines b{{font:700 14pt/5.600mm "Noto Serif CJK TC";margin-right:.9mm}}
.cut{{position:absolute;inset:0;width:210mm;height:297mm;pointer-events:none}}.cut path{{stroke:#7d8694;stroke-width:.15;fill:none}}
/* record */
.ng{{display:grid;grid-template-columns:repeat(6,1fr);grid-auto-rows:56mm;margin-top:5mm;border-top:.25mm solid {MID};border-left:.25mm solid {MID}}}
.nt{{border-right:.25mm solid {MID};border-bottom:.25mm solid {MID};padding:2mm 2.600mm;display:flex;flex-direction:column}}.nt .t{{display:flex;justify-content:space-between;align-items:center;margin-bottom:1.500mm}}.nt .t b{{font:700 19pt/1 "Noto Serif CJK TC"}}
.ps{{display:flex;align-items:center;gap:1.600mm;font-size:10pt;line-height:1;margin-top:1.600mm}}.ps span{{width:11.500mm;display:flex;justify-content:center}}.box{{width:7mm;height:7mm;border:.35mm solid {INK}}}
.us{{display:flex;align-items:flex-end;justify-content:center;font-size:10pt;line-height:1;margin-top:auto;height:8mm;padding-bottom:.6mm}}u{{text-decoration:none;border-bottom:.25mm solid {INK};display:inline-block}}.us u{{width:11mm;margin:0 .8mm;height:7mm}}.ft{{margin-top:3.500mm;font-size:10pt}}
/* log. heights in whole pixels, because Chrome snaps lines to them: 25 px = 6.61 mm */
.log{{padding:9mm 10mm}}.log .hd{{height:10.500mm;gap:5mm;margin-bottom:1mm}}.log .hd h1{{font-size:16pt;line-height:1}}.log .hd p{{font-size:8.5pt;line-height:1.5}}
.game{{display:flex;justify-content:space-between;height:89.300mm}}.lt{{border-top:.35mm solid {INK};width:153.500mm}}
.lr{{display:flex;height:25px;border-bottom:.15mm solid #9aa2ae;align-items:center}}.lr>span{{height:100%;display:flex;align-items:center;justify-content:center}}.lr .n{{width:6mm;font-size:8.5pt;font-weight:500}}.lr .d{{width:30mm;justify-content:space-evenly;border-left:.15mm solid #9aa2ae;padding:0 .3mm}}.lr .b{{width:13.700mm;border-left:.35mm solid {INK}}}.lr .b:last-child{{border-right:.35mm solid {INK}}}
.lh{{height:31px;font-size:9pt;font-weight:500;border-bottom:.25mm solid {INK}}}.lr.lh .b{{flex-direction:column;line-height:1.25;font-size:9pt}}.lh small{{font-size:8pt;font-weight:400}}
.side{{width:32mm;height:87.800mm;display:flex;flex-direction:column}}.f{{display:flex;align-items:flex-end;font-size:9pt;line-height:1;height:7mm}}.f u{{flex:1;margin:0 1mm;height:7mm}}.f.big{{font:700 11pt/1 "Noto Serif CJK TC"}}
.eg{{margin-top:1.500mm}}.eg th{{font-weight:500;font-size:8.5pt;height:24px;width:6mm;text-align:center;line-height:1}}.eg tr:first-child th{{height:5mm;width:6.400mm}}.eg td{{border:.2mm solid {MID};height:24px;width:6.400mm}}
.sum{{flex:1;margin-top:2.500mm;border:.2mm solid {MID};font-size:8.5pt;line-height:1;padding:1.300mm}}'''
def main():
    body=rules_page()+strips_page(MS[:12])+strips_page(MS[12:])+record_page()+log_page()*2
    open(f'{HERE}/cards.html','w').write(f'<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><title>健忘松鼠的保險箱：規則、任務紙條、紀錄表</title><style>{CSS}</style></head><body>{body}</body></html>')
    subprocess.run(['google-chrome','--headless=new','--no-sandbox','--disable-gpu','--disable-component-update','--no-pdf-header-footer',f'--print-to-pdf={HERE}/cards.pdf',f'file://{HERE}/cards.html'],capture_output=True,timeout=110)
    print('candidates left after each try in the example:',EXN)
if __name__=='__main__': main()
