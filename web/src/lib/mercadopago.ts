/**
 * MercadoPago.js (v2) loader + card tokenization — real payments only.
 *
 * The card is tokenized in the browser with the *public* key, so raw card
 * data never reaches our server (and never touches localStorage, logs or
 * the checkout request body). The server receives only the token.
 *
 * Docs: https://www.mercadopago.com.br/developers/pt/docs/checkout-api/integration-configuration/card/integrate-via-cardform
 */

export interface CardTokenInput {
  cardNumber: string;
  cardholderName: string;
  cardExpirationMonth: string;
  cardExpirationYear: string;
  securityCode: string;
  identificationType: 'CPF';
  identificationNumber: string;
}

interface MercadoPagoInstance {
  createCardToken(card: CardTokenInput): Promise<{ id: string }>;
}

declare global {
  interface Window {
    MercadoPago?: new (publicKey: string) => MercadoPagoInstance;
  }
}

let scriptPromise: Promise<void> | null = null;

export function loadMercadoPago(): Promise<void> {
  if (window.MercadoPago) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://sdk.mercadopago.com/js/v2/mercadopago.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () =>
        reject(new Error('Falha ao carregar o SDK do Mercado Pago. Verifique a conexão.'));
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export async function createCardToken(
  publicKey: string,
  card: CardTokenInput
): Promise<string> {
  await loadMercadoPago();
  if (!window.MercadoPago) {
    throw new Error('SDK do Mercado Pago indisponível.');
  }
  const mp = new window.MercadoPago(publicKey);
  const token = await mp.createCardToken(card);
  if (!token?.id) throw new Error('Não foi possível tokenizar o cartão.');
  return token.id;
}
