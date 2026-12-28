// Auxiliar de compras: a parte mecânica da tarefa agendada do Claude (de hora em hora).
// O Claude só compara produtos; preço, desconto e gravação são conta daqui.
//
//   CASA=<código> node auxiliar/compras.js buscar                 lê a lista, busca no Buscapé e mostra o que mudou
//   CASA=<código> node auxiliar/compras.js gravar escolhas.json   confere, grava e mostra o e-mail, se houver
//   CASA=<código> node auxiliar/compras.js avisado                só depois que o e-mail saiu
//
// O código da casa dá acesso à lista: vem de fora, nunca para este repositório.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const Buscape = require('../js/buscape.js');

const DB   = 'https://nosso-lar-11d68-default-rtdb.firebaseio.com';
const SITE = 'https://vslongo.github.io/meu-lar/';
const ESTADO = path.join(os.tmpdir(), 'meu-lar-auxiliar.json');
const NAVEGADOR = ['-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  '-H', 'Accept-Language: pt-BR,pt;q=0.9'];
const DESCONTO_MIN = 0.1;       // 10% abaixo do preço anotado na lista
const DESCONTO_SUSPEITO = 0.7;  // acima disso quase sempre é acessório ou anúncio errado
const MAX_ITENS = 40, MAX_FOTOS = 15, DIA = 86400000;

const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const diaDe = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(t);
const mediana = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

// curl e não fetch: na nuvem a internet passa por um proxy que o fetch do Node ignora
function curl(args, corpo) {
  return new Promise((ok, erro) => {
    const p = execFile('curl', ['-sS', '--fail', '--compressed', '--max-time', '30', ...args], { maxBuffer: 5e7 },
      (e, saida, aviso) => (e ? erro(new Error(aviso.trim() || 'curl falhou')) : ok(saida)));   // e.message traria o código da casa
    p.stdin.end(corpo || '');
  });
}

async function db(metodo, corpo) {
  const casa = process.env.CASA || '';
  if (!/^[a-z0-9]{12,40}$/i.test(casa)) throw new Error('falta o código da casa na variável CASA');
  const args = ['-X', metodo, '-H', 'Content-Type: application/json'];
  if (corpo) args.push('--data-binary', '@-');
  try { return JSON.parse(await curl([...args, `${DB}/casas/${casa}.json`], corpo && JSON.stringify(corpo))); }
  catch (e) { throw new Error(`banco da lista (nosso-lar-11d68-default-rtdb.firebaseio.com): ${e.message}`); }
}

const buscas = new Map(), erros = new Set();
function buscar(q) {
  if (!buscas.has(q)) buscas.set(q, (async () => {
    const u = Buscape.endereco(q), h = Object.entries(Buscape.JINA).flatMap(([k, v]) => ['-H', `${k}: ${v}`]);
    for (const args of [[...NAVEGADOR, u], [...h, Buscape.pelaJina(u)]]) {
      try {
        const hits = Buscape.ler(await curl(args));
        if (hits) return hits;
        erros.add(`${new URL(args.at(-1)).host}: a página veio sem os produtos`);
      } catch (e) { erros.add(`${new URL(args.at(-1)).host}: ${e.message}`); }
    }
    return null;
  })());
  return buscas.get(q);
}

async function emLotes(lista, n, f) {
  const out = [];
  for (let i = 0; i < lista.length; i += n) out.push(...await Promise.all(lista.slice(i, i + n).map(f)));
  return out;
}

// foto escolhida só por nome (fotoAuto) ou item sem foto; o que já foi olhado espera 7 dias
const precisaFoto = (i, agora) => i.name && (i.fotoAuto || !i.image) && agora - (i.fotoClaudeEm || 0) > 7 * DIA;

// Mesmo item e mesmas ofertas = mesma resposta: não precisa chamar o Claude de novo.
// O dia entra na conta para tudo ser revisto uma vez por dia.
const assinatura = (x, base) => createHash('sha1').update(JSON.stringify([base, x.nome, x.preco, x.obs, x.link,
  (x.hits || []).map(h => `${h.nome}|${h.preco}|${h.loja}`).sort()])).digest('hex').slice(0, 16);

// oferta que continua valendo só ganha a hora da nova conferência
function renovar(iguais, casa, agora) {
  const vivas = iguais.filter(x => casa.itens?.[x.key]?.name === x.nome && casa.itens[x.key].oferta);
  return Object.fromEntries(vivas.map(x => [`itens/${x.key}/oferta/em`, agora]));
}

async function cmdBuscar() {
  const agora = Date.now();
  const casa = (await db('GET')) || {};
  const itens = Object.entries(casa.itens || {}).filter(([, i]) => i?.name);
  if (!itens.length) throw new Error('a lista veio vazia: confira o código da casa');

  const pendentes = itens.filter(([, i]) => !i.purchased && Number(i.price) > 0)
    .sort(([, a], [, b]) => (b.priority === 'Alta') - (a.priority === 'Alta')).slice(0, MAX_ITENS);
  const comPreco = q => buscar(q).then(hs => hs && hs.filter(h => h.preco > 0 && h.url).slice(0, 8));
  const todosPrecos = await emLotes(pendentes, 4, async ([key, i]) => ({
    key, nome: i.name, preco: Number(i.price), obs: String(i.notes || '').slice(0, 120), link: String(i.url || '').slice(0, 200),
    hits: await Buscape.procurar(i.name, i.url, comPreco),
  }));

  const fotos = await emLotes(itens.filter(([, i]) => precisaFoto(i, agora)).slice(0, MAX_FOTOS), 4, async ([key, i]) => {
    const hits = await Buscape.procurar(i.name, i.url, buscar);
    const boas = Buscape.fotos(i.name, i.url, hits), resto = (hits || []).filter(h => h.foto && !boas.some(b => b.foto === h.foto));
    return { key, nome: i.name, link: String(i.url || '').slice(0, 200), atual: i.image || '', hits: hits && [...boas, ...resto].slice(0, 20) };
  });

  const todos = [...todosPrecos, ...fotos];
  if (todos.length && todos.every(x => x.hits === null)) throw new Error(`nenhuma busca funcionou.\n  ${[...erros].join('\n  ')}`);

  // quem liga o aviso por e-mail também faz rever tudo, para receber as promoções que já estavam lá
  const base = [diaDe(agora), ...Object.keys(casa.avisos || {}).sort()].join();
  for (const x of todosPrecos) x.sig = assinatura(x, base);
  const igual = x => x.hits && casa.conferidos?.[x.key] === x.sig;
  const precos = todosPrecos.filter(x => !igual(x)), iguais = todosPrecos.filter(igual);
  fs.writeFileSync(ESTADO, JSON.stringify({ em: agora, precos, fotos }));
  if (iguais.length) {
    const patch = renovar(iguais, (await db('GET')) || {}, Date.now());
    if (Object.keys(patch).length) await db('PATCH', patch);
  }
  if (!precos.length && !fotos.length) return console.log(`NADA MUDOU (${iguais.length} itens conferidos)`);

  console.log(`PREÇOS (${precos.length} itens para comparar; ${iguais.length} sem mudança)`);
  precos.forEach((x, n) => {
    console.log(`\nITEM ${n + 1}: ${x.nome}${x.obs ? ` (obs: ${x.obs})` : ''} | na lista: ${brl(x.preco)} | link salvo: ${x.link}`);
    if (!x.hits?.length) console.log(x.hits ? '  nada encontrado' : '  a busca falhou');
    x.hits?.forEach((h, k) => console.log(`  ${k + 1}) ${h.nome} | ${brl(h.preco)} | ${h.loja}`));
  });
  console.log(`\nFOTOS (${fotos.length} itens para conferir)`);
  fotos.forEach((x, n) => {
    console.log(`\nFOTO ${n + 1}: ${x.nome} | link salvo: ${x.link}`);
    if (!x.hits?.length) console.log(x.hits ? '  nada encontrado' : '  a busca falhou');
    x.hits?.forEach((h, k) => console.log(`  ${k + 1}) ${h.nome}${h.foto === x.atual ? '  <- foto atual' : ''}`));
  });
}

// Só decide o que gravar, sem rede: é o que o test.js confere.
function montar(estado, escolhas, casa, agora) {
  const patch = {}, avisar = [], vistos = new Set();
  const hoje = diaDe(agora), novas = [];
  const emails = [...new Set(Object.values(casa.avisos || {}).map(String).filter(e => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e)))].slice(0, 5);
  // gravar num item excluído ou trocado nesse meio-tempo criaria um card fantasma
  const vivo = x => (casa.itens?.[x.key]?.name === x.nome ? casa.itens[x.key] : null);

  for (const x of estado.precos) if (x.hits && vivo(x)) {
    patch[`itens/${x.key}/oferta`] = null;
    patch[`conferidos/${x.key}`] = x.sig || null;
  }
  for (const e of escolhas.ofertas || []) {
    const x = estado.precos[Number(e.item) - 1], h = x?.hits?.[Number(e.oferta) - 1], i = x && vivo(x);
    if (!h || !i || vistos.has(x.key)) continue;
    vistos.add(x.key);
    // o histórico guarda o menor preço de cada dia; hoje fica fora da comparação com os dias anteriores
    const { [hoje]: deHoje, ...antes } = casa.precos?.[x.key] || {};
    const lista = Number(i.price), historico = Object.values(antes).map(Number).filter(n => n > 0);
    const menorDeHoje = Math.min(h.preco, Number(deHoje) || Infinity);
    const desconto = (lista - h.preco) / lista;
    const menor = historico.length >= 5 && h.preco <= menorDeHoje && h.preco < Math.min(...historico);
    const abaixoDoNormal = historico.length >= 5 && h.preco <= mediana(historico) * (1 - DESCONTO_MIN);
    const boa = desconto < DESCONTO_SUSPEITO && (desconto >= DESCONTO_MIN || abaixoDoNormal);
    const recomendacao = String(e.recomendacao || '').slice(0, 240);
    patch[`precos/${x.key}/${hoje}`] = menorDeHoje;
    patch[`itens/${x.key}/oferta`] = { preco: h.preco, loja: h.loja, url: h.url, nome: h.nome, recomendacao, boa, menor,
      desconto: Math.round(desconto * 100), em: agora };
    if (boa && !(i.oferta?.boa && h.preco >= i.oferta.preco * 0.97)) novas.push(`${x.nome}: ${brl(h.preco)} na ${h.loja} (na lista: ${brl(lista)})`);
    // não repete o e-mail do mesmo preço: só se caiu mais 3% ou se já faz 14 dias
    const av = casa.avisados?.[x.key];
    if (boa && emails.length && (!av?.preco || h.preco < av.preco * 0.97 || agora - (av.em || 0) > 14 * DIA))
      avisar.push({ key: x.key, nome: x.nome, preco: h.preco, lista, desconto, loja: h.loja, url: h.url, recomendacao, menor });
  }

  const olhadas = new Set();
  for (const e of escolhas.fotos || []) {
    const x = estado.fotos[Number(e.foto) - 1], i = x && vivo(x), n = Number(e.escolha);
    // se alguém trocou a foto enquanto a tarefa rodava, vale a da pessoa
    if (!i || !x.hits || (i.image || '') !== x.atual || (x.atual && !i.fotoAuto) || olhadas.has(x.key) || !(n >= 0 && n <= x.hits.length)) continue;
    olhadas.add(x.key);
    patch[`itens/${x.key}/image`] = n ? x.hits[n - 1].foto : '';
    patch[`itens/${x.key}/fotoAuto`] = null;
    patch[`itens/${x.key}/fotoClaudeEm`] = agora;
    patch[`itens/${x.key}/fotoTentadaEm`] = n ? null : agora;
  }
  return { patch, emails, novas, avisar: avisar.sort((a, b) => b.desconto - a.desconto), ofertas: vistos.size, fotos: olhadas.size };
}

function email(avisar) {
  const assunto = avisar.length === 1 ? `Promoção: ${avisar[0].nome} por ${brl(avisar[0].preco)}` : `${avisar.length} itens da lista em promoção`;
  const corpo = avisar.map(o => [o.nome,
    `${brl(o.preco)} na ${o.loja} (na lista: ${brl(o.lista)}${o.desconto > 0 ? `, ${Math.round(o.desconto * 100)}% a menos` : ''})`,
    o.menor ? 'Menor preço desde que começamos a acompanhar.' : '', o.recomendacao, `Ver oferta: ${o.url}`].filter(Boolean).join('\n')).join('\n\n');
  return { assunto, corpo: `${corpo}\n\nAbrir a lista: ${SITE}` };
}

function lerEstado() {
  const e = JSON.parse(fs.readFileSync(ESTADO, 'utf8'));
  if (Date.now() - e.em > 2 * 3600000) throw new Error('a busca é velha demais: rode "buscar" de novo');
  return e;
}

async function cmdGravar(arquivo) {
  const estado = lerEstado(), escolhas = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const r = montar(estado, escolhas, (await db('GET')) || {}, Date.now());
  if (Object.keys(r.patch).length) await db('PATCH', r.patch);
  fs.writeFileSync(ESTADO, JSON.stringify({ ...estado, avisar: r.avisar.map(o => ({ key: o.key, preco: o.preco })) }));
  console.log(`Gravado: ${r.ofertas} ofertas do mesmo produto e ${r.fotos} fotos conferidas.`);
  console.log(r.novas.length ? `PROMOÇÃO NOVA\n${r.novas.join('\n')}` : 'SEM PROMOÇÃO NOVA');
  if (!r.avisar.length) return console.log('SEM E-MAIL AGORA');
  const m = email(r.avisar);
  console.log(`E-MAIL PARA ENVIAR\nPara: ${r.emails.join(', ')}\nAssunto: ${m.assunto}\n\n${m.corpo}`);
}

async function cmdAvisado() {
  const { avisar = [] } = lerEstado();
  if (avisar.length) await db('PATCH', Object.fromEntries(avisar.map(o => [`avisados/${o.key}`, { preco: o.preco, em: Date.now() }])));
  console.log(`${avisar.length} promoções marcadas como avisadas.`);
}

module.exports = { montar, email, precisaFoto, assinatura, renovar };
if (require.main === module) {
  const [cmd, arg] = process.argv.slice(2);
  const cmds = { buscar: cmdBuscar, gravar: () => cmdGravar(arg), avisado: cmdAvisado };
  Promise.resolve().then(() => { if (!cmds[cmd]) throw new Error('use: buscar | gravar <arquivo> | avisado'); return cmds[cmd](); })
    .catch(e => { console.error(`ERRO: ${e.message}`); process.exitCode = 1; });
}
