# meu-lar
sistema para gerenciar itens de compra para o seu lar

## Rodando com backend (opcional)

O site funciona sozinho abrindo o `index.html`. Com o backend, a busca da imagem
do produto fica bem mais confiável (sem CORS e com User-Agent de navegador):

```
node --env-file=.env server.js
```

Acesse http://localhost:3000. Endpoints: `/api/preview?url=` e `/api/image?q=`
— os dois devolvem `images`, uma lista de fotos do mesmo produto, para o app
poder tentar a seguinte quando uma não abre. Se `GOOGLE_CSE_KEY` e
`GOOGLE_CSE_CX` estiverem no `.env`, a busca da foto pelo nome usa o Google
Custom Search; sem eles, cai na raspagem do Bing.

## Foto do produto

Quando a loja não entrega a foto (Mercado Livre e cia bloqueiam), o app procura
o **mesmo produto pelo nome** em outra fonte, confirma que a foto realmente abre
e grava a que funcionou — inclusive para itens antigos que ficaram sem imagem, e
para links de foto que morreram depois. No card dá para mandar buscar de novo;
na hora de adicionar/editar dá para trocar por outra foto do mesmo produto ou
colar o link de uma.

No GitHub Pages não há backend, e aí essa busca depende de proxies públicos de
CORS, que vivem caindo — lá ela é best-effort. O caminho confiável seria o
`IMAGE_SEARCH` em `js/config.js` (Google Programmable Search, que responde com
CORS), mas em 02/12/2026 a Custom Search JSON API devolveu 403 "This project
does not have the access" tanto num projeto novo quanto no projeto do Firebase,
com a API ativada e depois de esperar. O mecanismo de busca (`cx`) já está
criado e configurado com as lojas brasileiras; se o Google liberar o acesso,
basta preencher a chave. Vale lembrar que o Programmable Search está sendo
encerrado: a opção "pesquisar em toda a web" some em 01/01/2027.

Com o `server.js` rodando em casa, a busca funciona sem depender de nada disso.

## Login (conta Google)

Cada pessoa entra com a conta Google e o app descobre sozinho qual é a casa dela
— o `?casa=` no link só é necessário no convite. Roda no GitHub Pages, sem
servidor. No console do Firebase:

1. `Authentication → Sign-in method → Google → Ativar`.
2. `Authentication → Settings → Authorized domains → Add domain` → `vslongo.github.io`.

O id da casa fica em `usuarios/<uid>/casa` e quem tem acesso em
`casas/<id>/membros/<uid>`. As regras em uso hoje (`Realtime Database → Regras`):

```json
{
  "rules": {
    "casas": {
      "$casa": { ".read": "$casa.length >= 10", ".write": "$casa.length >= 10" }
    },
    "usuarios": {
      "$uid": { ".read": "$uid === auth.uid", ".write": "$uid === auth.uid" }
    }
  }
}
```

A regra de `usuarios` é obrigatória: sem ela a gravação do vínculo é negada. A de
`casas` ainda deixa qualquer um que saiba o id ler e escrever. Para fechar por
membro — mais seguro, e por isso o app já grava `membros` — troque o bloco `casas`
por:

```json
    "casas": {
      "$casa": {
        ".read":  "auth != null && data.child('membros').child(auth.uid).exists()",
        ".write": "auth != null && (!data.child('membros').exists() || data.child('membros').child(auth.uid).exists())"
      }
    }
```

Faça isso só depois que as duas contas tiverem logado uma vez (é o login que grava
`membros`), senão você se tranca para fora da própria lista.
