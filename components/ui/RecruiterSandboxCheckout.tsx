"use client";

import React, { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { LocalPessimisticStockSimulator } from "@/lib/security";
import {
  AlertTriangle,
  Database,
  Layers,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";

interface RecruiterSandboxCheckoutProps {
  repuestoId: string;
  nombreRepuesto: string;
  sku?: string | null;
  precioUsd: number;
  initialStock?: number;
}

interface TxLogEntry {
  id: number;
  ok: boolean;
  ordenId?: string;
  code?: string;
  message: string;
  stockPrevio?: number;
  stockRestante?: number;
  executionTimeMs: number;
  mode: "POSTGRES_RPC" | "LOCAL_SIMULATOR";
}

const HAS_SUPABASE_ENV = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

export function RecruiterSandboxCheckout({
  repuestoId,
  nombreRepuesto,
  sku,
  precioUsd,
  initialStock = 2,
}: RecruiterSandboxCheckoutProps) {
  const queryClient = useQueryClient();
  const supabase = createClient();
  const localSimRef = useRef<LocalPessimisticStockSimulator | null>(null);
  const txCounterRef = useRef(0);

  const [stock, setStock] = useState<number>(initialStock);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [logs, setLogs] = useState<TxLogEntry[]>([]);

  const getLocalSim = () => {
    if (!localSimRef.current) {
      localSimRef.current = new LocalPessimisticStockSimulator(initialStock);
    }
    return localSimRef.current;
  };

  const executeSingleReservation = async (): Promise<TxLogEntry> => {
    txCounterRef.current += 1;
    const entryId = txCounterRef.current;
    const t0 = performance.now();

    if (HAS_SUPABASE_ENV) {
      const { data, error } = await supabase.rpc(
        "reservar_y_descontar_stock_atomico",
        {
          p_repuesto_id: repuestoId,
          p_cantidad: 1,
          p_es_sandbox: true,
        }
      );

      const elapsed = Math.round((performance.now() - t0) * 100) / 100;

      if (error) {
        const isStockLockRejection =
          error.code === "23514" || /stock insuficiente/i.test(error.message);
        return {
          id: entryId,
          ok: false,
          code: error.code || "RPC_ERROR",
          message: isStockLockRejection
            ? `23514: ${error.message} (Sobreventa bloqueada por PostgreSQL)`
            : `Error RPC (${error.code || "unknown"}): ${error.message}`,
          executionTimeMs: elapsed,
          mode: "POSTGRES_RPC",
        };
      }

      if (data && data.ok) {
        const remaining = Number(data.stock_restante);
        setStock(remaining);
        return {
          id: entryId,
          ok: true,
          ordenId: String(data.orden_id).slice(0, 8).toUpperCase(),
          message: `COMMIT ATÓMICO EXITOSO (#${String(data.orden_id).slice(0, 8).toUpperCase()})`,
          stockPrevio: Number(data.stock_previo),
          stockRestante: remaining,
          executionTimeMs: Number(data.execution_time_ms) || elapsed,
          mode: "POSTGRES_RPC",
        };
      }

      return {
        id: entryId,
        ok: false,
        code: "INVALID_RESPONSE",
        message: "Respuesta inesperada desde PostgreSQL RPC.",
        executionTimeMs: elapsed,
        mode: "POSTGRES_RPC",
      };
    }

    // Modo offline explícito (sin credenciales Supabase configuradas):
    // jamás oculta un error real de BD; usa cola serializada local honesta.
    const simResult = await getLocalSim().reserve(1);
    setStock(simResult.stockRestante);
    return {
      id: entryId,
      ok: simResult.ok,
      ordenId: simResult.ordenId,
      code: simResult.code,
      message: simResult.ok
        ? `COMMIT SIMULADO LOCAL (${simResult.ordenId})`
        : simResult.error || "23514: Stock insuficiente.",
      stockPrevio: simResult.stockPrevio,
      stockRestante: simResult.stockRestante,
      executionTimeMs: simResult.executionTimeMs,
      mode: "LOCAL_SIMULATOR",
    };
  };

  const handleSinglePurchase = async () => {
    if (isExecuting) return;
    setIsExecuting(true);
    try {
      const outcome = await executeSingleReservation();
      setLogs((prev) => [outcome, ...prev].slice(0, 10));
      if (HAS_SUPABASE_ENV) {
        await queryClient.invalidateQueries({ queryKey: ["repuestos"] });
      }
    } finally {
      setIsExecuting(false);
    }
  };

  const handleConcurrentBurst = async () => {
    if (isExecuting) return;
    setIsExecuting(true);
    try {
      const burst = await Promise.all([
        executeSingleReservation(),
        executeSingleReservation(),
        executeSingleReservation(),
        executeSingleReservation(),
        executeSingleReservation(),
      ]);
      setLogs((prev) => [...burst.reverse(), ...prev].slice(0, 10));
      if (HAS_SUPABASE_ENV) {
        await queryClient.invalidateQueries({ queryKey: ["repuestos"] });
      }
    } finally {
      setIsExecuting(false);
    }
  };

  const handleResetDemo = async () => {
    setIsExecuting(true);
    try {
      if (HAS_SUPABASE_ENV) {
        await supabase.rpc("reset_sandbox_demo_stock", { p_stock: initialStock });
        await queryClient.invalidateQueries({ queryKey: ["repuestos"] });
      } else {
        getLocalSim().reset(initialStock);
      }
      setStock(initialStock);
      setLogs([]);
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="bg-slate-900 text-white border border-blue-500/40 p-6 shadow-md space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
            Sandbox Interactivo de Concurrencia (`SELECT ... FOR UPDATE`)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`text-[11px] font-mono px-2 py-0.5 border flex items-center gap-1 ${
              HAS_SUPABASE_ENV
                ? "bg-emerald-950/60 text-emerald-300 border-emerald-700"
                : "bg-amber-950/60 text-amber-300 border-amber-700"
            }`}
          >
            <Database className="w-3 h-3" />
            {HAS_SUPABASE_ENV
              ? "PostgreSQL RPC Live"
              : "Simulación Local (sin BD conectada)"}
          </span>
          {sku && (
            <span className="text-[11px] font-mono bg-slate-800 text-slate-300 px-2 py-0.5 border border-slate-700">
              {sku}
            </span>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-300 leading-relaxed">
        Audita la reserva atómica de inventario sobre{" "}
        <strong className="text-white">{nombreRepuesto}</strong>. Lanza{" "}
        <strong>5 compras simultáneas</strong> con{" "}
        <code className="text-blue-300 font-mono">Promise.all()</code> para
        observar cómo solo se confirman las unidades disponibles y el resto
        recibe el rechazo real{" "}
        <code className="text-red-300 font-mono">23514: Stock insuficiente</code>.
      </p>

      <div className="flex items-center justify-between bg-slate-800/80 px-4 py-3 border border-slate-700">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
            Stock Atómico Disponible
          </span>
          <span
            className={`text-xl font-black font-mono ${
              stock === 0
                ? "text-red-400"
                : stock <= 2
                  ? "text-amber-400"
                  : "text-emerald-400"
            }`}
          >
            {stock} {stock === 1 ? "unidad" : "unidades"}
          </span>
        </div>
        <div className="text-right">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
            Monto por Unidad
          </span>
          <span className="text-lg font-bold text-white font-mono">
            ${precioUsd.toFixed(2)} USD
          </span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={handleSinglePurchase}
          disabled={isExecuting}
          className="flex-1 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 text-white font-bold text-xs uppercase tracking-wider py-3 px-4 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
        >
          <Zap className="w-4 h-4" />
          {isExecuting ? "Ejecutando..." : "Reservar 1 Unidad"}
        </button>

        <button
          type="button"
          onClick={handleConcurrentBurst}
          disabled={isExecuting}
          className="flex-1 bg-amber-600 hover:bg-amber-500 disabled:bg-slate-700 disabled:text-slate-400 text-white font-bold text-xs uppercase tracking-wider py-3 px-4 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
        >
          <Layers className="w-4 h-4" />
          Lanzar 5 Compras Simultáneas (Promise.all)
        </button>

        <button
          type="button"
          onClick={handleResetDemo}
          disabled={isExecuting}
          title="Restaurar stock demostrativo"
          className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-3 border border-slate-700 transition-colors cursor-pointer flex items-center justify-center"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {logs.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Registro de Transacciones (más reciente primero)
          </div>
          {logs.map((entry) => (
            <div
              key={entry.id}
              className={`p-3 border text-xs space-y-1 ${
                entry.ok
                  ? "bg-emerald-950/50 border-emerald-600/40 text-emerald-200"
                  : entry.code === "23514"
                    ? "bg-amber-950/50 border-amber-600/50 text-amber-200"
                    : "bg-red-950/60 border-red-700/60 text-red-200"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span className="flex items-center gap-1.5">
                  {entry.ok ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : entry.code === "23514" ? (
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  )}
                  <span>
                    Tx #{entry.id}: {entry.message}
                  </span>
                </span>
                <span className="font-mono shrink-0">
                  {entry.executionTimeMs} ms
                </span>
              </div>
              {entry.stockPrevio !== undefined &&
                entry.stockRestante !== undefined && (
                  <div className="text-[11px] text-slate-300 font-mono flex justify-between">
                    <span>
                      Modo:{" "}
                      {entry.mode === "POSTGRES_RPC"
                        ? "PostgreSQL SELECT FOR UPDATE"
                        : "Simulador Local Serializado"}
                    </span>
                    <span>
                      Stock: {entry.stockPrevio} → {entry.stockRestante}
                    </span>
                  </div>
                )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
