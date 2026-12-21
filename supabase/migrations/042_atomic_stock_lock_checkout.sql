-- =============================================================================
-- MIGRACIÓN 042: Control de Concurrencia de Inventario con Bloqueo Pesimista
--                (SELECT ... FOR UPDATE) y Checkout Transaccional Atómico
-- =============================================================================

ALTER TABLE public.repuestos
  ADD COLUMN IF NOT EXISTS stock INTEGER NOT NULL DEFAULT 5 CHECK (stock >= 0),
  ADD COLUMN IF NOT EXISTS especificaciones JSONB NOT NULL DEFAULT '{}'::JSONB;

CREATE INDEX IF NOT EXISTS idx_repuestos_stock_disponible
  ON public.repuestos (stock)
  WHERE deleted_at IS NULL AND estado = 'ACTIVO';

CREATE INDEX IF NOT EXISTS idx_repuestos_especificaciones_gin
  ON public.repuestos USING GIN (especificaciones);

CREATE TABLE IF NOT EXISTS public.ordenes_compra_repuestos (
  id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  repuesto_id       UUID          NOT NULL REFERENCES public.repuestos(id),
  comprador_auth_id UUID          NULL,
  cantidad          INTEGER       NOT NULL CHECK (cantidad > 0),
  precio_unitario   DECIMAL(12,2) NOT NULL,
  total_usd         DECIMAL(12,2) NOT NULL,
  stock_previo      INTEGER       NOT NULL,
  stock_restante    INTEGER       NOT NULL,
  modo_sandbox      BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ordenes_compra_repuestos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ordenes_lectura_publica_sandbox" ON public.ordenes_compra_repuestos;
DROP POLICY IF EXISTS "ordenes_lectura_propia_o_sandbox" ON public.ordenes_compra_repuestos;
CREATE POLICY "ordenes_lectura_propia_o_sandbox"
  ON public.ordenes_compra_repuestos
  FOR SELECT TO authenticated, anon
  USING (
    modo_sandbox = TRUE
    OR (auth.uid() IS NOT NULL AND comprador_auth_id = auth.uid())
  );

-- =============================================================================
-- FUNCIÓN RPC: reservar_y_descontar_stock_atomico
-- =============================================================================
-- - Usuarios anónimos solo pueden operar sobre el SKU demostrativo de sandbox
--   (`00000000-0000-0000-0000-000000000986`) con `p_es_sandbox = TRUE`.
-- - Compras reales (`p_es_sandbox = FALSE`) exigen sesión autenticada.
-- - `SELECT ... FOR UPDATE` serializa el acceso concurrente a nivel de fila.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.reservar_y_descontar_stock_atomico(
  p_repuesto_id UUID,
  p_cantidad    INTEGER DEFAULT 1,
  p_es_sandbox  BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_sandbox_sku   CONSTANT UUID := '00000000-0000-0000-0000-000000000986';
  v_stock_actual  INTEGER;
  v_precio        DECIMAL(12,2);
  v_estado        public.estado_publicacion_enum;
  v_nuevo_stock   INTEGER;
  v_nuevo_estado  public.estado_publicacion_enum;
  v_orden_id      UUID;
  v_inicio_tx     TIMESTAMPTZ := clock_timestamp();
  v_duracion_ms   NUMERIC(10,3);
BEGIN
  IF p_cantidad IS NULL OR p_cantidad <= 0 THEN
    RAISE EXCEPTION 'La cantidad solicitada debe ser mayor a 0.'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF NOT p_es_sandbox AND auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticación requerida para reservar inventario real.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_es_sandbox AND auth.uid() IS NULL AND p_repuesto_id <> c_sandbox_sku THEN
    RAISE EXCEPTION 'El modo sandbox público está restringido al SKU demostrativo.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT stock, precio, estado
    INTO v_stock_actual, v_precio, v_estado
    FROM public.repuestos
   WHERE id = p_repuesto_id
     AND deleted_at IS NULL
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El repuesto solicitado no existe o fue retirado del catálogo.'
      USING ERRCODE = 'no_data_found';
  END IF;

  IF v_estado != 'ACTIVO' OR v_stock_actual < p_cantidad THEN
    RAISE EXCEPTION 'Stock insuficiente para completar la transacción (Disponible: %, Solicitado: %).',
      v_stock_actual, p_cantidad
      USING ERRCODE = 'check_violation';
  END IF;

  v_nuevo_stock := v_stock_actual - p_cantidad;
  v_nuevo_estado := CASE WHEN v_nuevo_stock = 0 THEN 'VENDIDO'::public.estado_publicacion_enum ELSE v_estado END;

  UPDATE public.repuestos
     SET stock       = v_nuevo_stock,
         estado      = v_nuevo_estado,
         fecha_venta = CASE WHEN v_nuevo_stock = 0 THEN NOW() ELSE fecha_venta END
   WHERE id = p_repuesto_id;

  INSERT INTO public.ordenes_compra_repuestos (
    repuesto_id,
    comprador_auth_id,
    cantidad,
    precio_unitario,
    total_usd,
    stock_previo,
    stock_restante,
    modo_sandbox
  )
  VALUES (
    p_repuesto_id,
    auth.uid(),
    p_cantidad,
    v_precio,
    v_precio * p_cantidad,
    v_stock_actual,
    v_nuevo_stock,
    p_es_sandbox
  )
  RETURNING id INTO v_orden_id;

  v_duracion_ms := ROUND(EXTRACT(EPOCH FROM (clock_timestamp() - v_inicio_tx)) * 1000.0, 3);

  RETURN jsonb_build_object(
    'ok', TRUE,
    'orden_id', v_orden_id,
    'repuesto_id', p_repuesto_id,
    'stock_previo', v_stock_actual,
    'stock_restante', v_nuevo_stock,
    'estado_publicacion', v_nuevo_estado,
    'total_usd', v_precio * p_cantidad,
    'lock_strategy', 'SELECT_FOR_UPDATE',
    'execution_time_ms', v_duracion_ms
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reservar_y_descontar_stock_atomico(UUID, INTEGER, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reservar_y_descontar_stock_atomico(UUID, INTEGER, BOOLEAN) TO anon, authenticated;

-- Helper acotado exclusivamente al SKU de demostración del sandbox
CREATE OR REPLACE FUNCTION public.reset_sandbox_demo_stock(p_stock INTEGER DEFAULT 2)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_sandbox_sku CONSTANT UUID := '00000000-0000-0000-0000-000000000986';
  v_target      INTEGER := LEAST(GREATEST(COALESCE(p_stock, 2), 1), 10);
BEGIN
  UPDATE public.repuestos
     SET stock = v_target,
         estado = 'ACTIVO'::public.estado_publicacion_enum,
         fecha_venta = NULL
   WHERE id = c_sandbox_sku;

  RETURN jsonb_build_object('ok', TRUE, 'repuesto_id', c_sandbox_sku, 'stock', v_target);
END;
$$;

REVOKE ALL ON FUNCTION public.reset_sandbox_demo_stock(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reset_sandbox_demo_stock(INTEGER) TO anon, authenticated;
