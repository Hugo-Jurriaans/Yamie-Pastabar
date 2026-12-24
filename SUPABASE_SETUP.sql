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

-- STAFF ROSTER START
-- Employees set weekly unavailable days; owners assign available staff by date.
-- Legacy one-off EmployeeUnavailability rows are left untouched because they
-- do not imply recurring weekday availability.
-- Run after EMPLOYEE TABLE INITIALIZATION. Run CUSTOMER ORDER STORAGE after
-- this section and its documented prerequisites to enable roster summaries.
CREATE TABLE IF NOT EXISTS public."EmployeeWeekdayUnavailability" (
  employee_id uuid NOT NULL REFERENCES public."Employees"(user_id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  reason text,
  availability_start time,
  availability_end time,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, day_of_week),
  CONSTRAINT "EmployeeWeekdayUnavailability_schedule_check" CHECK (
    (
      availability_start IS NULL
      AND availability_end IS NULL
      AND reason IS NOT NULL
      AND length(trim(reason)) > 0
    )
    OR (
      availability_start IS NOT NULL
      AND availability_end IS NOT NULL
      AND availability_start < availability_end
      AND reason IS NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS public."WorkRoster" (
  work_date date NOT NULL,
  employee_id uuid NOT NULL REFERENCES public."Employees"(user_id) ON DELETE CASCADE,
  start_time time,
  end_time time,
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (work_date, employee_id),
  CONSTRAINT "WorkRoster_time_check" CHECK (
    (start_time IS NULL AND end_time IS NULL)
    OR (start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time)
  )
);

ALTER TABLE public."EmployeeWeekdayUnavailability"
  ADD COLUMN IF NOT EXISTS availability_start time,
  ADD COLUMN IF NOT EXISTS availability_end time,
  ALTER COLUMN reason DROP NOT NULL;
ALTER TABLE public."WorkRoster"
  ADD COLUMN IF NOT EXISTS start_time time,
  ADD COLUMN IF NOT EXISTS end_time time;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public."EmployeeWeekdayUnavailability"'::regclass
      AND conname = 'EmployeeWeekdayUnavailability_schedule_check'
  ) THEN
    ALTER TABLE public."EmployeeWeekdayUnavailability"
      ADD CONSTRAINT "EmployeeWeekdayUnavailability_schedule_check" CHECK (
        (
          availability_start IS NULL
          AND availability_end IS NULL
          AND reason IS NOT NULL
          AND length(trim(reason)) > 0
        )
        OR (
          availability_start IS NOT NULL
          AND availability_end IS NOT NULL
          AND availability_start < availability_end
          AND reason IS NULL
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public."WorkRoster"'::regclass
      AND conname = 'WorkRoster_time_check'
  ) THEN
    ALTER TABLE public."WorkRoster"
      ADD CONSTRAINT "WorkRoster_time_check" CHECK (
        (start_time IS NULL AND end_time IS NULL)
        OR (start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time)
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS "WorkRoster_employee_date_idx"
  ON public."WorkRoster" (employee_id, work_date);
CREATE INDEX IF NOT EXISTS "EmployeeWeekdayUnavailability_day_idx"
  ON public."EmployeeWeekdayUnavailability" (day_of_week, employee_id);

ALTER TABLE public."EmployeeWeekdayUnavailability" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."WorkRoster" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."EmployeeWeekdayUnavailability", public."WorkRoster" FROM anon, authenticated;
GRANT SELECT, DELETE ON TABLE public."EmployeeWeekdayUnavailability" TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."WorkRoster" TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."EmployeeWeekdayUnavailability", public."WorkRoster" TO service_role;

DROP POLICY IF EXISTS "Employees and owners can view weekday availability" ON public."EmployeeWeekdayUnavailability";
CREATE POLICY "Employees and owners can view weekday availability"
  ON public."EmployeeWeekdayUnavailability"
  FOR SELECT
  TO authenticated
  USING (
    employee_id = (SELECT auth.uid())
    OR (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  );

DROP POLICY IF EXISTS "Employees and owners can remove weekday availability" ON public."EmployeeWeekdayUnavailability";
CREATE POLICY "Employees and owners can remove weekday availability"
  ON public."EmployeeWeekdayUnavailability"
  FOR DELETE
  TO authenticated
  USING (
    employee_id = (SELECT auth.uid())
    OR (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  );

DROP POLICY IF EXISTS "Employees and owners can view work roster" ON public."WorkRoster";
CREATE POLICY "Employees and owners can view work roster"
  ON public."WorkRoster"
  FOR SELECT
  TO authenticated
  USING (
    employee_id = (SELECT auth.uid())
    OR (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true'
  );

DROP POLICY IF EXISTS "Owners can manage work roster" ON public."WorkRoster";
CREATE POLICY "Owners can manage work roster"
  ON public."WorkRoster"
  FOR ALL
  TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true');

DROP FUNCTION IF EXISTS public.set_employee_weekday_unavailability(smallint, text);
CREATE OR REPLACE FUNCTION public.set_employee_weekday_availability(
  p_day_of_week smallint,
  p_availability_start time,
  p_availability_end time,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Log in met je medewerkersaccount.';
  END IF;
  PERFORM employee.user_id
  FROM public."Employees" AS employee
  WHERE employee.user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deze pagina is alleen beschikbaar voor medewerkers.';
  END IF;
  IF p_day_of_week IS NULL OR p_day_of_week NOT BETWEEN 0 AND 6 THEN
    RAISE EXCEPTION 'Kies een weekdag.';
  END IF;
  IF p_availability_start IS NULL AND p_availability_end IS NULL THEN
    IF p_reason IS NULL OR length(trim(p_reason)) = 0 OR length(trim(p_reason)) > 200 THEN
      RAISE EXCEPTION 'Geef een reden op voor een volledige dag afwezigheid.';
    END IF;
  ELSIF p_availability_start IS NULL
    OR p_availability_end IS NULL
    OR p_availability_start >= p_availability_end
    OR p_reason IS NOT NULL THEN
    RAISE EXCEPTION 'Kies een geldige start- en eindtijd voor je beschikbaarheid.';
  END IF;

  INSERT INTO public."EmployeeWeekdayUnavailability" (
    employee_id, day_of_week, reason, availability_start, availability_end
  )
  VALUES (
    auth.uid(),
    p_day_of_week,
    NULLIF(trim(p_reason), ''),
    p_availability_start,
    p_availability_end
  )
  ON CONFLICT (employee_id, day_of_week)
  DO UPDATE SET
    reason = EXCLUDED.reason,
    availability_start = EXCLUDED.availability_start,
    availability_end = EXCLUDED.availability_end;

  RETURN jsonb_build_object(
    'day_of_week', p_day_of_week,
    'availability_start', p_availability_start,
    'availability_end', p_availability_end
  );
END;
$$;

DROP FUNCTION IF EXISTS public.set_employee_unavailability(date, text);
REVOKE ALL ON FUNCTION public.set_employee_weekday_availability(
  smallint, time, time, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_employee_weekday_availability(
  smallint, time, time, text
) TO authenticated;

DROP FUNCTION IF EXISTS public.set_work_roster(date, uuid[]);
CREATE OR REPLACE FUNCTION public.set_work_roster(
  p_work_date date,
  p_assignments jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  assigned_count integer;
BEGIN
  IF (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Alleen de beheerder kan het rooster aanpassen.';
  END IF;
  IF p_work_date IS NULL
    OR p_work_date < timezone('Europe/Amsterdam', now())::date
    OR p_assignments IS NULL
    OR jsonb_typeof(p_assignments) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'De roosterdatum of medewerkerslijst is ongeldig.';
  END IF;
  IF jsonb_array_length(p_assignments) > 100 THEN
    RAISE EXCEPTION 'Er kunnen maximaal 100 medewerkers per dag worden ingeroosterd.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_assignments)
      AS requested(employee_id uuid, start_time time, end_time time)
    WHERE requested.employee_id IS NULL
      OR requested.start_time IS NULL
      OR requested.end_time IS NULL
      OR requested.start_time >= requested.end_time
  ) THEN
    RAISE EXCEPTION 'Iedere ingeroosterde medewerker moet een geldige start- en eindtijd hebben.';
  END IF;
  IF (
    SELECT count(DISTINCT requested.employee_id)
    FROM jsonb_to_recordset(p_assignments)
      AS requested(employee_id uuid, start_time time, end_time time)
  ) <> jsonb_array_length(p_assignments) THEN
    RAISE EXCEPTION 'Een medewerker mag maar één keer per dag worden ingeroosterd.';
  END IF;
  PERFORM employee.user_id
  FROM public."Employees" AS employee
  WHERE employee.user_id IN (
    SELECT roster.employee_id
    FROM public."WorkRoster" AS roster
    WHERE roster.work_date = p_work_date
    UNION
    SELECT requested.employee_id
    FROM jsonb_to_recordset(p_assignments)
      AS requested(employee_id uuid, start_time time, end_time time)
  )
  ORDER BY employee.user_id
  FOR UPDATE;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_assignments)
      AS requested(employee_id uuid, start_time time, end_time time)
    LEFT JOIN public."Employees" AS employee
      ON employee.user_id = requested.employee_id
    WHERE employee.user_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Een gekozen medewerker bestaat niet meer.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_assignments)
      AS requested(employee_id uuid, start_time time, end_time time)
    JOIN public."EmployeeWeekdayUnavailability" AS availability
      ON availability.employee_id = requested.employee_id
      AND availability.day_of_week = EXTRACT(DOW FROM p_work_date)::smallint
    WHERE availability.reason IS NOT NULL
      OR NOT (
        requested.start_time < availability.availability_end
        AND requested.end_time > availability.availability_start
      )
  ) THEN
    RAISE EXCEPTION 'Een medewerker is op deze datum of tijdens dit tijdstip niet beschikbaar.';
  END IF;

  DELETE FROM public."WorkRoster" AS roster
  WHERE roster.work_date = p_work_date
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_assignments)
        AS requested(employee_id uuid, start_time time, end_time time)
      WHERE requested.employee_id = roster.employee_id
    );

  INSERT INTO public."WorkRoster" (
    work_date, employee_id, start_time, end_time, assigned_by
  )
  SELECT
    p_work_date,
    requested.employee_id,
    requested.start_time,
    requested.end_time,
    auth.uid()
  FROM jsonb_to_recordset(p_assignments)
    AS requested(employee_id uuid, start_time time, end_time time)
  ON CONFLICT (work_date, employee_id)
  DO UPDATE SET
    start_time = EXCLUDED.start_time,
    end_time = EXCLUDED.end_time,
    assigned_by = EXCLUDED.assigned_by,
    assigned_at = now();

  GET DIAGNOSTICS assigned_count = ROW_COUNT;
  RETURN jsonb_build_object('work_date', p_work_date, 'assigned_count', assigned_count);
END;
$$;

REVOKE ALL ON FUNCTION public.set_work_roster(date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_work_roster(date, jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
-- STAFF ROSTER END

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
-- Run this section in Supabase SQL Editor to enable separate hours per weekday.
-- Previous single-schedule ShopSettings hours are copied to all days once.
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

DO $$
BEGIN
  IF to_regclass('public."ShopSettings"') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public."ShopHours") THEN
    EXECUTE $migration$
      INSERT INTO public."ShopHours" (day_of_week, opening_time, closing_time)
      SELECT weekday.day_of_week, settings.opening_time, settings.closing_time
      FROM (VALUES (0), (1), (2), (3), (4), (5), (6)) AS weekday(day_of_week)
      CROSS JOIN (
        SELECT opening_time, closing_time
        FROM public."ShopSettings"
        LIMIT 1
      ) AS settings
      ON CONFLICT (day_of_week) DO NOTHING
    $migration$;
  END IF;
END
$$;

INSERT INTO public."ShopHours" (day_of_week)
VALUES (0), (1), (2), (3), (4), (5), (6)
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

-- SHOP DATE CLOSURES START
-- Add one row for each calendar date on which the shop should be closed.
CREATE TABLE IF NOT EXISTS public."ShopClosures" (
  closed_date date PRIMARY KEY,
  reason text NOT NULL DEFAULT 'Extra sluitingsdag'
);

ALTER TABLE public."ShopClosures" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."ShopClosures" FROM anon, authenticated;
GRANT SELECT ON TABLE public."ShopClosures" TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public."ShopClosures" TO authenticated;

DROP POLICY IF EXISTS "Anyone can view shop closures" ON public."ShopClosures";
CREATE POLICY "Anyone can view shop closures"
  ON public."ShopClosures"
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Owners can manage shop closures" ON public."ShopClosures";
CREATE POLICY "Owners can manage shop closures"
  ON public."ShopClosures"
  FOR ALL
  TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true');
NOTIFY pgrst, 'reload schema';
-- SHOP DATE CLOSURES END

-- INGREDIENT INVENTORY START
-- Run this section before CUSTOMER ORDER STORAGE to manage ingredient stock
-- and recipe quantities. Ingredient quantities use one consistent unit per item.
CREATE TABLE IF NOT EXISTS public."Ingredients" (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  barcode text UNIQUE,
  unit text NOT NULL CHECK (unit IN ('g', 'kg', 'ml', 'l', 'stuk')),
  stock_quantity numeric(12, 3) NOT NULL DEFAULT 0,
  is_important boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public."DishIngredients" (
  dish_id bigint NOT NULL REFERENCES public."Dishes"(id) ON DELETE CASCADE,
  ingredient_id bigint NOT NULL REFERENCES public."Ingredients"(id) ON DELETE RESTRICT,
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (dish_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS "DishIngredients_ingredient_id_idx"
  ON public."DishIngredients" (ingredient_id);

ALTER TABLE public."Ingredients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DishIngredients" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."Ingredients", public."DishIngredients" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."Ingredients", public."DishIngredients" TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."Ingredients", public."DishIngredients" TO service_role;

DO $$
DECLARE
  ingredient_sequence regclass;
BEGIN
  ingredient_sequence := pg_get_serial_sequence('public."Ingredients"', 'id');
  IF ingredient_sequence IS NOT NULL THEN
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO authenticated', ingredient_sequence);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO service_role', ingredient_sequence);
  END IF;
END
$$;

DROP POLICY IF EXISTS "Owners can manage ingredients" ON public."Ingredients";
CREATE POLICY "Owners can manage ingredients"
  ON public."Ingredients"
  FOR ALL
  TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true');

DROP POLICY IF EXISTS "Owners can manage dish ingredients" ON public."DishIngredients";
CREATE POLICY "Owners can manage dish ingredients"
  ON public."DishIngredients"
  FOR ALL
  TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'is-super-admin') = 'true');

CREATE OR REPLACE FUNCTION public.get_menu_stock_status()
RETURNS TABLE(dish_id text, is_available boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    dish.id::text,
    NOT EXISTS (
      SELECT 1
      FROM public."DishIngredients" AS recipe
      JOIN public."Ingredients" AS ingredient
        ON ingredient.id = recipe.ingredient_id
      WHERE recipe.dish_id = dish.id
        AND ingredient.is_important IS TRUE
        AND ingredient.stock_quantity <= 0
    )
  FROM public."Dishes" AS dish
  WHERE dish."isVisible" IS TRUE
$$;

REVOKE ALL ON FUNCTION public.get_menu_stock_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_menu_stock_status() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_dish_ingredients(
  p_dish_id bigint,
  p_ingredients jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Alleen de Eigenaar kan recept-ingrediënten beheren.';
  END IF;

  IF p_dish_id IS NULL
    OR p_ingredients IS NULL
    OR jsonb_typeof(p_ingredients) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Het gerecht of de ingrediëntenlijst is ongeldig.';
  END IF;

  PERFORM dish.id
  FROM public."Dishes" AS dish
  WHERE dish.id = p_dish_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Het gekozen gerecht bestaat niet meer.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_ingredients)
      AS item(ingredient_id bigint, quantity numeric)
    WHERE item.ingredient_id IS NULL
      OR item.quantity IS NULL
      OR item.quantity <= 0
  ) THEN
    RAISE EXCEPTION 'Kies een ingrediënt en een hoeveelheid groter dan nul.';
  END IF;

  IF EXISTS (
    SELECT item.ingredient_id
    FROM jsonb_to_recordset(p_ingredients)
      AS item(ingredient_id bigint, quantity numeric)
    GROUP BY item.ingredient_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Een ingrediënt mag maar één keer in een recept staan.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_ingredients)
      AS item(ingredient_id bigint, quantity numeric)
    LEFT JOIN public."Ingredients" AS ingredient
      ON ingredient.id = item.ingredient_id
    WHERE ingredient.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Een gekozen ingrediënt bestaat niet meer.';
  END IF;

  DELETE FROM public."DishIngredients" AS recipe
  WHERE recipe.dish_id = p_dish_id;

  INSERT INTO public."DishIngredients" (dish_id, ingredient_id, quantity)
  SELECT p_dish_id, item.ingredient_id, item.quantity
  FROM jsonb_to_recordset(p_ingredients)
    AS item(ingredient_id bigint, quantity numeric);

  RETURN jsonb_build_object('dish_id', p_dish_id);
END;
$$;

REVOKE ALL ON FUNCTION public.set_dish_ingredients(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_dish_ingredients(bigint, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.adjust_ingredient_stock(
  p_ingredient_id bigint,
  p_amount numeric,
  p_operation text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  updated_quantity numeric(12, 3);
BEGIN
  IF (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Alleen de Eigenaar kan de voorraad aanpassen.';
  END IF;

  IF p_ingredient_id IS NULL
    OR p_amount IS NULL
    OR p_operation IS NULL
    OR p_operation NOT IN ('set', 'add')
    OR (p_operation = 'set' AND p_amount < 0)
    OR (p_operation = 'add' AND p_amount <= 0) THEN
    RAISE EXCEPTION 'De voorraadbewerking of hoeveelheid is ongeldig.';
  END IF;

  UPDATE public."Ingredients" AS ingredient
  SET stock_quantity = CASE
    WHEN p_operation = 'set' THEN p_amount
    ELSE ingredient.stock_quantity + p_amount
  END
  WHERE ingredient.id = p_ingredient_id
  RETURNING ingredient.stock_quantity INTO updated_quantity;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Het gekozen ingrediënt bestaat niet meer.';
  END IF;

  RETURN jsonb_build_object(
    'ingredient_id', p_ingredient_id,
    'stock_quantity', updated_quantity
  );
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_ingredient_stock(bigint, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_ingredient_stock(bigint, numeric, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
-- INGREDIENT INVENTORY END

-- CUSTOMER ORDER STORAGE START
-- Run this entire marked section in Supabase SQL Editor after DISHES SETUP,
-- EMPLOYEE TABLE INITIALIZATION, STAFF ROSTER, SHOP OPENING HOURS,
-- SHOP DATE CLOSURES, and INGREDIENT INVENTORY. Keep the tables, access
-- policies, and functions together.
-- Order status values are stored in English in the database. The website shows
-- their Dutch labels: received = Ontvangen, preparing = In de keuken,
-- ready_for_delivery = ready for the driver, out_for_delivery = Onderweg,
-- delivered = Bezorgd, and completed = Afgerond.
-- Orders are written only by the authenticated customer-order Edge Function.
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

CREATE TABLE IF NOT EXISTS public."OrderStatusEvents" (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES public."Orders"(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN (
    'received', 'preparing', 'ready_for_delivery',
    'out_for_delivery', 'delivered', 'completed'
  )),
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- Preserve each ordered dish's recipe so later recipe edits do not alter
-- the quantities deducted when that order is completed.
CREATE TABLE IF NOT EXISTS public."OrderItemIngredients" (
  order_item_id bigint NOT NULL REFERENCES public."OrderItems"(id) ON DELETE CASCADE,
  ingredient_id bigint NOT NULL REFERENCES public."Ingredients"(id) ON DELETE RESTRICT,
  quantity_per_dish numeric(12, 3) NOT NULL CHECK (quantity_per_dish > 0),
  PRIMARY KEY (order_item_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS "Orders_user_created_at_idx"
  ON public."Orders" (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS "OrderItems_order_id_idx"
  ON public."OrderItems" (order_id);
CREATE INDEX IF NOT EXISTS "OrderItemIngredients_ingredient_id_idx"
  ON public."OrderItemIngredients" (ingredient_id);
CREATE INDEX IF NOT EXISTS "OrderStatusEvents_order_status_changed_at_idx"
  ON public."OrderStatusEvents" (order_id, status, changed_at DESC);
CREATE INDEX IF NOT EXISTS "OrderStatusEvents_changed_at_idx"
  ON public."OrderStatusEvents" (changed_at DESC);

ALTER TABLE public."Orders"
  ALTER COLUMN status SET DEFAULT 'received';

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
ALTER TABLE public."OrderItemIngredients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."OrderStatusEvents" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."Orders", public."OrderItems", public."OrderItemIngredients", public."OrderStatusEvents" FROM anon, authenticated;
GRANT SELECT ON TABLE public."Orders", public."OrderItems" TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."Orders", public."OrderItems", public."OrderItemIngredients", public."OrderStatusEvents" TO service_role;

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

CREATE OR REPLACE FUNCTION public.get_roster_day_summary(p_work_date date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  previous_date date := p_work_date - 7;
  kitchen_count integer;
  delivery_count integer;
  completed_orders integer;
  sales_total numeric(12, 2);
BEGIN
  IF (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Alleen de beheerder kan roostergegevens bekijken.';
  END IF;
  IF p_work_date IS NULL THEN
    RAISE EXCEPTION 'Kies een geldige roosterdatum.';
  END IF;

  SELECT
    count(*) FILTER (WHERE employee.role = 'Keuken')::integer,
    count(*) FILTER (WHERE employee.role = 'Bezorger')::integer
  INTO kitchen_count, delivery_count
  FROM public."WorkRoster" AS roster
  JOIN public."Employees" AS employee ON employee.user_id = roster.employee_id
  WHERE roster.work_date = previous_date;

  SELECT count(*)::integer, COALESCE(sum(customer_order.total), 0)
  INTO completed_orders, sales_total
  FROM public."Orders" AS customer_order
  WHERE timezone('Europe/Amsterdam', customer_order.created_at)::date = previous_date
    AND customer_order.status = 'completed';

  RETURN jsonb_build_object(
    'previous_date', previous_date,
    'kitchen_count', COALESCE(kitchen_count, 0),
    'delivery_count', COALESCE(delivery_count, 0),
    'completed_orders', COALESCE(completed_orders, 0),
    'sales_total', COALESCE(sales_total, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_roster_day_summary(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_roster_day_summary(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_employee_performance()
RETURNS TABLE(
  employee_id uuid,
  employee_name text,
  role text,
  completed_orders bigint,
  average_seconds numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (auth.jwt() -> 'app_metadata' ->> 'is-super-admin') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Alleen de beheerder kan medewerkersprestaties bekijken.';
  END IF;

  RETURN QUERY
  WITH completions AS (
    SELECT
      event.changed_by AS employee_id,
      event.order_id,
      event.status,
      event.changed_at,
      employee.role,
      CASE
        WHEN event.status = 'ready_for_delivery' THEN (
          SELECT COALESCE(preparing.changed_at, customer_order.created_at)
          FROM public."Orders" AS customer_order
          LEFT JOIN LATERAL (
            SELECT previous_event.changed_at
            FROM public."OrderStatusEvents" AS previous_event
            WHERE previous_event.order_id = event.order_id
              AND previous_event.status = 'preparing'
              AND previous_event.changed_at <= event.changed_at
            ORDER BY previous_event.changed_at DESC
            LIMIT 1
          ) AS preparing ON true
          WHERE customer_order.id = event.order_id
        )
        WHEN event.status = 'delivered' THEN (
          SELECT previous_event.changed_at
          FROM public."OrderStatusEvents" AS previous_event
          WHERE previous_event.order_id = event.order_id
            AND previous_event.status = 'out_for_delivery'
            AND previous_event.changed_at <= event.changed_at
          ORDER BY previous_event.changed_at DESC
          LIMIT 1
        )
        ELSE NULL
      END AS started_at
    FROM public."OrderStatusEvents" AS event
    JOIN public."Employees" AS employee ON employee.user_id = event.changed_by
    WHERE event.changed_at >= now() - interval '30 days'
      AND (
        (employee.role = 'Keuken' AND event.status = 'ready_for_delivery')
        OR (employee.role = 'Bezorger' AND event.status = 'delivered')
      )
  ),
  employee_totals AS (
    SELECT
      completion.employee_id,
      count(*) AS completed_count,
      avg(extract(epoch FROM (completion.changed_at - completion.started_at)))
        FILTER (WHERE completion.started_at IS NOT NULL
          AND completion.started_at <= completion.changed_at) AS average_duration
    FROM completions AS completion
    GROUP BY completion.employee_id
  )
  SELECT
    employee.user_id,
    employee.name,
    employee.role,
    COALESCE(totals.completed_count, 0),
    round(totals.average_duration::numeric, 0)
  FROM public."Employees" AS employee
  LEFT JOIN employee_totals AS totals ON totals.employee_id = employee.user_id
  ORDER BY employee.role, COALESCE(totals.completed_count, 0) DESC,
    totals.average_duration ASC NULLS LAST, employee.name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_employee_performance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_employee_performance() TO authenticated;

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

-- Verify current hours and menu prices, then insert the order and item snapshots
-- together in one server-only transaction.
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

  IF EXISTS (
    SELECT 1
    FROM public."ShopClosures" AS closure
    WHERE closure.closed_date = timezone('Europe/Amsterdam', now())::date
  ) THEN
    RAISE EXCEPTION 'De winkel is op deze datum gesloten en neemt geen bestellingen aan.';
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
        WHEN shop.closing_time < shop.opening_time THEN
          timezone('Europe/Amsterdam', now())::time >= shop.opening_time
        ELSE false
      END
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public."ShopHours" AS shop
      WHERE shop.day_of_week =
        (EXTRACT(DOW FROM timezone('Europe/Amsterdam', now()))::integer + 6) % 7
        AND shop.opening_time IS NOT NULL
        AND shop.closing_time IS NOT NULL
        AND shop.closing_time < shop.opening_time
        AND timezone('Europe/Amsterdam', now())::time < shop.closing_time
    ) THEN
      RAISE EXCEPTION 'De winkel is momenteel gesloten en neemt geen bestellingen aan.';
    END IF;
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

    PERFORM ingredient.id
    FROM public."DishIngredients" AS recipe
    JOIN public."Ingredients" AS ingredient
      ON ingredient.id = recipe.ingredient_id
    WHERE recipe.dish_id::text = requested_item.dish_id
      AND ingredient.is_important IS TRUE
    ORDER BY ingredient.id
    FOR SHARE OF ingredient;

    IF EXISTS (
      SELECT 1
      FROM public."DishIngredients" AS recipe
      JOIN public."Ingredients" AS ingredient
        ON ingredient.id = recipe.ingredient_id
      WHERE recipe.dish_id::text = requested_item.dish_id
        AND ingredient.is_important IS TRUE
        AND ingredient.stock_quantity <= 0
    ) THEN
      RAISE EXCEPTION 'Een belangrijk ingrediënt voor % is op. Dit gerecht kan tijdelijk niet worden besteld.', dish_title;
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

  WITH inserted_items AS (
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
      AS item(dish_id text, dish_title text, unit_price numeric, quantity integer)
    RETURNING id, dish_id
  )
  INSERT INTO public."OrderItemIngredients" (
    order_item_id, ingredient_id, quantity_per_dish
  )
  SELECT inserted.id, recipe.ingredient_id, recipe.quantity
  FROM inserted_items AS inserted
  JOIN public."DishIngredients" AS recipe
    ON recipe.dish_id::text = inserted.dish_id;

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

-- Only kitchen and delivery staff can make their allowed next status change.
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

  INSERT INTO public."OrderStatusEvents" (order_id, status, changed_by)
  VALUES (p_order_id, updated_status, p_user_id);

  IF p_new_status = 'completed' THEN
    -- This deduction commits atomically with the completed status transition.
    UPDATE public."Ingredients" AS ingredient
    SET stock_quantity = ingredient.stock_quantity - usage.amount
    FROM (
      SELECT
        snapshot.ingredient_id,
        SUM(snapshot.quantity_per_dish * item.quantity) AS amount
      FROM public."OrderItems" AS item
      JOIN public."OrderItemIngredients" AS snapshot
        ON snapshot.order_item_id = item.id
      WHERE item.order_id = p_order_id
      GROUP BY snapshot.ingredient_id
    ) AS usage
    WHERE ingredient.id = usage.ingredient_id;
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
