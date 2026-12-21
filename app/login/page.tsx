"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Lock, Mail, ArrowRight } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [mode, setMode] = useState<"login" | "registro">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setMessage(null);

    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        router.push("/panel-aliado");
        router.refresh();
      } else {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        setMessage("Cuenta creada. Revisa tu correo para confirmar el acceso.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#ebebeb] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-slate-200 p-8 shadow-sm space-y-6">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-[#1e40af]">
            AutoParts Pro
          </span>
          <h1 className="text-2xl font-black text-slate-900 mt-1">
            {mode === "login" ? "Iniciar sesión" : "Crear cuenta de vendedor"}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Accede al panel de inventario, publicaciones y verificación KYC.
          </p>
        </div>

        <div className="grid grid-cols-2 border border-slate-200">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer ${
              mode === "login"
                ? "bg-slate-900 text-white"
                : "bg-slate-50 text-slate-600 hover:bg-slate-100"
            }`}
          >
            Ingresar
          </button>
          <button
            type="button"
            onClick={() => setMode("registro")}
            className={`py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer ${
              mode === "registro"
                ? "bg-slate-900 text-white"
                : "bg-slate-50 text-slate-600 hover:bg-slate-100"
            }`}
          >
            Registrarse
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-bold uppercase text-slate-600 mb-1">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@empresa.com"
                className="w-full pl-9 pr-3 py-2.5 border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-bold uppercase text-slate-600 mb-1">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full pl-9 pr-3 py-2.5 border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          {message && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">
              {message}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#1e40af] hover:bg-blue-800 disabled:bg-slate-400 text-white font-bold text-xs uppercase tracking-wider py-3 px-4 flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading
              ? "Procesando..."
              : mode === "login"
                ? "Entrar al Panel"
                : "Crear Cuenta"}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <Link href="/" className="hover:text-slate-900 font-medium">
            ← Volver al catálogo
          </Link>
          <Link href="/pagos" className="text-blue-700 hover:underline font-semibold">
            Probar Sandbox de Concurrencia
          </Link>
        </div>
      </div>
    </main>
  );
}
