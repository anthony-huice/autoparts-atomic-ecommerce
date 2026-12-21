-- =============================================================================
-- MIGRACIÓN 025b: Endurecimiento de RLS en empresa_suscripciones
-- (Renombrada desde 025_fix_suscripciones_rls.sql para ejecutarse siempre
--  después de 025_suscripciones_concesionario.sql en orden alfabético.)
-- =============================================================================
-- Seguridad: los empleados autenticados solo tienen lectura (SELECT) sobre la
-- suscripción de su empresa. Las altas/upgrades de plan deben ejecutarse
-- exclusivamente vía service_role o RPCs validados tras conciliación de pago.

REVOKE INSERT, UPDATE, DELETE ON TABLE public.empresa_suscripciones FROM authenticated, anon;
GRANT SELECT ON TABLE public.empresa_suscripciones TO authenticated;

ALTER TABLE public.empresa_suscripciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir lectura publica de suscripciones" ON public.empresa_suscripciones;
DROP POLICY IF EXISTS "Permitir a empleados ver suscripcion de su empresa" ON public.empresa_suscripciones;
DROP POLICY IF EXISTS "Permitir lectura de suscripciones" ON public.empresa_suscripciones;
DROP POLICY IF EXISTS "Permitir modificación de suscripción propia" ON public.empresa_suscripciones;

CREATE POLICY "empresa_suscripciones_select_own"
  ON public.empresa_suscripciones
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.empleados_empresa ee
      JOIN public.personas p ON ee.persona_id = p.id
      WHERE ee.empresa_id = empresa_suscripciones.empresa_id
        AND p.auth_user_id = auth.uid()
    )
  );
