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

/* ── busca no Buscapé: a escolha da foto por comparação de nome ── */
const Buscape = require('./js/buscape.js');
const hit = (nome, n = nome) => ({ nome, foto: `https://img.com/${encodeURIComponent(n)}.jpg`, url: `https://b.com/${encodeURIComponent(n)}` });
const nomes = (pedido, link, ...titulos) => Buscape.fotos(pedido, link, titulos.map(t => hit(t))).map(h => h.nome);

assert.deepEqual(nomes('Liquidificador Ninja', '', 'Liquidificador Mondial 1000W', 'Boneco Tartaruga Ninja'), [],
  'metade do nome não basta: sem foto é melhor que foto errada');
assert.deepEqual(nomes('Sofá retrátil Baden', '', 'Capa para sofá retrátil Baden', 'Sofa Retratil Mobly Baden'), ['Sofa Retratil Mobly Baden'],
  'acessório fica fora e acento não atrapalha');
assert.deepEqual(nomes('robo', 'https://www.loja.com/xiaomi-robot-vacuum-h50-pro/p/1', 'Xiaomi Robot Vacuum H40', 'Xiaomi Robot Vacuum H50 Pro')[0], 'Xiaomi Robot Vacuum H50 Pro',
  'o modelo que está no link vem primeiro');
const pagina = hits => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { initialReduxState: { hits: { hits } } } })}</script>`;
assert.deepEqual(Buscape.ler(pagina([{ name: 'a', image: 'https://i.zst.com.br/thumbs/51/indsp.gif' }, { name: 'b', image: 'https://i.zst.com.br/x_300_300.jpg' }])).map(h => h.foto),
  ['', 'https://i.zst.com.br/x_600_600.jpg'], 'a figura de "sem imagem" não conta como foto');
assert.equal(Buscape.ler('<html>bloqueado</html>'), null, 'página sem os dados não é "nada encontrado"');

/* ── auxiliar de compras: o que vai para o banco ── */
const { montar, precisaFoto, assinatura, renovar } = require('./auxiliar/compras.js');
const agora = Date.UTC(2026, 11, 28, 12), oferta = preco => ({ nome: 'Geladeira X', preco, loja: 'Loja', url: 'https://b.com/1' });
const estado = {
  precos: [{ key: 'a', nome: 'Geladeira X', hits: [oferta(850)] }, { key: 'b', nome: 'Fogão', hits: [oferta(100)] }, { key: 'c', nome: 'Mesa', hits: null }],
  fotos: [{ key: 'a', nome: 'Geladeira X', atual: 'https://img.com/auto.jpg', hits: [hit('certa')] }, { key: 'd', nome: 'Cama', atual: 'https://img.com/1.jpg', hits: [hit('outra')] }],
};
const casa = {
  itens: { a: { name: 'Geladeira X', price: 1000, image: 'https://img.com/auto.jpg', fotoAuto: true }, b: { name: 'Fogão', price: 1000 }, c: { name: 'Mesa', price: 5 },
    d: { name: 'Cama', price: 10, image: 'https://img.com/da-pessoa.jpg' } },
  avisos: { u1: 'a@b.com', u2: 'isto não é e-mail' },
};
const r1 = montar(estado, { ofertas: [{ item: 1, oferta: 1, recomendacao: 'ok' }, { item: 2, oferta: 1 }, { item: 9, oferta: 1 }], fotos: [{ foto: 1, escolha: 1 }, { foto: 2, escolha: 1 }] }, casa, agora);
assert.equal(r1.patch['itens/a/oferta'].desconto, 15);
assert.equal(r1.patch['itens/a/oferta'].boa, true, '15% abaixo da lista é promoção');
assert.equal(r1.patch['itens/b/oferta'].boa, false, '90% de desconto é anúncio errado');
assert.ok(!('itens/c/oferta' in r1.patch), 'busca que falhou não apaga a oferta que já estava lá');
assert.equal(r1.patch['precos/a/2026-12-28'], 850);
assert.deepEqual([r1.emails, r1.avisar.map(o => o.key)], [['a@b.com'], ['a']]);
assert.equal(r1.patch['itens/a/image'], 'https://img.com/certa.jpg');
assert.ok(!('itens/d/image' in r1.patch), 'foto trocada pela pessoa não é mexida');

const avisada = montar(estado, { ofertas: [{ item: 1, oferta: 1 }] }, { ...casa, avisados: { a: { preco: 850, em: agora - 86400000 } } }, agora);
assert.equal(avisada.avisar.length, 0, 'não repete o aviso do mesmo preço');
assert.equal(montar(estado, { fotos: [{ foto: 1, escolha: 0 }] }, casa, agora).patch['itens/a/image'], '', 'nenhuma serve: tira a foto errada');
assert.deepEqual(montar(estado, { ofertas: [{ item: 1, oferta: 1 }] }, { itens: {} }, agora).patch, {}, 'item excluído não volta como card fantasma');
assert.ok(precisaFoto({ name: 'x' }, agora) && !precisaFoto({ name: 'x', image: 'y' }, agora) && !precisaFoto({ name: 'x', fotoClaudeEm: agora - 1000 }, agora));

/* ── de hora em hora: só chama o Claude quando algo muda ── */
const x1 = { key: 'a', nome: 'Geladeira X', preco: 1000, obs: '', link: '', hits: [oferta(850), oferta(900)] };
const sig = assinatura(x1, '2026-12-28');
assert.equal(assinatura({ ...x1, hits: [oferta(900), oferta(850)] }, '2026-12-28'), sig, 'só a ordem mudou: é a mesma coisa');
assert.notEqual(assinatura({ ...x1, hits: [oferta(849), oferta(900)] }, '2026-12-28'), sig, 'preço novo chama o Claude');
assert.notEqual(assinatura({ ...x1, preco: 900 }, '2026-12-28'), sig, 'preço da lista editado chama o Claude');
assert.notEqual(assinatura(x1, '2026-12-29'), sig, 'revê tudo uma vez por dia');
assert.deepEqual(renovar([x1, { key: 'b', nome: 'Fogão' }, { key: 'z', nome: 'Excluído' }], { itens: { a: { name: 'Geladeira X', oferta: { preco: 850 } }, b: { name: 'Fogão' } } }, 7),
  { 'itens/a/oferta/em': 7 }, 'só renova oferta que existe, de item que ainda está na lista');

const dias = { '2026-12-23': 950, '2026-12-24': 950, '2026-12-25': 950, '2026-12-26': 950, '2026-12-27': 900 };
const as15h = deHoje => montar(estado, { ofertas: [{ item: 1, oferta: 1 }] }, { ...casa, precos: { a: { ...dias, '2026-12-28': deHoje } } }, agora);
assert.equal(as15h(850).patch['itens/a/oferta'].menor, true, 'o mesmo preço mais tarde continua sendo o menor');
assert.equal(as15h(800).patch['itens/a/oferta'].menor, false, 'já esteve mais barato hoje');
assert.equal(as15h(800).patch['precos/a/2026-12-28'], 800, 'o histórico guarda o menor preço do dia');

const comOferta = o => montar(estado, { ofertas: [{ item: 1, oferta: 1 }] }, { itens: { a: { ...casa.itens.a, oferta: o } } }, agora).novas.length;
assert.deepEqual([comOferta(undefined), comOferta({ boa: true, preco: 850 }), comOferta({ boa: false, preco: 990 }), comOferta({ boa: true, preco: 900 })], [1, 0, 1, 1],
  'só é promoção nova quando aparece ou cai mais 3%');

console.log('ok — todos os checks passaram');

