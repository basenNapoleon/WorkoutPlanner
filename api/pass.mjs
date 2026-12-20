/* Pass – synk-API (Vercel Function, inga beroenden)
 *
 * Lagring: Upstash Redis via Vercel Marketplace (REST-API:t anropas med fetch).
 * Två hashar: pass:templates och pass:sessions, fält = id, värde = JSON.
 * Löppass (styrka.runs) synkas inte.
 *
 * GET  /api/pass  -> { templates: {id: obj}, sessions: {id: obj} }
 * POST /api/pass  <- { put: { templates?: {id: obj}, sessions?: {id: obj} },
 *                      del: { templates?: [id], sessions?: [id] } }
 *                 -> { ok: true }
 *
 * Alla anrop kräver  Authorization: Bearer <PASS_SYNC_TOKEN>.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

const COLL = { templates: 'pass:templates', sessions: 'pass:sessions' };

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

function authorized(request) {
  const secret = process.env.PASS_SYNC_TOKEN;
  if (!secret) return false;
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}

async function redis(path, commands) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Redis saknas (KV_REST_API_URL/KV_REST_API_TOKEN)');
  const res = await fetch(url.replace(/\/$/, '') + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  const out = await res.json();
  if (!res.ok || !Array.isArray(out)) throw new Error('Redis: ' + (out && out.error || res.status));
  const err = out.find((r) => r && r.error);
  if (err) throw new Error('Redis: ' + err.error);
  return out.map((r) => r.result);
}

// HGETALL kommer som platt lista [fält, värde, fält, värde, ...]
function hashToObject(flat) {
  const obj = {};
  for (let i = 0; i + 1 < (flat || []).length; i += 2) obj[flat[i]] = JSON.parse(flat[i + 1]);
  return obj;
}

async function readAll() {
  const [t, s] = await redis('/pipeline', [
    ['HGETALL', COLL.templates],
    ['HGETALL', COLL.sessions],
  ]);
  return { templates: hashToObject(t), sessions: hashToObject(s) };
}

async function write(body) {
  const cmds = [];
  for (const name of Object.keys(COLL)) {
    const put = (body.put && body.put[name]) || {};
    const del = (body.del && body.del[name]) || [];
    if (typeof put !== 'object' || Array.isArray(put) || !Array.isArray(del)) throw new TypeError(name);
    const fields = [];
    for (const [id, item] of Object.entries(put)) {
      if (!item || typeof item !== 'object' || item.id !== id) throw new TypeError(name + ': ' + id);
      fields.push(id, JSON.stringify(item));
    }
    if (fields.length) cmds.push(['HSET', COLL[name], ...fields]);
    if (del.length) cmds.push(['HDEL', COLL[name], ...del.map(String)]);
  }
  if (cmds.length) await redis('/multi-exec', cmds);
}

export default {
  async fetch(request) {
    if (!authorized(request)) return json(401, { error: 'Fel eller saknad token' });
    try {
      if (request.method === 'GET') return json(200, await readAll());
      if (request.method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return json(400, { error: 'Ogiltig JSON' }); }
        try { await write(body || {}); } catch (e) {
          if (e instanceof TypeError) return json(400, { error: 'Ogiltig data: ' + e.message });
          throw e;
        }
        return json(200, { ok: true });
      }
      return json(405, { error: 'Bara GET och POST' });
    } catch (e) {
      console.error(e);
      return json(500, { error: 'Serverfel' });
    }
  },
};
