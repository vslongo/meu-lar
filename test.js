// Checagem mínima do server.js:  node test.js
const assert = require('node:assert');
const { imageFromHtml, bingCandidates, isDotfile } = require('./server.js');

const base = 'https://loja.com.br/produto/1';

assert.equal(
  imageFromHtml('<meta property="og:image" content="/img/geladeira.jpg">', base),
  'https://loja.com.br/img/geladeira.jpg', 'og:image relativo vira absoluto');

assert.equal(
  imageFromHtml('<meta property="og:image" content="https://cdn.com/logo.png"><script type="application/ld+json">{"@type":"Product","image":["https://cdn.com/foto.jpg"]}</script>', base),
  'https://cdn.com/foto.jpg', 'logo é descartado e cai no JSON-LD');

assert.equal(
  imageFromHtml('<img src="/sprite.png"><img data-src="https://cdn.com/produto.webp">', base),
  'https://cdn.com/produto.webp', 'ultimo recurso: <img> com data-src, pulando sprite');

assert.equal(imageFromHtml('<html><body>nada aqui</body></html>', base), '', 'sem imagem = string vazia');

assert.ok(isDotfile('.env') && isDotfile('sub/.git/config'), 'dotfile bloqueado');
assert.ok(!isDotfile('js/app.js'), 'arquivo normal liberado');

/* ── ranking das fotos vindas da busca (o que resolve "produto sem imagem") ── */
const bing = m => m.map(([url, t]) =>
  `<a m="{&quot;murl&quot;:&quot;${url}&quot;,&quot;t&quot;:&quot;${t}&quot;}">`).join('');

const cands = bingCandidates(bing([
  ['https://cdn.com/aleatorio.jpg', 'oferta imperdível'],
  ['https://cdn.com/logo.png',      'geladeira brastemp frost free'],
  ['https://cdn.com/certa.jpg',     'Geladeira Brastemp Frost Free 375L'],
]), 'geladeira brastemp frost free 375l');

assert.deepEqual(cands, ['https://cdn.com/certa.jpg'],
  'passa só a foto cujo título bate o nome; logo e resultado aleatório ficam fora');

assert.deepEqual(bingCandidates('<html>nada</html>', 'sofá retrátil'), [],
  'página sem candidato = lista vazia');

console.log('ok — todos os checks passaram');
