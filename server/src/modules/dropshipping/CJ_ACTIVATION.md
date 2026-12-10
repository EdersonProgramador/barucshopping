# CJ Dropshipping — ativação (Open API 2.0)

Integração pronta no código (branch `feat/cj-dropshipping`), **desativada
por padrão** (`CJ_DS_ENABLED=false`) e **sem nenhuma conta criada**.
Nada foi cobrado e nenhuma chamada real saiu daqui: sem `CJ_API_KEY`,
o cliente recusa tudo com 503 ("não configurado").

## O que a CJ é

Segunda fonte internacional da BarucShopping (a primeira é o
AliExpress): catálogo geral, API REST direta e documentada, conta
gratuita, sem mensalidade obrigatória. Em SKUs sobrepostos com o
AliExpress, a CJ costuma ser 10–20% mais barata no produto — mas o
frete pode ser maior; compare sempre o custo final
(produto + frete + taxas), não o preço do produto.

Documentação oficial (consultada em 10/12/2026):
https://developers.cjdropshipping.com/en/api/api2/

## 1. Criar a conta e obter a API Key

1. Crie a conta em https://cjdropshipping.com (e-mail; sem cartão).
2. No painel, vá em **Apps** e instale o app **API**.
3. No centro pessoal, abra a aba **API** → **Add API** → copie a
   **API Key** gerada.
4. Guarde a chave com segurança. Ela NUNCA vai para o Git, para o
   chat, para logs ou para arquivos do repositório.

## 2. Variáveis de ambiente (Vercel, projeto `barucshopping-api`, Production)

| Variável | Valor | Para quê |
|---|---|---|
| `CJ_API_KEY` | a chave do passo 1 | autenticação (troca por access token, válido 180 dias) |
| `CJ_DS_ENABLED` | `true` | liga a integração (padrão: `false`) |
| `CJ_USD_BRL_RATE` | ex.: `5.50` | taxa USD→BRL usada para converter o custo na importação. **Confira a taxa vigente antes de importar** — o valor aplicado volta na resposta da importação |

Depois de salvar as variáveis, faça o redeploy da API.

## 3. Aplicar a migration

```bash
npx prisma migrate deploy
```

Migration: `server/prisma/migrations/20261210050000_dropshipping_cj/`
(cria `products.cjProductId`, `suppliers.cjSupplierId` e
`dropship_orders.cjOrderId`). Antes, rode `npx prisma validate`.

## 4. Testar com 1 produto (inativo)

Use as rotas admin (`requireAdmin`, base `/api/admin/dropshipping`):

```bash
# 1) Buscar produtos na CJ (ex.: o kit de faixa elástica)
POST /cj/search
{ "keywords": "resistance band set", "page": 1 }

# 2) Cotar o frete para o Brasil de uma variação (vid da busca)
POST /cj/freight
{ "vid": "<vid>", "quantity": 1 }

# 3) Importar como INATIVO (publish: false é o padrão)
POST /cj/import
{ "cjProductId": "<pid>", "categoryId": "<id-da-categoria>", "markupPercent": 100 }

# 4) Revisar no painel admin: título, imagens, custo (USD e BRL),
#    taxa aplicada, frete cotado e score do fornecedor. Só então
#    publicar (PATCH /api/products/<id> { "isActive": true }).
```

Regras da importação (iguais às do AliExpress):

- O produto nasce **inativo** para revisão.
- O **score do fornecedor** (0–100, `supplier.score.ts`) reprova
  (score 0) se: avaliação < 90% (quando informada), loja nova com
  < 100 pedidos, ou frete sem opção para o Brasil. Recomendado:
  importar só score ≥ 70.
- A CJ **não informa idade da loja nem avaliação positiva** — a
  idade desconhecida só perde os pontos de idade, não reprova
  sozinha. O score usa: pedidos do produto, origem do envio,
  prazo da linha de frete mais rápida e rastreio.
- O **frete NÃO entra no custo**: o preço de venda cobre
  custo + markup. A cotação do frete volta na resposta da
  importação — inclua uma margem para ele ou cobre o frete no
  checkout, senão a margem some no frete.
- O preço de venda é `custo × (1 + markup)`; markup padrão 100%
  (vende a 2x o custo).

## 5. Primeiro pedido real (fulfilment manual)

1. O pedido do cliente precisa estar **PAID** e ter **só itens CJ**
   (pedido misto é recusado — separe os pedidos).
2. O endereço precisa ter **telefone** (a CJ exige).
3. Chame `POST /cj/fulfill/<orderId>` (admin). O serviço:
   - agrupa os itens por **país de origem** (armazém com estoque);
   - cota o frete para o Brasil de cada grupo (linhas brasileiras
     preferidas: YunExpress Brazil Direct Line, Brazil Special Line,
     SFC Brazil Line);
   - cria **um pedido CJ por grupo** com `payType=3` ("create order
     only") — **não cobra o saldo da conta CJ**;
   - grava as linhas em `DropshipOrder` (`source='cj'`,
     `cjOrderId`) e marca o pedido local como `PROCESSING`.
4. **Pague o pedido dentro do painel da CJ** (o pedido nasce criado,
   não pago — igual ao AliExpress). Pedidos não pagos expiram.
5. Acompanhe com `POST /cj/tracking/<dropshipOrderId>/sync`
   (status + rastreio da CJ) ou `GET /cj/orders` (lista pedidos CJ).

## Custos e limites (conta gratuita)

- **Sem mensalidade.** Paga-se produto + frete + taxas por pedido.
- **Rate limit: 1 requisição/segundo** (10 req/s por IP no máximo).
  O cliente impõe 1,1s entre chamadas — não dispare rajadas.
- **Pontos (desde 01/06/2026):** a CJ cobra pontos por chamada em
  alguns endpoints (`/product/listV2` = 50 pts, `/product/query` =
  10, `/logistic/freightCalculate` = 10). A cota é da conta —
  acompanhe no painel da CJ; sem pontos, as chamadas são recusadas.
- **Prazo para o Brasil** (linhas diretas): YunExpress Brazil
  Direct Line 10–20 dias, Brazil Special Line 16–25 dias,
  SFC Brazil Line 15–20 dias. Some 3–5 dias de processamento
  antes do envio.

## O que falta para o primeiro pedido real

- [ ] Conta CJ criada + API Key obtida
- [ ] Variáveis na Vercel (`CJ_API_KEY`, `CJ_DS_ENABLED=true`,
      `CJ_USD_BRL_RATE` conferida) + redeploy da API
- [ ] Migration aplicada (`prisma migrate deploy`)
- [ ] 1 produto importado inativo, revisado e publicado
- [ ] Pedido de teste (comprar 1 unidade para o próprio endereço)
      antes de escalar o catálogo — valida qualidade, prazo real e
      embalagem
- [ ] Saldo na conta CJ (só se for pagar com `payType=2` no futuro;
      o fluxo atual usa `payType=3` + pagamento manual no painel)

## Arquivos desta integração

- `cj.client.ts` — cliente tipado (auth com cache do token em
  memória, busca, detalhe, estoque, frete, pedido, rastreio).
- `dropshipping.service.ts` — `importCJProduct`, `syncCJStock`,
  `fulfillCJOrder`, `syncCJTracking` + bloco `cj` em `getStatus()`.
- `dropshipping.routes.ts` — rotas admin `/cj/search`,
  `/cj/freight`, `/cj/import`, `/cj/sync/:productId`,
  `/cj/fulfill/:orderId`, `/cj/tracking/:dropshipOrderId/sync`,
  `/cj/orders` (todas atrás de `requireAdmin`).
- `supplier.score.ts` — idade de loja desconhecida não conta como
  "loja nova" no rejeite automático (a CJ não informa idade).
- `dropi-fulfillment.service.ts` — itens CJ não caem na fila Dropi.
- `server/prisma/migrations/20261210050000_dropshipping_cj/` —
  migration manual (não aplicada).
- `server/src/config/env.ts` + `server/.env.example` —
  `CJ_API_KEY`, `CJ_DS_ENABLED`, `CJ_USD_BRL_RATE`.
