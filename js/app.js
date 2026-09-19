'use strict';

/* ── ROOMS ── */
const ROOMS = [
  { id:'sala',         name:'Sala de Estar',  short:'Sala',     icon:'ti-sofa',            color:'#C8714A' },
  { id:'quarto',       name:'Quarto',          short:'Quarto',   icon:'ti-bed',             color:'#9B7E9E' },
  { id:'cozinha',      name:'Cozinha',         short:'Cozinha',  icon:'ti-chef-hat',        color:'#6B7E5C' },
  { id:'banheiro',     name:'Banheiro',        short:'Banheiro', icon:'ti-droplet',         color:'#5B8E9E' },
  { id:'area-servico', name:'Área de Serviço', short:'Serviço',  icon:'ti-washing-machine', color:'#8B8E6B' },
  { id:'home-office',  name:'Home Office',     short:'Office',   icon:'ti-device-laptop',   color:'#7B6B9E' },
  { id:'area-externa', name:'Área Externa',    short:'Externa',  icon:'ti-trees',           color:'#4B8E6E' },
  { id:'outros',       name:'Outros',          short:'Outros',   icon:'ti-package',         color:'#9E8B7B' },
];

/* ── UTILS ── */
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const R   = id => document.getElementById(id);
const esc = s => { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; };
function fmtBRL(v)      { return (v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }
function parsePrice(s)  { return parseFloat((s||'').replace(/[^\d,]/g,'').replace(',','.'))||0; }
function roomById(id)   { return ROOMS.find(r=>r.id===id); }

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
let previewImg = '';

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
function addItem(data) {
  if (FB_OK) { setSyncStatus('syncing'); return itemsRef.push(data); }
  data._key = uid();
  localItems.unshift(data);
  localSave(localItems);
  items = [...localItems];
  renderAll();
  return data._key;
}

function removeItem(key) {
  if (FB_OK) { setSyncStatus('syncing'); return itemsRef.child(key).remove(); }
  localItems = localItems.filter(i => i._key !== key);
  localSave(localItems);
  items = [...localItems];
  renderAll();
}

function updateItem(key, patch) {
  if (FB_OK) { setSyncStatus('syncing'); return itemsRef.child(key).update(patch); }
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
  if (previewImg) {
    box.classList.add('show');
    box.innerHTML = `<img src="${esc(imgProxy(previewImg))}" alt="preview" onerror="previewErr()" />`;
  } else {
    box.classList.remove('show');
    box.innerHTML = '';
  }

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
function renderAll()    { renderHeader(); renderStats(); renderItems(); }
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
  visible = getSortedItems(visible);

  if (!visible.length) {
    const isFiltered = filter !== 'todos' || filterRoom !== 'todos';
    wrap.innerHTML = `<div class="empty-state">
      <i class="ti ti-heart-off"></i>
      <h3>Nenhum item encontrado</h3>
      <p>${isFiltered ? 'Nenhum item com esse filtro.' : 'Clique em "Adicionar item" e comecem a montar a lista dos sonhos de vocês!'}</p>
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
}

function cardHTML(item) {
  const room    = roomById(item.room);
  const pClass  = { Alta:'p-alta', Média:'p-media', Baixa:'p-baixa' }[item.priority] || 'p-media';
  const origImg = esc(item.image || '');
  const proxImg = esc(imgProxy(item.image));
  const imgSec  = item.image
    ? `<img src="${proxImg}" alt="${esc(item.name)}" loading="lazy"
         onerror="if(!this.dataset.fb){this.dataset.fb=1;this.src='${origImg}'}else{this.replaceWith(Object.assign(document.createElement('div'),{className:'card-placeholder',innerHTML:'<i class=\\'ti ti-photo-off\\'></i><span>Sem imagem</span>'}))}">`
    : `<div class="card-placeholder"><i class="ti ti-photo"></i><span>Sem imagem</span></div>`;
  return `
    <div class="item-card${item.purchased?' purchased':''}" id="card-${item._key}">
      <div class="card-img-wrap">
        ${imgSec}
        ${item.purchased?'<div class="badge-purchased"><i class="ti ti-check"></i>Comprado</div>':''}
        <div class="badge-priority ${pClass}">${item.priority}</div>
      </div>
      <div class="card-body">
        <h3 class="item-name">${esc(item.name)}</h3>
        <div class="item-room-tag"><i class="ti ${room?room.icon:'ti-package'}"></i>${room?room.name:'Outros'}</div>
        <div class="item-price">${fmtBRL(item.price)}</div>
        ${item.notes?`<div class="item-notes">${esc(item.notes)}</div>`:''}
        <div class="card-actions">
          <a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" class="btn-act"><i class="ti ti-external-link"></i>Ver</a>
          <button class="btn-act buy${item.purchased?' done':''}" onclick="togglePurchased('${item._key}')">
            <i class="ti ${item.purchased?'ti-check':'ti-shopping-cart'}"></i>${item.purchased?'Comprado':'Comprar'}
          </button>
          <button class="btn-act edit" onclick="editItem('${item._key}')" title="Editar item"><i class="ti ti-edit"></i></button>
          <button class="btn-act del"  onclick="deleteItem('${item._key}')" title="Excluir"><i class="ti ti-trash"></i></button>
        </div>
      </div>
    </div>`;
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
  if (!url)   missing.push('URL do produto');
  if (!name)  missing.push('Nome do item');
  if (!price) missing.push('Preço');
  if (!room)  missing.push('Cômodo');
  if (missing.length) { alert('Preencha os campos obrigatórios:\n• ' + missing.join('\n• ')); return; }

  if (editingKey) {
    updateItem(editingKey, { url, name, price, room, priority: prio, notes, image: previewImg });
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
  setPrio('Média');
  previewImg = '';
}

/* ── URL PREVIEW ── */
let prevTimer = null;
R('f-url').addEventListener('input', schedulePrev);
R('f-url').addEventListener('paste', () => setTimeout(schedulePrev, 80));
function schedulePrev() { clearTimeout(prevTimer); prevTimer = setTimeout(() => fetchPreview(R('f-url').value.trim()), 900); }

async function fetchHtml(url) {
  const proxies = [
    async u => {
      const r = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(7000) });
      const j = await r.json();
      return j.contents;
    },
    async u => {
      const r = await fetch(`https://corsproxy.io/?${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(7000) });
      return r.text();
    },
    async u => {
      const r = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(7000) });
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

const BAD_IMG = /sprite|logo|icon|avatar|placeholder|pixel|\.svg(\?|$)/i;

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
// ponytail: raspa o Bing pelos proxies públicos — é best-effort e pode falhar quando
// o proxy estiver fora do ar. Para 100%, subir um backend com chave (Bing/Google CSE/IA).
async function searchImage(query) {
  if (!query || query.length < 3) return '';

  const local = await fetchLocalAPI(`/api/image?q=${encodeURIComponent(query)}`);
  if (local?.image) return local.image;

  const html = await fetchHtml(`https://www.bing.com/images/search?q=${encodeURIComponent(query)}&qft=+filterui:imagesize-large`);
  if (!html) return '';
  const m = html.match(/murl&quot;:&quot;(https?:[^&]+?)&quot;/) || html.match(/"murl":"(https?:[^"]+?)"/);
  return m ? m[1].replace(/\\u002f/gi, '/').replace(/\\\//g, '/') : '';
}

function showPreviewImg(src) {
  previewImg = src;
  R('url-preview').innerHTML = `<img src="${esc(imgProxy(src))}" alt="preview" onerror="previewErr()" />`;
}

function previewLoading(msg) {
  R('url-preview').innerHTML = `<div class="preview-status"><div class="spinner"></div> ${esc(msg)}</div>`;
}

// botão do estado de erro: tenta de novo usando o nome já preenchido
async function retrySearchImage() {
  const q = R('f-name').value.trim();
  if (!q) { toast('Preencha o nome do item primeiro', 'error', 'ti-alert-circle'); return; }
  previewLoading('Procurando imagem de "' + q + '"…');
  const found = await searchImage(q);
  if (found) showPreviewImg(found); else previewErr();
}

async function fetchPreview(url) {
  const box = R('url-preview');
  if (!url.startsWith('http')) { box.classList.remove('show'); return; }
  box.classList.add('show');
  previewLoading('Carregando prévia…');
  previewImg = '';

  let img = '', title = '';

  // 1) backend local, se estiver rodando
  const local = await fetchLocalAPI(`/api/preview?url=${encodeURIComponent(url)}&q=${encodeURIComponent(R('f-name').value.trim())}`);
  if (local) { img = local.image || ''; title = local.title || ''; }

  // 2) API de metadados
  const ml = img ? null : await fetchMicrolink(url);
  if (ml) {
    title = title || ml.title || '';
    if (ml.image && !BAD_IMG.test(ml.image)) img = ml.image;
  }

  // 3) raspagem direta da página (og:image, JSON-LD, <img>)
  if (!img) {
    const html = await fetchHtml(url);
    if (html) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      title = title || doc.querySelector('meta[property="og:title"]')?.content || doc.title || '';
      img = extractImage(doc, url);
    }
  }

  // título genérico de site bloqueado ("Mercado Libre") não vira nome do item
  if (title.trim().split(/\s+/).length >= 3 && !R('f-name').value.trim())
    R('f-name').value = title.trim().slice(0, 90);

  // 4) o site bloqueou (Mercado Livre e cia): busca a foto pelo nome
  if (!img) {
    const q = R('f-name').value.trim() || title.trim();
    if (q) { previewLoading('O site não entregou a foto — procurando em outra fonte…'); img = await searchImage(q); }
  }

  if (img) showPreviewImg(img); else previewErr();
}

function previewErr() {
  const box = R('url-preview');
  box.classList.add('show');
  box.innerHTML = `<div class="preview-status" style="flex-wrap:wrap">
      <i class="ti ti-photo-off" style="font-size:18px"></i> Sem imagem — busque pelo nome ou cole o link da foto
      <button type="button" class="btn-act" style="margin-left:auto" onclick="retrySearchImage()"><i class="ti ti-search"></i>Buscar</button>
      <input type="url" class="form-control" style="flex:1 0 100%;margin-top:8px" placeholder="https://…/foto.jpg"
             onchange="if(this.value.trim())showPreviewImg(this.value.trim())" />
    </div>`;
  previewImg = '';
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

document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closeShare(); } });
