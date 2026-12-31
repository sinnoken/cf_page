# Plays through the real buttons only, and reads only what a player can read. usage: play.py W H "night,night,f4" [shots]
import asyncio, lib as S, sys, itertools, random, re, time
from playwright.async_api import async_playwright
W,H=int(sys.argv[1]),int(sys.argv[2]); LIST=sys.argv[3].split(','); SHOT=len(sys.argv)>4; O=f'/tmp/safe-{W}-'
random.seed(int(sys.argv[5]) if len(sys.argv)>5 else 7); SYM=['橡實','葉子','蘑菇','月亮','腳印','兔子']; KEY='forgetful-squirrel-2'
async def ready(p): await p.wait_for_function('!safe.busy()',timeout=60000)
async def one(p,what):
    if what[0]=='f':
        await p.click('#pick'); await p.click(f'[data-free="{what[1]}"]')
    else:
        n=int(what) # jump there as if the earlier nights had been opened
        await p.evaluate("([K,n])=>{const o=JSON.parse(localStorage.getItem(K));o.book.reach=Math.max(o.book.reach,n);o.book.taught=true;o.game=null;localStorage.setItem(K,JSON.stringify(o))}",[KEY,n]); await p.reload(); await p.wait_for_function('window.settled===true',timeout=60000)
        await p.click('#pick'); await p.click(f'[data-night="{n}"]')
    await ready(p); D=await p.locator('[data-cap]').count(); rule=await p.inner_text('#rule'); has=lambda *w: any(x in rule for x in w)
    mem=has('不能寫紀錄'); full=has('每次都放滿'); lim=2 if has('最多改兩個') else 1 if has('只能改一個') else 9; move=has('一定要換圖案'); sc=2 if has('剛好放兩顆') else 0; pred=has('先說「對幾個」'); clk=has('順時針')
    codes=list(itertools.product(range(6),repeat=D)); left=codes[:]; prev=None; tries=0; slow=[]; dared=[0,0]
    diff=lambda a,b: sum(x!=y for x,y in zip(a,b)); hit=lambda c,g,load: sum(1 for d in load if c[d]==g[d])
    while tries<60:
        fine=[c for c in left if prev is None or diff(c,prev)<=lim and (not move or diff(c,prev)==D)]
        if fine and clk and prev: far=lambda c: sum((a-b)%6 for a,b in zip(c,prev)); g=min(fine,key=far)
        elif fine: g=random.choice(fine)
        elif move: g=max(random.sample([c for c in codes if diff(c,prev)==D],80),key=lambda c: sum(diff(c,x)==D for x in left))
        else: g=random.choice(left); keep=set(random.sample([d for d in range(D) if g[d]!=prev[d]],lim)); g=tuple(g[d] if d in keep else prev[d] for d in range(D))
        load=set(range(D)) if not sc or len(left)<=2 else set(random.sample(range(D),sc))
        for d in range(D):
            await p.click(f'[data-cell="{d},{g[d]}"]'); on=await p.get_attribute(f'[data-bead="{d}"]','aria-pressed')=='true'
            if on!=(d in load): await p.click(f'[data-bead="{d}"]')
        a=time.time(); before=await p.inner_text('#tally'); await p.click('#main'); await ready(p)
        if await p.inner_text('#main')!='掀小閘門': print('REFUSED',await p.inner_text('#say')); return False
        if SHOT and tries==1: await p.wait_for_timeout(500); await p.screenshot(path=O+f'{what}-down.png')
        opened=False
        if len(load)==D and (len(left)==1 or random.random()<.12):
            await p.click('#dare'); await p.wait_for_function('!safe.busy()',timeout=60000); await p.wait_for_timeout(120); opened=await p.locator('#paper[open]').count()>0; dared[0 if opened else 1]+=1
            assert opened or '推不動' in await p.inner_text('#say')
            if SHOT and not opened: await p.wait_for_timeout(600); await p.screenshot(path=O+f'{what}-vain.png')
        tries+=1
        if not opened:
            if await p.locator('#guess').is_visible(): h=[sum(hit(c,g,range(D))==i for c in left) for i in range(D+1)]; await p.click(f'[data-said="{h.index(max(h))}"]')
            elif pred: assert '用完' in await p.inner_text('#say') or '推不動' in await p.inner_text('#say')
            await p.click('#main'); await ready(p); slow.append(time.time()-a); said=await p.inner_text('#say'); hits=int(re.match(r'你對了 (\d) 個',said).group(1))
            if mem: assert await p.locator('[data-try]').count()==0
            else:
                row=await p.get_attribute('[data-try] >> nth=0','aria-label'); assert int(re.search(r'對了 (\d) 個',row).group(1))==hits; want='，'.join(f'{d+1} 號{SYM[g[d]]}'+('' if d in load else '沒放珠子') for d in range(D)); assert want in row,(want,row)
            left=[c for c in left if hit(c,g,load)==hits]; prev=g; assert left,'log contradicts itself'
            if SHOT and tries==4: await p.wait_for_timeout(700); await p.screenshot(path=O+f'{what}-log.png')
            if await p.inner_text('#main')=='推尾巴':
                if SHOT: await p.wait_for_timeout(700); await p.screenshot(path=O+f'{what}-four.png')
                await p.click('#main'); await p.wait_for_selector('#paper[open]',timeout=30000); opened=True
        if opened:
            if SHOT: await p.wait_for_timeout(800); await p.screenshot(path=O+f'{what}-paper.png')
            txt=(await p.inner_text('#paper')).replace('\n',' ')
            if '第一道鎖' in txt: print('   ',what,'first lock after',tries,'tries'); await p.click('[data-choice="0"]'); await ready(p); left=codes[:]; prev=None; continue
            print(what,f'D{D}',rule[:6],'tries',tries,'pushed unseen',dared,'|',await p.inner_text('#tally'),'|',txt[-60:],'| slowest try',round(max(slow or [0]),1)); return True
    return False
async def main():
    async with async_playwright() as pw:
        b=await S.launch(pw); p=await S.page(b,W,H)
        if await p.locator('#tipskip').is_visible(): await p.click('#tipskip')
        for x in LIST:
            ok=await one(p,x); over=await p.evaluate('document.documentElement.scrollWidth-innerWidth'); print('  opened' if ok else '  NOT OPENED',x,'sideways',over)
            if await p.locator('#paper[open]').count(): await p.keyboard.press('Escape')
        print('errors',p.errs[:5]); await b.close()
asyncio.run(main())
