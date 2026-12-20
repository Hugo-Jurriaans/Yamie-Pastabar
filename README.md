# Yamie-Pastabar
Dit is de repository voor het Yamie Pastabar praktijkopdracht voor mijn stage.

De login- en registratieformulieren gebruiken Supabase Auth via de publieke
publishable key in `JS/supabase.js`. De naam wordt als user metadata
opgeslagen. Wachtwoorden worden alleen naar Supabase Auth gestuurd, niet naar
een tabel via `/rest/v1/Accounts`. De JavaScript-modules zijn opgesplitst per
verantwoordelijkheid: authenticatie, navigatie, menu, beheer en gedeelde
Supabase-/gerechtfuncties. Open de website via een lokale webserver of HTTPS;
modules en `fetch` werken niet betrouwbaar wanneer je de HTML rechtstreeks als
`file://` opent.

Op de inlogpagina kun je een herstellink aanvragen en daarna een nieuw
wachtwoord instellen. Voeg de URL van `HTML/auth.html` (bijvoorbeeld
`http://localhost:5500/HTML/auth.html` en de productie-URL) toe aan Supabase
Authentication > URL Configuration > Redirect URLs. Supabase moet ook
reset-e-mails kunnen versturen.

## Gerechten beheren

Voer `SUPABASE_SETUP.sql` uit in Supabase SQL Editor. Dit maakt het openbare
lezen van `public."Dishes"` mogelijk en beperkt toevoegen, wijzigen en
verwijderen tot gebruikers met `app_metadata["is-super-admin"] = true`.
Het script kent die claim toe aan de bestaande Auth-gebruiker
`admin@admin.com`. Meld daarna af en opnieuw aan om een nieuwe JWT met de claim
te krijgen.

Het script voegt de zes huidige menu-items toe als ze nog niet bestaan. De pagina verwacht kolommen `id` (gegenereerde primary key), `title`,
`description`, `price`, `imageLink` en `isVisible` (boolean, standaard `true`).
Voer het bijgewerkte SQL-script opnieuw uit als je de database al eerder hebt
ingesteld; het voegt de zichtbaarheidkolom veilig toe en ververst de Supabase
API-schema-cache. Om alleen deze wijziging toe te passen, voer dit uit in
Supabase SQL Editor:

```sql
ALTER TABLE public."Dishes"
  ADD COLUMN IF NOT EXISTS "isVisible" boolean NOT NULL DEFAULT true;
NOTIFY pgrst, 'reload schema';
```

Gebruik `HTML/admin.html` om gerechten te beheren en met de schakelaar te
bepalen of ze op het openbare menu verschijnen. De database controleert elke
schrijfactie met RLS, ook als iemand de adminpagina direct opent.
