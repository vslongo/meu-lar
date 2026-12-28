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

## Claude no app (via Zapier)

Dois workflows no Zapier fazem o trabalho que um site estático não consegue. O
código deles está em `zapier/`; usam o Claude já incluso no Zapier, sem chave da
Anthropic.

- **Foto do produto** (`zapier/foto/workflow.ts`): o app manda nome e link para um
  webhook, o Zapier junta fotos do Buscapé e da página da loja, o Claude escolhe
  só as do mesmo produto e a resposta volta por `casas/<id>/pedidos/<pedido>`
  (o app apaga depois de ler). Leva uns 15 segundos, às vezes até 1 minuto se o Zapier segurar o webhook na fila. Busca automática sem
  resultado só se repete após 7 dias; o botão do card busca na hora.
- **Auxiliar de compras** (`zapier/ofertas/workflow.ts`): todo dia às 9h confere no
  Buscapé o preço dos itens pendentes (até 40, prioridade Alta primeiro). O Claude
  confirma que a oferta é do mesmo produto e escreve a recomendação. É promoção
  quando está 10% abaixo do preço anotado na lista, ou 10% abaixo do preço normal
  depois de 5 dias de histórico. Aparece no card e no painel "Auxiliar de compras";
  quem marcar "Me avisar por e-mail" recebe também por e-mail, sem repetir a mesma
  promoção (só se cair mais 3% ou após 14 dias).

O que fica no Firebase, dentro de `casas/<id>`: `itens/<item>/oferta` (última
oferta), `precos/<item>/<dia>` (histórico), `avisos/<uid>` (e-mail de quem pediu
aviso) e `avisados/<item>` (o que já foi avisado).

Para configurar do zero: crie os dois workflows no Zapier com esses arquivos (o
primeiro com gatilho Webhooks "Catch Hook", o segundo com Schedule diário), troque
`COLE_AQUI_O_CODIGO_DA_CASA` pelo código da casa **só no Zapier** (ele dá acesso à
lista, não pode vir para o repositório) e cole o endereço do webhook em `AGENTE`,
no `js/config.js`. Com `AGENTE.foto` vazio, o app volta para a busca antiga.

Os workflows acessam o Firebase pela regra atual de `casas` (quem sabe o código lê
e escreve). Se um dia fechar por membro, como descrito em "Login", eles param até
ganharem uma conexão Firebase no Zapier.

## Foto do produto

Quando a loja não entrega a foto (Mercado Livre e cia bloqueiam), o app procura
o **mesmo produto pelo nome** em outra fonte, confirma que a foto realmente abre
e grava a que funcionou — inclusive para itens antigos que ficaram sem imagem, e
para links de foto que morreram depois. No card dá para mandar buscar de novo;
na hora de adicionar/editar dá para trocar por outra foto do mesmo produto ou
colar o link de uma.

No site publicado quem procura é o Claude (seção acima). Com o `server.js` rodando em
casa, a busca é local. Sem nenhum dos dois, sobram proxies públicos de CORS, que
vivem fora do ar. O `IMAGE_SEARCH` em `js/config.js` (Google Programmable Search)
segue sem uso: a API devolve 403 e o serviço está sendo encerrado.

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
