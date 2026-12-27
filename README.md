# AutoParts Pro — Transactional Automotive E-Commerce (`autoparts-atomic-ecommerce`)

[![CI](https://github.com/anthony-huice/autoparts-atomic-ecommerce/actions/workflows/ci.yml/badge.svg)](https://github.com/anthony-huice/autoparts-atomic-ecommerce/actions/workflows/ci.yml)
[![Next.js 16](https://img.shields.io/badge/Next.js_16-App_Router_%2F_RSC-000000?style=flat&logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL / Supabase](https://img.shields.io/badge/PostgreSQL-SELECT_FOR_UPDATE_%2B_RLS-336791?style=flat&logo=postgresql&logoColor=white)](https://supabase.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

Plataforma e-commerce automotriz (vehículos y catálogo de repuestos) construida con **Next.js App Router (RSC), React 19, TypeScript estricto, TanStack Query v5, Zustand y PostgreSQL (Supabase)**, diseñada con bloqueo pesimista de stock (`SELECT ... FOR UPDATE`), políticas RLS endurecidas y flujo de verificación KYC con URLs firmadas.

> **Alcance explícito:** Muestra de arquitectura / PoC técnica sin clientes comerciales en producción, diseñada para auditar patrones de concurrencia transaccional (`SELECT ... FOR UPDATE`), seguridad SQL/RLS y renderizado híbrido con Next.js App Router.

---

## Decisiones clave de ingeniería

1. **Prevención de sobreventa con `SELECT ... FOR UPDATE` ([`supabase/migrations/042_atomic_stock_lock_checkout.sql`](./supabase/migrations/042_atomic_stock_lock_checkout.sql)):**
   * En repuestos con stock crítico (1–3 unidades), el RPC `reservar_y_descontar_stock_atomico` serializa transacciones concurrentes sobre el mismo `repuesto_id`, rechaza compras excedentes con código `23514` (`check_violation`) y registra la orden en la misma transacción.
   * Usuarios anónimos quedan restringidos al SKU demostrativo de sandbox (`00000000-0000-0000-0000-000000000986`); reservas sobre inventario real exigen sesión autenticada.
2. **Seguridad y endurecimiento SQL/App:**
   * Todas las funciones `SECURITY DEFINER` fijan `SET search_path = public, pg_temp`.
   * `empresa_suscripciones` ([`043_harden_suscripciones_rls.sql`](./supabase/migrations/043_harden_suscripciones_rls.sql)) restringe escritura desde el navegador; los cambios de plan redirigen a `/pagos`.
   * Protección contra *Open Redirect* en `/auth/callback` (`sanitizeNextPath`) y sanitización contra inyección en filtros `.or()` de PostgREST (`sanitizePostgrestSearch`).
3. **Sandbox Interactivo de Concurrencia (`/pagos`):**
   * Permite disparar **5 compras simultáneas (`Promise.all`)** y muestra de forma transparente si opera contra **PostgreSQL RPC Live** (con `.env.local` configurado) o **Simulación Local Serializada** (sin credenciales), exhibiendo los rechazos reales `23514: Stock insuficiente` sin falsear éxitos.
4. **Separación de estado y renderizado:**
   * **React Server Components + `@supabase/ssr`** para carga inicial del catálogo, metadatos y sesión en servidor; **TanStack Query v5** para caché reactiva e invalidación; **Zustand** para estado efímero de UI.

---

## Ejecución local y verificación

Requiere **Node.js >= 22.6.0** (necesario para `npm test` mediante `--experimental-strip-types`).

```bash
git clone https://github.com/anthony-huice/autoparts-atomic-ecommerce.git
cd autoparts-atomic-ecommerce
npm install

# Opcional: configurar credenciales de un proyecto Supabase propio
cp .env.example .env.local
# Aplicar supabase/migrations/*.sql en orden alfabético y luego supabase/seed.sql

npm run lint
npm run typecheck
npm test
npm run build
npm run dev
```

---

## Autor

**Anthony Huice** — Full-Stack Software Engineer  
[LinkedIn](https://www.linkedin.com/in/anthony-huice) · [GitHub](https://github.com/anthony-huice) · [anthonyhuice92@gmail.com](mailto:anthonyhuice92@gmail.com)
