// Busca no Buscapé: usado pelo site (foto na hora) e por auxiliar/compras.js (preços do dia).
// Aqui não tem rede nem IA, só ler a página e comparar nomes.
const Buscape = (() => {
  const endereco = q => `https://www.buscape.com.br/search?q=${encodeURIComponent(q)}`;
  // o leitor Jina é grátis, sem chave (20 buscas/min) e aceita chamada direto do navegador
  const pelaJina = u => `https://r.jina.ai/${u}`;
  const JINA = { 'x-respond-with': 'html' };

  // nome longo demais faz a busca voltar vazia
  const curto = s => String(s || '').replace(/\s[|–-]\s.*$/, '').replace(/[(),]/g, ' ').trim().split(/\s+/).slice(0, 9).join(' ');

  // nome genérico ("lava e seca"): o link da loja costuma trazer o modelo exato
  function doLink(u) {
    try {
      const partes = decodeURIComponent(new URL(u).pathname).split('/').filter(p => (p.match(/-/g) || []).length >= 2);
      const maior = partes.sort((a, b) => b.length - a.length)[0] || '';
      return curto(maior.replace(/^MLB-?\d+-/i, '').replace(/(-_JM|\.html?)$/i, '').replace(/-/g, ' '));
    } catch { return ''; }
  }

  // null = a página mudou ou bloqueou; [] = respondeu e não achou nada
  function ler(html) {
    const m = String(html || '').match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return null;
    try {
      const hits = JSON.parse(m[1])?.props?.initialReduxState?.hits?.hits;
      if (!Array.isArray(hits)) return null;
      return hits.slice(0, 24).map(h => ({
        nome:  String(h?.name || '').slice(0, 140),
        preco: Number(h?.price) || 0,
        loja:  String(h?.bestOffer?.merchantName || h?.merchants?.[0]?.name || 'Buscapé'),
        url:   h?.url ? new URL(String(h.url), 'https://www.buscape.com.br').href : '',
        // indsp.gif é a figura de "sem imagem" do Buscapé
        foto:  h?.image && !/indsp|\.gif(\?|$)/i.test(h.image) ? String(h.image).replace(/_\d+_\d+(\.\w+)$/, '_600_600$1') : '',
      }));
    } catch { return null; }
  }

  // buscar(q) devolve o resultado de ler(); junta a busca pelo nome com a do link
  async function procurar(nome, link, buscar) {
    const q = doLink(link);
    const [peloNome, peloLink] = await Promise.all([buscar(nome), q ? buscar(q) : null]);
    const c = curto(nome);
    const doNome = peloNome?.length || c === nome ? peloNome : (await buscar(c)) ?? peloNome;
    if (!doNome && !peloLink) return null;
    return [...new Map([...(doNome || []), ...(peloLink || [])].map(h => [h.url || h.foto, h])).values()];
  }

  const VAZIAS = new Set('de da do das dos com para por em na no um uma ou cor'.split(' '));
  const palavras = s => [...new Set(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter(p => p.length > 1 && !VAZIAS.has(p)))];
  // no começo do título é acessório ("Capa para sofá"); depois costuma ser só característica ("com filtro")
  const ACESSORIO = new Set(('capa refil filtro suporte peca pecas mangueira resistencia controle adaptador manual borracha '
    + 'placa bandeja protetor adesivo miniatura brinquedo boneco pelucia fantasia').split(' '));
  const NUNCA = new Set(['usado', 'usada', 'recondicionado', 'recondicionada', 'compativel']);

  // de 0 a 1: quanto do nome pedido aparece no título. Palavra com número (modelo, litros) pesa o dobro
  function nota(pedido, titulo) {
    const p = palavras(pedido), lista = palavras(titulo), t = new Set(lista);
    if (!p.length || lista.some((x, i) => (NUNCA.has(x) || (i < 3 && ACESSORIO.has(x))) && !p.includes(x))) return 0;
    const peso = x => (/\d/.test(x) ? 2 : 1);
    return p.reduce((s, x) => s + (t.has(x) ? peso(x) : 0), 0) / p.reduce((s, x) => s + peso(x), 0);
  }

  const MINIMO = 0.6;   // abaixo disso é outro produto: melhor ficar sem foto do que com a errada
  function fotos(nome, link, hits) {
    const q = doLink(link);
    return (hits || []).filter(h => /^https:\/\//.test(h.foto))
      .map(h => ({ ...h, nota: Math.max(nota(curto(nome), h.nome), q ? nota(q, h.nome) : 0) }))
      .filter(h => h.nota >= MINIMO).sort((a, b) => b.nota - a.nota);
  }

  return { endereco, pelaJina, JINA, curto, doLink, ler, procurar, nota, fotos };
})();
if (typeof module !== 'undefined') module.exports = Buscape;
