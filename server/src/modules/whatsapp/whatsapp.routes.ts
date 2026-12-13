import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router, type Request } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { handleIncomingMessage, handleMessageEcho } from './whatsapp.flow';

/**
 * WhatsApp Business Platform (API oficial da Meta) — webhook de recebimento.
 *
 * Número comercial +55 11 93483-4957 em coexistência (app WhatsApp Business
 * no celular + Cloud API). Este módulo só RECEBE eventos por enquanto:
 * verifica a assinatura da Meta, grava cada mensagem/status em
 * whatsapp_events e responde 200 rápido (a Meta reenvia se demorar).
 * Nenhuma mensagem é enviada daqui ainda — envio entra depois, com o token
 * do usuário do sistema em WHATSAPP_ACCESS_TOKEN (variável de ambiente,
 * nunca no código nem no chat).
 *
 * Configuração no painel da Meta (app 'Ederson IA', Etapa 2 > Configurar
 * webhooks):
 *   URL de callback: https://barucshopping-api.vercel.app/api/whatsapp/webhook
 *   Verificar token: o mesmo valor de WHATSAPP_VERIFY_TOKEN na Vercel.
 * Assinatura da Meta: header x-hub-signature-256 = HMAC-SHA256 do corpo
 * bruto com o App Secret (WHATSAPP_APP_SECRET). Sem o secret configurado,
 * o POST é recusado — endpoint público não aceita evento sem prova.
 */
export const whatsappRoutes = Router();

type RawBodyRequest = Request & { rawBody?: Buffer };

function signatureValid(req: RawBodyRequest): boolean {
  if (!env.WHATSAPP_APP_SECRET || !req.rawBody) return false;
  const header = req.headers['x-hub-signature-256'];
  if (typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', env.WHATSAPP_APP_SECRET)
    .update(req.rawBody)
    .digest('hex');
  const given = header.slice('sha256='.length);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

// Verificação do webhook (GET com hub.challenge) — a Meta chama ao salvar
// a URL no painel. Só responde o challenge se o token conferir.
whatsappRoutes.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (
    mode === 'subscribe' &&
    env.WHATSAPP_VERIFY_TOKEN &&
    token === env.WHATSAPP_VERIFY_TOKEN &&
    typeof challenge === 'string'
  ) {
    res.status(200).send(challenge);
    return;
  }
  res.status(403).json({ ok: false, error: 'verification failed' });
});

interface WhatsAppMessage {
  id?: string;
  from?: string;
  type?: string;
  timestamp?: string;
  text?: { body?: string };
}

interface WhatsAppStatus {
  id?: string;
  status?: string;
  recipient_id?: string;
  timestamp?: string;
}

interface WhatsAppChangeValue {
  messaging_product?: string;
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
  messages?: WhatsAppMessage[];
  statuses?: WhatsAppStatus[];
  // Coexistência: mensagens que o Ederson envia pelo app do celular.
  message_echoes?: Array<{ id?: string; from?: string; to?: string; type?: string }>;
}

interface WhatsAppPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{ field?: string; value?: WhatsAppChangeValue }>;
  }>;
}

whatsappRoutes.post('/webhook', async (req, res) => {
  if (!signatureValid(req as RawBodyRequest)) {
    // Assinatura inválida ou secret não configurado: não grava nada.
    res.status(401).json({ ok: false, error: 'invalid signature' });
    return;
  }

  const payload = req.body as WhatsAppPayload;
  const rows: Array<{
    waMessageId: string | null;
    kind: string;
    fromNumber: string | null;
    contactName: string | null;
    messageType: string | null;
    textBody: string | null;
    payload: object;
  }> = [];
  const incoming: Array<{
    waMessageId: string | null;
    from: string;
    contactName: string | null;
    type: string;
    textBody: string | null;
  }> = [];
  const echoes: string[] = [];

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const contactName = value.contacts?.[0]?.profile?.name ?? null;
      for (const message of value.messages ?? []) {
        rows.push({
          waMessageId: message.id ?? null,
          kind: 'message',
          fromNumber: message.from ?? null,
          contactName,
          messageType: message.type ?? null,
          textBody: message.text?.body ?? null,
          payload: value as object,
        });
        if (message.from) {
          incoming.push({
            waMessageId: message.id ?? null,
            from: message.from,
            contactName,
            type: message.type ?? 'unknown',
            textBody: message.text?.body ?? null,
          });
        }
      }
      for (const echo of value.message_echoes ?? []) {
        if (echo.to) echoes.push(echo.to);
      }
      for (const status of value.statuses ?? []) {
        rows.push({
          waMessageId: status.id ?? null,
          kind: 'status',
          fromNumber: status.recipient_id ?? null,
          contactName: null,
          messageType: status.status ?? null,
          textBody: null,
          payload: value as object,
        });
      }
    }
  }

  const newMessageIds = new Set<string>();
  try {
    for (const row of rows) {
      if (row.waMessageId) {
        // A Meta reenvia eventos: o id da mensagem evita duplicar — e o
        // fluxo automático só roda para mensagem nova, nunca no reenvio.
        const existing = await prisma.whatsAppEvent.findUnique({
          where: { waMessageId: row.waMessageId },
          select: { id: true },
        });
        if (!existing) {
          await prisma.whatsAppEvent.create({ data: row });
          newMessageIds.add(row.waMessageId);
        }
      } else {
        await prisma.whatsAppEvent.create({ data: row });
      }
    }
  } catch (err) {
    // Não devolver erro para a Meta por falha de gravação: ela reenviaria
    // em loop. Loga sem conteúdo da mensagem e confirma o recebimento.
    console.error('whatsapp webhook: falha ao gravar evento', err);
  }

  // Fluxo automático depois de gravar; falha aqui não muda o 200.
  try {
    for (const to of echoes) await handleMessageEcho(to);
    for (const msg of incoming) {
      if (msg.waMessageId && !newMessageIds.has(msg.waMessageId)) continue;
      await handleIncomingMessage(msg);
    }
  } catch (err) {
    console.error('whatsapp webhook: falha no fluxo automático', err);
  }

  res.status(200).json({ ok: true });
});
