## Yamie-Pastabar

# STAP 1: Inloggen, Bekijken en Beheren

* Je kan zonder in te loggen de menupagina bekijken, van daar kan je vervolgens inloggen via de navigatiebalk.
* Nadat jij je hebt geregistreert zult u een E-mail krijgen van Supabase om uw account te bevestigen.
* Daarna kan jij inloggen met uw nieuwe account, u ziet dan uw naam in de navigatebalk zitten.
* Om de Beheerspagina te bekijken heb ik een speciale account aangemaakt die als de "eigenaar" poseert. De inloggegevens zijn als volgt.

# Email: admin@admin.com
# Wachtwoord: ADMIN123

* Let er wel op dat het wachtwoord hoofdletter sensitief is.

* Nadat u bent ingelogd kan u de beheerspagina openen in de navigatiebalk.
* U kunt in de navigatiebalk gerechten toevoegen, veranderen, verwijderen of tijdlijk aan / uit zetten.
* Om een gerecht toe te voegen heeft het een valide Naam, beschrijving, prijs en foto nodig.

# Medewerkers aanmaken

* Voer `SUPABASE_SETUP.sql` uit in de Supabase SQL Editor. Voor alleen de medewerkerstabel voer je de code tussen `EMPLOYEE TABLE INITIALIZATION START` en `EMPLOYEE TABLE INITIALIZATION END` uit; het volledige script configureert daarnaast het menu en de Eigenaarstoegang. De medewerkerssectie neemt bestaande medewerkersrollen over en houdt de tabel bij Auth-accountwijzigingen gesynchroniseerd.
* De Edge Function staat in `supabase/functions/admin-create-user/index.ts`. Publiceer deze vanuit de projectmap met `supabase functions deploy admin-create-user --project-ref vttfwwpvrdxapapfwmhc`; het eerder gebruikte endpoint gaf `NOT_FOUND` omdat de functie nog niet was gedeployed.
* De CORS-configuratie staat in `supabase/config.toml` en laat de `apikey`, `authorization` en `content-type` headers toe. Gateway JWT-validatie staat voor deze functie uit zodat de preflight-aanvraag kan slagen; de functie valideert daarna zelf de Supabase-sessie en weigert verzoeken van niet-Eigenaren.
* Zorg dat de functie de Supabase-omgevingsvariabelen `SUPABASE_URL`, `SUPABASE_ANON_KEY` en `SUPABASE_SERVICE_ROLE_KEY` kan lezen. De service-role-sleutel hoort alleen in de serveromgeving en mag nooit in de webpagina of JavaScript-bestanden staan.
* De functie moet bij het aanmaken en wijzigen van accounts de rol in Auth `app_metadata` opslaan. De SQL-trigger synchroniseert die accounts dan naar `public."Employees"`; verwijderen uit Auth verwijdert ook de bijbehorende rij. De browser leest de roster rechtstreeks uit die tabel, met RLS die lezen beperkt tot Eigenaren en het eigen profiel.
* Een Eigenaar kan daarna op de beheerderspagina medewerkers met de rol `Bezorger` of `Keuken` aanmaken, bekijken, bewerken en verwijderen. Aangemaakte accounts kunnen direct met het ingestelde wachtwoord inloggen. Medewerkers zien in de navigatie alleen hun eigen rolpagina; beide pagina's zijn voorlopig toegangsbeveiligde placeholders.
