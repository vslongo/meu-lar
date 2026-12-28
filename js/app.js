'use strict';

/* ── ROOMS ── */
const ROOMS = [
  { id:'sala',         name:'Sala de Estar',  short:'Sala',     icon:'ti-sofa',            color:'#C8714A' },
  { id:'quarto',       name:'Quarto',          short:'Quarto',   icon:'ti-bed',             color:'#9B7E9E' },
  { id:'cozinha',      name:'Cozinha',         short:'Cozinha',  icon:'ti-chef-hat',        color:'#6B7E5C' },
  { id:'banheiro',     name:'Banheiro',        short:'Banheiro', icon:'ti-droplet',         color:'#5B8E9E' },
  { id:'area-servico', name:'Área de Serviço', short:'Serviço',  icon:'ti-wash-machine', color:'#8B8E6B' },
  { id:'home-office',  name:'Home Office',     short:'Office',   icon:'ti-device-laptop',   color:'#7B6B9E' },
  { id:'area-externa', name:'Área Externa',    short:'Externa',  icon:'ti-trees',           color:'#4B8E6E' },
  { id:'outros',       name:'Outros',          short:'Outros',   icon:'ti-package',         color:'#9E8B7B' },
];

/* ── UTILS ── */
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const R   = id => document.getElementById(id);
const esc = s => { const d = document.createElement('div'); d.textContent = s ?? ''; return d.innerHTML.replace(/"/g, '&quot;'); };
function fmtBRL(v)      { return (v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }
function parsePrice(s)  { return parseFloat((s||'').replace(/[^\d,]/g,'').replace(',','.'))||0; }
function roomById(id)   { return ROOMS.find(r=>r.id===id); }
const norm = s => (s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');

/* ── CASA ID ──
   Agora o id da casa fica preso à conta, em usuarios/<uid>/casa — por isso o
   link do dia a dia não precisa mais de ?casa=. O parâmetro continua valendo e
   tem prioridade: é assim que o convite funciona e que a casa antiga (a que
   está no localStorage deste navegador) é adotada no primeiro login. */
let CASA_ID = null;
function shareURL() { return `${location.origin}${location.pathname}?casa=${CASA_ID}`; }

/* ── FIREBASE SETUP ── */
const FB_OK = !!(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.databaseURL);
let db = null, itemsRef = null;
if (FB_OK) {
  firebase.initializeApp(FIREBASE_CONFIG);
  db = firebase.database();
}

/* ── AUTH ── */
function avisaVinculo(e) {
  toast('Entrou, mas não deu para salvar a casa na conta: ' + e.message, 'error', 'ti-alert-triangle');
}

async function resolveCasa(user) {
  // ponytail: o vínculo com a conta é conveniência, não pré-requisito. Se ele falhar
  // (regra do banco, rede), a casa ainda abre pelo ?casa= ou pelo localStorage — o que
  // não pode acontecer é o erro derrubar o boot e a lista aparecer vazia sem explicação.
  const casaRef = db.ref(`usuarios/${user.uid}/casa`);
  const param   = new URLSearchParams(location.search).get('casa');

  let atual = null;
  try { atual = (await casaRef.once('value')).val(); }
  catch (e) { avisaVinculo(e); }

  const casa = param || atual || localStorage.getItem('nossolar_casa') || uid();
  localStorage.setItem('nossolar_casa', casa);

  if (casa !== atual) {
    casaRef.set(casa).catch(avisaVinculo);
    db.ref(`casas/${casa}/membros/${user.uid}`).set(true).catch(() => {});
  }
  return casa;
}

function entrarComGoogle() {
  firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider())
    .catch(e => {
      R('login-error').style.display = '';
      R('login-error').textContent = 'Não deu para entrar: ' + e.message;
    });
}

function sairDaConta() {
  // ponytail: reload em vez de desmontar listeners — o boot já refaz tudo do zero.
  firebase.auth().signOut().then(() => location.reload());
}

function entrarEmOutraCasa() {
  // ponytail: prompt nativo — ação rara (só quando o parceiro entra pela 1ª vez).
  const code = (prompt('Cole o código da casa que você quer abrir:') || '').trim();
  if (!code) return;
  location.href = `${location.origin}${location.pathname}?casa=${encodeURIComponent(code)}`;
}

/* ── LOCAL FALLBACK ── */
function localLoad() {
  try { return JSON.parse(localStorage.getItem('nossolar_local')||'[]'); }
  catch { return []; }
}
function localSave(arr) { localStorage.setItem('nossolar_local', JSON.stringify(arr)); }
let localItems = localLoad();

/* ── STATE ── */
let items      = [];
let filter     = 'todos';
let filterRoom = 'todos';
let sortBy     = 'newest';
let editingKey = null;
let previewImg   = '';
let previewCands = [];   // outras fotos do mesmo produto, para trocar
let previewIdx   = -1;
let search       = '';

/* ── SYNC STATUS ── */
function setSyncStatus(state) {
  const dot   = R('sync-dot');
  const label = R('sync-label');
  dot.className = 'sync-dot ' + (state === 'local' ? '' : state);
  const labels = {
    online:  'Sincronizado',
    offline: 'Sem conexão — mostrando cache',
    syncing: 'Sincronizando…',
    local:   'Modo local (Firebase não configurado)',
  };
  label.textContent = labels[state] || '';
}

/* ── FIREBASE LISTENER ──
   Usa child_added/changed/removed em vez de on('value') porque as regras
   padrão do Firebase Realtime Database (test mode / per-item rules) podem
   permitir leitura por item mas negar leitura agregada da coleção. Com
   value, o listener fica preso na primeira snapshot; com child_*, cada
   item é lido individualmente e a sincronização funciona sempre. */
function startFirebaseSync() {
  R('sync-bar').style.display = '';
  R('casa-code-display').textContent = CASA_ID;
  R('share-dot').style.display = '';
  setSyncStatus('syncing');

  items = [];

  itemsRef.on('child_added', snap => {
    if (!items.some(i => i._key === snap.key)) {
      items.push({ ...snap.val(), _key: snap.key });
      setSyncStatus('online');
      renderAll();
    }
  }, () => setSyncStatus('offline'));

  itemsRef.on('child_changed', snap => {
    const idx = items.findIndex(i => i._key === snap.key);
    if (idx >= 0) {
      items[idx] = { ...snap.val(), _key: snap.key };
      renderAll();
    }
  });

  itemsRef.on('child_removed', snap => {
    const before = items.length;
    items = items.filter(i => i._key !== snap.key);
    if (items.length !== before) renderAll();
  });

  // opção "me avisar por e-mail" do auxiliar de compras, uma por pessoa da casa
  const eu = firebase.auth().currentUser;
  if (eu) db.ref(`casas/${CASA_ID}/avisos/${eu.uid}`).on('value', s => { avisoLigado = !!s.val(); renderAuxiliar(); }, () => {});

  firebase.database().ref('.info/connected').on('value', snap => {
    setSyncStatus(snap.val() ? 'online' : 'offline');
  });
}

/* ── LOCAL MODE ── */
function startLocalMode() {
  items = localLoad();
  R('sync-bar').style.display = '';
  R('casa-code-display').textContent = 'local';
  setSyncStatus('local');
}

/* ── CRUD ── */
// o status volta para "Sincronizado" quando o servidor confirma; antes ficava preso em "Sincronizando…"
function sincroniza(gravacao) {
  setSyncStatus('syncing');
  gravacao.then(() => setSyncStatus('online'), e => {
    setSyncStatus('offline');
    toast('Não deu para salvar: ' + e.message, 'error', 'ti-alert-triangle');
  });
  return gravacao;
}
function addItem(data) {
  if (FB_OK) return sincroniza(itemsRef.push(data));
  data._key = uid();
  localItems.unshift(data);
  localSave(localItems);
  items = [...localItems];
  renderAll();
  return data._key;
}

function removeItem(key) {
  if (FB_OK) return sincroniza(itemsRef.child(key).remove());
  localItems = localItems.filter(i => i._key !== key);
  localSave(localItems);
  items = [...localItems];
  renderAll();
}

function updateItem(key, patch) {
  if (FB_OK) return sincroniza(itemsRef.child(key).update(patch));
  const it = localItems.find(i => i._key === key);
  if (it) Object.assign(it, patch);
  localSave(localItems);
  items = [...localItems];
  renderAll();
}

/* ── SORT ── */
const PRIORITY_ORDER = { Alta: 0, Média: 1, Baixa: 2 };
function getSortedItems(arr) {
  const sorted = [...arr];
  switch (sortBy) {
    case 'price_desc': return sorted.sort((a,b) => b.price - a.price);
    case 'price_asc':  return sorted.sort((a,b) => a.price - b.price);
    case 'priority':   return sorted.sort((a,b) => (PRIORITY_ORDER[a.priority]??1) - (PRIORITY_ORDER[b.priority]??1));
    default:           return sorted.sort((a,b) => b.createdAt - a.createdAt);
  }
}

/* ── ACTIONS ── */
function deleteItem(key) {
  const card = document.getElementById('card-' + key);
  if (!card) return;
  card.classList.add('removing');
  setTimeout(() => removeItem(key), 220);
}

function togglePurchased(key) {
  const it = items.find(i => i._key === key);
  if (!it) return;
  updateItem(key, { purchased: !it.purchased });
}

function editItem(key) {
  const it = items.find(i => i._key === key);
  if (!it) return;
  editingKey = key;

  R('f-url').value   = it.url   || '';
  R('f-name').value  = it.name  || '';
  R('f-notes').value = it.notes || '';

  const centavos = Math.round((it.price || 0) * 100);
  R('f-price').value = centavos
    ? 'R$ ' + (centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
    : '';

  selRoom(it.room);
  setPrio(it.priority || 'Média');
  previewImg = it.image || '';

  const box = R('url-preview');
  box.classList.add('show');
  previewCands = []; previewIdx = -1;
  if (previewImg) showPreviewImg(previewImg, [previewImg]);
  else previewErr('Sem foto — busque pelo nome ou cole o link');

  R('modal-title-text').textContent = 'Editar Item';
  R('modal-title-icon').className   = 'ti ti-edit';
  R('submit-btn-text').textContent  = 'Salvar alterações';
  openModal();
}

/* ── FILTERS & SORT ── */
function setFilter(s) {
  filter = s;
  document.querySelectorAll('.chip[data-status]').forEach(c =>
    c.classList.toggle('active', c.dataset.status === s)
  );
  renderItems();
}

function setRoomFilter(id) {
  filterRoom = id;
  document.querySelectorAll('.chip[data-room]').forEach(c =>
    c.classList.toggle('active', c.dataset.room === id)
  );
  renderItems();
}

function setSort(v) {
  sortBy = v;
  renderItems();
}

/* ── RENDER ── */
function renderAll()    { renderHeader(); renderStats(); renderAuxiliar(); renderItems(); }
function renderHeader() { R('hdr-total').textContent = fmtBRL(items.filter(i=>!i.purchased).reduce((s,i)=>s+i.price,0)); }

function renderStats() {
  const pItems = items.filter(i => !i.purchased);
  const cItems = items.filter(i =>  i.purchased);
  R('stats-bar').innerHTML = `
    <div class="stat-card"><div class="stat-label">Itens na lista</div><div class="stat-value">${items.length}</div></div>
    <div class="stat-card"><div class="stat-label">A comprar</div><div class="stat-value c-terra">${fmtBRL(pItems.reduce((s,i)=>s+i.price,0))}</div></div>
    <div class="stat-card"><div class="stat-label">Já comprado</div><div class="stat-value c-moss">${fmtBRL(cItems.reduce((s,i)=>s+i.price,0))}</div></div>
    <div class="stat-card"><div class="stat-label">Total geral</div><div class="stat-value">${fmtBRL(items.reduce((s,i)=>s+i.price,0))}</div></div>`;
}

function renderItems() {
  const wrap = R('items-wrap');
  let visible = items;
  if (filter === 'pendente') visible = visible.filter(i => !i.purchased);
  if (filter === 'comprado') visible = visible.filter(i =>  i.purchased);
  if (filterRoom !== 'todos') visible = visible.filter(i => i.room === filterRoom);
  if (search) visible = visible.filter(i => norm(`${i.name} ${i.notes || ''}`).includes(norm(search)));
  visible = getSortedItems(visible);

  if (!visible.length) {
    const isFiltered = filter !== 'todos' || filterRoom !== 'todos' || !!search;
    wrap.innerHTML = `<div class="empty-state">
      <i class="ti ti-heart-off"></i>
      <h3>Nenhum item encontrado</h3>
      <p>${isFiltered ? 'Nada com esse filtro ou essa busca.' : 'Clique em "Adicionar item" e comecem a montar a lista dos sonhos de vocês!'}</p>
      <div class="empty-actions">
        ${isFiltered ? '<button class="btn-copy" onclick="clearFilters()"><i class="ti ti-filter-off"></i>Limpar filtros</button>' : ''}
        <button class="btn-copy" onclick="openModal()"><i class="ti ti-plus"></i>Adicionar item</button>
      </div>
    </div>`;
    return;
  }

  const roomsToRender = filterRoom !== 'todos'
    ? ROOMS.filter(r => r.id === filterRoom)
    : ROOMS;

  wrap.innerHTML = roomsToRender.map(room => {
    const ri = visible.filter(i => i.room === room.id);
    if (!ri.length) return '';
    const rTotal = ri.reduce((s,i) => s + i.price, 0);
    return `<div class="room-section">
      <div class="room-header">
        <div class="room-icon" style="background:${room.color}"><i class="ti ${room.icon}"></i></div>
        <h2 class="room-title">${room.name}</h2>
        <div class="room-meta">
          <div class="room-count">${ri.length} item${ri.length!==1?'s':''}</div>
          <div class="room-total">${fmtBRL(rTotal)}</div>
        </div>
      </div>
      <div class="cards-grid">${ri.map(cardHTML).join('')}</div>
    </div>`;
  }).join('');

  // item sem foto procura o mesmo produto em outra fonte (em fila; ver queueRepair)
  visible.filter(i => !i.image && i.name).forEach(i => queueRepair(i._key));
}

function cardHTML(item) {
  const room    = roomById(item.room);
  const pClass  = { Alta:'p-alta', Média:'p-media', Baixa:'p-baixa' }[item.priority] || 'p-media';
  return `
    <div class="item-card${item.purchased?' purchased':''}" id="card-${item._key}">
      <div class="card-img-wrap">
        ${cardImgHTML(item)}
        ${item.purchased?'<div class="badge-purchased"><i class="ti ti-check"></i>Comprado</div>':''}
        <div class="badge-priority ${pClass}">${item.priority}</div>
      </div>
      <div class="card-body">
        <h3 class="item-name">${esc(item.name)}</h3>
        <div class="item-room-tag"><i class="ti ${room?room.icon:'ti-package'}"></i>${room?room.name:'Outros'}</div>
        <div class="item-price">${fmtBRL(item.price)}</div>
        ${ofertaHTML(item)}
        ${item.notes?`<div class="item-notes">${esc(item.notes)}</div>`:''}
        <div class="card-actions">
          <a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" class="btn-act"><i class="ti ti-external-link"></i>Ver</a>
          <button class="btn-act buy${item.purchased?' done':''}" onclick="togglePurchased('${item._key}')">
            <i class="ti ${item.purchased?'ti-check':'ti-shopping-cart'}"></i>${item.purchased?'Comprado':'Comprar'}
          </button>
          <button class="btn-act edit" onclick="editItem('${item._key}')" title="Editar item" aria-label="Editar item"><i class="ti ti-edit"></i></button>
          <button class="btn-act del"  onclick="deleteItem('${item._key}')" title="Excluir" aria-label="Excluir item"><i class="ti ti-trash"></i></button>
        </div>
      </div>
    </div>`;
}

/* ── FOTO DO CARD ──
   A imagem era resolvida uma única vez, na hora de adicionar o item. Se a loja
   não entregou nada — ou se o link morreu / parou de aceitar hotlink depois — o
   card ficava "Sem imagem" para sempre. Agora toda falha de foto (card novo,
   card antigo, imagem quebrada) cai no mesmo caminho: procura o MESMO produto
   pelo nome em outra fonte, confirma que a foto abre e grava a que funcionou
   — os dois lados da casa recebem pelo Firebase. */
const placeholderFoto = (k, icone, texto, botao) => `<div class="card-placeholder" id="img-${k}">
      ${icone ? `<i class="ti ${icone}"></i>` : '<div class="spinner"></div>'}<span>${texto}</span>
      ${botao ? `<button class="btn-act" onclick="repairImageNow('${k}')"><i class="ti ti-search"></i>${botao}</button>` : ''}
    </div>`;

function cardImgHTML(item) {
  const k = item._key;
  if (buscando.has(k)) return placeholderFoto(k, '', 'Claude procurando a foto…');
  if (!item.image) return placeholderFoto(k, 'ti-photo', item.fotoTentadaEm ? 'Sem foto encontrada' : 'Sem imagem', 'Buscar foto');
  return `<img id="img-${k}" src="${esc(imgProxy(item.image))}" alt="${esc(item.name)}" loading="lazy"
       title="Abrir na loja" onclick="openItemLink('${k}')" onerror="cardImgErr('${k}')">`;
}

function cardImgErr(key) {
  const el = document.getElementById('img-' + key);
  const it = items.find(i => i._key === key);
  if (!el || !it) return;
  // 1ª falha: tenta a URL original, sem o proxy de imagem
  if (!el.dataset.fb && it.image) { el.dataset.fb = '1'; el.src = it.image; return; }
  queueRepair(key);
}

function openItemLink(key) {
  const it = items.find(i => i._key === key);
  if (it?.url) window.open(it.url, '_blank', 'noopener');
}

const fixing = new Set();          // itens que já entraram na fila nesta sessão
const buscando = new Set();        // itens na fila ou em busca agora (o re-render mantém o spinner)
const filas = [0, 1, 2].map(() => Promise.resolve());  // no máximo 3 buscas ao mesmo tempo
let proxFila = 0;
const ESPERA_FOTO = 7 * 86400000;  // busca automática sem resultado só se repete após 7 dias:
                                   // cada uma gasta tarefa do Zapier, e a lista abre todo dia

function pintaFoto(key, html) {
  const el = document.getElementById('img-' + key);
  if (el) el.outerHTML = html;
}

function queueRepair(key, forcar) {
  const it = items.find(i => i._key === key);
  if (!it || buscando.has(key)) return;
  if (!forcar && (fixing.has(key) || Date.now() - (it.fotoTentadaEm || 0) < ESPERA_FOTO)) {
    // foto salva que não abre mais e já foi procurada: mostra o botão, não o ícone quebrado
    if (it.image) pintaFoto(key, placeholderFoto(key, 'ti-photo-off', 'A foto não abre mais', 'Buscar outra'));
    return;
  }
  fixing.add(key);
  buscando.add(key);
  pintaFoto(key, cardImgHTML(it));
  const f = proxFila++ % filas.length;
  filas[f] = filas[f].then(() => repairImage(key)).catch(() => {}).then(() => { buscando.delete(key); renderItems(); });
}

function repairImageNow(key) { queueRepair(key, true); }

async function repairImage(key) {
  const it = items.find(i => i._key === key);
  if (!it || !it.name) return;
  const found = await firstWorking((await searchImages(it.name, it.url)).filter(u => u !== it.image));
  // o item pode ter sido excluído enquanto a busca rodava: gravar nele criaria um card fantasma
  if (!items.some(i => i._key === key)) return;
  await updateItem(key, found ? { image: found, fotoTentadaEm: null } : { fotoTentadaEm: Date.now() });
}

/* ── AUXILIAR DE COMPRAS ──
   Quem procura é o Claude, no Zapier, todo dia de manhã (zapier/ofertas/workflow.ts).
   Ele grava o resultado em itens/<key>/oferta; aqui é só mostrar. */
let avisoLigado = false;
const linkSeguro = u => (/^https?:\/\//i.test(u || '') ? u : '');

// oferta de mais de 3 dias não aparece: preço velho engana mais do que ajuda
function ofertaDe(item) {
  const o = item.oferta;
  return o && !item.purchased && o.preco > 0 && Date.now() - o.em < 3 * 86400000 ? o : null;
}

function ofertaHTML(item) {
  const o = ofertaDe(item);
  if (!o) return '';
  const link = linkSeguro(o.url);
  const abre = link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">` : '<span>';
  const fecha = link ? '</a>' : '</span>';
  if (!o.boa) return `<div class="oferta-hoje">${abre}Hoje: ${fmtBRL(o.preco)} · ${esc(o.loja)}${fecha}</div>`;
  return `<div class="oferta-boa">
      <div class="oferta-topo"><i class="ti ti-discount-2"></i>${o.desconto > 0 ? `${Number(o.desconto)}% abaixo da lista` : 'Abaixo do preço normal'}</div>
      <div class="oferta-preco">${fmtBRL(o.preco)} <small>${esc(o.loja)}</small></div>
      <p>${esc(o.recomendacao)}</p>
      ${link ? `${abre}Ver oferta <i class="ti ti-external-link"></i></a>` : ''}
    </div>`;
}

function renderAuxiliar() {
  const box = R('auxiliar');
  if (!FB_OK || !AGENTE.foto || !items.length) { box.innerHTML = ''; return; }
  const vistos = items.filter(ofertaDe);
  const boas   = vistos.filter(i => i.oferta.boa).sort((a, b) => b.oferta.desconto - a.oferta.desconto);
  const ultima = Math.max(0, ...vistos.map(i => i.oferta.em));
  const quando = ultima && new Date(ultima).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const economia = boas.reduce((t, i) => t + Math.max(0, i.price - i.oferta.preco), 0);
  const email = firebase.auth().currentUser?.email;

  const titulo = boas.length
    ? `${boas.length} ${boas.length === 1 ? 'item em promoção' : 'itens em promoção'}${economia > 0 ? `, ${fmtBRL(economia)} a menos que na lista` : ''}`
    : vistos.length ? 'Nenhuma promoção boa agora' : 'De olho nos preços da lista';

  box.innerHTML = `<div class="auxiliar">
      <div class="auxiliar-topo">
        <i class="ti ti-shopping-bag-heart"></i>
        <div>
          <div class="auxiliar-rotulo">Auxiliar de compras</div>
          <div class="auxiliar-titulo">${titulo}</div>
          <div class="auxiliar-quando">${quando ? `O Claude conferiu em ${quando}` : 'O Claude confere os preços todo dia às 9h'}</div>
        </div>
        ${email ? `<label class="auxiliar-aviso" title="As promoções vão para ${esc(email)}">
          <input type="checkbox" ${avisoLigado ? 'checked' : ''} onchange="ligarAviso(this.checked)" />Me avisar por e-mail
        </label>` : ''}
      </div>
      ${boas.map(i => `<button class="auxiliar-item" onclick="irParaItem('${i._key}')">
        <span>${esc(i.name)}</span><b>${fmtBRL(i.oferta.preco)}</b><small>${esc(i.oferta.loja)}</small>
      </button>`).join('')}
    </div>`;
}

function irParaItem(key) {
  if (!document.getElementById('card-' + key)) clearFilters();
  revealCard(key);
}

function ligarAviso(ligar) {
  const eu = firebase.auth().currentUser;
  if (!eu?.email) return;
  db.ref(`casas/${CASA_ID}/avisos/${eu.uid}`).set(ligar ? eu.email : null)
    .then(() => toast(ligar ? `Promoções vão chegar em ${eu.email}` : 'Avisos por e-mail desligados', 'success', 'ti-mail'))
    .catch(e => { renderAuxiliar(); toast('Não deu para salvar: ' + e.message, 'error', 'ti-alert-triangle'); });
}

/* ── MODAL ── */
function openModal() {
  R('overlay').classList.add('open');
  document.body.style.overflow = 'hidden';
  setTimeout(() => R('f-url').focus(), 380);
}

function closeModal() {
  R('overlay').classList.remove('open');
  document.body.style.overflow = '';
  editingKey = null;
  R('modal-title-text').textContent = 'Adicionar Item';
  R('modal-title-icon').className   = 'ti ti-heart-plus';
  R('submit-btn-text').textContent  = 'Adicionar à lista';
  resetForm();
}

R('btn-open-modal').addEventListener('click', openModal);
R('btn-close-modal').addEventListener('click', closeModal);
R('overlay').addEventListener('click', e => { if (e.target === R('overlay')) closeModal(); });

/* ── SHARE MODAL ── */
function openShare() {
  const url = shareURL();
  R('share-code-display').textContent = CASA_ID;
  R('share-link-display').textContent = url;
  const msg = `Oi amor! Aqui está o link da nossa lista de desejos "Nosso Lar" 🏠♡\n${url}`;
  R('whatsapp-btn').href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  R('overlay-share').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeShare() { R('overlay-share').classList.remove('open'); document.body.style.overflow = ''; }
R('btn-share').addEventListener('click', openShare);
R('overlay-share').addEventListener('click', e => { if (e.target === R('overlay-share')) closeShare(); });

function copyShareLink() {
  navigator.clipboard.writeText(shareURL()).then(() => toast('Link copiado!', 'success', 'ti-check'));
}
function copyCode() {
  navigator.clipboard.writeText(CASA_ID).then(() => toast('Código copiado!', 'success', 'ti-check'));
}

/* ── FORM ── */
function buildRoomGrid() {
  R('room-grid').innerHTML = ROOMS.map(r => `
    <div class="room-opt" data-rid="${r.id}" onclick="selRoom('${r.id}')" title="${r.name}">
      <i class="ti ${r.icon}" style="color:${r.color}"></i>${r.short}
    </div>`).join('');
}

function buildRoomChips() {
  R('room-chips').innerHTML = `
    <button class="chip active" data-room="todos" onclick="setRoomFilter('todos')">Todos</button>
    ${ROOMS.map(r => `<button class="chip" data-room="${r.id}" onclick="setRoomFilter('${r.id}')">
      <i class="ti ${r.icon}"></i>${r.short}
    </button>`).join('')}`;
}

function selRoom(id) {
  document.querySelectorAll('.room-opt').forEach(el => el.classList.toggle('selected', el.dataset.rid === id));
  R('room-grid').classList.remove('err');
  R('f-room').value = id;
}

function setPrio(v) {
  document.querySelectorAll('.prio-opt').forEach(el => el.classList.toggle('sel', el.dataset.v === v));
  R('f-prio').value = v;
}

R('f-price').addEventListener('input', function() {
  const d = this.value.replace(/\D/g,'');
  if (!d) { this.value = ''; return; }
  this.value = 'R$ ' + (parseInt(d,10)/100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
});

R('add-form').addEventListener('submit', e => {
  e.preventDefault();
  const url   = R('f-url').value.trim();
  const name  = R('f-name').value.trim();
  const price = parsePrice(R('f-price').value);
  const room  = R('f-room').value;
  const prio  = R('f-prio').value;
  const notes = R('f-notes').value.trim();

  const missing = [];
  if (!url)   missing.push(['f-url',   'URL do produto']);
  if (!name)  missing.push(['f-name',  'Nome do item']);
  if (!price) missing.push(['f-price', 'Preço']);
  if (!room)  missing.push(['f-room',  'Cômodo']);
  if (markMissing(missing)) return;

  if (editingKey) {
    const antes = items.find(i => i._key === editingKey) || {};
    const patch = { url, name, price, room, priority: prio, notes, image: previewImg };
    if (name !== antes.name || price !== antes.price) patch.oferta = null;   // comparação ficou velha
    if (name !== antes.name) { patch.fotoTentadaEm = null; fixing.delete(editingKey); }
    updateItem(editingKey, patch);
    toast(`"${name}" atualizado!`, 'success', 'ti-check');
    closeModal();
  } else {
    const ref = addItem({ url, name, price, room, priority: prio, notes, image: previewImg, purchased: false, createdAt: Date.now() });
    toast(`"${name}" adicionado!`, 'success', 'ti-heart-filled');
    closeModal();
    const newKey = FB_OK ? ref?.key : ref;
    if (filter !== 'todos' && filter !== 'pendente') setFilter('pendente');
    if (filterRoom !== 'todos' && filterRoom !== room) setRoomFilter('todos');
    revealCard(newKey);
  }
});

/* destaca o que falta no próprio campo — o alert() antigo era fechado sem ler e
   deixava a pessoa sem saber onde clicar */
function markMissing(missing) {
  const el = id => (id === 'f-room' ? R('room-grid') : R(id));
  document.querySelectorAll('.err').forEach(e => e.classList.remove('err'));
  if (!missing.length) return false;
  missing.forEach(([id]) => el(id).classList.add('err'));
  toast('Falta preencher: ' + missing.map(m => m[1]).join(', '), 'error', 'ti-alert-circle');
  el(missing[0][0]).scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (missing[0][0] !== 'f-room') R(missing[0][0]).focus();
  return true;
}

R('add-form').addEventListener('input', e => e.target.classList.remove('err'));

function revealCard(key) {
  if (!key) return;
  const deadline = Date.now() + 3000;
  const check = () => {
    const card = document.getElementById('card-' + key);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('just-added');
      setTimeout(() => card.classList.remove('just-added'), 2200);
      return;
    }
    if (Date.now() < deadline) requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

function resetForm() {
  ['f-url','f-name','f-price','f-notes'].forEach(id => R(id).value = '');
  R('f-room').value = '';
  R('url-preview').classList.remove('show');
  R('url-preview').innerHTML = '';
  document.querySelectorAll('.room-opt').forEach(el => el.classList.remove('selected'));
  document.querySelectorAll('.err').forEach(el => el.classList.remove('err'));
  setPrio('Média');
  previewImg = ''; previewCands = []; previewIdx = -1; previewVez++;
}

/* ── URL PREVIEW ── */
let previewVez = 0;   // cada prévia nova invalida a anterior, que pode demorar a responder
let prevTimer = null;
R('f-url').addEventListener('input', schedulePrev);
R('f-url').addEventListener('paste', () => setTimeout(schedulePrev, 80));
function schedulePrev() { clearTimeout(prevTimer); prevTimer = setTimeout(() => fetchPreview(R('f-url').value.trim()), 900); }

async function fetchHtml(url) {
  // ponytail: 18s, não 7s — uma página de loja passa de 100 KB e os proxies
  // públicos levam 10s+ só para responder; o timeout curto matava a tentativa
  // antes de ela ter chance. corsproxy.io saiu: hoje responde 401 sem chave.
  const proxies = [
    async u => {
      const r = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(18000) });
      const j = await r.json();
      return j.contents;
    },
    async u => {
      const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(18000) });
      return r.text();
    },
    async u => {
      const r = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(18000) });
      return r.text();
    },
  ];
  for (const proxy of proxies) {
    try { const html = await proxy(url); if (html && html.length > 100) return html; } catch { /* next */ }
  }
  return null;
}

function imgProxy(src) {
  if (!src) return '';
  if (/^https:\/\/image\.zst\.com\.br\//.test(src)) return src;   // Buscapé recusa o proxy, mas abre direto
  return `https://images.weserv.nl/?url=${encodeURIComponent(src)}&w=600&output=webp&default=1`;
}

/* ── BACKEND LOCAL (server.js) — usado quando existe; senão cai nas fontes públicas ── */
async function fetchLocalAPI(path) {
  try {
    const r = await fetch(path, { signal: AbortSignal.timeout(20000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/* ── API DE METADADOS (roda de fundo, sem chave) ── */
async function fetchMicrolink(url) {
  try {
    const r = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    if (j.status !== 'success') return null;
    return { image: j.data?.image?.url || '', title: j.data?.title || '' };
  } catch { return null; }
}

/* ── EXTRAÇÃO DE IMAGEM ── */
function absUrl(src, base) {
  try { return new URL(src, base).href; } catch { return src; }
}

// procura qualquer campo "image" dentro do JSON-LD (produto, oferta, etc.)
function digImage(node) {
  if (!node) return '';
  if (typeof node === 'string') return /^https?:/.test(node) ? node : '';
  if (Array.isArray(node)) { for (const n of node) { const f = digImage(n); if (f) return f; } return ''; }
  if (typeof node === 'object') {
    if (node.image) { const f = digImage(node.image); if (f) return f; }
    if (node.url && /\.(jpe?g|png|webp)/i.test(node.url)) return node.url;
    for (const k of ['@graph','itemListElement','mainEntity','offers']) { const f = digImage(node[k]); if (f) return f; }
  }
  return '';
}

// "icon" e "logo" só como palavra inteira: soltos, descartavam "silicone" e "catalogo"
const BAD_IMG = /sprite|avatar|placeholder|favicon|logotipo|(^|[\/_.-])(logo|icon|pixel)s?([\/_.-]|$)|\.svg(\?|$)/i;

function extractImage(doc, base) {
  const meta = doc.querySelector('meta[property="og:image"],meta[name="og:image"],meta[property="og:image:secure_url"],meta[property="twitter:image"],meta[name="twitter:image"],meta[itemprop="image"]')?.content;
  if (meta) return absUrl(meta, base);

  for (const tag of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try { const f = digImage(JSON.parse(tag.textContent)); if (f) return absUrl(f, base); } catch { /* json quebrado */ }
  }

  const linkImg = doc.querySelector('link[rel="image_src"]')?.getAttribute('href');
  if (linkImg) return absUrl(linkImg, base);

  // último recurso: primeira <img> grande da página (ML e afins usam data-src no lazy load)
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-zoom') || '';
    if (/^(https?:|\/\/)/.test(src) && !BAD_IMG.test(src)) return absUrl(src, base);
  }
  return '';
}

/* ── BUSCA DE IMAGEM POR NOME (quando o site não entrega a foto) ── */
/* Quem acha a foto é o Claude, no Zapier (zapier/foto/workflow.ts): ele compara os
   resultados com o nome do item e devolve só as do mesmo produto. O webhook não responde
   na hora, então a resposta chega pelo Firebase, em casas/<casa>/pedidos/<pedido>. */
async function claudeImages(nome, url) {
  const pedido = uid();
  const ref = db.ref(`casas/${CASA_ID}/pedidos/${pedido}`);
  const resposta = new Promise(resolve => {
    ref.on('value', s => { if (s.val()) resolve(s.val().urls || []); }, () => resolve([]));
    // a busca leva uns 15 s, mas o Zapier às vezes segura o webhook na fila por quase 1 min
    setTimeout(() => resolve([]), 180000);
  });
  try {
    // no-cors: a resposta do webhook não interessa, e assim só falha de rede cai no catch
    await fetch(AGENTE.foto, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ casa: CASA_ID, pedido, nome, url: url || '' }) });
    return Object.values(await resposta);
  } catch { return []; }
  finally { ref.off(); ref.remove().catch(() => {}); }
}

const temAgente = () => !!(AGENTE.foto && FB_OK && CASA_ID);

// Sem o agente configurado, sobra raspar o Bing por proxies públicos, que vivem fora do ar.
async function searchImages(query, url) {
  if (!query || query.length < 3) return [];

  const local = await fetchLocalAPI(`/api/image?q=${encodeURIComponent(query)}`);
  if (local?.images?.length) return local.images;
  if (local?.image) return [local.image];

  const google = await googleImages(query);
  if (google.length) return google;

  if (temAgente()) return claudeImages(query, url);

  // mesma razão do server.js: a /images/async responde a consulta certa
  const html = await fetchHtml(`https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=1&count=35&mmasync=1`);
  if (!html) return [];
  const urls = [...html.matchAll(/murl&quot;:&quot;(https?:[^&]+?)&quot;|"murl":"(https?:[^"]+?)"/g)]
    .map(m => (m[1] || m[2]).replace(/\\u002f/gi, '/').replace(/\\\//g, '/'))
    .filter(u => !BAD_IMG.test(u));
  return [...new Set(urls)].slice(0, 8);
}

/* O Google Programmable Search responde com CORS, então funciona direto do
   navegador — é o único caminho confiável no GitHub Pages, onde não há backend.
   Sem as chaves em config.js, a busca cai nos proxies públicos (best-effort). */
async function googleImages(query) {
  const cfg = typeof IMAGE_SEARCH === 'object' ? IMAGE_SEARCH : null;
  if (!cfg?.key || !cfg?.cx) return [];
  try {
    const r = await fetch(`https://www.googleapis.com/customsearch/v1?key=${cfg.key}&cx=${cfg.cx}`
      + `&searchType=image&num=6&gl=br&hl=pt-BR&q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    return (j.items || []).map(i => i.link).filter(u => u && !BAD_IMG.test(u));
  } catch { return []; }
}

/* confirma que a foto realmente abre: boa parte das URLs de busca bloqueia
   hotlink, e era por isso que o card acabava vazio mesmo com imagem salva. */
function imgOk(src) {
  return new Promise(resolve => {
    const im = new Image();
    const done = v => { im.onload = im.onerror = null; resolve(v); };
    im.onload  = () => done(im.naturalWidth > 60);
    im.onerror = () => done(false);
    setTimeout(() => done(false), 9000);
    im.src = src;
  });
}

async function firstWorking(urls) {
  for (const u of urls.slice(0, 6)) if (await imgOk(imgProxy(u)) || await imgOk(u)) return u;
  return '';
}

function showPreviewImg(src, cands) {
  previewImg = src;
  if (cands) { previewCands = cands; previewIdx = Math.max(0, cands.indexOf(src)); }
  R('url-preview').innerHTML =
    `<img src="${esc(imgProxy(src))}" alt="prévia do produto" onerror="previewImgErr(this)" />` + previewActionsHTML('Outra foto');
}

// 1ª falha: o proxy recusou, tenta o endereço original antes de descartar a foto
function previewImgErr(el) {
  if (el.dataset.fb || !previewImg) return previewErr();
  el.dataset.fb = '1'; el.src = previewImg;
}

function previewActionsHTML(label) {
  return `<div class="preview-actions">
      <button type="button" class="btn-act" onclick="nextPreviewImg()"><i class="ti ti-refresh"></i>${label}</button>
      ${previewImg ? '<button type="button" class="btn-act del" onclick="clearPreviewImg()" title="Remover foto" aria-label="Remover foto"><i class="ti ti-trash"></i></button>' : ''}
      <input type="url" class="form-control preview-url" placeholder="ou cole o link da foto" aria-label="Link da foto"
             onchange="if(this.value.trim())showPreviewImg(this.value.trim(),[this.value.trim()])" />
    </div>`;
}

function clearPreviewImg() {
  previewImg = ''; previewCands = []; previewIdx = -1;
  previewErr('Foto removida — busque pelo nome ou cole um link');
}

// troca pela próxima foto do mesmo produto; sem lista ainda, procura agora
async function nextPreviewImg() {
  if (previewIdx + 1 >= previewCands.length) {
    const q = R('f-name').value.trim();
    if (!q) { toast('Preencha o nome do item primeiro', 'error', 'ti-alert-circle'); return; }
    previewLoading(`Claude procurando fotos de "${q}"…`);
    const vez = ++previewVez;
    const achadas = (await searchImages(q, R('f-url').value.trim())).filter(u => u !== previewImg);
    if (vez !== previewVez) return;
    previewCands = achadas;
    previewIdx   = -1;
    if (!previewCands.length) { previewErr('Não achei outra foto desse produto'); return; }
  }
  showPreviewImg(previewCands[++previewIdx]);
}

function previewLoading(msg) {
  R('url-preview').innerHTML = `<div class="preview-status"><div class="spinner"></div> ${esc(msg)}</div>`;
}

// loja bloqueou e não há nome ainda: o próprio link costuma trazer o nome do produto
function nomeDoLink(url) {
  try {
    const partes = decodeURIComponent(new URL(url).pathname).split('/')
      .map(p => p.replace(/^MLB-?\d+-?/i, '').replace(/(_JM|\.html?)$/i, '').replace(/[-_+]+/g, ' ').trim());
    const melhor = partes.sort((a, b) => b.split(' ').length - a.split(' ').length)[0] || '';
    return melhor.split(' ').length >= 3 ? melhor.slice(0, 120) : '';
  } catch { return ''; }
}

async function fetchPreview(url) {
  const vez = ++previewVez;
  const box = R('url-preview');
  if (!url.startsWith('http')) { box.classList.remove('show'); return; }
  box.classList.add('show');
  previewLoading('Carregando prévia…');
  previewImg = ''; previewCands = []; previewIdx = -1;

  let img = '', title = '';

  // 1) backend local, se estiver rodando
  const local = await fetchLocalAPI(`/api/preview?url=${encodeURIComponent(url)}&q=${encodeURIComponent(R('f-name').value.trim())}`);
  if (vez !== previewVez) return;
  if (local) { img = local.image || ''; title = local.title || ''; previewCands = local.images || []; }

  // 2) API de metadados
  const ml = img ? null : await fetchMicrolink(url);
  if (vez !== previewVez) return;
  if (ml) {
    title = title || ml.title || '';
    if (ml.image && !BAD_IMG.test(ml.image)) img = ml.image;
  }

  // 3) raspagem direta da página (og:image, JSON-LD, <img>). Com o agente ligado, quem abre
  //    a página é ele: esperar os proxies públicos só somava até 54 s de tela parada
  if (!img && !temAgente()) {
    const html = await fetchHtml(url);
    if (vez !== previewVez) return;
    if (html) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      title = title || doc.querySelector('meta[property="og:title"]')?.content || doc.title || '';
      img = extractImage(doc, url);
    }
  }

  // título genérico de site bloqueado ("Mercado Libre") não vira nome do item
  if (title.trim().split(/\s+/).length >= 3 && !R('f-name').value.trim())
    R('f-name').value = title.trim().slice(0, 90);

  // 4) o site bloqueou (Mercado Livre e cia): busca o MESMO produto pelo nome
  if (!img) {
    const doTitulo = title.trim().split(/\s+/).length >= 3 ? title.trim() : '';
    const q = R('f-name').value.trim() || doTitulo || nomeDoLink(url);
    if (q && !previewCands.length) {
      previewLoading('A loja não entregou a foto. O Claude está procurando o mesmo produto. Pode salvar sem esperar: a foto entra depois.');
      const achadas = await searchImages(q, url);
      if (vez !== previewVez) return;
      previewCands = achadas;
    }
    img = await firstWorking(previewCands);
    if (vez !== previewVez) return;
  }

  if (img) showPreviewImg(img, previewCands.length ? previewCands : [img]);
  else previewErr();
}

function previewErr(msg) {
  previewImg = '';
  const box = R('url-preview');
  box.classList.add('show');
  box.innerHTML = `<div class="preview-status"><i class="ti ti-photo-off" style="font-size:18px"></i> ${esc(msg || 'Sem foto — busque pelo nome ou cole o link')}</div>`
    + previewActionsHTML('Buscar foto');
}

/* ── TOASTS ── */
function toast(msg, type = 'success', icon = 'ti-check') {
  const w  = R('toast-wrap');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="ti ${icon}"></i>${esc(msg)}`;
  w.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ── SETUP BANNER ── */
function dismissSetup() {
  R('setup-banner').style.display = 'none';
  localStorage.setItem('nossolar_setup_dismissed', '1');
}
if (!FB_OK && !localStorage.getItem('nossolar_setup_dismissed')) {
  R('setup-banner').style.display = '';
}

/* ── BOOT ── */
buildRoomGrid();
buildRoomChips();
if (!FB_OK) { startLocalMode(); renderAll(); }
else {
  R('btn-google').addEventListener('click', entrarComGoogle);
  let sincronizando = false;
  firebase.auth().onAuthStateChanged(async user => {
    if (!user) { R('overlay-login').classList.add('open'); document.body.style.overflow = 'hidden'; return; }
    R('overlay-login').classList.remove('open');
    document.body.style.overflow = '';
    R('user-box').style.display = '';
    R('user-email').textContent = user.email || user.displayName || '';
    if (sincronizando) return;
    sincronizando = true;
    CASA_ID  = await resolveCasa(user);
    itemsRef = db.ref(`casas/${CASA_ID}/itens`);
    startFirebaseSync();
  });
}

R('f-search').addEventListener('input', e => { search = e.target.value.trim(); renderItems(); });

function clearFilters() {
  search = ''; R('f-search').value = '';
  setFilter('todos'); setRoomFilter('todos');
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); closeShare(); }
  // "/" foca a busca, desde que não esteja digitando em outro campo
  if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
    e.preventDefault(); R('f-search').focus();
  }
});
