-- Run this script in Supabase SQL Editor.
-- Dishes columns expected: id (generated primary key), title, description,
-- price, and "imageLink".

ALTER TABLE public."Dishes"
  ADD COLUMN IF NOT EXISTS "isVisible" boolean NOT NULL DEFAULT true;
NOTIFY pgrst, 'reload schema';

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
