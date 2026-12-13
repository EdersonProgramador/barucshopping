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
  '1️⃣ Pacote para o meu comércio\n' +
  '2️⃣ Loja BarucShopping / meu pedido\n' +
  '3️⃣ Falar com o Ederson\n\n' +
  'É só responder com o número ou escrever o que precisa.';

function welcome(contactName: string | null): string {
  const first = contactName?.split(' ')[0];
  const hello = first ? `Olá, ${first}! 👋` : 'Olá! 👋';
  const hours = isBusinessHours()
    ? ''
    : '\n\nAgora estamos fora do horário comercial (seg–sex 9h–18h, sáb 9h–13h), mas já adianto o que der por aqui e o Ederson responde no próximo horário.';
  return (
    `${hello} Aqui é o atendimento do Ederson Almeida — presença digital para pequenos comércios de Belém e Ananindeua.${hours}\n\n${MENU}`
  );
}

const REPLIES: Record<string, string> = {
  pacote:
    'O pacote fechado mensal inclui:\n' +
    '✅ Perfil da empresa no Google (aparecer no mapa e nas buscas)\n' +
    '✅ WhatsApp Business configurado\n' +
    '✅ Página ou cardápio com botão de WhatsApp\n' +
    '✅ 8 a 12 posts e Reels por mês com IA\n\n' +
    'É um valor mensal fechado, sem taxa escondida — o Ederson confirma o investimento e as condições direto com você, sem compromisso.\n\n' +
    'Me conta: qual é o seu comércio e em qual bairro/cidade fica? Já deixo registrado para ele.',
  prazo:
    'Funciona assim:\n' +
    '1. Conversa rápida para entender o seu comércio\n' +
    '2. Montamos Google, WhatsApp e página/cardápio\n' +
    '3. Começam os posts e Reels do mês\n\n' +
    'Quer que o Ederson te chame para explicar sem compromisso? Responde *sim* ou *3* para falar com ele.',
  agendar:
    'Perfeito! Me diz o melhor dia e horário para uma conversa rápida (pode ser por aqui mesmo ou ligação) que o Ederson confirma com você.',
  loja:
    'A BarucShopping é a nossa loja online: https://www.barucshopping.com.br\n' +
    '🎟️ Cupom de boas-vindas: *BEMVINDO10* (10% off)\n' +
    '📦 Acompanhar pedido: https://www.barucshopping.com.br/acompanhar-pedido\n\n' +
    'Se for sobre um pedido já feito, me manda o código do pedido que o Ederson verifica para você.',
  livro:
    'O livro *IA no Balcão*, do Ederson, mostra como pequenos negócios usam inteligência artificial no dia a dia — atendimento, posts, organização. O lançamento na Amazon está em fase final; acompanha em instagram.com/edersonalmeidaoficial que o link sai lá primeiro. 📚',
  humano:
    'Combinado! Já avisei o Ederson e ele assume a conversa por aqui o quanto antes. Se puder, adianta o assunto em uma frase para ele já chegar com a resposta. 🙌',
  midia:
    'Recebi! 👍 O Ederson vê pessoalmente e te responde por aqui. Se for urgente, escreve em uma frase o que precisa.',
  fallback:
    'Entendi! Para eu te ajudar rápido:\n\n' + MENU,
};

function detectIntent(text: string): string {
  const t = normalize(text);
  if (t === 'menu' || t === 'inicio' || t === 'voltar') return 'menu';
  if (t === '3' || /\b(humano|atendente|ederson|pessoa|falar com)\b/.test(t)) return 'humano';
  if (t === '1' || /\b(pacote|preco|valor|quanto custa|mensalidade|plano|orcamento)\b/.test(t))
    return 'pacote';
  if (/\b(prazo|como funciona|demora|etapas)\b/.test(t)) return 'prazo';
  if (/\b(agendar|reuniao|ligacao|ligar|marcar|horario)\b/.test(t)) return 'agendar';
  if (
    t === '2' ||
    /\b(pedido|rastreio|rastrear|loja|comprar|baruc|entrega|frete|cupom)\b/.test(t)
  )
    return 'loja';
  if (/\b(livro|ia no balcao|ebook|amazon)\b/.test(t)) return 'livro';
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

  if (pause || intent === 'agendar') {
    await notifyEderson(
      `WhatsApp: ${msg.contactName ?? msg.from} pediu atendimento`,
      `Conversa no número comercial com ${msg.contactName ?? 'contato'} (${msg.from}).\n` +
        `Motivo: ${intent === 'midia' ? 'enviou áudio/mídia' : intent === 'agendar' ? 'quer agendar conversa' : 'pediu para falar com você'}.\n` +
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
