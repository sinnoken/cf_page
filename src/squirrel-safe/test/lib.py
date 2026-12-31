import http.server, threading, functools
import os; ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../apps/squirrel-safe')
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=ROOT)); threading.Thread(target=srv.serve_forever,daemon=True).start(); URL=f'http://127.0.0.1:{srv.server_port}/index.html'
async def page(b,w,h,dpr=1,reduced=False,fonts=False,touch=False):
    c=await b.new_context(viewport=dict(width=w,height=h),device_scale_factor=dpr,has_touch=touch,reduced_motion='reduce' if reduced else 'no-preference'); p=await c.new_page(); p.errs=[]
    p.on('console',lambda m:p.errs.append(m.text) if m.type in('error','warning') and 'GPU stall' not in m.text and 'ERR_' not in m.text and '404' not in m.text else None); p.on('pageerror',lambda e:p.errs.append('PAGE '+str(e)))
    if not fonts: await p.route('**/fonts.g*/**',lambda r:r.abort())
    await p.goto(URL); await p.wait_for_function('window.settled===true',timeout=60000); await p.wait_for_timeout(500); return p
async def launch(pw): return await pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
