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
