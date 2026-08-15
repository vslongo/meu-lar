# meu-lar
sistema para gerenciar itens de compra para o seu lar

## API

REST com permissões por chave (`read`, `create`, `edit`, `delete`) para integrações externas.
Documentação completa: [docs/API.md](docs/API.md)

```bash
cp .env.example .env   # preencha MEULAR_API_KEYS
node --env-file=.env api/server.js
```
