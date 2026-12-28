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

## Claude no app

De hora em hora, das 7h às 23h, uma tarefa agendada do Claude
(claude.ai/code/routines) confere os preços e as fotos da lista. Ela roda na nuvem e
usa o limite do próprio plano do Claude: sem Zapier e sem chave de API.

A conta fica no `auxiliar/compras.js`; o Claude só compara produtos:

1. `buscar` lê a lista, procura no Buscapé os itens pendentes (até 40, prioridade
   Alta primeiro) e mostra só os que mudaram desde a última conferência. Se nada
   mudou, a rodada acaba aqui e quase não gasta. Uma vez por dia revê tudo.
2. O Claude escolhe a oferta que é do mesmo produto, escreve a recomendação e
   confere as fotos que o site escolheu sozinho.
3. `gravar` calcula os descontos, grava na lista e mostra o e-mail, se houver.
4. O Claude manda o e-mail pelo Gmail e roda `avisado`.

É promoção quando está 10% abaixo do preço anotado na lista, ou 10% abaixo do preço
normal depois de 5 dias de histórico. Aparece no card e no painel "Auxiliar de
compras"; quem marcar "Me avisar por e-mail" recebe também por e-mail, sem repetir a
mesma promoção (só se cair mais 3% ou após 14 dias).

O que fica no Firebase, dentro de `casas/<id>`: `itens/<item>/oferta` (última
oferta), `precos/<item>/<dia>` (menor preço de cada dia), `conferidos/<item>`
(o que o Claude já comparou), `avisos/<uid>` (e-mail de quem pediu aviso) e `avisados/<item>` (o que já foi avisado).

Para configurar do zero, crie a tarefa com este repositório e o conector do Gmail. O
código da casa vai **só no texto da tarefa**: ele dá acesso à lista e não pode vir
para cá. O ambiente da tarefa precisa liberar três endereços em "Allowed domains":
`www.buscape.com.br`, `r.jina.ai` e `nosso-lar-11d68-default-rtdb.firebaseio.com`.

A tarefa acessa o Firebase pela regra atual de `casas` (quem sabe o código lê e
escreve). Se um dia fechar por membro, como descrito em "Login", ela para de
funcionar até ganhar um acesso próprio.

Testes: `node test.js`.

## Foto do produto

Quando a loja não entrega a foto (Mercado Livre e cia bloqueiam), o app procura
o **mesmo produto pelo nome** em outra fonte, confirma que a foto realmente abre
e grava a que funcionou — inclusive para itens antigos que ficaram sem imagem, e
para links de foto que morreram depois. No card dá para mandar buscar de novo;
na hora de adicionar/editar dá para trocar por outra foto do mesmo produto ou
colar o link de uma.

No site publicado a busca é no Buscapé, pelo leitor gratuito Jina (`r.jina.ai`, até 20
buscas por minuto), e a escolha é por comparação de nome (`js/buscape.js`). Se nada
for parecido o bastante, o item fica sem foto. A foto escolhida assim entra marcada
com `fotoAuto`, e na manhã seguinte o Claude confirma ou troca. Foto que você escolheu
ele não mexe. Busca automática sem resultado só se repete após 7 dias; o botão do card
busca na hora.

Com o `server.js` rodando em casa, a busca é local. O `IMAGE_SEARCH` em `js/config.js`
(Google Programmable Search) segue sem uso: a API devolve 403 e o serviço está sendo
encerrado.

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
