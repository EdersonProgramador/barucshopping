import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { ApiError } from '../../utils/api-error';

/**
 * AliExpress OAuth — authorization-code exchange for the BarucShopping app.
 *
 * App (AliExpress Open Platform, created 08/12/2026):
 *   App Name: BarucShopping | AppKey: 564688 | Category: Drop Shipping
 *   Status: Online | Callback URL registered:
 *   https://barucshopping.com.br/api/dropshipping/aliexpress/callback
 *
 * Flow:
 *   1. Seller authorizes the app in App Console > Auth Management.
 *   2. AliExpress redirects the seller to the callback URL with
 *      `?code=<authorization_code>&state=<state>`.
 *   3. This module exchanges `code` for an access token (+ refresh token)
 *      and stores it in the single-row `AliExpressAuth` table.
 *   4. The stored token is then used as the `session` for ds.* API calls
 *      (see aliexpress.client.ts). It is NEVER logged or returned by an API.
 *
 * ⚠️ NOT YET VERIFIED LIVE: the exact token endpoint and parameter names
 * below follow the AliExpress Open Platform OAuth documentation pattern
 * (oauth.aliexpress.com/token, grant_type=authorization_code). Verify them
 * in the Open Platform API test tool before the first live authorization,
 * and fix this file if AliExpress expects a different endpoint/params.
 * Developer registration is still "Under Review" (2–5 business days from
 * 08/12/2026); the seller authorization step only works after approval.
 *
 * TODO (security): encrypt accessToken/refreshToken at rest before going
 * live (see the TODO on the AliExpressAuth model in schema.prisma).
 */

const TOKEN_URL = 'https://oauth.aliexpress.com/token';
// The redirect_uri sent in the token exchange must match the one registered
// for the app exactly.
const REDIRECT_URI = 'https://barucshopping.com.br/api/dropshipping/aliexpress/callback';

/** HMAC secret used to sign/verify the OAuth `state` value. */
function stateSecret(): string {
  // Reuses the app secret as the signing key — never logged, never exposed.
  return env.ALIEXPRESS_APP_SECRET ?? '';
}

/**
 * Builds a signed `state` value for the authorization URL
 * (format: `<timestamp>.<hmac>`). The seller-authorization URL should be
 * built with this state so the callback can verify it. Expires after 10 min.
 */
export function createAuthState(): string {
  const ts = String(Date.now());
  const hmac = crypto.createHmac('sha256', stateSecret()).update(ts).digest('hex');
  return `${ts}.${hmac}`;
}

/**
 * Verifies a `state` value created by createAuthState(). Returns false for
 * missing, malformed, expired (>10 min) or tampered values. The callback
 * only enforces this when a state is actually present — AliExpress may
 * omit it — so a missing state is a warning, not a hard failure (see
 * handleCallback below).
 */
export function verifyAuthState(state: string): boolean {
  const [ts, hmac] = state.split('.');
  if (!ts || !hmac || !/^\d+$/.test(ts)) return false;
  if (Date.now() - Number(ts) > 10 * 60 * 1000) return false;
  const expected = crypto.createHmac('sha256', stateSecret()).update(ts).digest('hex');
  const a = Buffer.from(hmac);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface AliExpressTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number; // seconds until the access token expires
  seller_id?: string;
  user_id?: string;
}

/** Exchanges an authorization code for tokens. Throws ApiError on failure. */
export async function exchangeCodeForToken(code: string): Promise<AliExpressTokenResponse> {
  const appKey = env.ALIEXPRESS_APP_KEY;
  const appSecret = env.ALIEXPRESS_APP_SECRET;
  if (!appKey || !appSecret) {
    throw new ApiError(
      503,
      'Integração AliExpress não configurada: defina ALIEXPRESS_APP_KEY e ALIEXPRESS_APP_SECRET nas variáveis de ambiente da Vercel.',
    );
  }

  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: appKey,
        client_secret: appSecret,
        redirect_uri: REDIRECT_URI,
        code,
      }),
    });
  } catch (err) {
    throw new ApiError(502, `Falha de rede ao trocar código AliExpress: ${(err as Error).message}`);
  }
  if (!res.ok) {
    throw new ApiError(502, `AliExpress recusou a troca de código (HTTP ${res.status})`);
  }
  const json = (await res.json()) as Record<string, unknown>;
  if (typeof json.access_token !== 'string' || !json.access_token) {
    // Error payload only — never includes the code or any secret.
    throw new ApiError(
      502,
      `AliExpress não retornou access_token: ${String(json.error_description ?? json.error ?? 'resposta inesperada')}`,
    );
  }
  return json as unknown as AliExpressTokenResponse;
}

/**
 * Handles the OAuth callback: verifies `state` when present, exchanges
 * `code` for tokens and stores them (single row, id "default").
 * Returns only non-sensitive facts — never the tokens.
 */
export async function handleAliExpressCallback(query: {
  code?: string;
  state?: string;
  error?: string;
}): Promise<{ authorized: boolean; sellerId?: string; expiresAt?: Date | null; stateVerified: boolean }> {
  if (query.error) {
    throw new ApiError(400, `Autorização AliExpress recusada pelo vendedor: ${query.error}`);
  }
  if (!query.code) {
    throw new ApiError(400, 'Callback AliExpress sem código de autorização (parâmetro "code" ausente)');
  }

  const stateVerified = query.state ? verifyAuthState(query.state) : false;
  if (query.state && !stateVerified) {
    throw new ApiError(400, 'Callback AliExpress com state inválido ou expirado — possível tentativa de falsificação (CSRF)');
  }

  const tokens = await exchangeCodeForToken(query.code);
  const expiresAt = tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null;
  const sellerId = tokens.seller_id ?? tokens.user_id ?? null;

  await prisma.aliExpressAuth.upsert({
    where: { id: 'default' },
    update: {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt,
      sellerId,
    },
    create: {
      id: 'default',
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt,
      sellerId,
    },
  });

  // Log only that auth succeeded — never tokens, codes or secrets.
  console.log(`✅ AliExpress OAuth: vendedor autorizado (sellerId=${sellerId ?? 'n/d'}, expira em ${expiresAt?.toISOString() ?? 'n/d'})`);
  return { authorized: true, sellerId: sellerId ?? undefined, expiresAt, stateVerified };
}

/** Admin status view: whether a token is stored + expiry. Never the token. */
export async function getAliExpressAuthStatus(): Promise<{
  authorized: boolean;
  sellerId: string | null;
  expiresAt: Date | null;
  expired: boolean;
}> {
  const row = await prisma.aliExpressAuth.findUnique({ where: { id: 'default' } });
  if (!row) return { authorized: false, sellerId: null, expiresAt: null, expired: false };
  return {
    authorized: true,
    sellerId: row.sellerId,
    expiresAt: row.expiresAt,
    expired: row.expiresAt ? row.expiresAt.getTime() < Date.now() : false,
  };
}
