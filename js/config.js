// Cole sua configuração do Firebase aqui.
// Como obter: console.firebase.google.com → Seu projeto → Configurações → Adicionar app (Web)
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyD3bq2exUnFL80RjYAODbWhr4UmXQZ-zso",
  authDomain:        "nosso-lar-11d68.firebaseapp.com",
  databaseURL:       "https://nosso-lar-11d68-default-rtdb.firebaseio.com",
  projectId:         "nosso-lar-11d68",
  storageBucket:     "nosso-lar-11d68.firebasestorage.app",
  messagingSenderId: "1067417793362",
  appId:             "1:1067417793362:web:2212a1080fb8a72b69808b"
};

// (opcional) Busca da foto pelo nome do produto feita direto do navegador.
// No GitHub Pages não há backend, e os proxies públicos usados como alternativa
// vivem caindo — com estas duas chaves a busca passa a ser confiável.
// 1. programmablesearchengine.google.com → criar mecanismo → "Pesquisar em toda
//    a web" e "Busca de imagens" ligados → copiar o ID (cx).
// 2. console.cloud.google.com → APIs → Custom Search API → Credenciais → chave.
//    Restrinja a chave ao seu domínio (vslongo.github.io) — ela fica visível aqui.
// Estado em 02/12/2026: o mecanismo (cx) existe e funciona, mas a Custom Search
// JSON API responde 403 "This project does not have the access" em projeto novo
// e no projeto do Firebase, mesmo ativada e após esperar. O Google está
// encerrando o Programmable Search (a busca em toda a web sai em 01/01/2027).
// Se o acesso for liberado, basta preencher key — o resto já está pronto.
const IMAGE_SEARCH = { key: "", cx: "a0cea17a4d1554cbb" };

// Claude no Zapier: acha a foto certa do produto e confere promoções todo dia.
// O endereço pode ficar público porque o Zapier só atende a casa de vocês (a lista
// CASAS dentro do workflow). Vazio = desliga o Claude e volta para a busca antiga.
// Código e passo a passo em zapier/ e no README.
const AGENTE = { foto: "https://hooks.zapier.com/hooks/catch/29915750/M8J7v4i70BlfixgX/" };
