// Checagem mínima do server.js:  node test.js
const assert = require('node:assert');
const { imageFromHtml, isDotfile } = require('./server.js');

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

console.log('ok — todos os checks passaram');
