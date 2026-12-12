import { Router, type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { validate } from '../../middlewares/validate.middleware';

export const leadsRoutes = Router();

// ---------------------------------------------------------------------------
// POST /api/leads/agency
//
// Captura pública de leads da página de vendas da agência (popup
// "Quero conhecer o pacote": nome, e-mail e WhatsApp).
//
// Contrato:
//   Body:     { name, email, whatsapp }
//   Resposta: 201 { ok: true, captured: boolean }
//   captured=true só quando o Resend aceitou o contato e/ou algum e-mail.
//   Sem Resend configurado (ou com falha nele) o lead ainda é salvo no
//   banco e a resposta é ok:true, captured:false — nunca perder o lead
//   nem quebrar a página por falta de env.
// ---------------------------------------------------------------------------

const WHATSAPP_GROUP_URL =
  'https://chat.whatsapp.com/JLrwZInE35f8I5hbBgAvkb?s=sw&p=i&iam=2';

const agencyLeadSchema = z.object({
  name: z.string().trim().min(2, 'Nome muito curto').max(120, 'Nome muito longo'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('E-mail inválido')
    .max(254, 'E-mail muito longo'),
  // Aceita máscara, ex.: (91) 98888-7777
  whatsapp: z
    .string()
    .trim()
    .min(10, 'WhatsApp inválido')
    .max(20, 'WhatsApp inválido'),
});

type AgencyLead = z.infer<typeof agencyLeadSchema>;

// CORS público só nesta rota: a página de vendas pode estar em outro
// domínio. Sem credentials — nenhum cookie/sessão envolvido. O CORS global
// (create-app.ts) pula este caminho para não rejeitar a origem antes.
const publicCors = cors({
  origin: '*',
  credentials: false,
  methods: ['POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
});

// ---------------------------------------------------------------------------
// Anti-abuso simples em memória: 5 requisições / 10 min por IP nesta rota.
// ---------------------------------------------------------------------------
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const hitsByIp = new Map<string, number[]>();

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function leadRateLimiter(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  const ip = clientIp(req);
  const recent = (hitsByIp.get(ip) ?? []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );

  if (recent.length >= RATE_LIMIT_MAX) {
    hitsByIp.set(ip, recent);
    return res.status(429).json({
      ok: false,
      message: 'Muitas tentativas. Tente novamente em alguns minutos.',
    });
  }

  recent.push(now);
  hitsByIp.set(ip, recent);

  // Limpeza ocasional para o Map não crescer sem limite.
  if (hitsByIp.size > 10_000) {
    for (const [key, times] of hitsByIp) {
      if (times.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) {
        hitsByIp.delete(key);
      }
    }
  }

  return next();
}

// ---------------------------------------------------------------------------
// Resend (fetch nativo, sem dependência nova). Nenhum segredo é logado.
// ---------------------------------------------------------------------------
const RESEND_BASE_URL = 'https://api.resend.com';
const RESEND_TIMEOUT_MS = 10_000;

interface ResendResult {
  ok: boolean;
  status: number;
  /** true quando o Resend recusou porque o contato já existe (= sucesso). */
  alreadyExists: boolean;
}

async function resendPost(path: string, body: unknown): Promise<ResendResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);
  try {
    const response = await fetch(`${RESEND_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    let alreadyExists = false;
    if (!response.ok) {
      // Lê o corpo só para detectar "contato já existe"; nunca loga o
      // conteúdo (pode conter dados do lead), só o status.
      const text = await response.text().catch(() => '');
      alreadyExists =
        response.status === 409 || /already exists/i.test(text);
      if (!alreadyExists) {
        console.error(
          `[leads] Resend ${path} respondeu ${response.status}`
        );
      }
    }

    return { ok: response.ok, status: response.status, alreadyExists };
  } catch (err) {
    console.error(
      `[leads] Falha ao chamar o Resend (${path}):`,
      err instanceof Error ? err.message : 'erro desconhecido'
    );
    return { ok: false, status: 0, alreadyExists: false };
  } finally {
    clearTimeout(timer);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Nome seguro para assunto de e-mail (sem quebra de linha). */
function subjectSafe(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

async function addContactToAudience(lead: AgencyLead): Promise<boolean> {
  const parts = lead.name.split(/\s+/).filter(Boolean);
  const firstName = parts[0] ?? lead.name;
  const lastName = parts.slice(1).join(' ');

  // Resend atual: contatos são globais e RESEND_AUDIENCE_ID guarda o ID do
  // segmento "Agência IA — Leads" (não existe mais audiência nomeada).
  const contact = await resendPost('/contacts', {
    email: lead.email,
    first_name: firstName,
    ...(lastName ? { last_name: lastName } : {}),
    unsubscribed: false,
  });

  let inSegment = false;
  if (env.RESEND_AUDIENCE_ID) {
    const segment = await resendPost(
      `/contacts/${encodeURIComponent(lead.email)}/segments/${encodeURIComponent(env.RESEND_AUDIENCE_ID)}`,
      {}
    );
    inSegment = segment.ok || segment.alreadyExists;
  }

  return contact.ok || contact.alreadyExists || inSegment;
}

async function sendWelcomeEmail(lead: AgencyLead): Promise<boolean> {
  const firstName = lead.name.split(/\s+/).filter(Boolean)[0] ?? lead.name;
  const safeFirstName = escapeHtml(firstName);
  const safeGroupUrl = escapeHtml(WHATSAPP_GROUP_URL);

  const text = [
    `Olá, ${firstName}!`,
    '',
    'Obrigado pelo interesse em conhecer o pacote da agência de IA para pequenos negócios.',
    '',
    'O próximo passo é entrar no nosso grupo do WhatsApp, onde você recebe as novidades e pode tirar suas dúvidas:',
    WHATSAPP_GROUP_URL,
    '',
    'Te espero lá!',
    '',
    'Ederson Almeida',
  ].join('\n');

  const html = [
    `<p>Olá, ${safeFirstName}!</p>`,
    '<p>Obrigado pelo interesse em conhecer o pacote da agência de IA para pequenos negócios.</p>',
    '<p>O próximo passo é entrar no nosso grupo do WhatsApp, onde você recebe as novidades e pode tirar suas dúvidas:</p>',
    `<p><a href="${safeGroupUrl}" style="display:inline-block;padding:12px 24px;background:#25d366;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Entrar no grupo do WhatsApp</a></p>`,
    `<p>Se o botão não funcionar, copie e cole este link no navegador:<br>${safeGroupUrl}</p>`,
    '<p>Te espero lá!</p>',
    '<p>Ederson Almeida</p>',
  ].join('\n');

  const result = await resendPost('/emails', {
    from: env.RESEND_FROM,
    to: [lead.email],
    subject: 'Bem-vindo(a) — próximo passo: grupo no WhatsApp',
    html,
    text,
  });

  return result.ok;
}

async function sendLeadNotification(lead: AgencyLead): Promise<boolean> {
  if (!env.LEAD_NOTIFICATION_EMAIL) return false;

  const text = [
    'Novo lead da página de vendas da agência:',
    '',
    `Nome: ${lead.name}`,
    `E-mail: ${lead.email}`,
    `WhatsApp: ${lead.whatsapp}`,
  ].join('\n');

  const result = await resendPost('/emails', {
    from: env.RESEND_FROM,
    to: [env.LEAD_NOTIFICATION_EMAIL],
    reply_to: lead.email,
    subject: `Novo lead da agência: ${subjectSafe(lead.name)}`,
    text,
  });

  return result.ok;
}

/**
 * Tenta capturar o lead no Resend (audiência + e-mails).
 * Retorna true se o Resend aceitou o contato e/ou algum e-mail.
 * Nunca lança: falha do Resend não derruba a requisição.
 */
async function captureLeadInResend(lead: AgencyLead): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.warn(
      '[leads] RESEND_API_KEY não configurada; lead salvo só no banco.'
    );
    return false;
  }

  const results = await Promise.all([
    addContactToAudience(lead),
    sendWelcomeEmail(lead),
    sendLeadNotification(lead),
  ]);

  return results.some(Boolean);
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------
leadsRoutes.options('/agency', publicCors);

leadsRoutes.post(
  '/agency',
  publicCors,
  leadRateLimiter,
  validate({ body: agencyLeadSchema }),
  async (req, res, next) => {
    try {
      const lead = req.body as AgencyLead;

      // Persistência primeiro, sem migration: reaproveita a tabela de
      // inscritos da newsletter (e-mail único).
      await prisma.newsletterSubscriber.upsert({
        where: { email: lead.email },
        create: { email: lead.email },
        update: {},
      });

      const captured = await captureLeadInResend(lead);

      res.status(201).json({ ok: true, captured });
    } catch (err) {
      next(err);
    }
  }
);
