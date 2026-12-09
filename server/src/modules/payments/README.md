# Pagamentos — Mercado Pago (Checkout Transparente)

Recebe pagamentos de verdade na BarucShopping: **Pix** (QR Code + copia e
cola), **cartão de crédito** (à vista e parcelado) e **boleto**. Sem Shopify,
sem mensalidade, direto no Express + Prisma.

> Estado: **implementado, mas DESLIGADO por padrão**. `PAYMENTS_MODE=fake`
> (padrão) mantém o pagamento simulado de antes. Nada é cobrado até o dono
> criar a conta, preencher as credenciais e virar a flag (passo a passo
> abaixo).

---

## 1. Por que o Mercado Pago (e não PagBank ou Stripe)

Pesquisa feita em 09/12/2026, nas páginas oficiais e em comparativos com
taxas conferidas em dez/2026 (fontes no fim). Valores de tabela do plano
padrão de venda online; a conta pode negociar taxas diferentes com volume.

| | **Mercado Pago** ✅ | PagBank (PagSeguro) | Stripe Brasil |
|---|---|---|---|
| **Pix** | **0,99%**, cai na hora | 1,89%, na hora | 1,19%, mas **só por convite** |
| **Cartão à vista** | 4,98% na hora · 4,48% em 14 dias · 3,99% em 30 dias | 4,99% + R$ 0,40 (14 dias) · 3,99% + R$ 0,40 (30 dias) | 3,99% + R$ 0,39, mas cai em **30 dias** |
| **Cartão parcelado** (sem juros p/ o cliente) | 6x: +9,96% · 12x: +17,28% (sobre a taxa do prazo) | +2,99% ao mês (6x ≈ 15,27% · 12x ≈ 22,59% no Essencial) | taxa de parcelamento **não publicada** |
| **Boleto** | **R$ 3,99** fixo, até 3 dias | 4,99% + R$ 0,40 (14 dias) · 3,99% + R$ 0,40 (30 dias) | R$ 3,45 por boleto pago |
| **Repasse** | Pix na hora; cartão na hora / 14 / 30 dias (você escolhe) | Pix na hora; cartão 14 ou 30 dias | Cartão 30 dias corridos; Pix/boleto 2 dias úteis |
| **Mensalidade** | Não | Não (plano de entrada) | Não |
| **Conta MEI/CNPJ** | Sim — CPF ou CNPJ, sem mínimo de faturamento | Sim | Sim (CPF/CNPJ + conta bancária BR) |
| **Checkout transparente** | Sim — Payments API (`POST /v1/payments`), SDK oficial Node | Sim — Checkout PagBank via API | Sim — Payment Intents / Checkout |
| **Documentação** | Extensa, em PT-BR, com guias de Pix, cartão tokenizado e webhook | Boa, mas a API de checkout é menos documentada que a do MP | Referência técnica, em inglês na maior parte |

### A conta numa venda de R$ 100

| Meio | Mercado Pago | PagBank | Stripe |
|---|---|---|---|
| Pix | você recebe **R$ 99,01** | R$ 98,11 | R$ 98,81 (se o convite existir) |
| Cartão à vista, recebendo na hora | **R$ 95,02** | sem opção na hora (14 dias: R$ 94,61) | 30 dias: R$ 95,62 |
| Cartão 12x sem juros, recebendo em 30 dias | R$ 78,73* | R$ 73,42* | sem taxa publicada |

\* 12x: MP = 3,99% + 17,28% de parcelamento; PagBank = 3,99% + R$ 0,40 + 2,99% × 12 de parcelamento (aprox.).

### Justificativa

1. **Pix é o meio que mais importa no Brasil — e é onde o MP ganha.**
   0,99% é a menor taxa entre os três com Pix liberado para qualquer conta.
   O Pix da Stripe é por convite: uma loja nova, sem histórico, pode
   simplesmente não ter Pix no lançamento — inaceitável para a BarucShopping.
2. **Liquidez.** O dono está no vermelho: receber o Pix na hora e poder
   escolher receber o cartão na hora (4,98%) vale mais que a taxa nominal
   menor da Stripe (3,99% + R$ 0,39), que só cai em 30 dias.
3. **Parcelamento com taxa publicada e menor que o PagBank** (12x: 17,28%
   no MP contra ~22,59% no PagBank Essencial).
4. **Boleto fixo de R$ 3,99** — no PagBank o boleto custa percentual +
   R$ 0,40, o que pesa em pedidos de ticket maior.
5. **Conta e API sem fricção para MEI:** cadastro com CNPJ, sem mensalidade
   e sem mínimo; Checkout Transparente com SDK oficial de Node
   (`mercadopago` v3.7.0, já instalada) e documentação em português.
6. **Marca conhecida do comprador brasileiro**, o que ajuda conversão
   numa loja nova sem reputação.

A Stripe só passaria a valer a pena se a loja vendesse muito no cartão e
pudesse esperar 30 dias — ou vendesse para fora do Brasil (cartão
internacional, +2%). Não é o caso agora; a troca, se um dia fizer sentido,
é só um novo provider em `payment.provider.ts`.

> ⚠️ **Divergência nas taxas do MP:** a página do Checkout mostra 2,95%
> para o cartão em 30 dias, mas o FAQ da mesma página diz 3,99%. Use 3,99%
> no planejamento e **confira a taxa real no painel** da conta
> ("Seu negócio" → "Custos" → "Checkouts") antes de precificar. Taxas
> mudam — reconfira no painel antes de ativar.

Fontes: mercadopago.com.br/blog/quanto-custa-vender-on-line-com-mercado-pago ·
nacao.digital/blog/gateway-de-pagamento/ (atualizado 07/12/2026) ·
nacao.digital/blog/taxas-pagbank/ · stripe.com/br/pricing (via
alignlabs.dev/pt/guides/stripe-no-brasil-e-alternativas).

---

## 2. Como o fluxo funciona

```
Checkout (front)                API (server)                    Mercado Pago
──────────────                  ──────────                      ────────────
escolhe método
  cartão → MP.js tokeniza
           (só o token viaja)
  Pix/boleto → nada a digitar
        │                              │
        ▼                              ▼
POST /orders/checkout ──► valida, calcula total no servidor
                          cria pedido PENDING + reserva estoque
                          cria pagamento no MP (X-Idempotency-Key =
                          order id — retry não cobra 2x)
                               ├─ cartão aprovado na hora → pedido PAID,
                               │  pontos + notificação (como no fake)
                               ├─ Pix/boleto → pedido PENDING +
                               │  QR Code / copia e cola / link do
                               │  boleto devolvidos na resposta
                               └─ recusado / erro → pedido CANCELLED,
                                  estoque devolvido, erro 402/502
        ▲
        │  comprador paga o Pix/boleto no app do banco
        │
POST /payments/webhooks/mercadopago ──► valida x-signature (HMAC-SHA256)
        (Mercado Pago, server-to-server)   re-consulta o pagamento na API
                                           do MP (o corpo da notificação
                                           NUNCA é confiado como estado)
                                              approved → pedido PAID,
                                                pontos + notificação
                                              rejected → pedido CANCELLED
                                                + estoque devolvido
                                              (idempotente: 2ª notificação
                                               do mesmo pedido é no-op)
```

Regras importantes:

- **O preço é sempre calculado no servidor.** O front nunca decide o valor.
- **Dados de cartão nunca chegam ao servidor.** No modo real o navegador
  tokeniza com MercadoPago.js (chave pública) e envia só o `cardToken`.
  Em modo fake o número continua indo (simulação local, como antes).
- **Pontos de fidelidade só são creditados quando o pagamento é aprovado**
  — nunca num Pix/boleto pendente.
- **O pedido PENDING reserva o estoque** (mesmo comportamento do checkout
  antigo). Pix expira em 24h e boleto em 3 dias; um pedido PENDING cujo
  pagamento expirou fica aguardando cancelamento manual (ou pelo webhook
  de `rejected`/`cancelled`). Uma rotina de expiração automática ainda não
  existe — está na lista de pendências abaixo.
- **Segredos nunca são logados.** Logs de erro do gateway trazem só a
  mensagem; o corpo da requisição (que pode conter o token do cartão)
  nunca é registrado.

## 3. Arquivos

| Arquivo | O quê |
|---|---|
| `server/src/modules/payments/mercadopago.client.ts` | Wrapper da SDK oficial (`mercadopago` v3.7.0): cria e consulta pagamentos (Pix, cartão, boleto). |
| `server/src/modules/payments/payment.provider.ts` | Interface `PaymentProvider` + provider `fake` (simulação antiga) e `mercadopago`. `resolvePaymentProvider()` falha fechado (503) se o modo real estiver ligado sem credencial. |
| `server/src/modules/payments/payment.service.ts` | `confirmMercadoPagoPayment()`: confirmação via webhook, idempotente, com baixa/estorno de estoque, pontos e notificações. |
| `server/src/modules/payments/payments.routes.ts` | `GET /api/payments/config` (modo + chave pública p/ o front) e `POST /api/payments/webhooks/mercadopago` (validação `x-signature`). |
| `server/src/modules/payments/README.md` | Este arquivo. |
| `server/src/modules/orders/order.service.ts` | Checkout reestruturado em 3 passos (pedido PENDING → cobrança → anexar pagamento). Simulação antiga movida para o provider `fake`. |
| `server/src/modules/orders/order.schema.ts` | `cardToken`, `installments` (1–12) e `payerCpf` opcionais no checkout. |
| `server/prisma/schema.prisma` + `migrations/20261209140000_payments_mercadopago/` | Campos de gateway em `Payment` (`gateway`, `gatewayPaymentId`, `pixQrCode`, `pixQrCodeBase64`, `boletoUrl`, `expiresAt`). Migration manual — aplicar com `prisma migrate deploy`. |
| `server/src/config/env.ts` + `server/.env.example` | `PAYMENTS_MODE`, `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_PUBLIC_KEY`, `MERCADOPAGO_WEBHOOK_SECRET`, `MERCADOPAGO_NOTIFICATION_URL`. |
| `server/src/routes/index.ts` | Monta `/api/payments`. |
| `web/src/types/index.ts` · `web/src/services/order.service.ts` · `web/src/services/payment.service.ts` | Tipos do pagamento (QR, boleto, expiração) e `GET /payments/config`. |
| `web/src/features/checkout/checkout-flow.tsx` | No modo real: tokeniza o cartão com MP.js (com CPF, validade, CVV e parcelas 1–12x) e envia o token; Pix/boleto seguem para a tela de pagamento pendente. No modo fake, comportamento idêntico ao anterior. |
| `web/src/pages/checkout-success.tsx` | Pedido PENDING mostra "Aguardando pagamento" com QR Code, copia e cola e link do boleto (sem confete nem `trackPurchase` — a conversão só vale quando o pagamento aprovar). |

## 4. Como ativar (checklist do dono)

1. **Criar a conta Mercado Pago** em
   https://www.mercadopago.com.br — CNPJ 13.143.403/0001-31 (MEI).
   Conta de vendedor comum, sem mensalidade.
2. **Cadastrar chaves Pix na conta.** Sem chave Pix cadastrada o Pix não
   aparece como opção — é pré-requisito do Checkout Transparente.
3. **Criar a aplicação** em
   https://www.mercadopago.com.br/developers/panel → "Suas integrações"
   → "Criar aplicação" (nome sugerido: `BarucShopping`). Anotar:
   - **Access Token de produção** (`APP_USR-...`) → `MERCADOPAGO_ACCESS_TOKEN`
   - **Public Key de produção** (`APP_USR-...`) → `MERCADOPAGO_PUBLIC_KEY`
   - **Secret Signature** (aba Webhooks/Notificações da aplicação) →
     `MERCADOPAGO_WEBHOOK_SECRET`
   - As credenciais de **teste** (`TEST-...`) servem para testar sem
     cobrar: use-as primeiro, num ambiente de homologação.
4. **Configurar o webhook na aplicação** (mesma tela): URL
   `https://barucshopping-api.vercel.app/api/payments/webhooks/mercadopago`
   (a API precisa estar pública na Vercel — webhook não funciona com
   `localhost`). Ou deixe `MERCADOPAGO_NOTIFICATION_URL` com essa URL e
   ela será enviada em cada pagamento criado.
5. **Colocar as variáveis na Vercel** (projeto `barucshopping-api`,
   Production — nunca no Git):
   `PAYMENTS_MODE=mercadopago`, `MERCADOPAGO_ACCESS_TOKEN`,
   `MERCADOPAGO_PUBLIC_KEY`, `MERCADOPAGO_WEBHOOK_SECRET`
   (e `MERCADOPAGO_NOTIFICATION_URL`, se preferir fixar a URL por env).
6. **Aplicar a migration no banco de produção:**
   `prisma migrate deploy` (cria os campos de gateway em `payments`).
7. **Fazer o deploy da branch** (merge na `main` + deploy do front e da
   API) e **testar com credenciais de teste** antes de vender: Pix
   (pagar com a conta de teste), cartão aprovado, cartão recusado,
   boleto. Conferir no painel do Mercado Pago se o webhook chegou com
   `200` e se o pedido virou PAID.
8. **Conferir as taxas reais no painel** ("Seu negócio" → "Custos") e o
   prazo de recebimento escolhido (na hora / 14 / 30 dias), porque a
   taxa muda conforme o prazo.

## 5. O que ainda depende de credencial real (não dá para testar sem ela)

- Criar pagamento de verdade (Pix, cartão, boleto) — precisa do
  `MERCADOPAGO_ACCESS_TOKEN` de produção (ou de teste).
- Receber o webhook — precisa da URL pública + `MERCADOPAGO_WEBHOOK_SECRET`.
- Tokenizar cartão no navegador — precisa da `MERCADOPAGO_PUBLIC_KEY`.
- Sem essas três, o modo `mercadopago` responde 503 no checkout e o
  webhook responde 503 — por desenho, para nunca cobrar sem configuração.

## 6. Pendências conhecidas (fora deste escopo)

- **Expiração de pedido PENDING:** Pix vence em 24h, boleto em 3 dias.
  Hoje o pedido fica PENDING até o dono cancelar (ou o webhook de
  `rejected` chegar). Falta uma rotina (cron) que cancele PENDINGs
  expirados e devolva o estoque.
- **Parcelamento sem juros:** o front oferece 1–12x e o servidor repassa
  `installments`; o custo do parcelamento (taxa) é do lojista por padrão.
  Se quiser repassar juros ao comprador ou limitar as parcelas por valor,
  ajustar no checkout (o MP calcula os juros na hora de criar o pagamento).
- **Reembolso pelo painel:** estorno hoje é manual, no painel do Mercado
  Pago. Não há endpoint de refund nesta integração.
- **Testes automatizados:** não há suíte de testes no servidor; a
  validação foi typecheck + revisão do fluxo. Recomenda-se um teste de
  webhook com credenciais de teste antes do primeiro pedido real.
