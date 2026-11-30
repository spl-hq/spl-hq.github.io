# Screenshots of SPL HQ signed in as Mike against tools/preview_backend.js (start that first). Sizes: desk 1440, lap 1100, phone 390, tall.
# Usage: python3 tools/preview_shots.py OUTPREFIX home,match,team [desk,phone]   (needs: pip install playwright; playwright install chromium)
import asyncio, sys, json, http.server, threading, functools
from playwright.async_api import async_playwright
import os; root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'); out=sys.argv[1]; routes=sys.argv[2].split(','); sizes=sys.argv[3].split(',') if len(sys.argv)>3 else ['desk']
class Q(http.server.SimpleHTTPRequestHandler):
  def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),functools.partial(Q, directory=root)); threading.Thread(target=srv.serve_forever,daemon=True).start()
tok=json.load(open('/tmp/splhq_preview_tokens.json'))['mike']
VP={'desk':({'width':1440,'height':900},False),'phone':({'width':390,'height':844},True),'lap':({'width':1100,'height':760},False),'tall':({'width':1440,'height':2200},False)}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch()
    for sz in sizes:
      vp,mob=VP[sz]; ctx=await b.new_context(viewport=vp,is_mobile=mob,has_touch=mob,service_workers='block')
      async def fwd(route):
        r=route.request; import urllib.request
        u='http://127.0.0.1:8766/'+(('?'+r.url.split('?',1)[1]) if '?' in r.url else '')
        req=urllib.request.Request(u,data=r.post_data.encode() if r.method=='POST' and r.post_data else None,method=r.method)
        body=urllib.request.urlopen(req).read()
        await route.fulfill(status=200,body=body,headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
      await ctx.route('https://script.google.com/**',fwd)
      await ctx.add_init_script("localStorage.setItem('spl_me',JSON.stringify(%s));localStorage.setItem('spl_token',JSON.stringify(%s));localStorage.setItem('spl_tour_seen_murello','1');"%(json.dumps(tok['me']),json.dumps(tok['token'])))
      pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
      for rt in routes:
        await pg.goto('http://127.0.0.1:8765/index.html#'+rt); await pg.wait_for_timeout(2200)
        await pg.screenshot(path=f'{out}_{sz}_{rt.replace("=","-")}.png')
      print(sz,'errors',errs[:4])
    await b.close()
asyncio.run(main())
