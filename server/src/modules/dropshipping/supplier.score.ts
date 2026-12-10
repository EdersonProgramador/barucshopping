/**
 * Supplier scoring — pure functions, no I/O, so they are unit-testable.
 *
 * Score (0–100). Weights reflect what actually causes dropshipping failures
 * in Brazil: late / untracked shipping and low-quality sellers hurt more than
 * a slightly higher price.
 *
 *   positive feedback rate  30 pts  (95%+ = full marks, <90% = 0)
 *   store age               20 pts  (2+ years = full marks)
 *   orders volume           15 pts  (log scale; 1.000+ orders = full marks)
 *   ships from Brazil       15 pts  (or AliExpress Choice with BR warehouse)
 *   delivery estimate       20 pts  (<= 15 days = full marks, >= 45 = 0)
 *
 * Hard rejects (score forced to 0, do not import):
 *   - positive feedback < 90%
 *   - store KNOWN to be younger than 6 months AND fewer than 100 orders
 *     (unknown store age is NOT treated as "young" — CJ, for example,
 *     does not report store age; an unknown age only loses the age
 *     points, it does not trigger the reject by itself)
 *   - no tracking available on the chosen logistics option
 *
 * Recommended threshold for the first import batch: score >= 70 AND no
 * hard reject. Re-score monthly — supplier quality drifts.
 */

export interface SupplierScoreInput {
  /** 0–100, e.g. 98.5 */
  positiveFeedbackRate?: number;
  /** Full years on AliExpress. */
  storeAgeYears?: number;
  /** Lifetime orders for the product/store. */
  ordersCount?: number;
  /** Country/warehouse the item ships from, e.g. "BR", "CN". */
  shipsFrom?: string;
  /** AliExpress Choice badge. */
  isChoice?: boolean;
  /** Estimated delivery to Brazil, in days. */
  deliveryDaysMax?: number;
  /** Whether the logistics option provides tracking. */
  trackingAvailable?: boolean;
}

export interface SupplierScore {
  score: number; // 0–100
  rejected: boolean;
  reasons: string[];
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function scoreSupplier(input: SupplierScoreInput): SupplierScore {
  const reasons: string[] = [];
  let score = 0;

  // --- Hard rejects first ---
  if (input.positiveFeedbackRate != null && input.positiveFeedbackRate < 90) {
    return { score: 0, rejected: true, reasons: ['Avaliação positiva abaixo de 90%'] };
  }
  if (
    input.storeAgeYears != null &&
    input.storeAgeYears < 0.5 &&
    (input.ordersCount ?? 0) < 100
  ) {
    return { score: 0, rejected: true, reasons: ['Loja com menos de 6 meses e menos de 100 pedidos'] };
  }
  if (input.trackingAvailable === false) {
    return { score: 0, rejected: true, reasons: ['Opção de envio sem rastreio'] };
  }

  // --- Positive feedback: 30 pts ---
  if (input.positiveFeedbackRate != null) {
    const f = input.positiveFeedbackRate;
    const pts = f >= 95 ? 30 : f >= 93 ? 22 : f >= 90 ? 12 : 0;
    score += pts;
    if (pts < 30) reasons.push(`Avaliação positiva ${f}% (abaixo de 95%)`);
  } else {
    reasons.push('Avaliação positiva não informada');
  }

  // --- Store age: 20 pts ---
  const age = input.storeAgeYears ?? 0;
  score += age >= 2 ? 20 : age >= 1 ? 14 : age >= 0.5 ? 7 : 0;
  if (age < 2) reasons.push(`Loja com ${age} ano(s) na plataforma (ideal: 2+)`);

  // --- Orders volume: 15 pts (log scale) ---
  const orders = input.ordersCount ?? 0;
  score += orders >= 1000 ? 15 : orders >= 300 ? 11 : orders >= 100 ? 7 : orders > 0 ? 3 : 0;
  if (orders < 300) reasons.push(`Volume baixo: ${orders} pedidos`);

  // --- Ships from Brazil / Choice: 15 pts ---
  const shipsFromBr = (input.shipsFrom ?? '').toUpperCase().includes('BR');
  if (shipsFromBr) score += 15;
  else if (input.isChoice) score += 8;
  else reasons.push('Não envia do Brasil e sem selo Choice');

  // --- Delivery estimate: 20 pts ---
  if (input.deliveryDaysMax != null) {
    const d = input.deliveryDaysMax;
    score += d <= 15 ? 20 : d <= 25 ? 14 : d <= 35 ? 7 : 0;
    if (d > 15) reasons.push(`Prazo estimado de até ${d} dias (ideal: até 15)`);
  } else {
    reasons.push('Prazo de entrega não informado');
  }

  return { score: clamp(Math.round(score), 0, 100), rejected: false, reasons };
}

export interface RankedSupplier<T extends SupplierScoreInput> {
  supplier: T;
  score: SupplierScore;
}

/** Best first; rejected suppliers sink to the end, still visible for audit. */
export function rankSuppliers<T extends SupplierScoreInput>(suppliers: T[]): RankedSupplier<T>[] {
  return suppliers
    .map((supplier) => ({ supplier, score: scoreSupplier(supplier) }))
    .sort((a, b) => {
      if (a.score.rejected !== b.score.rejected) return a.score.rejected ? 1 : -1;
      return b.score.score - a.score.score;
    });
}

/*
 * Expected behaviour (keep in sync if weights change):
 *   scoreSupplier({ positiveFeedbackRate: 98.5, storeAgeYears: 3, ordersCount: 2500,
 *     shipsFrom: 'BR', deliveryDaysMax: 12, trackingAvailable: true }) -> 100, not rejected
 *   scoreSupplier({ positiveFeedbackRate: 88 }) -> 0, rejected
 *   scoreSupplier({ storeAgeYears: 0.2, ordersCount: 10 }) -> 0, rejected
 *   scoreSupplier({ positiveFeedbackRate: 96, storeAgeYears: 1, ordersCount: 150,
 *     isChoice: true, deliveryDaysMax: 30 }) -> 30+14+7+8+7 = 66, not rejected
 */
