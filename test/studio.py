"""Browser checks for score switching and audio. Run with Python Playwright."""
from pathlib import Path
import http.server, threading, os
from playwright.sync_api import sync_playwright
os.chdir(Path(__file__).resolve().parents[1] / 'public')
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),http.server.SimpleHTTPRequestHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    p=browser.new_page(viewport={'width':1024,'height':768})
    errors=[]
    p.set_default_timeout(4000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('dialog',lambda d:(errors.append(d.message),d.dismiss()))
    p.goto(f'http://localhost:{server.server_port}/')
    p.wait_for_function("window.notaWrite")
    ev=p.evaluate
    p.fill('#title','First study')
    p.press('#title','Tab')
    x,y=ev("""()=>{let r=document.querySelector('g.staff').getBoundingClientRect();return [r.right-50,r.y+r.height/2]}""")
    p.mouse.click(x,y)
    p.wait_for_function('notaWrite.playback.nodes.size>0')
    def peak():
        return ev("""async()=>{let a=notaWrite.playback,n=a.ctx.createAnalyser();a.limiter.connect(n);
        let d=new Float32Array(2048);await new Promise(r=>setTimeout(r,160));n.getFloatTimeDomainData(d);
        a.limiter.disconnect(n);return Math.max(...d)}""")
    signal=peak()
    print('Note entry',signal)
    assert signal>.001
    p.click('#play')
    p.wait_for_function('notaWrite.playback.playing')
    signal=peak()
    print('Live signal',signal)
    assert signal>.001
    p.click('#newscore')
    p.fill('#newtitle','Choir')
    p.select_option('#template','satb-open')
    p.select_option('#newmeter','3/4')
    p.fill('#bars','12')
    p.click('#createform [type=submit]')
    assert ev("notaWrite.editor.score.parts.length===4 && notaWrite.editor.score.parts[0].measures.length===12 && notaWrite.editor.score.scoreDef.meterCount===3 && !notaWrite.playback.playing")
    p.reload()
    p.wait_for_function("window.notaWrite")
    assert p.input_value('#title')=='Choir'
    p.click('#library')
    p.locator('#scorelist button',has_text='First study').click()
    assert ev("notaWrite.editor.score.parts[0].measures[0].voices[0].elements.length===1")
    p.click('#newscore')
    p.click('#newdialog [data-close]')
    assert p.input_value('#title')=='First study'
    print('New score, cancel and restore passed')
    p.click('#audio')
    p.click('#testaudio')
    assert peak()>.001
    p.select_option('#engine','media')
    p.click('#testaudio')
    p.wait_for_function("notaWrite.playback.media?.currentTime>.04")
    p.click('#sounddialog [data-close]')
    p.click('#play')
    p.wait_for_function("notaWrite.playback.playing && notaWrite.playback.media?.currentTime>.04")
    assert ev("""async()=>{const a=notaWrite.playback;
      const data=await (await fetch(a.mediaURL)).arrayBuffer();
      const samples=(await a.ctx.decodeAudioData(data)).getChannelData(0);
      return samples.some(x=>x>.01)}""")
    p.click('#play')
    p.reload()
    p.wait_for_function('window.notaWrite')
    assert ev("notaWrite.playback.engine==='media'")
    print('Media playback, WAV signal, stop and preferences passed')
    for width in (390,768,1024,1376):
        p.set_viewport_size({'width':width,'height':844})
        p.wait_for_timeout(140)
        assert ev('document.documentElement.scrollWidth<=innerWidth'),width
        p.click('#newscore')
        assert p.is_visible('#newdialog')
        p.click('#newdialog [data-close]')
    assert not errors,errors
    print('Responsive layouts passed')
    browser.close()
server.shutdown()
