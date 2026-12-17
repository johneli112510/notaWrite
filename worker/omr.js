// The service credential stays on the Worker. An independent owner-created
// access key gates both requests, including cold starts of the container.
const HOST='https://omr.eligioardales.app';
const LIMIT=12000000;
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(status,error)=>Response.json({error},{status,headers});

async function matches(key,value) {
  if(!value || value.length>512)return false;
  const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
  const [a,b]=await Promise.all([digest(key),digest(value)]);
  if(crypto.subtle.timingSafeEqual)return crypto.subtle.timingSafeEqual(a,b);
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
  return diff===0;
}

export async function omr(request,env,send=fetch) {
  const url=new URL(request.url);
  const check=url.pathname==='/api/omr/check';
  if(!check && url.pathname!=='/api/omr/recognize')return fail(404,'Unknown PDF endpoint.');
  if(request.method!=='POST')return fail(405,'POST required.');
  const origin=request.headers.get('origin');
  if(origin && origin!==url.origin)return fail(403,'Open PDF import from notaWrite.');
  const token=env.OMR_TOKEN || env.VG_OMR_TOKEN, key=env.NOTAWRITE_IMPORT_KEY;
  if(!token || !key || key===token || !/^[!-~]{16,512}$/.test(key))
    return fail(503,'Set OMR_TOKEN and a separate NOTAWRITE_IMPORT_KEY in the notaWrite Worker.');
  if(!await matches(key,request.headers.get('X-NotaWrite-Key')))
    return fail(401,'Check your notaWrite import key.');
  const auth={Authorization:'Bearer '+token};
  try {
    let body;
    if(!check) {
      if(request.headers.get('content-type')?.split(';')[0].toLowerCase()!=='application/pdf')
        return fail(415,'Select a PDF file.');
      const size=Number(request.headers.get('content-length'));
      if(!Number.isSafeInteger(size)||size<6||size>LIMIT)return fail(413,'PDF must be at most 12 MB.');
      body=await request.arrayBuffer();
      if(body.byteLength!==size || new TextDecoder().decode(body.slice(0,5))!=='%PDF-')
        return fail(400,'The file is not a valid PDF.');
      auth['Content-Type']='application/pdf';
    }
    const result=await send(HOST+(check?'/health':'/v1/recognize'),{
      method:check?'GET':'POST',headers:auth,body,redirect:'error',signal:request.signal
    });
    if(!result.ok) {
      const message={
        401:'The recognition server rejected the Worker token.',
        403:'The Worker cannot access the recognition server.',
        413:'The recognition server rejected the PDF size.',
        422:'No usable score was recognized. Try a clear, upright PDF of printed music.',
        429:'Recognition is busy. Wait a moment and retry.',
        503:'Recognition is starting or unavailable. Retry shortly.',
        504:'Recognition timed out. Try fewer pages.'
      }[result.status];
      return fail([413,422,429,503,504].includes(result.status)?result.status:502,
        message||'Recognition failed. Try a smaller PDF or check the service.');
    }
    if(check) {
      if((await result.text()).trim()!=='available')return fail(503,'Recognition is not configured on the server.');
      return Response.json({available:true},{headers});
    }
    const xml=await result.arrayBuffer();
    if(!xml.byteLength||xml.byteLength>10000000)return fail(502,'Missing or oversized MusicXML response.');
    return new Response(xml,{headers:{...headers,'Content-Type':'application/xml; charset=utf-8'}});
  } catch {
    return fail(502,'Could not reach the recognition server. Retry or test the connection.');
  }
}
