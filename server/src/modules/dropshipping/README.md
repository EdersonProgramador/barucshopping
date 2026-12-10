# Dropshipping — AliExpress + Dropify (integração direta, sem Shopify/DSers)

Integração direta com as APIs de Dropshipping do AliExpress e da Dropify,
feita para a BarucShopping (Express + Prisma). O DSers não tem plugin para
loja própria; a integração do AliExpress usa a mesma API que o DSers usa
por baixo. A Dropify é a segunda fonte (nacional) — ver seção própria
abaixo; **nada da Dropify está ativo** (endpoints a confirmar no painel).

## O que foi construído (v1)

- `aliexpress.client.ts` — cliente da AliExpress Open Platform: assinatura
  HMAC-MD5 (`app_key` + `timestamp` + `sign`), métodos `searchProducts`,
  `getProduct`, `getLogisticsOptions`, `createOrder`
  (`aliexpress.ds.order.create`) e `getOrder`
  (`aliexpress.ds.trade.order.get`). Credenciais só por variável de ambiente;
  nunca são logadas nem devolvidas em resposta.
- `supplier.score.ts` — avaliação de fornecedor (0–100, função pura):
  avaliação positiva 30 pts, tempo de loja 20 pts, volume de pedidos 15 pts,
  envio do Brasil/Choice 15 pts, prazo de entrega 20 pts. Reprova automática
  (score 0) se avaliação < 90%, loja < 6 meses com < 100 pedidos, ou envio
  sem rastreio. Recomendado: importar só score >= 70.
- `dropshipping.service.ts` — `importProduct` (AliExpress → Product local,
  com custo, margem e fornecedor), `syncStock`, `fulfillOrder` (manual) e
  `syncTracking`.
- `dropshipping.routes.ts` — rotas admin (`requireAdmin`):
  - `GET /admin/dropshipping/status` — inclui bloco `dropify` (configurado? ativado? produtos/pedidos)
  - `GET /admin/dropshipping/auth/status` — token armazenado? expiração? (nunca o token)
  - `GET /admin/dropshipping/selection-report` — produtos publicados + placeholder GA
  - `POST /admin/dropshipping/import` — `{ aliexpressProductId, categoryId, markupPercent?, titleOverride?, publish? }`
  - `POST /admin/dropshipping/sync/:productId`
  - `POST /admin/dropshipping/fulfill/:orderId`
  - `POST /admin/dropshipping/tracking/:dropshipOrderId/sync`
  - `POST /admin/dropshipping/dropify/import` — `{ dropifyProductId, categoryId, markupPercent?, titleOverride?, publish? }`
  - `POST /admin/dropshipping/dropify/sync/:productId`
  - `POST /admin/dropshipping/dropify/fulfill/:orderId`
  - `POST /admin/dropshipping/dropify/tracking/:dropshipOrderId/sync`
  - `POST /admin/dropshipping/clear-demo-products` — `{ "confirm": "APAGAR" }`, apaga produtos fictícios (ver abaixo)
- `aliexpress.auth.ts` — OAuth AliExpress: troca do `code` pelo access token
  no callback e grava em `AliExpressAuth` (linha única, id "default").
- Rota pública `GET /api/dropshipping/aliexpress/callback` (sem auth — é o
  redirect do AliExpress), registrada no App Console como callback do app
  BarucShopping (AppKey 564688, categoria Drop Shipping, status Online).
- Prisma — novos modelos `Supplier` e `DropshipOrder`; `Product` ganhou
  `supplierId`, `supplierSku`, `costPrice`, `aliexpressProductId` e
  `dropshipEnabled`. Migration em
  `server/prisma/migrations/20261208180000_dropshipping_aliexpress/`
  (gerada manualmente — **não** aplicada em banco nenhum).

## OAuth — callback e autorização do vendedor (app BarucShopping)

- App criado em 08/12/2026: **BarucShopping, AppKey 564688, categoria Drop
  Shipping, status Online**. Callback registrada:
  `https://barucshopping.com.br/api/dropshipping/aliexpress/callback`
  (endpoint implementado em `aliexpress.auth.ts` + rota pública
  `GET /api/dropshipping/aliexpress/callback`).
- Cadastro de desenvolvedor: enviado em 08/12/2026, **em análise (2 a 5 dias
  úteis)**. A autorização do vendedor só funciona depois da aprovação.
- Depois da aprovação: em App Console > **Auth Management**, autorize a
  conta de vendedor da loja. O AliExpress redireciona para o callback com
  `?code=...&state=...`; o backend troca o código pelo access token
  (+ refresh token) e grava em `AliExpressAuth` (tabela
  `aliexpress_auth`, migration
  `server/prisma/migrations/20261208191500_aliexpress_auth/`).
- `GET /api/admin/dropshipping/auth/status` mostra se há token e quando
  expira — nunca o valor do token.
- ⚠️ O endpoint exato de troca de token (`oauth.aliexpress.com/token`,
  `grant_type=authorization_code`) e os nomes de método ds.* **não foram
  verificados ao vivo** — confirme na ferramenta de teste da API da Open
  Platform antes do primeiro uso real e corrija `aliexpress.auth.ts` /
  `aliexpress.client.ts` se necessário.
- TODO de segurança: criptografar accessToken/refreshToken em repouso
  antes de ir ao ar (ver TODO no modelo `AliExpressAuth`).

## Dropify — dropshipping nacional (integração em preparação, 09/12/2026)

Segunda fonte de produtos, com estoque no Brasil — preparada no código
sem ativar nada pago e sem criar conta. **Nada da Dropify está ativo**:
`DROPIFY_ENABLED` é `false` por padrão e o cliente tem uma trava
(`assertEndpointsConfirmed()`) que impede qualquer chamada real até a
documentação ser confirmada no painel.

### O que foi pesquisado (fontes acessadas em 09/12/2026)

- **Empresa**: Dropify, atacadista digital brasileiro (DROPIFY S.A., CNPJ
  41.913.041/0001-56), catálogo com 4.000+ produtos de marcas nacionais
  (Philco, Britânia, Multilaser, Tramontina, Pais & Filhos, Big Star),
  estoque nacional, sem pedido mínimo, carteira virtual pré-paga.
  Fonte: https://dropify.com.br e https://dropify.com.br/llms-full.txt
  (atualizado em 02/11/2025).
- **API existe (JSON/REST)** e cobre: Controle de Pedidos, Cálculo de
  Frete, Estoque por usuário, Preço dos produtos por usuário, Produtos &
  Categorias, Envio/Recebimento de Notas Fiscais, Envio/Recebimento de
  Etiquetas e Webhooks.
  Fonte: https://dropify.com.br/seja-integrador
- **Documentação NÃO é pública**: https://dropify.com.br/api só tem um
  botão "Acessar documentação" que leva ao painel do lojista
  (https://app.dropify.com.br, exige login). **Não foi possível confirmar
  em fonte pública**: URL base da API, caminhos dos endpoints, esquema de
  autenticação e nomes exatos dos campos de request/response. Tudo isso
  está marcado como **"a confirmar no painel da Dropify"** em
  `dropify.client.ts` (constante `DROPIFY_ENDPOINTS` com valores
  provisórios + trava `assertEndpointsConfirmed()`).
- **Planos (lojista)** — https://dropify.com.br/llms-full.txt:
  | Plano | Mensalidade | Acesso à API |
  |---|---|---|
  | Experience | R$ 149/mês | NÃO listado |
  | **Start** | **R$ 249/mês** | **SIM — menor plano com API** |
  | Pro | R$ 449/mês | SIM |
  | Scale | R$ 699/mês | SIM |
  Todos com fidelidade de 12 meses; pagamento por PIX, boleto ou cartão;
  integrações avulsas a partir de R$ 400. Multa por cancelamento
  antecipado de 10% a 40% das mensalidades restantes (fonte secundária).
  **Custo mensal do plano que libera a API: R$ 249/mês (Start)** — além
  do custo dos produtos, pagos com saldo da carteira pré-paga.
- **Requisitos do lojista**: CNPJ ativo + Inscrição Estadual (MEI com
  atividades de comércio varejista — Classe 47 — aceito, com certificado
  digital), emissão de NF-e obrigatória, carteira pré-paga, sem pedido
  mínimo.
- **Homologação de integrador** (para a integração customizada):
  CNPJ válido (MEI aceito), 2+ anos de experiência com desenvolvimento,
  portfólio e assinatura do termo de homologação; solicitar à equipe
  comercial. **Não há custo para o integrador usar a API** — só o
  lojista paga mensalidade + produtos.
  Fonte: https://dropify.com.br/seja-integrador
- **Não confundir**: existem outras empresas chamadas "Dropify" —
  dropify.shop (plataforma internacional de COD, em USD, sem API
  pública segundo a própria central de ajuda), dropify.dev (fila
  virtual) e dropify.cloud (MCP de merch). Esta integração é SOMENTE
  com a brasileira **dropify.com.br**.

### O que foi construído (código, sem ativar)

- `dropify.client.ts` — cliente tipado seguindo o padrão do
  `aliexpress.client.ts`: `searchProducts`, `getProduct`,
  `getFreightQuote`, `createOrder`, `getOrder` + `normalizeProduct`
  (lê vários apelidos de campo, preços em reais → centavos). Credenciais
  só por env (`DROPIFY_API_BASE_URL`, `DROPIFY_API_TOKEN`); nada é
  logado. Autenticação provisória `Authorization: Bearer <token>` —
  **a confirmar no painel**.
- `dropshipping.service.ts` — `importDropifyProduct` (produto nasce
  inativo para revisão; fornecedor único "Dropify"; **sem score de
  fornecedor** — o score é específico do AliExpress), `syncDropifyStock`,
  `fulfillDropifyOrder` (manual, só pedidos PAID, itens só-Dropify) e
  `syncDropifyTracking`; `getStatus()` inclui o bloco `dropify`.
  `clearDemoProducts` nunca toca produto Dropify
  (`dropifyProductId IS NULL` no filtro).
- `dropshipping.routes.ts` — rotas admin `/dropify/import`,
  `/dropify/sync/:productId`, `/dropify/fulfill/:orderId`,
  `/dropify/tracking/:dropshipOrderId/sync`.
- Prisma — `Product.dropifyProductId`, `Supplier.dropifySupplierCode`,
  `DropshipOrder.source` (`'aliexpress' | 'dropify'`) e
  `DropshipOrder.dropifyOrderId`; `aliexpressOrderId` virou opcional.
  Migration em
  `server/prisma/migrations/20261209130000_dropshipping_dropify/`
  (gerada manualmente — **não** aplicada em banco nenhum).

### Diferenças para o AliExpress (importantes na operação)

- **Carteira pré-paga**: o pedido Dropify só é aprovado se houver saldo
  suficiente na carteira do lojista. Confira o saldo no painel antes de
  enviar o pedido (`fulfillDropifyOrder`).
- **Frete por pedido**: o frete é cotado por CEP de destino
  (`getFreightQuote`) — não entra no custo da importação. Inclua uma
  margem para o frete no markup ou cobre o frete no checkout.
- **NF-e obrigatória**: confirmar no painel se o CPF do destinatário vai
  no payload do pedido (o código já envia `cpf` quando o endereço tem o
  campo; o `Address` atual não tem CPF — ver "O que NÃO está pronto").
- **Sem score de fornecedor**: a Dropify valida os fornecedores
  nacionalmente; não há avaliação por loja como no AliExpress.

### Passo a passo de ativação (nada feito — fazer quando houver caixa)

1. **CNPJ + Inscrição Estadual**: formalizar a empresa (MEI Classe 47
   aceito, com certificado digital) — pré-requisito do cadastro.
2. **Conta de lojista**: criar em https://app.dropify.com.br e aguardar
   aprovação do cadastro empresarial.
3. **Plano Start (R$ 249/mês) ou superior** — é o menor plano com
   "Acesso à API". Fidelidade de 12 meses; confirme o valor vigente no
   site antes de assinar (preços mudam).
4. **Homologação de integrador** (se a Dropify exigir para a integração
   customizada): solicitar à equipe comercial com CNPJ, portfólio e
   termo de homologação.
5. **Documentação da API**: dentro do painel do lojista, ler a
   documentação e corrigir em `dropify.client.ts`: URL base, caminhos
   em `DROPIFY_ENDPOINTS`, esquema de autenticação e campos de
   request/response; depois remover a trava `assertEndpointsConfirmed()`.
6. **Credenciais**: copiar a chave/token do painel para as variáveis de
   ambiente da API na Vercel (nunca em chat): `DROPIFY_API_BASE_URL`,
   `DROPIFY_API_TOKEN`. Só então `DROPIFY_ENABLED=true`.
7. **Carteira pré-paga**: carregar saldo antes do primeiro pedido real.
8. **Teste com 1 produto**: importar com `publish: false`, revisar
   título/imagens/preço/margem (lembrando do frete), publicar, fazer um
   pedido de teste e acompanhar o rastreio.

## CJ Dropshipping — 2ª fonte internacional (integração pronta, 10/12/2026)

Segunda fonte de produtos, com estoque internacional e API REST
direta documentada publicamente (Open API 2.0). **Nada da CJ está
ativo**: `CJ_DS_ENABLED` é `false` por padrão, nenhuma conta foi
criada e nenhuma chamada real saiu — sem `CJ_API_KEY`, o cliente
recusa tudo com 503.

- `cj.client.ts` — cliente tipado seguindo o padrão do
  `aliexpress.client.ts`: auth por API Key (access token em cache
  na memória, renovado antes de expirar; reautentica 1x em erro de
  token 1600001/1600002), `searchProducts` (listV2), `getProduct`,
  `getVariants`, `getStockByVid`, `getInventoryByPid`,
  `getFreightOptions` (frete para o Brasil, linhas brasileiras
  preferidas), `createOrder` (createOrderV2, payType=3 — cria sem
  cobrar o saldo), `listOrders`, `getOrder`, `getTracking`.
  Throttle interno de 1,1s entre chamadas (conta gratuita: 1 req/s).
  Preços em USD convertidos para centavos de BRL pela taxa
  `CJ_USD_BRL_RATE` (padrão 5,50 — conferir antes de importar).
- `dropshipping.service.ts` — `importCJProduct` (produto nasce
  inativo para revisão; score do fornecedor como no AliExpress, com
  os dados que a CJ informa; frete cotado na importação e devolvido
  na resposta, mas fora do custo — mesma regra da Dropify),
  `syncCJStock`, `fulfillCJOrder` (manual, só pedidos PAID, só itens
  CJ; um pedido CJ por país de origem; payType=3, pagar no painel
  da CJ) e `syncCJTracking`; `getStatus()` inclui o bloco `cj`.
- `dropshipping.routes.ts` — rotas admin `/cj/search`,
  `/cj/freight`, `/cj/import`, `/cj/sync/:productId`,
  `/cj/fulfill/:orderId`, `/cj/tracking/:dropshipOrderId/sync`,
  `/cj/orders`.
- Prisma — `Product.cjProductId` (o `supplierSku` guarda o vid da
  variação), `Supplier.cjSupplierId`, `DropshipOrder.source='cj'` e
  `DropshipOrder.cjOrderId`. Migration em
  `server/prisma/migrations/20261210050000_dropshipping_cj/`
  (gerada manualmente — **não** aplicada em banco nenhum).
- Ativação: ver `CJ_ACTIVATION.md` (conta, API Key, variáveis na
  Vercel, migration, teste com 1 produto inativo, primeiro pedido).
- `supplier.score.ts`: idade de loja **desconhecida** não conta
  como "loja nova" no rejeite automático (a CJ não informa idade
  da loja) — só perde os pontos de idade.
- `dropi-fulfillment.service.ts`: itens CJ não caem na fila Dropi
  (a detecção de item Dropi agora exclui também `cjProductId`).
- `clearDemoProducts` nunca toca produto CJ (`cjProductId IS NULL`
  no filtro).

## Produtos fictícios — removidos (08/12/2026)

- `server/prisma/seed.ts` não cria mais nenhum produto, categoria, cliente,
  pedido ou avaliação — só o bootstrap do admin. Não recadastrar produtos
  fictícios.
- `web/src/data/demo-catalog.json` agora é `{categories: [], products: []}`
  e o fallback de demonstração em `web/src/lib/demo-store.ts` está
  desativado (`shouldUseDemoCatalog()` sempre retorna false).
- `web/src/services/product.service.ts` não usa mais dados demo: se a API
  estiver vazia ou fora do ar, as listagens devolvem catálogo vazio e o
  catálogo mostra "Novos produtos chegando" (sem filtros) em vez de
  produtos de demonstração.
- **Limpar o banco de produção:** depois de deployar o código novo,
  chame `POST /api/admin/dropshipping/clear-demo-products` com
  `{ "confirm": "APAGAR" }` (admin, token JWT). Apaga todos os produtos
  com `dropshipEnabled = false AND aliexpressProductId IS NULL` e seus
  reviews/carrinho/wishlist/alertas; itens de pedidos históricos são
  preservados (o vínculo ao produto vira NULL). **Irreversível — não
  rode neste workspace (não há banco de produção aqui).**
- Até a limpeza + a primeira importação publicada, a loja mostra catálogo
  vazio — esse é o comportamento correto e intencional.

## Google Analytics 4 — seleção de produtos por dados

- Front (`web/src/lib/analytics.ts`): carrega o gtag.js **só quando**
  `VITE_GA_MEASUREMENT_ID` está definido no Vercel. Sem o ID, nada é
  carregado e nenhum evento é enviado. **ID configurado em 08/12/2026:
  `G-6Y33820K0N`** (propriedade BarucShopping, 568485205). O ID está
  como referência em `web/.env.example`; em produção ele vem da
  variável do Vercel.
- Eventos: `page_view` (troca de rota), `search { search_term }`
  (busca no catálogo), `view_item { item_id, item_name }` (página do
  produto).
- `GET /api/admin/dropshipping/selection-report` lista os produtos de
  dropshipping publicados com data de importação, fornecedor, custo e
  preço — e um placeholder `ga.topSearchedTerms` (vazio até o GA4 ter
  dados). O servidor não lê o GA4: os termos mais buscados são
  consultados no painel do Google Analytics.

## Setup — passo a passo

1. **Conta DS no AliExpress** (conta de comprador
   `edersoncronogramadiario@gmail.com`): entre em
   https://ds.aliexpress.com e aceite o acordo do Dropshipping Program.
2. **App de desenvolvedor**: ✅ já criado em 08/12/2026 — BarucShopping,
   AppKey 564688, categoria Drop Shipping, status Online. Cadastro de
   desenvolvedor em análise (2 a 5 dias úteis). Callback registrada:
   `https://barucshopping.com.br/api/dropshipping/aliexpress/callback`
   (endpoint implementado — ver seção OAuth acima).
3. **Credenciais**: no App Console, copie `App Key` e `App Secret` (nunca
   em chat). O `Access Token` é obtido pela autorização do vendedor em
   Auth Management após a aprovação — o callback grava o token em
   `AliExpressAuth`. Não gere token manual pela ferramenta de teste para
   uso em produção.
4. **Variáveis no Render** (serviço `baruc-shopping-api`, nunca commitar):
   - `ALIEXPRESS_APP_KEY` (= 564688)
   - `ALIEXPRESS_APP_SECRET`
   - `ALIEXPRESS_ACCESS_TOKEN` (opcional — o token do callback é lido do
     banco; esta variável é o fallback usado por `aliexpress.client.ts`)
   - `ALIEXPRESS_DS_ENABLED=true` (só depois que as 3 acima estiverem certas)
5. **Aplicar as migrations**: `npx prisma migrate deploy` no Render (ou
   `prisma migrate dev` localmente). Antes, rode `npx prisma validate`.
   Migrations: `20261208180000_dropshipping_aliexpress` e
   `20261208191500_aliexpress_auth`.
6. **Limpar produtos fictícios de produção**: após o deploy,
   `POST /api/admin/dropshipping/clear-demo-products` com
   `{ "confirm": "APAGAR" }` (irreversível).
7. **Variável no Vercel** (front): `VITE_GA_MEASUREMENT_ID=G-6Y33820K0N`
   (propriedade BarucShopping, criada em 08/12/2026). Sem ela no Vercel,
   o gtag não carrega em produção — o valor no `.env.example` é só
   referência local.
8. **Teste com 1 produto**: escolha um produto leve e barato (acessório
   esportivo — faixa elástica, corda de pular, luva de treino), avalie o
   fornecedor (score >= 70, envio do Brasil ou Choice, prazo até 15 dias),
   importe com `publish: false`, revise título/imagens/preço no admin e só
   então publique. Não importe bikes nem produtos pesados/caros nesta fase:
   frete alto, prazo longo e risco de taxação.

## Critérios de escolha de fornecedor

- Avaliação positiva >= 95% (mínimo 90%)
- Loja com 2+ anos na plataforma
- Volume relevante de pedidos (300+ ideal)
- Envio do Brasil ou selo AliExpress Choice
- Prazo de entrega ao Brasil até 15 dias, com rastreio
- Preço que permita margem após frete + taxas: preço de venda sugerido =
  custo × (1 + markup), markup padrão 100% (2x o custo)

## O que NÃO está pronto (não prometa venda ainda)

- **Sem auto-fulfill no checkout**: `fulfillOrder` é manual, via rota admin.
  O ponto de gancho está marcado como TODO (só comentário) em
  `order.service.ts`. Só ligue o automático depois de pagamento real.
- **Sem gateway de pagamento real**: o checkout ainda usa pagamento
  simulado (`processFakePayment` em `order.service.ts`) — não foi alterado.
- **Nenhum produto importado**: os 75 produtos fictícios foram removidos
  do código (seed, catálogo demo e fallback) e devem ser apagados do banco
  de produção com `clear-demo-products` após o deploy. Até a primeira
  importação publicada, a loja mostra catálogo vazio ("Novos produtos
  chegando") — comportamento intencional. Produtos importados nascem
  inativos (`isActive: false`) até revisão.
- **Pedido no AliExpress nasce NÃO PAGO**: depois de `fulfillOrder`, é
  preciso pagar o pedido dentro da conta AliExpress para o fornecedor enviar.
  Pedidos não pagos expiram sozinhos.
- **Telefone do destinatário**: o `Address` atual não tem telefone e o
  AliExpress exige telefone. `fulfillOrder` recusa sem ele — cadastre o
  telefone no endereço antes do primeiro envio real.
- **Pedidos mistos** (dropshipping + estoque próprio) são recusados pelo
  `fulfillOrder` — separe os pedidos.
- **Dropify não ativada**: endpoints, autenticação e campos da API ainda
  não confirmados (documentação dentro do painel do lojista); plano Start
  (R$ 249/mês) + CNPJ/IE + carteira pré-paga ainda pendentes — ver seção
  Dropify acima. O código está pronto, mas travado por
  `assertEndpointsConfirmed()` até a confirmação no painel.
- **CJ não ativada**: código pronto e documentação pública confirmada,
  mas nenhuma conta criada e nenhuma API Key configurada
  (`CJ_DS_ENABLED=false` por padrão). Ativação em `CJ_ACTIVATION.md`:
  conta + API Key + variáveis na Vercel + migration + teste com 1
  produto inativo. Nenhuma chamada real sai sem a chave.
