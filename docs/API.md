# API do Nosso Lar — v1

API REST para cadastrar, listar, editar e excluir itens da lista de compras da casa.
Feita para integrações externas (ex.: **Hybrid Chat**).

- **Base URL (local):** `http://localhost:3000/v1`
- **Formato:** JSON (`UTF-8`)
- **Persistência:** mesmo Firebase Realtime Database usado pelo site — o que a API grava aparece na hora em `index.html`, e vice-versa.

---

## 1. Como subir a API

```bash
node --env-file=.env api/server.js   # ou: npm start
```

Sem `.env`, exporte as variáveis na mão:

```bash
MEULAR_API_KEYS="ml_live_xxx:read,create,edit,delete" node api/server.js
```

Zero dependências: só Node 18+ (`node:http` + `fetch` nativo). O `package.json` existe só para os hosts detectarem o runtime — não há nada para instalar.

Self-check da validação e das permissões:

```bash
node api/test.js
```

### Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `MEULAR_API_KEYS` | sim | Chaves e permissões. Formato: `chave:escopo,escopo; outra:escopo` |
| `FIREBASE_DB_URL` | não | URL do Realtime Database. Padrão: o banco do projeto `nosso-lar-11d68` |
| `FIREBASE_AUTH` | não | Token/secret, só se as regras do banco exigirem autenticação |
| `PORT` | não | Padrão `3000` |

---

## 2. Autenticação

Toda rota (menos `/v1/health`) exige uma chave de API, em um destes headers:

```
Authorization: Bearer ml_live_xxx
```
```
X-API-Key: ml_live_xxx
```

Chave ausente ou desconhecida → **401**.

## 3. Permissões (escopos)

Cada chave carrega uma lista de escopos. O escopo necessário é definido pelo método HTTP:

| Escopo | Libera | Rotas |
|---|---|---|
| `read` | Listar itens | `GET /v1/itens` |
| `create` | Cadastrar item | `POST /v1/itens` |
| `edit` | Editar item | `PATCH /v1/itens/{id}` |
| `delete` | Excluir item | `DELETE /v1/itens/{id}` |

Chave válida mas sem o escopo → **403** com a lista do que ela pode fazer:

```json
{ "error": "sua chave não tem a permissão \"delete\"", "permissoes": ["read", "create"] }
```

Exemplos de configuração:

```bash
# chave total (integração de escrita)
MEULAR_API_KEYS="ml_live_xxx:read,create,edit,delete"

# chave total + chave somente leitura (ex.: dashboard)
MEULAR_API_KEYS="ml_live_xxx:read,create,edit,delete; ml_ro_yyy:read"

# chave que cadastra mas nunca apaga
MEULAR_API_KEYS="ml_bot_zzz:read,create"
```

Alterou `MEULAR_API_KEYS`? Reinicie o processo — as chaves são lidas no boot.

## 4. Código da casa

Todo item pertence a uma casa. Informe o código em **todas** as chamadas:

```
X-Casa-Id: SEU_CODIGO_DA_CASA
```

ou por query string: `?casa=SEU_CODIGO_DA_CASA`.

O código aparece no rodapé de sincronização do site ("Código da casa") e no modal *Compartilhar*.
Ausente ou fora do padrão `[A-Za-z0-9_-]{1,64}` → **400**.

---

## 5. Endpoints

### `GET /v1/health`
Sem autenticação. Responde `200 {"ok": true}`.

### `GET /v1/itens` — escopo `read`
Lista todos os itens da casa.

**200**
```json
{
  "total": 1,
  "itens": [
    {
      "id": "-NxAbc123",
      "url": "https://www.loja.com.br/sofa-3-lugares",
      "name": "Sofá 3 lugares",
      "price": 2499.9,
      "room": "sala",
      "priority": "Alta",
      "notes": "Cor cinza",
      "purchased": false,
      "image": "",
      "createdAt": 1755264000000
    }
  ]
}
```

### `POST /v1/itens` — escopo `create`
Cadastra um item. Retorna **201** com o item criado e seu `id`.

Corpo mínimo:
```json
{
  "url": "https://www.loja.com.br/sofa-3-lugares",
  "name": "Sofá 3 lugares",
  "price": 2499.90,
  "room": "sala"
}
```

### `PATCH /v1/itens/{id}` — escopo `edit`
Edita parcialmente. Envie **só** os campos que mudam (ao menos um). Retorna **200** com o item já atualizado.

```json
{ "price": 2199.00, "purchased": true }
```

### `DELETE /v1/itens/{id}` — escopo `delete`
Exclui o item. Retorna **200**:

```json
{ "id": "-NxAbc123", "deletado": true }
```

---

## 6. Campos do item

| Campo | Tipo | Obrigatório no `POST` | Regras |
|---|---|---|---|
| `url` | string | sim | Precisa começar com `http://` ou `https://` |
| `name` | string | sim | Não vazio; cortado em 120 caracteres |
| `price` | number | sim | Em reais, `>= 0`. Use ponto: `2499.90`, **não** `"R$ 2.499,90"` |
| `room` | string | sim | Um dos IDs de cômodo abaixo |
| `priority` | string | não | `Alta`, `Média` ou `Baixa` (padrão `Média`) |
| `notes` | string | não | Cortado em 500 caracteres |
| `purchased` | boolean | não | Padrão `false` |

Campos fora dessa lista são **rejeitados** com **422** (`id`, `image` e `createdAt` são gerados pela API).

### IDs de cômodo

`sala` · `quarto` · `cozinha` · `banheiro` · `area-servico` · `home-office` · `area-externa` · `outros`

---

## 7. Erros

| Código | Quando |
|---|---|
| `400` | Código da casa inválido/ausente, ou JSON malformado |
| `401` | Chave de API ausente ou inválida |
| `403` | Chave sem o escopo necessário |
| `404` | Rota ou item inexistente |
| `405` | Método não suportado |
| `422` | Corpo válido como JSON, mas reprovado na validação |
| `500` | Falha ao falar com o Firebase |

Sempre no formato `{ "error": "mensagem em português" }`.

---

## 8. Exemplos (`curl`)

```bash
KEY=ml_live_xxx
CASA=seu_codigo_da_casa
BASE=http://localhost:3000/v1
```

Listar:
```bash
curl -H "Authorization: Bearer $KEY" -H "X-Casa-Id: $CASA" $BASE/itens
```

Cadastrar:
```bash
curl -X POST $BASE/itens -H "Authorization: Bearer $KEY" -H "X-Casa-Id: $CASA" -H "Content-Type: application/json" -d '{"url":"https://loja.com/sofa","name":"Sofá 3 lugares","price":2499.90,"room":"sala","priority":"Alta"}'
```

Editar (marcar como comprado):
```bash
curl -X PATCH $BASE/itens/-NxAbc123 -H "Authorization: Bearer $KEY" -H "X-Casa-Id: $CASA" -H "Content-Type: application/json" -d '{"purchased":true}'
```

Excluir:
```bash
curl -X DELETE $BASE/itens/-NxAbc123 -H "Authorization: Bearer $KEY" -H "X-Casa-Id: $CASA"
```

---

## 9. Deploy no Render

O site (`index.html`, `style.css`, `js/`) roda no **GitHub Pages**. A API **não** — Pages só serve arquivo estático. Suba a API separada, como **Web Service** no Render:

| Campo | Valor |
|---|---|
| Tipo | **Web Service** (não Static Site) |
| Repositório | `vslongo/meu-lar` |
| Branch | `feature/api-permissoes` (ou `main`, depois do merge) |
| Runtime | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Health Check Path | `/v1/health` |

**Environment Variables** (aba *Environment*, não commite isso):

| Chave | Valor |
|---|---|
| `MEULAR_API_KEYS` | `ml_live_...:read,create,edit,delete; ml_ro_...:read` |
| `FIREBASE_DB_URL` | `https://nosso-lar-11d68-default-rtdb.firebaseio.com` |

Não defina `PORT` — o Render injeta a dele e o servidor já respeita.

Depois do deploy a base vira `https://<seu-servico>.onrender.com/v1`. Teste:

```bash
curl https://<seu-servico>.onrender.com/v1/health
```

No plano free o serviço hiberna sem tráfego; a primeira chamada depois disso leva ~50s. Se o chat estourar timeout, é isso.

## 10. Integração com o Hybrid Chat

Configure a ferramenta HTTP do chat assim:

- **Base URL:** `https://<seu-servico>.onrender.com/v1` (ver seção 9; em teste local, exponha a porta 3000 por túnel — `ngrok http 3000` ou similar)
- **Headers fixos:**
  - `Authorization: Bearer <chave enviada separadamente>`
  - `X-Casa-Id: <código da casa>`
  - `Content-Type: application/json`
- **Ações:** `GET /itens`, `POST /itens`, `PATCH /itens/{id}`, `DELETE /itens/{id}`

Fluxo recomendado para editar/excluir: chame `GET /itens` primeiro para pegar o `id`, já que o usuário fala pelo nome do item, não pelo ID.

CORS está liberado para qualquer origem, então dá para chamar direto do navegador.

---

## 11. Notas de segurança

- A chave dá acesso a **qualquer** casa cujo código o chamador conheça — o código da casa é o único segredo do app hoje. Trate a chave e o código como senhas.
- `.env` está no `.gitignore`. Nunca faça commit de chave real.
- Para revogar uma chave: remova de `MEULAR_API_KEYS` e reinicie.
- Não há rate limit. Se a API for para a internet aberta, coloque atrás de um proxy que limite requisições.
