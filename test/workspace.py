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
    p.wait_for_function("!!window.notaWrite")
    ev=p.evaluate
    p.click('#newscore')
    p.fill('#newtitle','Keyboard study')
    p.select_option('#template','piano')
    p.click('#createform button[type=submit]')
    ev('window.ed=notaWrite.editor;true')
    original=ev('ed.score')
    p.click('#pianobutton')
    def play(note):
        p.get_by_role('button',name='Piano '+note,exact=True).click()
    play('C4')
    assert ev('ed.score')==original
    p.wait_for_function('notaWrite.playback.nodes.size>0')
    p.click('#write')
    play('C4')
    assert ev('ed.score.parts[0].measures[0].voices[0].elements.length')==1
    assert 'C4' in p.inner_text('#selectioninfo')
    p.click('#nextnote')
    p.click('[data-dur="8"]')
    play('D♯4')
    assert ev('ed.score.parts[0].measures[0].voices[0].elements.map(n=>n.dur)')==[4,8]
    assert ev('ed.score.parts[0].measures[0].voices[0].elements[1].accid')=='s'
    assert p.inner_text('#beatcount')=='1.5 / 4 beats'
    print('Listen, write, sharp, next note and beat counter passed')
    p.click('#location')
    p.select_option('#jumpstaff',index=1)
    p.fill('#jumpbar','3')
    p.click('#jumpto .btn--primary')
    play('E3')
    assert ev("ed.score.parts[1].measures[2].voices[0].elements[0].pname==='e'")
    p.click('#playhere')
    p.wait_for_function('notaWrite.playback.playing && notaWrite.playback.offsetMs>0')
    p.click('#play')
    p.click('#sizeUp')
    assert p.inner_text('#sizeReset')=='120%'
    p.click('#sizeReset')
    p.click('#undo')
    assert ev('ed.score.parts[1].measures[2].voices[0].elements.length')==0
    p.click('#redo')
    assert ev('ed.score.parts[1].measures[2].voices[0].elements.length')==1
    print('Staff, bar jump, playback offset, zoom and undo passed')
    p.click('#pencil')
    p.wait_for_selector('.ink.is-on')
    assert not p.is_visible('#pianobox')
    p.click('#pianobutton')
    assert not p.is_visible('.ink')
    p.click('#library')
    p.fill('#findscore','keyboard')
    assert p.locator('#scorelist button:visible').count()==1
    p.fill('#findscore','xyz')
    assert p.is_visible('#nomatches')
    p.keyboard.press('Escape')
    for w in (390,768,1024,1376):
        p.set_viewport_size({'width':w,'height':844})
        p.wait_for_timeout(150)
        assert ev('document.documentElement.scrollWidth<=innerWidth'),w
        assert ev("document.querySelector('#sheet').clientHeight>150")
    assert not errors,errors
    print('Mode switching, search and four viewport checks passed')
    browser.close()
server.shutdown()
