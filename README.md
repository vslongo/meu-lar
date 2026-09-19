# meu-lar
sistema para gerenciar itens de compra para o seu lar

## Rodando com backend (opcional)

O site funciona sozinho abrindo o `index.html`. Com o backend, a busca da imagem
do produto fica bem mais confiável (sem CORS e com User-Agent de navegador):

```
node --env-file=.env server.js
```

Acesse http://localhost:3000. Endpoints: `/api/preview?url=` e `/api/image?q=`.
Se `GOOGLE_CSE_KEY` e `GOOGLE_CSE_CX` estiverem no `.env`, a busca da foto pelo
nome usa o Google Custom Search; sem eles, cai na raspagem do Bing.

## Login (conta Google)

Cada pessoa entra com a conta Google e o app descobre sozinho qual é a casa dela
— o `?casa=` no link só é necessário no convite. Roda no GitHub Pages, sem
servidor. No console do Firebase:

1. `Authentication → Sign-in method → Google → Ativar`.
2. `Authentication → Settings → Authorized domains → Add domain` → `vslongo.github.io`.

O id da casa fica em `usuarios/<uid>/casa` e quem tem acesso em
`casas/<id>/membros/<uid>`. Regras recomendadas em
`Realtime Database → Rules` (a casa que ainda não tem `membros` é adotada no
primeiro login de quem entrar nela):

```json
{
  "rules": {
    "usuarios": {
      "$uid": { ".read": "$uid === auth.uid", ".write": "$uid === auth.uid" }
    },
    "casas": {
      "$casa": {
        ".read":  "auth != null && data.child('membros').child(auth.uid).exists()",
        ".write": "auth != null && (!data.child('membros').exists() || data.child('membros').child(auth.uid).exists())"
      }
    }
  }
}
```
