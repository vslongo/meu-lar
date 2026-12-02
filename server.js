'use strict';
/* Backend mínimo do Nosso Lar: serve os arquivos estáticos e resolve a imagem
   dos produtos do lado do servidor (sem CORS, com User-Agent de navegador).
   Rodar:  node --env-file=.env server.js   */

const http = require('node:http');
const fs   = require('node:fs');
const path = require('node:path');

const PORT = process.env.PORT || 3000;

const UA = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
  'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

const BAD_IMG = /sprite|logo|icon|avatar|placeholder|pixel|\.svg(\?|$)/i;
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

async function getHtml(url) {
  const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(15000) });
  return r.ok ? r.text() : '';
}

/* ── imagem a partir da página do produto ── */
function imageFromHtml(html, base) {
  const abs = u => { try { return new URL(u, base).href; } catch { return u; } };

  const og = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*content=["']([^"']+)["']/i)
          || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
  if (og && !BAD_IMG.test(og[1])) return abs(og[1]);

  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const found = JSON.stringify(safeJson(m[1])).match(/"image":\s*(?:"([^"]+)"|\[\s*"([^"]+)")/);
    const url = found && (found[1] || found[2]);
    if (url && /^https?:/.test(url) && !BAD_IMG.test(url)) return abs(url);
  }

  const img = [...html.matchAll(/<img[^>]+(?:data-src|data-zoom|src)=["']([^"']+)["']/gi)]
    .map(m => m[1]).find(u => /^(https?:|\/\/)/.test(u) && !BAD_IMG.test(u));
  return img ? abs(img) : '';
}

const isDotfile = rel => /(^|[/\\])\./.test(rel);

function safeJson(s) { try { return JSON.parse(s); } catch { return {}; } }

/* ── busca fotos do MESMO produto em outra fonte (quando a loja bloqueia) ──
   Devolve uma lista, não uma foto: metade das URLs de busca bloqueia hotlink, e
   quem chama precisa poder tentar a seguinte — ou deixar a pessoa trocar. */
const bingURL = q => `https://www.bing.com/images/async?q=${encodeURIComponent(q)}&first=1&count=35&mmasync=1`;

function bingCandidates(html, q, n = 6) {
  const words = norm(q).split(/\s+/).filter(w => w.length > 3);
  const cands = [];
  for (const m of html.matchAll(/m="(\{&quot;[\s\S]*?&quot;\})"/g)) {
    const j = safeJson(m[1].replace(/&quot;/g, '"'));
    if (j.murl && !BAD_IMG.test(j.murl)) cands.push({ url: j.murl, title: norm(j.t) });
  }
  // ponytail: estrito de propósito — o Bing mistura anúncio no topo e, de vez em
  // quando, devolve resultado de outra busca. Só passa a foto cujo título bate 2
  // palavras do nome; foto errada no card é pior que card sem foto.
  const need = Math.min(2, words.length);
  const hits = cands.filter(c => words.filter(w => c.title.includes(w)).length >= need);
  return [...new Set(hits.map(c => c.url))].slice(0, n);
}

async function searchImages(q, n = 6) {
  if (!q || q.length < 4) return [];

  // Google Custom Search se as chaves existirem no .env; senão, raspa o Bing.
  const { GOOGLE_CSE_KEY: key, GOOGLE_CSE_CX: cx } = process.env;
  if (key && cx) {
    const r = await fetch(`https://www.googleapis.com/customsearch/v1?key=${key}&cx=${cx}&searchType=image&num=${n}&q=${encodeURIComponent(q)}`,
      { signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    const urls = (j.items || []).map(i => i.link).filter(u => u && !BAD_IMG.test(u));
    if (urls.length) return urls.slice(0, n);
  }

  // ponytail: /images/async, não /images/search — a página normal, raspada sem
  // cookie, de vez em quando devolve o resultado de outra busca ("panelas" virava
  // "jogos online"); a async responde a consulta certa.
  const html = await getHtml(bingURL(q)).catch(() => '');
  return html ? bingCandidates(html, q, n) : [];
}

const searchImage = async q => (await searchImages(q, 1))[0] || '';

/* ── HTTP ── */
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.ico':'image/x-icon' };

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);

  if (u.pathname === '/api/preview') {
    const target = u.searchParams.get('url') || '';
    if (!/^https?:\/\//i.test(target)) return json(res, 400, { error: 'url inválida' });
    try {
      const html  = await getHtml(target);
      const title = (html.match(/<meta[^>]+og:title[^>]*content=["']([^"']+)["']/i) || html.match(/<title>([^<]*)/i) || [])[1] || '';
      let image   = imageFromHtml(html, target);
      let images  = [];
      if (!image) {
        // a loja não entregou foto: procura o mesmo produto em outra fonte
        images = await searchImages(title.trim().split(/\s+/).length >= 3 ? title : (u.searchParams.get('q') || ''));
        image  = images[0] || '';
      }
      return json(res, 200, { image, images, title });
    } catch (e) { return json(res, 200, { image: '', title: '', error: String(e.message || e) }); }
  }

  if (u.pathname === '/api/image') {
    try {
      const images = await searchImages(u.searchParams.get('q') || '');
      return json(res, 200, { image: images[0] || '', images });
    }
    catch (e) { return json(res, 200, { image: '', images: [], error: String(e.message || e) }); }
  }

  // estáticos
  const rel  = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname).slice(1);
  const file = path.join(__dirname, rel);
  // nada de dotfile (.env, .git) nem de sair da pasta do projeto
  if (isDotfile(rel) || !file.startsWith(__dirname + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); return res.end('não encontrado');
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

if (require.main === module) server.listen(PORT, () => console.log(`Nosso Lar em http://localhost:${PORT}`));
module.exports = { server, imageFromHtml, searchImage, searchImages, bingCandidates, isDotfile };
