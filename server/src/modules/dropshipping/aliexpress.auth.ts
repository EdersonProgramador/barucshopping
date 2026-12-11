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
 * Token endpoints — the URL is confirmed live (the platform answers there):
 *   POST https://api-sg.aliexpress.com/rest/auth/token/create   (code -> tokens)
 *   POST https://api-sg.aliexpress.com/rest/auth/token/refresh (refresh_token -> tokens)
 * Success response: top-level access_token/refresh_token/expires_in/
 * refresh_expires_in/seller_id/user_id plus code "0". Online apps:
 * access_token 30 days, refresh_token 180 days.
 * The signature scheme is NOT settled: the official TOP guide mandates
 * MD5/HMAC-MD5 (32 hex chars, sign_method md5/hmac), an implementation
 * guide for the Singapore gateway claims HMAC-SHA256 with a path prefix,
 * and the authorization guide's own sample shows a plain JSON body
 * {app_key, app_secret, code}. Live evidence 10/12/2026: HMAC-SHA256 with
 * path prefix was REJECTED with IncompleteSignature ("does not conform to
 * platform standards"), and TOP MD5 with a GMT+8 formatted timestamp passed
 * the signature check but was REJECTED with IllegalTimestamp — so the
 * signature is TOP MD5 and the timestamp must be numeric (ms first, then
 * seconds). callTokenEndpoint() tries the schemes in order and logs which
 * one worked. Do not "simplify" it back to a single scheme without live proof.
 * The old TOP OAuth endpoint (https://oauth.aliexpress.com/token with
 * grant_type/client_id/client_secret) does NOT work for this app: the live
 * authorization uses api-sg, and oauth.aliexpress.com answered
 * "param-appkey.not.exists" for it. Do not revert to it.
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

/** Sorted (name+value) pairs, `sign` excluded, empty values omitted. */
function sortedPairs(params: Record<string, string>): string {
  return Object.keys(params)
    .filter((k) => k !== 'sign' && params[k] !== '')
    .sort()
    .map((k) => `${k}${params[k]}`)
    .join('');
}

function md5Hex(input: string): string {
  return crypto.createHash('md5').update(input, 'utf8').digest('hex').toUpperCase();
}

function hmacMd5Hex(secret: string, message: string): string {
  return crypto.createHmac('md5', secret).update(message, 'utf8').digest('hex').toUpperCase();
}

/** TOP timestamp: "yyyy-MM-dd HH:mm:ss" in GMT+8 (server allows ±10 min). */
function gmt8Timestamp(): string {
  const d = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

/**
 * Signs a token-endpoint request (Singapore-gateway variant): HMAC-SHA256
 * over the path prefix plus the sorted (name+value) pairs. Uppercase hex.
 */
function signTokenRequest(appSecret: string, path: string, params: Record<string, string>): string {
  const message = path + sortedPairs(params);
  return crypto.createHmac('sha256', appSecret).update(message, 'utf8').digest('hex').toUpperCase();
}

/**
 * Signature schemes tried (in order) when exchanging a code / refreshing.
 * The platform's documented scheme is ambiguous — the official TOP guide
 * mandates MD5/HMAC-MD5 (32 hex chars, sign_method md5/hmac), while an
 * implementation guide for the Singapore gateway claims HMAC-SHA256 with a
 * path prefix, and the authorization guide's own sample shows a plain JSON
 * body {app_key, app_secret, code}. Live evidence 10/12/2026:
 *  - HMAC-SHA256 with path prefix: REJECTED, IncompleteSignature.
 *  - TOP MD5 with GMT+8 "yyyy-MM-dd HH:mm:ss" timestamp: signature
 *    ACCEPTED, then rejected with IllegalTimestamp ("timestamp is invalid
 *    or malformed") — so TOP MD5 signing is right, but the /rest gateway
 *    does not accept the formatted timestamp. The ds.* client already uses
 *    MD5 signing with a millisecond timestamp for /sync, so the ms variants
 *    go first. A failed attempt with a signature/timestamp error does not
 *    consume the authorization code (the gateway rejects it before the
 *    OAuth logic), so the next scheme retries the same code; any other
 *    error (code invalid/expired/used, credentials) stops the chain.
 */
type TokenScheme =
  | 'top-md5-ms'
  | 'top-hmac-ms'
  | 'top-md5-s'
  | 'top-hmac-s'
  | 'plain-json'
  | 'top-md5'
  | 'hmac-sha256-path';

interface TokenAttempt {
  ok: boolean;
  tokens?: AliExpressTokenResponse;
  /** Signature or timestamp error: the code survives, another scheme may work. */
  retryable?: boolean;
  detail?: string;
}

/** One exchange attempt with a single signature scheme. Never logs secrets or the code. */
async function attemptTokenExchange(
  scheme: TokenScheme,
  path: string,
  field: 'code' | 'refresh_token',
  value: string,
): Promise<TokenAttempt> {
  const appKey = env.ALIEXPRESS_APP_KEY as string;
  const appSecret = env.ALIEXPRESS_APP_SECRET as string;

  let headers: Record<string, string>;
  let body: string;
  if (scheme === 'plain-json') {
    // Official authorization guide's sample body (no signature).
    headers = { 'Content-Type': 'application/json' };
    body = JSON.stringify({ app_key: appKey, app_secret: appSecret, [field]: value });
  } else if (scheme === 'hmac-sha256-path') {
    const params: Record<string, string> = {
      app_key: appKey,
      sign_method: 'sha256',
      timestamp: String(Date.now()),
      [field]: value,
    };
    params.sign = signTokenRequest(appSecret, path, params);
    headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    body = new URLSearchParams(params).toString();
  } else {
    // TOP signing: MD5 or HMAC-MD5 over the sorted params, wrapped (MD5)
    // or keyed (HMAC) with the app secret. Timestamp format varies by scheme.
    const isHmac = scheme.startsWith('top-hmac');
    const params: Record<string, string> = { app_key: appKey, [field]: value };
    params.timestamp = scheme.endsWith('-ms')
      ? String(Date.now())
      : scheme.endsWith('-s')
        ? String(Math.floor(Date.now() / 1000))
        : gmt8Timestamp();
    params.format = 'json';
    params.v = '2.0';
    params.sign_method = isHmac ? 'hmac' : 'md5';
    params.sign = isHmac
      ? hmacMd5Hex(appSecret, sortedPairs(params))
      : md5Hex(`${appSecret}${sortedPairs(params)}${appSecret}`);
    headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    body = new URLSearchParams(params).toString();
  }

  let res: Response;
  try {
    res = await fetch(`${TOKEN_BASE}${path}`, { method: 'POST', headers, body });
  } catch (err) {
    return { ok: false, retryable: false, detail: `Falha de rede: ${(err as Error).message}` };
  }
  if (!res.ok) {
    return { ok: false, retryable: false, detail: `HTTP ${res.status}` };
  }
  const json = (await res.json()) as Record<string, unknown>;
  if (typeof json.access_token === 'string' && json.access_token) {
    return { ok: true, tokens: json as unknown as AliExpressTokenResponse };
  }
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
  // Signature and timestamp errors are retryable with another scheme; a bad
  // code, expired code or credential problem is not.
  const retryable = /signature|timestamp/i.test(detail) || /signature|timestamp/i.test(code);
  return { ok: false, retryable, detail: `${detail}${code}` };
}

/** Calls a token endpoint (create/refresh), trying signature schemes in order. Throws ApiError on failure. */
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

  const schemes: TokenScheme[] = [
    'top-md5-ms',
    'top-hmac-ms',
    'top-md5-s',
    'top-hmac-s',
    'plain-json',
    'top-md5',
    'hmac-sha256-path',
  ];
  let lastDetail = 'resposta inesperada';
  for (const scheme of schemes) {
    const attempt = await attemptTokenExchange(scheme, path, field, value);
    if (attempt.ok && attempt.tokens) {
      if (scheme !== 'top-md5-ms') console.log(`[aliexpress/auth] token ${path} via ${scheme}`);
      return attempt.tokens;
    }
    lastDetail = attempt.detail ?? lastDetail;
    // Safe to log: scheme name + platform error text only (no secrets, no code).
    console.log(`[aliexpress/auth] token ${path} via ${scheme} falhou: ${lastDetail}`);
    if (!attempt.retryable) break; // code/credential problem — other schemes won't help
  }
  throw new ApiError(502, `AliExpress não retornou access_token: ${lastDetail}`);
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
