/**
 * Security & Concurrency Helpers for AutoParts Pro
 */

/**
 * Prevents Open Redirect vulnerabilities in OAuth / Magic Link callbacks.
 * Only permits relative paths starting with a single `/` (rejects `//evil.com`,
 * protocol schemes, backslashes, and control characters).
 */
export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\r\n\0]/.test(trimmed)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

/**
 * Strips PostgREST `.or()` filter syntax control characters (`,`, `(`, `)`, `*`,
 * quotes, backslashes) from user search strings to prevent filter injection.
 */
export function sanitizePostgrestSearch(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/[,()*\\'"%]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/**
 * Serializes local offline-demo reservations (when no Supabase credentials are
 * configured) so the UI explicitly demonstrates pessimistic lock queueing
 * without masking real database errors.
 */
export interface LocalReservationOutcome {
  ok: boolean;
  code?: "23514";
  ordenId?: string;
  stockPrevio: number;
  stockRestante: number;
  executionTimeMs: number;
  error?: string;
}

export function getCutoffIsoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export class LocalPessimisticStockSimulator {
  private stock: number;
  private lockChain: Promise<void> = Promise.resolve();
  private sequence = 0;

  constructor(initialStock: number) {
    this.stock = Math.max(0, Math.floor(initialStock));
  }

  public getStock(): number {
    return this.stock;
  }

  public reset(initialStock: number): void {
    this.stock = Math.max(0, Math.floor(initialStock));
  }

  public reserve(quantity = 1): Promise<LocalReservationOutcome> {
    const startedAt = performance.now();
    const run = async (): Promise<LocalReservationOutcome> => {
      // Simulate brief row-lock hold time so Promise.all visibly serializes
      await new Promise((resolve) => setTimeout(resolve, 6));
      const prev = this.stock;
      const elapsed = Math.round((performance.now() - startedAt) * 100) / 100;

      if (quantity <= 0 || prev < quantity) {
        return {
          ok: false,
          code: "23514",
          stockPrevio: prev,
          stockRestante: prev,
          executionTimeMs: elapsed,
          error: `23514: Stock insuficiente (Disponible: ${prev}, Solicitado: ${quantity}). Sobreventa evitada.`,
        };
      }

      this.stock = prev - quantity;
      this.sequence += 1;
      return {
        ok: true,
        ordenId: `DEMO-${String(this.sequence).padStart(4, "0")}`,
        stockPrevio: prev,
        stockRestante: this.stock,
        executionTimeMs: elapsed,
      };
    };

    const resultPromise = this.lockChain.then(run, run);
    this.lockChain = resultPromise.then(
      () => undefined,
      () => undefined
    );
    return resultPromise;
  }
}
