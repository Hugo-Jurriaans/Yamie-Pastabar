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

-- CUSTOMER ORDER STORAGE START
-- Run this entire marked section in Supabase SQL Editor after the Dishes and
-- Employees and Shop Opening Hours sections. Keep the table and functions together.
--
-- Order status values are stored in English in the database. The website shows
-- their Dutch labels: received = Ontvangen, preparing = In de keuken,
-- ready_for_delivery = ready for the driver, out_for_delivery = Onderweg,
-- delivered = Bezorgd, and completed = Afgerond.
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
