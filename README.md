## Yamie-Pastabar

# STAP 1:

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

# STAP 2: 

* De Eigenaar kan nu accounts maken voor de keuken en bezorgers in de beheerspagina.
* Een klant kan nu een bestelling maken in het menu, nadat hun selectie klaar is kunnen zij hun postcode en hun huisnummer invullen in de checkout pagina.
* Daarna wordt het adres en de afstand opgehaald met de koppelingen.
* als de afstand groter is dan 3km worden de bezorgingskosten 3,50. Als de afstand groter word dan 6km kan er niet bezorgd worden.
* Na de bestelling kunnen klanten hun bestellingsgeschiedenis bekijken en kunnen zij hun bestellingen opnieuw bestellen.
* Er bestaan al accounts voor het bekijken van de keuken en bezorger pagina's.

# Email: keuken@keuken.com
# Wachtwoord: KEUKEN123

* Keukenpersoneel kunnen bestellingen bekijken en de status veranderen van "Ontvangen" naar "In de keuken" en vervolgens doorsturen naar bezorgers.

# Email: bezorger@bezorger.com
# Wachtwoord: BEZORGER123

* Bezorgers kunnen bestellingen bekijken en de status veranderen van "In de keuken" naar "Onderweg" en vervolgens "Bezorgd" daarna kunnen ze de bestelling afronden.

# Openingstijden en sluitingsdagen

* Voer in de Supabase SQL Editor de secties `SHOP OPENING HOURS`, `SHOP DATE CLOSURES` en daarna `CUSTOMER ORDER STORAGE` uit `SUPABASE_SETUP.sql` uit.
* De Eigenaar kan daarna in de beheerspagina een weekdag kiezen, de openingstijd en sluitingstijd instellen en die dag opslaan. Vink "Deze dag gesloten" aan om de dag te sluiten.
* De tijden gebruiken de tijdzone Europe/Amsterdam. Als de sluitingstijd eerder is dan de openingstijd, loopt de opening door tot na middernacht. Dezelfde openings- en sluitingstijd is niet toegestaan.
* Menu en checkout tonen of de winkel open is en blokkeren bestellen wanneer de winkel gesloten is. De orderfunctie en database controleren dit ook opnieuw.
* De Eigenaar kan extra sluitingsdagen op specifieke datums instellen en die datums later weer openstellen.
* Het feestdagenoverzicht in de beheerspagina gebruikt Nager.Date voor Nederland en toont het huidige en volgende jaar. Een feestdag kan open of gesloten worden gezet; open gebruikt de normale openingstijden voor die weekdag.
* Checkout leest de actuele Open-Meteo-weercode en toont bij lichte, matige of hevige regen een melding dat de bestelling langer kan duren. Een storing bij de weerservice blokkeert het plaatsen van bestellingen niet.
* Dit persoonlijke project gebruikt de gratis Open-Meteo API voor niet-commercieel gebruik. De weeropvraag loopt via de Edge Function; er is geen API-sleutel nodig.

```powershell
npx supabase functions deploy create-customer-order --project-ref YOUR_PROJECT_REF
```

Vervang `YOUR_PROJECT_REF` door je Supabase-projectreferentie. Als de Supabase CLI nog niet beschikbaar is, installeer die eerst of gebruik de CLI vanuit een omgeving waar deze al is ingesteld.
