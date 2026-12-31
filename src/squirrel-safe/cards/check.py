import os; HERE=os.path.dirname(os.path.abspath(__file__))
import json,re,sys,unicodedata,subprocess,pdfplumber
from collections import defaultdict
import logging; logging.getLogger('pdfminer').setLevel(logging.CRITICAL)
J=json.load(open(HERE+'/../spec/missions.json')); mm=72/25.4
nf=lambda t: re.sub(r'\s','',unicodedata.normalize('NFKC',t)).translate({0x2ED1:'長'}) # the PDF maps the glyph of 長 to its radical twin
pdf=pdfplumber.open(HERE+'/cards.pdf'); err=[]
print('pages',len(pdf.pages),[(round(p.width/mm,1),round(p.height/mm,1)) for p in pdf.pages])
f=subprocess.run(['pdffonts',HERE+'/cards.pdf'],capture_output=True,text=True).stdout.splitlines()[2:]
bad=[l for l in f if l.split()[-5]!='yes']; print('fonts',len(f),'not embedded',len(bad)); err+=bad
# strips: read each 44x88 cell, inside text turned the right way up
seen=set()
for pi in (1,2):
    p=pdf.pages[pi]
    for idx in range(12):
        n=(pi-1)*12+idx+1; m=J['missions'][n-1]; r=J['rules'][m['rule']]
        x0=(17+44*(idx%4))*mm; y0=(24.5+88*(idx//4))*mm; x1=x0+44*mm; y1=y0+88*mm
        ch=[c for c in p.chars if x0<(c['x0']+c['x1'])/2<x1 and y0<(c['top']+c['bottom'])/2<y1]
        yf=y0+14*mm
        tab=[c for c in ch if (c['top']+c['bottom'])/2<yf]; ins=[c for c in ch if c not in tab]
        t=nf(''.join(c['text'] for c in sorted(tab,key=lambda c:c['x0'])))
        if t!=f'第{n}晚': err.append((n,'tab',t))
        # upside down: read from bottom up, right to left; group into lines by baseline
        ins=[c for c in ins if c['text'].strip()]
        for c in ins:
            c['b']=round(c['matrix'][5],1); assert c['upright'] or c['matrix'][0]<0
            assert c['matrix'][0]<0 and c['matrix'][3]*1!=0
        left=min(c['x0'] for c in ins)/mm-x0/mm; right=x1/mm-max(c['x1'] for c in ins)/mm; low=min(c['top'] for c in ins)/mm-yf/mm; hi=y1/mm-max(c['bottom'] for c in ins)/mm
        if min(left,right,hi)<2.2 or low<1: err.append((n,'edge',left,right,low,hi))
        L=defaultdict(list)
        for c in ins:
            k=next((k for k in L if abs(k-c['matrix'][5])<1.2),c['matrix'][5]); L[k].append(c)
        lines=[nf(''.join(c['text'] for c in sorted(L[k],key=lambda c:-c['x1']))) for k in sorted(L)]
        txt=''.join(lines); u=m['unit']
        d=m['dials']; free=f'花苞投{4-d}顆' if d<4 else ''
        want=nf(f"{m['title']}第{n}晚{m['story']}轉盤{'1234'[:d]}{free}{r['name']}{r['text']}過關線星星線{m['pass']}{u}{m['star']}{u}")
        if txt!=want: err.append((n,'text',txt,want))
        else: seen.add(n)
        sizes={round(c['size'],2) for c in ins}
        if min(sizes)<8.49: err.append((n,'size',sizes))
    xs=sorted({round(l['x0']/mm,2) for l in p.lines+p.curves+p.rects if abs(l['x0']-l['x1'])<.1 and l['height']>200*mm}); ys=sorted({round(l['top']/mm,2) for l in p.lines+p.curves+p.rects if l['height']<.1 and l['width']>150*mm})
    print('page',pi+1,'cut lines x',xs,'y',ys)
print('missions matching missions.json exactly:',len(seen))
for i,p in enumerate(pdf.pages):
    cs=[c for c in p.chars if c['text'].strip()]
    o=0
    for a in range(len(cs)):
        for b in range(a+1,len(cs)):
            A,B=cs[a],cs[b]; w=min(A['x1'],B['x1'])-max(A['x0'],B['x0']); h=min(A['bottom'],B['bottom'])-max(A['top'],B['top'])
            if w>.35*min(A['width'],B['width']) and h>.45*min(A['height'],B['height']): o+=1; print('  overlap p',i+1,A['text'],B['text'],round(w,1),round(h,1)) if o<8 else 0
    small=sorted({round(c['size'],1) for c in cs})[:3]
    print('page',i+1,'chars',len(cs),'overlaps',o,'smallest sizes',small)
W=nf(''.join(c['text'] for c in pdf.pages[0].chars)); w='小珠子和彈珠有窒息危險,8歲以上,不要讓3歲以下幼兒接觸;玩完數一數珠子。'
print('warning present',nf(w) in W)
T=nf(open(HERE+'/../spec/rules.md').read())
for q in ('把四葉草慢慢逆時針轉到底','先數一數:量表加托盤,要和放下去的一樣多。數目對了,再把圖案和量表的數字記下來。','先用手在盒子左邊輕輕敲兩下,珠子有時會互相卡住,敲了就掉下來,照常算。還是少一顆的話,這次不算,也不要記;把四個轉盤慢慢各轉一圈,珠子就會自己掉出來,再重試一次。','把尾巴往裡推到底,抽屜就會被頂出一小截,再用手拉開。少一顆,尾巴就推不到。'):
    if nf(q) not in T or nf(q) not in W: err.append(('rules wording',q))
# ink bounds from a render
import subprocess,glob; from PIL import Image,ImageChops
subprocess.run(f'rm -f /tmp/pv/b*; pdftoppm -r 150 -gray -png {HERE}/cards.pdf /tmp/pv/b',shell=True)
for g in sorted(glob.glob('/tmp/pv/b*.png')):
    im=Image.open(g).convert('L'); b=ImageChops.invert(im).point(lambda v:255 if v>12 else 0).getbbox(); k=25.4/150
    M=[b[0]*k,b[1]*k,(im.width-b[2])*k,(im.height-b[3])*k]; print(g[-5],'margins mm',[round(x,1) for x in M]); 
    if min(M)<8: err.append((g,M))
P4=nf(''.join(c['text'] for c in pdf.pages[3].chars)); print('record units ok',[P4.count('用了'+u) for u in '次格點'],[sum(m['unit']==u for m in J['missions']) for u in '次格點'],'pass',P4.count('過關')-1,'confident',P4.count('有把握')-1)
old=[w for w in ('算格數、點數','用了格','蘑菇轉盤','鬱金香','葉子門','掀葉子','掀起葉子','中央投','顆以內') if any(w in nf(''.join(c['text'] for c in p.chars)) for p in pdf.pages)]; print('old names left',old); err+=old
p=pdf.pages[4]; ys=sorted({round(r['top']/mm,2) for r in p.rects+p.lines+p.curves if r['width']>5*mm and r['height']<1 and r['x0']<20*mm})
import collections; g=[round(b-a,1) for a,b in zip(ys,ys[1:])]; print('log row pitches mm',collections.Counter(g))
print('ERRORS',err)
