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
    p.click('#newscore')
    p.fill('#newtitle','Evening Hymn')
    p.select_option('#template','satb-open')
    p.fill('#bars','4')
    p.click('#createform button[type=submit]')
    ev("""async()=>{
        const S=await import('/js/model/score.js'), e=notaWrite.editor;
        window.ed=e; window.player=notaWrite.playback;
        const lines=['e4g4a4g4f4a4g4f4e4g4f4d4e4d4c4c4',
        'c4e4f4e4c4f4e4d4c4e4d4b3c4b3c4c4',
        'g4c5c5c5a4c5c5a4g4c5a4g4g4g4e4e4',
        'c3c3f3c3f3f3c3d3c3c3d3g2c3g2c3c3'];
        e.score.parts.forEach((part,i)=>part.measures.forEach((bar,k)=>{
         for(let j=0;j<4;j++){
           const at=k*8+j*2;
           bar.voices[0].elements.push(S.makeNote({pname:lines[i][at],oct:+lines[i][at+1],dur:4}));
         }
        }));
        e.score.scoreDef.tempo=180;
        e.activePartId=e.score.parts[2].id;
        e.render();
        window.heard=[];
        const voice=player.voice.bind(player);
        player.voice=(...args)=>{heard.push(args);return voice(...args)};
    }""")
    score=ev('ed.score')
    p.click('#practice')
    p.fill('#firstbar','3')
    p.fill('#lastbar','2')
    p.click('#startpractice')
    assert 'Last bar' in p.inner_text('#passage .problem')
    p.fill('#firstbar','2')
    p.select_option('#rate','.75')
    p.click('#focuspart')
    assert ev("Array.from(document.querySelectorAll('.mixrow input'),el=>el.value)")==['25','25','100','25']
    p.get_by_role('button',name='Solo Tenor').click()
    p.click('#startpractice')
    p.wait_for_selector('#practicebar')
    assert ev('heard[0][0]===57 && player.soundingIds.size===4')
    assert ev('player.speed===.75 && Math.abs(player.period-1.778)<.01')
    p.wait_for_function('heard.length>=6')
    assert ev('Math.abs(heard[4][1]-heard[0][1]-player.period)<.0001')
    p.click('#endpractice')
    assert ev('!player.playing && !player.nodes.size')
    assert ev('ed.score')==score
    print('Live loop, SATB octave, range, speed, isolation, focus and stop passed')
    p.click('#audio')
    p.select_option('#engine','media')
    p.click('#sounddialog [data-close]')
    p.click('#practice')
    p.click('#allparts')
    p.get_by_role('button',name='Mute Soprano').click()
    p.select_option('#rate','1.5')
    p.click('#startpractice')
    p.wait_for_function('player.media?.currentTime>.42')
    assert ev('player.media.loop && Math.abs(player.media.duration-.889)<.01 && player.soundingIds.size===12')
    p.wait_for_function('player.media.currentTime<.3')
    p.click('#reconfigure')
    p.uncheck('#cycle')
    p.click('#startpractice')
    p.wait_for_selector('#practicebar')
    p.wait_for_function('!player.playing')
    assert ev('ed.score')==score
    print('Compatibility repeat, mute, one pass and automatic stop passed')
    p.click('#practice')
    for w in (390,768,1024,1376):
        p.set_viewport_size({'width':w,'height':844})
        assert ev("document.querySelector('#rehearsal').scrollWidth<=document.querySelector('#rehearsal').clientWidth"),w
    p.keyboard.press('Escape')
    p.click('#library')
    p.click('#example')
    assert p.is_visible('#rehearsal')
    assert ev("ed.score.title==='Evening Light' && ed.score.parts[0].measures.length===8")
    p.fill('#firstbar','4')
    p.fill('#lastbar','4')
    p.click('#startpractice')
    p.wait_for_function('player.playing')
    assert ev('player.soundingIds.size===12 && Math.abs(player.period-240/88)<.005')
    p.click('#endpractice')
    p.click('#library')
    p.locator('#scorelist button',has_text='Evening Hymn').click()
    assert ev('ed.score')==score
    print('Example, full trailing rest and original score recovery passed')
    assert not errors,errors
    print('Practice layout passed')
    browser.close()
server.shutdown()
