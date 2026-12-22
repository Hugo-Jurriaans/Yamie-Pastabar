-- Run this script in Supabase SQL Editor.
-- Dishes columns expected: id (generated primary key), title, description,
-- price, and "imageLink".

ALTER TABLE public."Dishes"
  ADD COLUMN IF NOT EXISTS "isVisible" boolean NOT NULL DEFAULT true;
NOTIFY pgrst, 'reload schema';

-- EMPLOYEE TABLE INITIALIZATION START
-- Run this whole marked section to create Employees, configure access, and
-- import Auth users that already have a Bezorger or Keuken role.
CREATE TABLE IF NOT EXISTS public."Employees" (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('Bezorger', 'Keuken')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public."Employees" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."Employees" FROM anon, authenticated;
GRANT SELECT ON TABLE public."Employees" TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."Employees" TO service_role;

DROP POLICY IF EXISTS "Owners can view employees" ON public."Employees";
CREATE POLICY "Owners can view employees"
  ON public."Employees"
  FOR SELECT
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  );

DROP POLICY IF EXISTS "Employees can view their own profile" ON public."Employees";
CREATE POLICY "Employees can view their own profile"
  ON public."Employees"
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.sync_employee_record()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.raw_app_meta_data ->> 'role' IN ('Bezorger', 'Keuken')
    AND NEW.email IS NOT NULL THEN
    INSERT INTO public."Employees" (
      user_id, name, email, role, created_at, updated_at
    )
    VALUES (
      NEW.id,
      COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'name', ''), NEW.email),
      NEW.email,
      NEW.raw_app_meta_data ->> 'role',
      NEW.created_at,
      COALESCE(NEW.updated_at, NEW.created_at)
    )
    ON CONFLICT (user_id) DO UPDATE
    SET name = EXCLUDED.name,
        email = EXCLUDED.email,
        role = EXCLUDED.role,
        updated_at = now();
  ELSE
    DELETE FROM public."Employees"
    WHERE user_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_employee_record() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_employee_record ON auth.users;
DROP TRIGGER IF EXISTS sync_employee_record_insert ON auth.users;
DROP TRIGGER IF EXISTS sync_employee_record_update ON auth.users;

CREATE TRIGGER sync_employee_record_insert
  AFTER INSERT
  ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_employee_record();

CREATE TRIGGER sync_employee_record_update
  AFTER UPDATE OF email, raw_user_meta_data, raw_app_meta_data
  ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_employee_record();

INSERT INTO public."Employees" (user_id, name, email, role, created_at, updated_at)
SELECT
  users.id,
  COALESCE(NULLIF(users.raw_user_meta_data ->> 'name', ''), users.email),
  users.email,
  users.raw_app_meta_data ->> 'role',
  users.created_at,
  COALESCE(users.updated_at, users.created_at)
FROM auth.users AS users
WHERE users.raw_app_meta_data ->> 'role' IN ('Bezorger', 'Keuken')
  AND users.email IS NOT NULL
ON CONFLICT (user_id) DO UPDATE
SET name = EXCLUDED.name,
    email = EXCLUDED.email,
    role = EXCLUDED.role,
    updated_at = now();

NOTIFY pgrst, 'reload schema';
-- EMPLOYEE TABLE INITIALIZATION END

-- DISHES SETUP START
ALTER TABLE public."Dishes" ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public."Dishes" TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public."Dishes" TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public."Dishes" FROM anon;

DO $$
DECLARE
  dish_sequence regclass;
BEGIN
  dish_sequence := pg_get_serial_sequence('public."Dishes"', 'id');
  IF dish_sequence IS NOT NULL THEN
    EXECUTE format(
      'GRANT USAGE, SELECT ON SEQUENCE %s TO authenticated',
      dish_sequence
    );
  END IF;
END
$$;

INSERT INTO public."Dishes" (title, description, price, "imageLink")
SELECT dish.title, dish.description, dish.price, dish.image_link
FROM (
  VALUES
    ('Pomodoro', 'Tomatensaus, basilicum en Parmezaan.', 12.50, '../MEDIA/IMAGES/pasta-pomodoro.jpg'),
    ('Pesto verde', 'Verse pesto, groene asperge en pijnboompitten.', 14.50, '../MEDIA/IMAGES/pasta-pesto.png'),
    ('Carbonara', 'Gekookte eierroom, pancetta en pecorino.', 15.50, '../MEDIA/IMAGES/pasta-carbonara.png'),
    ('Bolognese', 'Lang gekookte rundvleesragout en tomaat.', 16.50, '../MEDIA/IMAGES/pasta-bolognese.png'),
    ('Pasta gamberi', 'Garnalen, knoflook, chili en tomaat.', 18.50, '../MEDIA/IMAGES/pasta-gamberi.png'),
    ('Funghi crema', 'Paddenstoelen, room, knoflook en tijm.', 14.50, '../MEDIA/IMAGES/pasta-funghi.png')
) AS dish(title, description, price, image_link)
WHERE NOT EXISTS (
  SELECT 1
  FROM public."Dishes" existing
  WHERE existing.title = dish.title
);

DROP POLICY IF EXISTS "Anyone can read dishes" ON public."Dishes";
CREATE POLICY "Anyone can read dishes"
  ON public."Dishes"
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Owners can insert dishes" ON public."Dishes";
CREATE POLICY "Owners can insert dishes"
  ON public."Dishes"
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  );

DROP POLICY IF EXISTS "Owners can update dishes" ON public."Dishes";
CREATE POLICY "Owners can update dishes"
  ON public."Dishes"
  FOR UPDATE
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  )
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  );

DROP POLICY IF EXISTS "Owners can delete dishes" ON public."Dishes";
CREATE POLICY "Owners can delete dishes"
  ON public."Dishes"
  FOR DELETE
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  );
-- DISHES SETUP END

-- SHOP OPENING HOURS START
-- Run this section in Supabase SQL Editor to enable owner-managed weekly hours.
-- A new installation starts closed until the owner saves the schedule.
-- ShopSettings is retained as the legacy single-schedule source; the app now
-- reads and updates the seven rows in ShopHours.
CREATE TABLE IF NOT EXISTS public."ShopSettings" (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  opening_time time,
  closing_time time,
  CONSTRAINT "ShopSettings_hours_check" CHECK (
    (opening_time IS NULL AND closing_time IS NULL)
    OR (
      opening_time IS NOT NULL
      AND closing_time IS NOT NULL
      AND opening_time <> closing_time
    )
  )
);

INSERT INTO public."ShopSettings" (id, opening_time, closing_time)
VALUES (true, NULL, NULL)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public."ShopSettings" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."ShopSettings" FROM anon, authenticated;
GRANT SELECT ON TABLE public."ShopSettings" TO anon, authenticated, service_role;
GRANT UPDATE ON TABLE public."ShopSettings" TO authenticated;

DROP POLICY IF EXISTS "Anyone can view shop hours" ON public."ShopSettings";
CREATE POLICY "Anyone can view shop hours"
  ON public."ShopSettings"
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Owners can update shop hours" ON public."ShopSettings";
CREATE POLICY "Owners can update shop hours"
  ON public."ShopSettings"
  FOR UPDATE
  TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true');

-- Store an independent opening schedule for every weekday (Sunday = 0).
CREATE TABLE IF NOT EXISTS public."ShopHours" (
  day_of_week smallint PRIMARY KEY CHECK (day_of_week BETWEEN 0 AND 6),
  opening_time time,
  closing_time time,
  CONSTRAINT "ShopHours_hours_check" CHECK (
    (opening_time IS NULL AND closing_time IS NULL)
    OR (
      opening_time IS NOT NULL
      AND closing_time IS NOT NULL
      AND opening_time <> closing_time
    )
  )
);

-- Copy the previous shared schedule to every day once; existing weekly hours
-- are preserved when this setup section is run again.
INSERT INTO public."ShopHours" (day_of_week, opening_time, closing_time)
SELECT weekday.day_of_week, settings.opening_time, settings.closing_time
FROM (VALUES (0), (1), (2), (3), (4), (5), (6)) AS weekday(day_of_week)
CROSS JOIN public."ShopSettings" AS settings
WHERE settings.id IS TRUE
ON CONFLICT (day_of_week) DO NOTHING;

ALTER TABLE public."ShopHours" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."ShopHours" FROM anon, authenticated;
GRANT SELECT ON TABLE public."ShopHours" TO anon, authenticated, service_role;
GRANT UPDATE ON TABLE public."ShopHours" TO authenticated;

DROP POLICY IF EXISTS "Anyone can view weekly shop hours" ON public."ShopHours";
CREATE POLICY "Anyone can view weekly shop hours"
  ON public."ShopHours"
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Owners can update weekly shop hours" ON public."ShopHours";
CREATE POLICY "Owners can update weekly shop hours"
  ON public."ShopHours"
  FOR UPDATE
  TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true');
NOTIFY pgrst, 'reload schema';
-- SHOP OPENING HOURS END

-- CUSTOMER ORDER STORAGE START
-- Run this entire marked section in Supabase SQL Editor after the Dishes and
-- Employees and Shop Opening Hours sections. Keep the table, access, and
-- function changes together.
--
-- Order status values are stored in English in the database. The website shows
-- their Dutch labels: received = Ontvangen, preparing = In de keuken,
-- ready_for_delivery = ready for the driver, out_for_delivery = Onderweg,
-- delivered = Bezorgd, and completed = Afgerond.
CREATE TABLE IF NOT EXISTS public."Orders" (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  postcode text NOT NULL,
  house_number integer NOT NULL CHECK (house_number > 0),
  house_addition text,
  delivery_address text NOT NULL,
  distance_meters integer NOT NULL CHECK (distance_meters >= 0 AND distance_meters <= 6000),
  delivery_fee numeric(6, 2) NOT NULL CHECK (delivery_fee IN (2.50, 3.50)),
  subtotal numeric(10, 2) NOT NULL CHECK (subtotal >= 0),
  total numeric(10, 2) NOT NULL CHECK (total = subtotal + delivery_fee),
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN (
      'received', 'preparing', 'ready_for_delivery',
      'out_for_delivery', 'delivered', 'completed', 'cancelled'
    )),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public."OrderItems" (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES public."Orders"(id) ON DELETE CASCADE,
  dish_id text NOT NULL,
  dish_title text NOT NULL,
  unit_price numeric(10, 2) NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99)
);

-- Indexes keep customer history and the staff order queues responsive.
CREATE INDEX IF NOT EXISTS "Orders_user_created_at_idx"
  ON public."Orders" (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "OrderItems_order_id_idx"
  ON public."OrderItems" (order_id);

ALTER TABLE public."Orders"
  ALTER COLUMN status SET DEFAULT 'received';

-- Replace any older status check so existing installations accept the full
-- kitchen-to-delivery workflow without changing their saved orders.
DO $$
DECLARE
  status_constraint record;
BEGIN
  FOR status_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public."Orders"'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public."Orders" DROP CONSTRAINT %I',
      status_constraint.conname
    );
  END LOOP;
END
$$;

ALTER TABLE public."Orders"
  ADD CONSTRAINT "Orders_status_check"
  CHECK (status IN (
    'received', 'preparing', 'ready_for_delivery',
    'out_for_delivery', 'delivered', 'completed', 'cancelled'
  ));

ALTER TABLE public."Orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."OrderItems" ENABLE ROW LEVEL SECURITY;

-- Customers can only read their own order history. Direct writes remain
-- unavailable to browser users; order creation and staff changes use Edge Functions.
REVOKE ALL ON TABLE public."Orders", public."OrderItems" FROM anon, authenticated;
GRANT SELECT ON TABLE public."Orders", public."OrderItems" TO authenticated;

-- The create-customer-order and manage-orders Edge Functions use service_role
-- for protected reads and writes. This grant is required by the staff order queue.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."Orders", public."OrderItems" TO service_role;

-- Row-level policies restrict authenticated history reads to the signed-in customer.
DROP POLICY IF EXISTS "Customers can view their own orders" ON public."Orders";
CREATE POLICY "Customers can view their own orders"
  ON public."Orders"
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Customers can view their own order items" ON public."OrderItems";
CREATE POLICY "Customers can view their own order items"
  ON public."OrderItems"
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public."Orders" AS customer_order
      WHERE customer_order.id = public."OrderItems".order_id
        AND customer_order.user_id = (SELECT auth.uid())
    )
  );

DO $$
DECLARE
  order_sequence regclass;
  item_sequence regclass;
BEGIN
  order_sequence := pg_get_serial_sequence('public."Orders"', 'id');
  item_sequence := pg_get_serial_sequence('public."OrderItems"', 'id');

  IF order_sequence IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO service_role', order_sequence);
  END IF;
  IF item_sequence IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO service_role', item_sequence);
  END IF;
END
$$;

-- Server-only transaction: checks opening hours, verifies current visible dishes
-- and prices, then inserts the order and all item snapshots together.
CREATE OR REPLACE FUNCTION public.create_customer_order(
  p_user_id uuid,
  p_postcode text,
  p_house_number integer,
  p_house_addition text,
  p_delivery_address text,
  p_distance_meters integer,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  requested_item record;
  dish_title text;
  dish_price numeric(10, 2);
  order_items jsonb := '[]'::jsonb;
  subtotal numeric(10, 2) := 0;
  delivery_fee numeric(6, 2);
  created_order_id bigint;
BEGIN
  IF p_user_id IS NULL
    OR p_postcode IS NULL
    OR p_postcode !~ '^[0-9]{4}[A-Z]{2}$'
    OR p_house_number IS NULL
    OR p_house_number < 1
    OR p_delivery_address IS NULL
    OR length(trim(p_delivery_address)) = 0 THEN
    RAISE EXCEPTION 'Het bezorgadres is ongeldig.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public."ShopHours" AS shop
    WHERE shop.day_of_week =
      EXTRACT(DOW FROM timezone('Europe/Amsterdam', now()))::integer
      AND shop.opening_time IS NOT NULL
      AND shop.closing_time IS NOT NULL
      AND CASE
        WHEN shop.closing_time > shop.opening_time THEN
          timezone('Europe/Amsterdam', now())::time >= shop.opening_time
          AND timezone('Europe/Amsterdam', now())::time < shop.closing_time
        ELSE
          timezone('Europe/Amsterdam', now())::time >= shop.opening_time
          OR timezone('Europe/Amsterdam', now())::time < shop.closing_time
      END
  ) THEN
    RAISE EXCEPTION 'De winkel is momenteel gesloten en neemt geen bestellingen aan.';
  END IF;

  IF p_distance_meters IS NULL OR p_distance_meters < 0 OR p_distance_meters > 6000 THEN
    RAISE EXCEPTION 'Dit adres ligt buiten ons bezorggebied van 6 km.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Je bestelling bevat geen geldige gerechten.';
  END IF;

  IF jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 30 THEN
    RAISE EXCEPTION 'Je bestelling bevat geen geldige gerechten.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS item(dish_id text, quantity integer)
    WHERE NULLIF(trim(item.dish_id), '') IS NULL
      OR item.quantity IS NULL
      OR item.quantity < 1
      OR item.quantity > 99
  ) THEN
    RAISE EXCEPTION 'Een gerecht of het aantal is ongeldig.';
  END IF;

  delivery_fee := CASE WHEN p_distance_meters > 3000 THEN 3.50 ELSE 2.50 END;

  FOR requested_item IN
    SELECT item.dish_id, SUM(item.quantity)::integer AS quantity
    FROM jsonb_to_recordset(p_items) AS item(dish_id text, quantity integer)
    GROUP BY item.dish_id
    ORDER BY item.dish_id
  LOOP
    IF requested_item.quantity > 99 THEN
      RAISE EXCEPTION 'Je kunt maximaal 99 van hetzelfde gerecht bestellen.';
    END IF;

    SELECT dish.title, dish.price
    INTO dish_title, dish_price
    FROM public."Dishes" AS dish
    WHERE dish.id::text = requested_item.dish_id
      AND dish."isVisible" IS TRUE
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Een gerecht is niet meer beschikbaar op het menu.';
    END IF;

    subtotal := subtotal + (dish_price * requested_item.quantity);
    order_items := order_items || jsonb_build_array(jsonb_build_object(
      'dish_id', requested_item.dish_id,
      'dish_title', dish_title,
      'unit_price', dish_price,
      'quantity', requested_item.quantity
    ));
  END LOOP;

  INSERT INTO public."Orders" (
    user_id, postcode, house_number, house_addition, delivery_address,
    distance_meters, delivery_fee, subtotal, total
  )
  VALUES (
    p_user_id, p_postcode, p_house_number, NULLIF(trim(p_house_addition), ''),
    p_delivery_address, p_distance_meters, delivery_fee, subtotal,
    subtotal + delivery_fee
  )
  RETURNING id INTO created_order_id;

  INSERT INTO public."OrderItems" (
    order_id, dish_id, dish_title, unit_price, quantity
  )
  SELECT
    created_order_id,
    item.dish_id,
    item.dish_title,
    item.unit_price,
    item.quantity
  FROM jsonb_to_recordset(order_items)
    AS item(dish_id text, dish_title text, unit_price numeric, quantity integer);

  RETURN jsonb_build_object(
    'id', created_order_id,
    'subtotal', subtotal,
    'delivery_fee', delivery_fee,
    'total', subtotal + delivery_fee,
    'distance_meters', p_distance_meters,
    'delivery_address', p_delivery_address
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_customer_order(
  uuid, text, integer, text, text, integer, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_order(
  uuid, text, integer, text, text, integer, jsonb
) TO service_role;

-- Server-only status transition. Kitchen and delivery roles can only make
-- their allowed next change, and the expected status prevents stale updates.
CREATE OR REPLACE FUNCTION public.update_customer_order_status(
  p_user_id uuid,
  p_order_id bigint,
  p_expected_status text,
  p_new_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  employee_role text;
  updated_status text;
BEGIN
  SELECT employee.role
  INTO employee_role
  FROM public."Employees" AS employee
  WHERE employee.user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dit account heeft geen actieve medewerkersrol.';
  END IF;

  IF NOT (
    (
      employee_role = 'Keuken'
      AND (
        (p_expected_status = 'received' AND p_new_status = 'preparing')
        OR (p_expected_status = 'preparing' AND p_new_status = 'ready_for_delivery')
      )
    )
    OR (
      employee_role = 'Bezorger'
      AND (
        (p_expected_status = 'ready_for_delivery' AND p_new_status = 'out_for_delivery')
        OR (p_expected_status = 'out_for_delivery' AND p_new_status = 'delivered')
        OR (p_expected_status = 'delivered' AND p_new_status = 'completed')
      )
    )
  ) THEN
    RAISE EXCEPTION 'Deze statusovergang is niet toegestaan voor deze medewerkersrol.';
  END IF;

  UPDATE public."Orders"
  SET status = p_new_status
  WHERE id = p_order_id
    AND status = p_expected_status
  RETURNING status INTO updated_status;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'De bestelling is ondertussen gewijzigd of bestaat niet meer.';
  END IF;

  RETURN jsonb_build_object(
    'id', p_order_id,
    'status', updated_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_customer_order_status(
  uuid, bigint, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_customer_order_status(
  uuid, bigint, text, text
) TO service_role;
-- Refresh PostgREST's function cache after installing this RPC.
NOTIFY pgrst, 'reload schema';
-- CUSTOMER ORDER STORAGE END

DO $$
DECLARE
  updated_users integer;
BEGIN
  UPDATE auth.users
  SET raw_app_meta_data =
    COALESCE(raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('is-super-admin', true)
  WHERE lower(email) = lower('admin@admin.com');

  GET DIAGNOSTICS updated_users = ROW_COUNT;
  IF updated_users = 0 THEN
    RAISE EXCEPTION 'No Supabase Auth user found for admin@admin.com';
  END IF;
END
$$;
