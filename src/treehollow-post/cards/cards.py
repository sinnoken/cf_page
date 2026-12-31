import math, html, json, subprocess, os
from deck_titles import full, H
BALL=['#d8483e','#ef8a2f','#f0c22e','#4f9d52','#3d7fc6','#8b5cb5']; BNAME=['紅','橙','黃','綠','藍','紫']
SEG={1:('#c8773f','單結'),2:('#7d8f56','鄰結'),3:('#d9a441','對結'),4:('#a8503f','滿結'),5:('#5f8a8b','右旋'),6:('#8a6d8f','左旋')}
DOOR=['橡實','葉子','蘑菇','月亮','腳印','兔子']
CH={1:('學徒郵差','#6f8f4e'),2:('見習郵差','#4c7f74'),3:('老郵差','#96693f'),4:('郵局局長','#8a4636'),5:('傳說郵差','#4a3f6b')}
INK='#2a352c'
ICON={ # 24 x 24, solid
0:'<path d="M12 2.2c.7 0 1.2.5 1.2 1.2v1.3c4 .4 6.8 2.4 6.8 5H4c0-2.600 2.800-4.600 6.800-5V3.400c0-.7.5-1.200 1.200-1.200z"/><path d="M5.200 11h13.600c0 5-3.200 8.300-6.800 11-3.600-2.700-6.800-6-6.800-11z"/>',
1:'<path d="M12 1.500C18 6 20 11 17.500 15.500c-1.200 2.200-2.900 3.300-4.600 3.800V23h-1.800v-3.700c-1.700-.5-3.400-1.600-4.600-3.800C4 11 6 6 12 1.500z"/><path d="M12 7v11M12 11.500l3.200-2.600M12 14.500l3.600-2.700M12 11.500L8.800 8.900M12 14.500l-3.600-2.700" stroke="#fff" stroke-width="1.100" fill="none" stroke-linecap="round"/>',
2:'<path d="M12 2.500c6 0 10 4 10 8.500 0 1.300-1 2-2.500 2h-15C3 13 2 12.300 2 11c0-4.500 4-8.500 10-8.500z"/><path d="M8.800 14.500h6.400c-.3 2 .3 3.700 1 5.300.5 1.200-.2 2.200-1.500 2.200H9.300c-1.300 0-2-1-1.500-2.200.7-1.600 1.300-3.300 1-5.300z"/><g fill="#fff"><circle cx="8" cy="8.300" r="1.500"/><circle cx="13" cy="6.300" r="1.300"/><circle cx="16.800" cy="9.300" r="1.300"/></g>',
3:'<path d="M15.500 2.300A10 10 0 1 0 21.600 17 8.600 8.600 0 0 1 15.500 2.300z"/>',
4:'<ellipse cx="12" cy="16.300" rx="5.600" ry="4.700"/><ellipse cx="4.700" cy="11" rx="2.200" ry="2.900"/><ellipse cx="9.200" cy="6.300" rx="2.200" ry="3"/><ellipse cx="14.800" cy="6.300" rx="2.200" ry="3"/><ellipse cx="19.300" cy="11" rx="2.200" ry="2.900"/>',
5:'<ellipse cx="8.300" cy="6.200" rx="2.300" ry="5.200" transform="rotate(-9 8.300 6.200)"/><ellipse cx="15.700" cy="6.200" rx="2.300" ry="5.200" transform="rotate(9 15.700 6.200)"/><ellipse cx="12" cy="15.600" rx="7" ry="6.400"/><g fill="#fff"><circle cx="9.400" cy="14.500" r=".95"/><circle cx="14.600" cy="14.500" r=".95"/><path d="M11 17.300h2l-1 1.100z"/></g>'}
def icon(k,x,y,s,c=INK): return f'<svg x="{x-s/2:.2f}" y="{y-s/2:.2f}" width="{s}" height="{s}" viewBox="0 0 24 24" fill="{c}">{ICON[k]}</svg>'
PIP={1:[(0,0)],2:[(-1,1),(1,-1)],3:[(-1,1),(0,0),(1,-1)],4:[(-1,-1),(1,-1),(-1,1),(1,1)],5:[(-1,-1),(1,-1),(-1,1),(1,1),(0,0)],6:[(-1,-1),(1,-1),(-1,0),(1,0),(-1,1),(1,1)]}
def chip(k,x,y,w=8.4,h=7.2,dots=True):
    c=SEG[k][0]; s=f'<g transform="translate({x:.2f} {y:.2f})"><rect x="{-w/2}" y="{-h/2}" width="{w}" height="{h}" rx="1.500" fill="{c}"/>'
    for a,b in PIP[k]: s+=f'<circle cx="{a*w*.235:.2f}" cy="{b*h*.27:.2f}" r=".72" fill="#fff"/>'
    return s+'</g>'
def pos(k,r): a=math.radians(-90+60*k); return r*math.cos(a),-r*math.sin(a)
def plan(target,free=False):
    """top view of the root base: front at the bottom, doors counter-clockwise"""
    at={t:b for b,t in enumerate(target)}
    s='<svg class="plan" viewBox="-29 -29 58 58">'
    s+='<g stroke="#ead9c6" stroke-width="14.500" stroke-linecap="round">'+''.join('<path d="M0 0L%.2f %.2f"/>'%pos(k,16.6) for k in range(6))+'</g><circle r="10.500" fill="#ead9c6"/><circle r="7.600" fill="#fff" opacity=".65"/>'
    s+='<path d="M0 -4.6l1.150 2.900 3.100.2-2.400 2 .8 3-2.650-1.650L-2.650 3.500l.8-3-2.400-2 3.100-.2z" transform="translate(0 .5) scale(.0)"/>'
    for k in range(6):
        x,y=pos(k,16.6); b=at[k]; tc='#3a2c05' if b==2 else '#fff'
        s+=f'<circle cx="{x:.2f}" cy="{y:.2f}" r="6.500" fill="#fff"/><circle cx="{x:.2f}" cy="{y:.2f}" r="5.250" fill="{BALL[b]}"/><text x="{x:.2f}" y="{y+2.05:.2f}" class="n" fill="{tc}">{b+1}</text>'
        x,y=pos(k,25.4); s+=icon(k,x,y,5.2)
    s+='<path d="M0 6.200l1 2.050 2.250.3-1.650 1.550.4 2.250L0 11.250l-2 1.100.4-2.250-1.650-1.550L-1 8.250z" fill="#96693f" transform="translate(0 -9.300)"/><path d="M0 4.200l-2 -2.400h4z" transform="translate(0 2.800)" fill="#96693f"/>'
    return s+'</svg>'
def chips(use,free):
    if free: return '<div class="use free">樹幹節自己挑</div>'
    n=len(use); w=9.6; s=f'<svg class="chips" viewBox="{-n*w/2:.1f} -4 {n*w:.1f} 8" style="width:{n*w:.1f}mm">'
    return '<div class="use">'+s+''.join(chip(k,(i-(n-1)/2)*w,0) for i,k in enumerate(use))+'</svg></div>'
def odds(c):
    if c['free']: return '最少 5 節'
    if c['stacks']==1: return '怎麼轉都對'
    if c['stacks']==c['answers']: return '怎麼疊都對'
    return f"{c['stacks']} 種疊法，{'只有 ' if c['answers']<=2 else ''}{c['answers']} 種對"
def card(c):
    name,col=CH[c['chapter']]
    return f'''<section class="card" style="--c:{col}"><header><b class="no">{c['n']}</b><div><h2>{c['title']}</h2><p>{name}</p></div></header>{plan(c['target'])}{chips(c['use'],c['free'])}<p class="hint">{c['hint']}</p><footer>{odds(c)}</footer></section>'''
def info(title,sub,body,col='#2f4a3a'): return f'<section class="card info" style="--c:{col}"><header><div><h2>{title}</h2><p>{sub}</p></div></header><div class="body">{body}</div></section>'
def swaps(k):
    P={1:[(0,1)],2:[(0,1),(2,3)],3:[(0,1),(3,4)],4:[(0,1),(2,3),(4,5)]}
    s='<svg viewBox="-9 -9 18 18" class="mini">'
    s+=''.join('<circle cx="%.2f" cy="%.2f" r="%s" fill="#b9a68d"/>'%(*pos(i,6.3),1.5 if k<5 else 1.15) for i in range(6))
    if k<=4:
        for a,b in P[k]:
            (x1,y1),(x2,y2)=pos(a,6.3),pos(b,6.3); s+=f'<path d="M{x1:.2f} {y1:.2f}L{x2:.2f} {y2:.2f}" stroke="{SEG[k][0]}" stroke-width="1.700" stroke-linecap="round"/><circle cx="{x1:.2f}" cy="{y1:.2f}" r="1.900" fill="{SEG[k][0]}"/><circle cx="{x2:.2f}" cy="{y2:.2f}" r="1.900" fill="{SEG[k][0]}"/>'
    else:
        d=1 if k==5 else -1
        for i in range(6):
            a0=math.radians(-90+60*i+d*17); a1=math.radians(-90+60*i+d*34); p=(6.3*math.cos(a0),-6.3*math.sin(a0)); q=(6.3*math.cos(a1),-6.3*math.sin(a1))
            t=(-math.sin(a1)*d,-math.cos(a1)*d); n=(t[1],-t[0]); s+=f'<path d="M{p[0]:.2f} {p[1]:.2f}A6.300 6.300 0 0 {0 if d>0 else 1} {q[0]:.2f} {q[1]:.2f}" stroke="{SEG[k][0]}" stroke-width="1.100" fill="none"/><path d="M{q[0]+t[0]*2.1:.2f} {q[1]+t[1]*2.1:.2f}L{q[0]+n[0]*1.7:.2f} {q[1]+n[1]*1.7:.2f}L{q[0]-n[0]*1.7:.2f} {q[1]-n[1]*1.7:.2f}z" fill="{SEG[k][0]}"/>'
    return s+'</svg>'
def rules():
    play='<ol><li>抽一張投遞單，拿出它列出的樹幹節。</li><li>從底座往上疊。先後和轉向都由你決定。</li><li>蓋上樹冠，星星和底座的星星朝同一面。</li><li>轉盤的 1 到 6 號孔，依序放紅、橙、黃、綠、藍、紫。</li><li>一手扶著樹冠，一手把花苞順時針轉到底，六封信一起落下。</li><li>每封信都進對樹洞，就過關。</li></ol>'
    kinds='<table>'+''.join(f'<tr><td><svg viewBox="-4.300 -3.700 8.600 7.400" class="k">{chip(k,0,0)}</svg></td><td>{swaps(k)}</td><td><b>{SEG[k][1]}</b>{t}</td></tr>' for k,t in [(1,'一對鄰居互換'),(2,'相鄰兩對互換（有兩節）'),(3,'相對兩對互換'),(4,'三對全部互換'),(5,'每封信往右一扇門'),(6,'每封信往左一扇門')])+'</table><p class="s">左右：站在門外、面向樹幹時的左右。</p>'
    read='<svg viewBox="-29 -29 58 58" class="plan small">'+plan([0,1,2,3,4,5]).split('>',1)[1]+'<ul><li>圖是從正上方看底座，星星那面在下方。</li><li>彩色圓點：每個樹洞該收到的信。</li><li>色塊的點數就是樹幹節上的凸點數。</li><li>題名常常藏著提示。</li></ul>'
    dist=[(1,19),(2,124),(3,428),(4,146),(5,2)]
    free='<p>把六顆珠子隨意放進六個樹洞，拍張照，就是你的投遞單。</p><p><b>720 種排法全部有解，最多五節就夠。</b>看誰用得最少：</p><div class="bars">'+''.join(f'<div><i style="width:{max(1.2,v/428*100):.1f}%"></i><span>{n} 節</span><em>{v} 種</em></div>' for n,v in dist)+'</div><p class="s">另有 1 種不用樹幹節：六封信都直直落下。</p>'
    duel='<p><b>重建</b> 出題的人躲起來疊塔、投一次信，再把塔拆開。對手只看六封信的落點，把信送到同樣的樹洞。</p><p><b>蒙面塔</b> 用布遮住樹幹再投信。對手猜裡面有哪幾節。</p><p><b>搶投遞</b> 兩人輪流解同一張，計時比快。</p><p class="warn"><b>警告：窒息危險。</b>內含 12 mm 小球，不適合 3 歲以下兒童。適合 8 歲以上。玩完數好六顆，收進有蓋的盒子。</p>'
    return [info('怎麼玩','樹洞郵局',play),info('看懂投遞單','樹洞郵局',read),info('六種樹幹節','樹洞郵局',kinds),info('自由出題','720 張投遞單',free),info('兩人對戰','樹洞郵局',duel)]
def answers(cs):
    rows=[]
    for c in cs:
        st=[tuple(x) for x in c['solution']][::-1]   # bottom to top
        cells=''.join(f'<span class="a"><svg viewBox="-4.300 -3.700 8.600 7.400" class="k">{chip(k,0,0)}</svg>{"" if k>=5 else DOOR[t]}</span>' for k,t in st)
        rows.append(f'<div class="row"><b>{c["n"]}</b>{cells}</div>')
    return f'<section class="ans"><h1>解答</h1><p>由左到右就是由下往上疊。色塊旁是凸點要對準的樹洞；⑤ 右旋和 ⑥ 左旋朝哪邊都一樣。題目有多種解時，這裡只列一種。</p><p class="aw"><b>警告：窒息危險。</b>內含 12 mm 小球，不適合 3 歲以下兒童。玩完數好六顆，收進有蓋的盒子。</p><div class="cols">{"".join(rows)}</div></section>'
CSS='''@page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}body{font-family:"Noto Sans CJK TC";color:#2a352c;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;padding:16.5mm 10.5mm;display:grid;grid-template-columns:repeat(3,63mm);grid-template-rows:repeat(3,88mm);break-after:page;position:relative}
.card{width:63mm;height:88mm;position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;outline:.12mm solid #c9c9c9}
.card header{width:100%;height:14.2mm;background:var(--c);color:#fff;display:flex;align-items:center;gap:2.6mm;padding:0 4mm}
.no{font:900 21pt/1 "Noto Serif CJK TC";min-width:9.5mm;text-align:center}
h2{font:700 12.5pt/1.15 "Noto Serif CJK TC";white-space:nowrap}header p{font-size:6.6pt;opacity:.9;margin-top:.5mm}
.plan{width:47mm;height:47mm;margin-top:1.4mm}.plan .n{font:700 6.1px "Noto Sans CJK TC";text-anchor:middle}
.use{height:8mm;margin-top:.6mm;display:flex;align-items:center}.chips{height:8mm}.free{font:700 10pt "Noto Serif CJK TC";color:var(--c)}
.hint{text-wrap:balance;font-size:7.1pt;line-height:1.45;text-align:center;padding:0 4.5mm;margin-top:1mm;height:9mm;display:flex;align-items:center}
footer{position:absolute;bottom:2.3mm;font-size:6.4pt;color:#6d6a60}
.body{padding:3.4mm 4.4mm;font-size:7.9pt;line-height:1.62;width:100%}.body p{margin-bottom:1.7mm}.body ol,.body ul{padding-left:4.6mm}.body li{margin-bottom:1.35mm;text-wrap:pretty}.body p{text-wrap:pretty}.s{font-size:6.7pt;color:#6d6a60}
.small{width:31mm;height:31mm;display:block;margin:0 auto 1mm}table{border-collapse:collapse;width:100%}td{padding:.55mm 0;vertical-align:middle;font-size:7.5pt;line-height:1.3}td b{display:block;font-family:"Noto Serif CJK TC"}.k{width:8.6mm;height:7.4mm;display:block}.mini{width:8.6mm;height:8.6mm;margin:0 2.2mm;display:block}
.bars div{display:grid;grid-template-columns:7mm 1fr 11mm;align-items:center;height:4.6mm;position:relative}.bars span{grid-column:1;grid-row:1;font-size:7pt}.bars i{grid-column:2;grid-row:1;height:2.6mm;background:#6f8f4e;border-radius:.6mm}.bars em{grid-column:3;grid-row:1;font-style:normal;font-size:7pt;text-align:right}.bars{margin-bottom:1.6mm}
.warn{border-top:.25mm solid #a8503f;padding-top:1.5mm;color:#8a3526;font-size:7.2pt}
.ans{width:210mm;height:297mm;padding:15mm 14mm}.ans h1{font:900 22pt "Noto Serif CJK TC";color:#2f4a3a}.ans>p{font-size:8.6pt;line-height:1.6;margin:1.5mm 0 4mm}.ans .aw{color:#8a3526;margin-top:-2mm}.cols{columns:2;column-gap:9mm}.row{display:flex;align-items:center;gap:1.6mm;height:11.4mm;border-bottom:.15mm solid #ddd8cd;break-inside:avoid}.row>b{font:900 11pt "Noto Serif CJK TC";width:8mm;flex:none;color:#2f4a3a}.a{display:flex;align-items:center;gap:.8mm;font-size:7.2pt;width:14.2mm;flex:none}.a .k{width:6.4mm;height:5.5mm}'''
def build(out='./cards.html'):
    cs=full(); R=rules(); allc=[R[0],R[1],R[2]]+[card(c) for c in cs]+[R[3],R[4]]
    pages=''.join('<div class="page">'+''.join(allc[i:i+9])+'</div>' for i in range(0,len(allc),9))
    open(out,'w').write(f'<!DOCTYPE html><html lang="zh-Hant"><meta charset="utf-8"><title>樹洞郵局 題卡</title><style>{CSS}</style><body>{pages}{answers(cs)}</body></html>'); return len(allc)
if __name__=='__main__':
    n=build(); print(n,'cards')
    subprocess.run(['google-chrome','--headless=new','--no-sandbox','--disable-gpu','--no-pdf-header-footer','--print-to-pdf=./cards.pdf','file://./cards.html'],capture_output=True)
    subprocess.run('pdftoppm -r 70 -png cards.pdf cardpage && ls cardpage*',shell=True)
