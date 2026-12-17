"""Local browser tests. No document or credential is sent to an external service."""
import os, threading, time, http.server
from pathlib import Path
from playwright.sync_api import sync_playwright
os.chdir(Path(__file__).resolve().parents[1]/'public')
pdf=Path('../test/fixtures/OMR-16-notes.pdf').read_bytes()
def fixture():
    bars=[]
    for i in range(4):
        notes=''
        for staff,octave in [(1,4),(2,3)]:
            for step in ('CE','DF','EG','CA')[i]:
                notes+=f'<note><pitch><step>{step}</step><octave>{octave}</octave></pitch><duration>2</duration><voice>{staff}</voice><type>half</type><staff>{staff}</staff></note>'
            if staff==1:notes+='<backup><duration>4</duration></backup>'
        bars.append(f'<measure number="{i+1}"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>{notes}</measure>')
    return '<score-partwise><work><work-title>Piano study</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'+''.join(bars)+'</part></score-partwise>'
mode='ok'
uploads=[]
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        body=self.rfile.read(int(self.headers.get('Content-Length',0)))
        code=200
        if self.headers.get('X-NotaWrite-Key')!='local-test-value':
            code=401; response='{"error":"Check your key"}'
        elif self.path=='/api/omr/check':
            assert not body
            response='{"available":true}'
        else:
            assert self.path=='/api/omr/recognize'
            uploads.append(body)
            assert body==pdf
            if mode=='invalid':response='<invalid'
            elif mode=='empty':response='<score-partwise><part id="P1"><measure/></part></score-partwise>'
            elif mode=='failed':code=422;response='{"error":"Use a clearer PDF"}'
            else:
                if mode=='slow':time.sleep(.8)
                response=fixture()
        self.send_response(code)
        self.end_headers()
        try:self.wfile.write(response.encode())
        except (BrokenPipeError,ConnectionResetError):pass

server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    p=b.new_page(viewport={'width':1180,'height':860})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(7000)
    p.goto(f'http://localhost:{server.server_port}/')
    p.wait_for_function('window.notaWrite')
    ev=p.evaluate
    p.fill('#title','Unfinished song')
    p.press('#title','Tab')
    p.click('#pianobutton')
    p.click('#write')
    p.get_by_role('button',name='Piano C4',exact=True).click()
    original=ev('notaWrite.editor.score')
    p.click('#closekeys')
    def openpdf():
        p.click('#library')
        p.click('#drafts .pdfopen')
        p.set_input_files('#pdfinput','../test/fixtures/OMR-16-notes.pdf')
        p.fill('#pdfkey','local-test-value')
    openpdf()
    p.click('#pdfcheck')
    p.wait_for_function("document.querySelector('#pdfstate').textContent.includes('Connected')")
    assert not uploads
    p.set_input_files('#pdfinput',{'name':'fake.pdf','mimeType':'application/pdf','buffer':b'not a pdf'})
    p.click('#recognizepdf')
    p.wait_for_selector('#pdfdialog .problem:not(:empty)')
    assert not uploads
    p.set_input_files('#pdfinput','../test/fixtures/OMR-16-notes.pdf')
    for mode in ['failed','empty','invalid']:
        p.click('#recognizepdf')
        p.wait_for_selector('#pdfdialog .problem:not(:empty)')
        assert ev('notaWrite.editor.score')==original
    mode='slow'
    p.click('#recognizepdf')
    p.click('#pdfcancel')
    p.wait_for_timeout(1000)
    assert p.is_hidden('#pdfresult')
    assert ev('notaWrite.editor.score')==original
    print('Health, input validation, server failures, empty output and cancellation passed')
    mode='ok'
    p.click('#recognizepdf')
    p.wait_for_selector('#pdfresult')
    p.wait_for_function("document.querySelector('#pdfpreview img').naturalWidth>0")
    assert p.inner_text('#pdfsummary')=='16 pitched notes · 2 staves · 4 bars'
    assert ev('notaWrite.editor.score')==original
    assert not p.input_value('#pdfkey')
    if os.getenv('CAPTURE'):p.screenshot(path='/tmp/notaWrite-0.9.0-Preview.png')
    p.click('#pdfcancel')
    assert ev('notaWrite.editor.score')==original
    openpdf()
    p.click('#recognizepdf')
    p.wait_for_selector('#pdfresult')
    with p.expect_download() as d: p.click('#pdfxml')
    assert d.value.path().read_text()==fixture()
    p.fill('#pdftitleinput','Editable copy')
    p.click('#openpdfscore')
    assert p.input_value('#title')=='Editable copy'
    assert ev("notaWrite.editor.score.parts[1].clef==='bass' && notaWrite.editor.score.parts[0].clef==='treble'")
    assert ev("notaWrite.editor.engraver.timemap.some(t=>t.on?.length)")
    assert 'local-test-value' not in ev('JSON.stringify(localStorage)')
    p.click('#library')
    p.locator('#scorelist button',has_text='Unfinished song').click()
    assert ev('notaWrite.editor.score')==original
    assert not errors,errors
    print('Preview, original MusicXML download, grand staff, playback map and recovery passed')
    b.close()
server.shutdown()
