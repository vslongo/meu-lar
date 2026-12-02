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
const IMAGE_SEARCH = { key: "", cx: "" };
