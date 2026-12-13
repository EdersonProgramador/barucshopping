import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';

/**
 * Fluxo de conversa automática do WhatsApp comercial (+55 11 93483-4957).
 *
 * Regras combinadas com o Ederson (13/12/2026):
 * - Responde na janela gratuita de 24h (cliente chamou primeiro).
 * - Menu curto: 1 pacote p/ comércio, 2 BarucShopping/pedido, 3 falar
 *   com o Ederson. Palavras-chave também funcionam (preço, prazo,
 *   agendar, pedido, livro...).
 * - Preço do pacote NÃO é citado pelo robô (valor mensal ainda em
 *   decisão: R$ 2.000 ou R$ 2.500) — quem fecha valor é o Ederson.
 * - Pediu humano, áudio/imagem, ou o Ederson respondeu pelo app
 *   (message_echoes): o robô pausa por 12h naquela conversa e avisa o
 *   Ederson por e-mail (Resend, se configurado). "menu" reativa.
 * - Fora do horário comercial o menu continua, avisando o horário.
 */

const GRAPH_VERSION = 'v23.0';
const PAUSE_MS = 12 * 60 * 60 * 1000;
const COOLDOWN_MS = 15 * 1000;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

function isBusinessHours(now = new Date()): boolean {
  // America/Belem = UTC-3, sem horário de verão.
  const belem = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const day = belem.getUTCDay(); // 0 dom ... 6 sáb
  const hour = belem.getUTCHours();
  if (day >= 1 && day <= 5) return hour >= 9 && hour < 18;
  if (day === 6) return hour >= 9 && hour < 13;
  return false;
}

const MENU =
  'Como posso ajudar?\n' +
  '1️⃣ Ver produtos e ofertas\n' +
  '2️⃣ Meu pedido\n' +
  '3️⃣ Falar com um atendente\n\n' +
  'É só responder com o número ou escrever o que precisa.';

function welcome(contactName: string | null): string {
  const first = contactName?.split(' ')[0];
  const hello = first ? `Olá, ${first}! 👋` : 'Olá! 👋';
  const hours = isBusinessHours()
    ? ''
    : '\n\nAgora estamos fora do horário de atendimento (seg–sex 9h–18h, sáb 9h–13h), mas já adianto o que der por aqui.';
  return `${hello} Bem-vindo à *BarucShopping*, sua loja online com entrega para todo o Brasil. 🛍️${hours}\n\n${MENU}`;
}

const REPLIES: Record<string, string> = {
  ofertas:
    'Confira as ofertas na loja: https://www.barucshopping.com.br\n' +
    '🎟️ Cupom de boas-vindas: *BEMVINDO10* (10% off)\n' +
    '🚚 Frete grátis em compras acima de R$ 250\n' +
    '💳 Pix, cartão e boleto\n\n' +
    'Procurando algo específico? Me diz o que é que eu te ajudo.',
  pedido:
    'Para acompanhar seu pedido: https://www.barucshopping.com.br/acompanhar-pedido\n\n' +
    'Se precisar, me manda o código do pedido que verificamos para você.',
  pagamento:
    'Aceitamos Pix, cartão de crédito e boleto. 💳\n' +
    'E com o cupom *BEMVINDO10* você tem 10% off na primeira compra: https://www.barucshopping.com.br',
  troca:
    'Você tem até 30 dias para troca ou devolução. Detalhes aqui: https://www.barucshopping.com.br/trocas-e-devolucoes\n\n' +
    'Se quiser iniciar uma troca, me manda o código do pedido.',
  frete:
    'Entregamos para todo o Brasil. 🚚 Frete grátis em compras acima de R$ 250 — o prazo e o valor exatos aparecem no fechamento da compra, pelo seu CEP: https://www.barucshopping.com.br',
  humano:
    'Combinado! Já avisei nossa equipe e um atendente assume a conversa por aqui o quanto antes. Se puder, adianta o assunto em uma frase. 🙌',
  midia:
    'Recebi! 👍 Nossa equipe vê e te responde por aqui. Se for urgente, escreve em uma frase o que precisa.',
  fallback: 'Entendi! Para eu te ajudar rápido:\n\n' + MENU,
};

function detectIntent(text: string): string {
  const t = normalize(text);
  if (t === 'menu' || t === 'inicio' || t === 'voltar') return 'menu';
  if (t === '3' || /\b(humano|atendente|pessoa|falar com|reclamacao|problema)\b/.test(t))
    return 'humano';
  if (t === '2' || /\b(pedido|rastreio|rastrear|codigo|entrega atrasada|nao chegou)\b/.test(t))
    return 'pedido';
  if (/\b(troca|trocar|devolucao|devolver|reembolso)\b/.test(t)) return 'troca';
  if (/\b(pagamento|pix|cartao|boleto|parcelar|parcela)\b/.test(t)) return 'pagamento';
  if (/\b(frete|entrega|prazo de entrega|envio)\b/.test(t)) return 'frete';
  if (
    t === '1' ||
    /\b(produto|oferta|promocao|preco|valor|quanto custa|cupom|desconto|comprar|loja|baruc)\b/.test(t)
  )
    return 'ofertas';
  if (/^(oi|ola|bom dia|boa tarde|boa noite|opa|ei)\b/.test(t)) return 'menu';
  return 'fallback';
}

async function notifyEderson(subject: string, text: string): Promise<void> {
  if (!env.RESEND_API_KEY || !env.LEAD_NOTIFICATION_EMAIL) return;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM,
        to: [env.LEAD_NOTIFICATION_EMAIL],
        subject,
        text,
      }),
    });
  } catch (err) {
    console.error('whatsapp fluxo: falha ao avisar por e-mail', err);
  }
}

export async function sendWhatsAppText(to: string, body: string): Promise<boolean> {
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    console.error('whatsapp fluxo: token ou phone_number_id não configurados');
    return false;
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          type: 'text',
          text: { preview_url: false, body },
        }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      console.error('whatsapp fluxo: envio recusado', data.error?.message ?? res.status);
      return false;
    }
    await prisma.whatsAppEvent.create({
      data: {
        waMessageId: data.messages?.[0]?.id ?? null,
        kind: 'sent',
        fromNumber: to,
        messageType: 'text',
        textBody: body,
        payload: { via: 'fluxo-automatico' },
      },
    });
    return true;
  } catch (err) {
    console.error('whatsapp fluxo: falha no envio', err);
    return false;
  }
}

export interface IncomingMessage {
  from: string;
  contactName: string | null;
  type: string;
  textBody: string | null;
}

/** Processa uma mensagem recebida e responde pelo fluxo, se couber. */
export async function handleIncomingMessage(msg: IncomingMessage): Promise<void> {
  const now = new Date();
  const conversation = await prisma.whatsAppConversation.upsert({
    where: { waId: msg.from },
    update: { contactName: msg.contactName ?? undefined, lastMessageAt: now },
    create: { waId: msg.from, contactName: msg.contactName, lastMessageAt: now },
  });

  const text = msg.textBody ?? '';
  const intent = msg.type === 'text' ? detectIntent(text) : 'midia';

  // Robô pausado (humano assumiu): só "menu" reativa.
  if (conversation.botPausedUntil && conversation.botPausedUntil > now) {
    if (intent !== 'menu') return;
    await prisma.whatsAppConversation.update({
      where: { waId: msg.from },
      data: { botPausedUntil: null },
    });
  }

  // Anti-rajada: uma resposta do robô a cada 15s por conversa.
  if (
    conversation.lastBotReplyAt &&
    now.getTime() - conversation.lastBotReplyAt.getTime() < COOLDOWN_MS &&
    intent !== 'humano'
  ) {
    return;
  }

  const isFirstContact = !conversation.lastBotReplyAt;
  const reply =
    intent === 'menu' || (isFirstContact && intent === 'fallback')
      ? welcome(msg.contactName)
      : REPLIES[intent] ?? REPLIES.fallback;

  const sent = await sendWhatsAppText(msg.from, reply);
  if (!sent) return;

  const pause = intent === 'humano' || intent === 'midia';
  await prisma.whatsAppConversation.update({
    where: { waId: msg.from },
    data: {
      lastBotReplyAt: now,
      lastIntent: intent,
      botPausedUntil: pause ? new Date(now.getTime() + PAUSE_MS) : null,
    },
  });

  if (pause || intent === 'pedido') {
    await notifyEderson(
      `WhatsApp: ${msg.contactName ?? msg.from} pediu atendimento`,
      `Conversa no número comercial com ${msg.contactName ?? 'contato'} (${msg.from}).\n` +
        `Motivo: ${intent === 'midia' ? 'enviou áudio/mídia' : intent === 'pedido' ? 'falou de pedido' : 'pediu para falar com você'}.\n` +
        (text ? `Mensagem: "${text}"\n` : '') +
        `O robô pausou nessa conversa por 12h. Responda pelo app WhatsApp Business.`,
    );
  }
}

/** Ederson respondeu pelo app (coexistência): robô sai da frente por 12h. */
export async function handleMessageEcho(to: string): Promise<void> {
  const now = new Date();
  await prisma.whatsAppConversation.upsert({
    where: { waId: to },
    update: { botPausedUntil: new Date(now.getTime() + PAUSE_MS) },
    create: { waId: to, botPausedUntil: new Date(now.getTime() + PAUSE_MS) },
  });
}
