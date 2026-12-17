import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../worker/index.js';
import {omr} from '../worker/omr.js';

const token='test-' + crypto.randomUUID(), key=crypto.randomUUID();
const env={OMR_TOKEN:token,NOTAWRITE_IMPORT_KEY:key};
const pdf=readFileSync(new URL('./fixtures/OMR-16-notes.pdf',import.meta.url));
function request(path='recognize',body=pdf,access=key,extra={}) {
  return new Request('https://example.test/api/omr/'+path,{method:'POST',body,
    headers:{'x-notawrite-key':access,'content-type':'application/pdf','content-length':String(body?.length||0),...extra}});
}
let calls=0;
const xml='<score-partwise/>';
async function upstream(url,options) {
  calls++;
  assert.equal(options.redirect,'error');
  assert.equal(options.headers.Authorization,'Bearer '+token);
  assert.ok(!JSON.stringify(options.headers).includes(key));
  if(url==='https://omr.eligioardales.app/health') {
    assert.equal(options.method,'GET');
    assert.equal(options.body,undefined);
    return new Response('available');
  }
  assert.equal(url,'https://omr.eligioardales.app/v1/recognize');
  assert.equal(options.headers['Content-Type'],'application/pdf');
  assert.equal(options.method,'POST');
  assert.deepEqual(Buffer.from(options.body),pdf);
  return new Response(xml);
}
assert.equal((await worker.fetch(request(),{})).status,503);
assert.equal((await omr(request('recognize',pdf,'wrong'),env,upstream)).status,401);
assert.equal((await omr(request('recognize',pdf,key,{origin:'https://foreign.test'}),env,upstream)).status,403);
assert.equal((await omr(request('recognize',Buffer.from('invalid')),env,upstream)).status,400);
assert.equal((await omr(request('recognize',pdf,key,{'content-length':'12000001'}),env,upstream)).status,413);
assert.equal((await omr(request('recognize',pdf,key,{'content-type':'text/plain'}),env,upstream)).status,415);
assert.equal(calls,0);
const health=await omr(request('check',null),env,upstream);
assert.equal((await health.json()).available,true);
const out=await omr(request(),env,upstream);
assert.equal(await out.text(),xml);
assert.match(out.headers.get('cache-control'),/no-store/);
assert.equal(calls,2);
for(const status of [401,413,422,429,503,504]) {
  const res=await omr(request(),env,async()=>new Response(token,{status}));
  assert.equal(res.status,status===401?502:status);
  assert.ok(!(await res.text()).includes(token));
}
console.log('Worker checks passed with simulated upstream');
