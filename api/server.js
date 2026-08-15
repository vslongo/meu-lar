'use strict';
/**
 * API do Nosso Lar — CRUD de itens com permissões por chave.
 * Zero dependências: node:http + fetch nativo (Node 18+).
 * Persistência: Firebase Realtime Database via REST.
 *
 * Rodar:  node api/server.js
 * Env:    MEULAR_API_KEYS, FIREBASE_DB_URL, FIREBASE_AUTH (opcional), PORT
 */
const http = require('node:http');

const DB_URL = (process.env.FIREBASE_DB_URL || 'https://nosso-lar-11d68-default-rtdb.firebaseio.com').replace(/\/$/, '');
const DB_AUTH = process.env.FIREBASE_AUTH || '';
const PORT = process.env.PORT || 3000;

/* ── Cômodos válidos (espelha ROOMS em js/app.js) ── */
const ROOM_IDS = ['sala', 'quarto', 'cozinha', 'banheiro', 'area-servico', 'home-office', 'area-externa', 'outros'];
const PRIORITIES = ['Alta', 'Média', 'Baixa'];
const SCOPES = ['read', 'create', 'edit', 'delete'];

/* ── Chaves de API ──
 * Formato: "chave:escopo,escopo; outra_chave:escopo"
 * Ex: MEULAR_API_KEYS="ml_live_abc:read,create,edit,delete; ml_ro_xyz:read"
 */
function parseKeys(raw) {
  const map = new Map();
  for (const entry of (raw || '').split(';')) {
    const [key, scopes] = entry.split(':');
    if (!key || !key.trim()) continue;
    map.set(key.trim(), (scopes || '').split(',').map(s => s.trim()).filter(s => SCOPES.includes(s)));
  }
  return map;
}
const KEYS = parseKeys(process.env.MEULAR_API_KEYS);

function keyFromHeaders(headers) {
  const bearer = /^Bearer\s+(.+)$/i.exec(headers.authorization || '');
  return (bearer ? bearer[1] : headers['x-api-key'] || '').trim();
}

/* ── Validação ── */
const FIELDS = ['url', 'name', 'price', 'room', 'priority', 'notes', 'purchased'];

function validate(body, { partial }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'corpo deve ser um objeto JSON' };
  const unknown = Object.keys(body).filter(k => !FIELDS.includes(k));
  if (unknown.length) return { error: `campos não permitidos: ${unknown.join(', ')}` };

  const out = {};
  const has = f => body[f] !== undefined;
  const required = partial ? [] : ['url', 'name', 'price', 'room'];
  const missing = required.filter(f => !has(f));
  if (missing.length) return { error: `campos obrigatórios ausentes: ${missing.join(', ')}` };
  if (partial && !Object.keys(body).length) return { error: 'informe ao menos um campo para editar' };

  if (has('url')) {
    if (typeof body.url !== 'string' || !/^https?:\/\//i.test(body.url)) return { error: 'url deve começar com http:// ou https://' };
    out.url = body.url.trim();
  }
  if (has('name')) {
    if (typeof body.name !== 'string' || !body.name.trim()) return { error: 'name deve ser texto não vazio' };
    out.name = body.name.trim().slice(0, 120);
  }
  if (has('price')) {
    if (typeof body.price !== 'number' || !Number.isFinite(body.price) || body.price < 0) return { error: 'price deve ser número >= 0 (em reais)' };
    out.price = Math.round(body.price * 100) / 100;
  }
  if (has('room')) {
    if (!ROOM_IDS.includes(body.room)) return { error: `room deve ser um de: ${ROOM_IDS.join(', ')}` };
    out.room = body.room;
  }
  if (has('priority')) {
    if (!PRIORITIES.includes(body.priority)) return { error: `priority deve ser um de: ${PRIORITIES.join(', ')}` };
    out.priority = body.priority;
  } else if (!partial) out.priority = 'Média';

  if (has('notes')) {
    if (typeof body.notes !== 'string') return { error: 'notes deve ser texto' };
    out.notes = body.notes.slice(0, 500);
  } else if (!partial) out.notes = '';

  if (has('purchased')) {
    if (typeof body.purchased !== 'boolean') return { error: 'purchased deve ser true ou false' };
    out.purchased = body.purchased;
  } else if (!partial) out.purchased = false;

  if (!partial) { out.image = ''; out.createdAt = Date.now(); }
  return { value: out };
}

/* ── Firebase REST ── */
function dbPath(casa, key) {
  const p = key ? `casas/${casa}/itens/${key}` : `casas/${casa}/itens`;
  return `${DB_URL}/${p}.json${DB_AUTH ? `?auth=${encodeURIComponent(DB_AUTH)}` : ''}`;
}
async function dbFetch(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`firebase ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

/* ── Handler ── */
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64 * 1024) throw new Error('corpo muito grande');
  }
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean); // ['v1','itens',key?]

  if (url.pathname === '/v1/health') return json(res, 200, { ok: true });
  if (parts[0] !== 'v1' || parts[1] !== 'itens' || parts.length > 3) return json(res, 404, { error: 'rota não encontrada' });

  const scopes = KEYS.get(keyFromHeaders(req.headers));
  if (!scopes) return json(res, 401, { error: 'chave de API inválida ou ausente' });

  const casa = (req.headers['x-casa-id'] || url.searchParams.get('casa') || '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(casa)) return json(res, 400, { error: 'informe o código da casa em X-Casa-Id (ou ?casa=)' });

  const key = parts[2];
  const need = { GET: 'read', POST: 'create', PATCH: 'edit', DELETE: 'delete' }[req.method];
  if (!need) return json(res, 405, { error: 'método não permitido' });
  if (!scopes.includes(need)) return json(res, 403, { error: `sua chave não tem a permissão "${need}"`, permissoes: scopes });
  const precisaId = req.method === 'PATCH' || req.method === 'DELETE';
  if (precisaId !== !!key) return json(res, 404, { error: 'rota não encontrada' });

  if (req.method === 'GET') {
    const data = await dbFetch(dbPath(casa));
    const itens = Object.entries(data || {}).map(([k, v]) => ({ id: k, ...v }));
    return json(res, 200, { total: itens.length, itens });
  }

  if (req.method === 'DELETE') {
    const atual = await dbFetch(dbPath(casa, key));
    if (atual === null) return json(res, 404, { error: 'item não encontrado' });
    await dbFetch(dbPath(casa, key), { method: 'DELETE' });
    return json(res, 200, { id: key, deletado: true });
  }

  const { error, value } = validate(await readBody(req), { partial: req.method === 'PATCH' });
  if (error) return json(res, 422, { error });

  if (req.method === 'POST') {
    const { name } = await dbFetch(dbPath(casa), { method: 'POST', body: JSON.stringify(value) });
    return json(res, 201, { id: name, ...value });
  }

  const atual = await dbFetch(dbPath(casa, key));
  if (atual === null) return json(res, 404, { error: 'item não encontrado' });
  await dbFetch(dbPath(casa, key), { method: 'PATCH', body: JSON.stringify(value) });
  return json(res, 200, { id: key, ...atual, ...value });
}

const server = http.createServer((req, res) => {
  // ponytail: CORS aberto — a casa já é o único segredo do app; restrinja se publicar
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'authorization, content-type, x-api-key, x-casa-id');
  res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  handle(req, res).catch(err => {
    const bad = err instanceof SyntaxError || /corpo muito grande/.test(err.message);
    json(res, bad ? 400 : 500, { error: bad ? 'JSON inválido no corpo da requisição' : err.message });
  });
});

if (require.main === module) {
  if (!KEYS.size) {
    console.error('Defina MEULAR_API_KEYS antes de subir a API. Ex:\n  MEULAR_API_KEYS="ml_live_xxx:read,create,edit,delete"');
    process.exit(1);
  }
  server.listen(PORT, () => console.log(`API do Nosso Lar em http://localhost:${PORT}/v1 — ${KEYS.size} chave(s) carregada(s)`));
}

module.exports = { parseKeys, validate, keyFromHeaders, ROOM_IDS, SCOPES };
