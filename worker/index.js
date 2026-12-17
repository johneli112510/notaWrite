import { omr } from './omr.js';
// notaWrite API. Static assets are served by the assets binding before this
// runs; only /api/* reaches here, so the Worker never parses notation - it
// stores bytes in R2 and keeps an index in D1.

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const bad = (message, status = 400) => json({ error: message }, status);

// Phase one identity: a per-device id the client generates and keeps.
// Swap this for real auth when the app has more than one user.
function deviceOf(request) {
  const id = request.headers.get('x-device-id');
  if (!id || id.length < 8 || id.length > 128) return null;
  return id;
}

function scoreKey(device, id) {
  return `scores/${device}/${id}/doc.json`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    }

    if (path === '/api/health') {
      return json({ ok: true, now: Date.now() });
    }

    // Which build is live. Public, and deliberately before the device check:
    // it says nothing about anybody and is the first thing to look at when
    // the iPad seems to be showing something stale.
    if (path === '/api/version') {
      const v = env.CF_VERSION_METADATA || {};
      return new Response(JSON.stringify({
        // Short enough to read off a screen, long enough to be unique.
        build: v.id ? String(v.id).slice(0, 8) : 'dev',
        tag: v.tag || null,
        deployed: v.timestamp || null,
      }), { headers: { ...JSON_HEADERS, 'cache-control': 'no-store' } });
    }

    if (path.startsWith('/api/omr/')) return omr(request,env);

    const device = deviceOf(request);
    if (!device) return bad('Missing x-device-id header', 401);

    try {
      if (path === '/api/scores' && request.method === 'GET') return listScores(env, device);
      if (path === '/api/scores' && request.method === 'POST') return saveScore(request, env, device);

      const match = path.match(/^\/api\/scores\/([\w.-]{1,128})$/);
      if (match) {
        if (request.method === 'GET') return getScore(env, device, match[1]);
        if (request.method === 'DELETE') return deleteScore(env, device, match[1]);
      }

      return bad('Not found', 404);
    } catch (err) {
      return bad(`Server error: ${err.message}`, 500);
    }
  },
};

async function listScores(env, device) {
  if (!env.DB) return json({ scores: [] });
  const { results } = await env.DB
    .prepare('SELECT id, title, created, updated FROM scores WHERE device = ? ORDER BY updated DESC LIMIT 100')
    .bind(device)
    .all();
  return json({ scores: results || [] });
}

async function saveScore(request, env, device) {
  const body = await request.json().catch(() => null);
  if (!body || !body.score || !body.id) return bad('Expected { id, title, score }');
  if (!/^[\w.-]{1,128}$/.test(body.id)) return bad('Bad score id');

  const title = String(body.title || 'Untitled').slice(0, 200);
  const payload = JSON.stringify(body.score);
  if (payload.length > 8_000_000) return bad('Score is too large', 413);

  // Without a bucket there is nowhere to put it, and saying "saved" would be
  // a lie the client has no way to catch.
  if (!env.MEDIA) {
    return bad('Cloud save is not set up on this deployment. Run ./setup.sh.', 503);
  }

  const now = Date.now();
  const key = scoreKey(device, body.id);

  await env.MEDIA.put(key, payload, {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });

  if (env.DB) {
    await env.DB
      .prepare(`INSERT INTO scores (id, device, title, r2_key, created, updated)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated = excluded.updated`)
      .bind(body.id, device, title, key, now, now)
      .run();
  }

  return json({ ok: true, id: body.id, updated: now });
}

async function getScore(env, device, id) {
  if (!env.MEDIA) return bad('Storage not configured', 503);
  const object = await env.MEDIA.get(scoreKey(device, id));
  if (!object) return bad('No such score', 404);
  return new Response(object.body, { headers: JSON_HEADERS });
}

async function deleteScore(env, device, id) {
  if (env.MEDIA) await env.MEDIA.delete(scoreKey(device, id));
  if (env.DB) await env.DB.prepare('DELETE FROM scores WHERE id = ? AND device = ?').bind(id, device).run();
  return json({ ok: true });
}
