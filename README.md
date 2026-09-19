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
