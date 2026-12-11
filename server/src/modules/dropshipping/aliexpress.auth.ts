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
 * Token endpoints — VERIFIED 10/12/2026 against the official Open Platform
 * authorization guide and a live-tested implementation guide for the
 * Singapore gateway:
 *   POST https://api-sg.aliexpress.com/rest/auth/token/create   (code -> tokens)
 *   POST https://api-sg.aliexpress.com/rest/auth/token/refresh (refresh_token -> tokens)
 * Form params: app_key, sign_method=sha256, timestamp (ms), code|refresh_token,
 * sign. Signature: UPPERCASE(HEX(HMAC-SHA256(app_secret,
 *   <path> + sorted(name+value pairs, `sign` excluded, empty values omitted)))).
 * The app secret only signs the request — it is never sent as a parameter.
 * The old TOP OAuth endpoint (https://oauth.aliexpress.com/token with
 * grant_type/client_id/client_secret) does NOT work for this app: the live
 * authorization uses api-sg, and oauth.aliexpress.com answered
 * "param-appkey.not.exists" for it. Do not revert to it.
 * Success response: top-level access_token/refresh_token/expires_in/
 * refresh_expires_in/seller_id/user_id plus code "0". Online apps:
 * access_token 30 days, refresh_token 180 days.
 *
 * TODO (security): encrypt accessToken/refreshToken at rest before going
 * live (see the TODO on the AliExpressAuth model in schema.prisma).
 */

const TOKEN_BASE = 'https://api-sg.aliexpress.com/rest';
const TOKEN_CREATE_PATH = '/auth/token/create';
const TOKEN_REFRESH_PATH = '/auth/token/refresh';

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
  refresh_expires_in?: number; // seconds until the refresh token expires
  seller_id?: string;
  user_id?: string;
  code?: string | number; // "0" on success
}

/**
 * Signs a token-endpoint request: HMAC-SHA256 over the path prefix plus the
 * sorted (name+value) pairs, `sign` itself excluded, empty values omitted.
 * Uppercase hex, per the Singapore-gateway convention.
 */
function signTokenRequest(appSecret: string, path: string, params: Record<string, string>): string {
  const keys = Object.keys(params)
    .filter((k) => k !== 'sign' && params[k] !== '')
    .sort();
  const message = path + keys.map((k) => `${k}${params[k]}`).join('');
  return crypto.createHmac('sha256', appSecret).update(message, 'utf8').digest('hex').toUpperCase();
}

/** Calls a token endpoint (create/refresh). Throws ApiError on failure. */
async function callTokenEndpoint(
  path: string,
  field: 'code' | 'refresh_token',
  value: string,
): Promise<AliExpressTokenResponse> {
  const appKey = env.ALIEXPRESS_APP_KEY;
  const appSecret = env.ALIEXPRESS_APP_SECRET;
  if (!appKey || !appSecret) {
    throw new ApiError(
      503,
      'Integração AliExpress não configurada: defina ALIEXPRESS_APP_KEY e ALIEXPRESS_APP_SECRET nas variáveis de ambiente da Vercel.',
    );
  }

  const params: Record<string, string> = {
    app_key: appKey,
    sign_method: 'sha256',
    timestamp: String(Date.now()),
    [field]: value,
  };
  params.sign = signTokenRequest(appSecret, path, params);

  let res: Response;
  try {
    res = await fetch(`${TOKEN_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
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
    const errResp = json.error_response as Record<string, unknown> | undefined;
    const detail =
      (typeof json.msg === 'string' && json.msg) ||
      (typeof json.message === 'string' && json.message) ||
      (typeof json.error_description === 'string' && json.error_description) ||
      (typeof json.error === 'string' && json.error) ||
      (errResp && typeof errResp.msg === 'string' && errResp.msg) ||
      (errResp && typeof errResp.code === 'string' && errResp.code) ||
      'resposta inesperada';
    const code = json.code !== undefined ? ` (code ${String(json.code)})` : '';
    throw new ApiError(502, `AliExpress não retornou access_token: ${detail}${code}`);
  }
  return json as unknown as AliExpressTokenResponse;
}

/** Exchanges an authorization code for tokens. Throws ApiError on failure. */
export async function exchangeCodeForToken(code: string): Promise<AliExpressTokenResponse> {
  return callTokenEndpoint(TOKEN_CREATE_PATH, 'code', code);
}

/** Persists tokens (single row, id "default"). Never logs the tokens. */
async function storeTokens(tokens: AliExpressTokenResponse): Promise<{
  expiresAt: Date | null;
  sellerId: string | null;
}> {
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
  return { expiresAt, sellerId };
}

/**
 * Refreshes the access token with a refresh token and stores the new pair.
 * Throws ApiError on failure; the previous stored tokens are left untouched.
 */
export async function refreshAccessToken(refreshToken: string): Promise<AliExpressTokenResponse> {
  const tokens = await callTokenEndpoint(TOKEN_REFRESH_PATH, 'refresh_token', refreshToken);
  await storeTokens(tokens);
  return tokens;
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
  const { expiresAt, sellerId } = await storeTokens(tokens);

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
