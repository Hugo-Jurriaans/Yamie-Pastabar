## Yamie-Pastabar

# STAP 1: Inloggen en Maken 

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

# STAP 2: Bestellen en Behandelen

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

# Stap 3: Opening en sluitingsdagen

* Eigenaar kan in de Beheerspagina Openingstijden en sluitingstijden op specifieke dagen instellen.
* Eigenaar kan op een specifieke datum of feestdag de winkel openen en sluiten.
* Wanneer de shop is gesloten kunnen klanten geen bestellingen maken.

# Stap 4: Ingrediënten en voorraad

* Voer in de Supabase SQL Editor eerst de sectie `INGREDIENT INVENTORY` en daarna de bijgewerkte sectie `CUSTOMER ORDER STORAGE` uit `SUPABASE_SETUP.sql` uit. De voorraadtabellen en functies moeten bestaan voordat de menupagina de beschikbaarheid kan controleren.
* De Eigenaar kan ingrediënten toevoegen, eenheden kiezen en de voorraad instellen of aanvullen. Een ingrediënt kan als belangrijk worden gemarkeerd; gerechten die zo'n ingrediënt niet op voorraad hebben, worden als tijdelijk niet beschikbaar getoond en kunnen niet worden besteld.
* Koppel ingrediënten aan een gerecht met de benodigde hoeveelheid per gerecht. De voorraad en receptregel moeten dezelfde eenheid gebruiken.
* Bij het plaatsen van een bestelling wordt het recept als momentopname opgeslagen. Wanneer de bezorger de bestelling afrondt, worden de gebruikte hoeveelheden van de voorraad afgetrokken. Ook voorraad van niet-belangrijke ingrediënten wordt bijgehouden, maar blokkeert geen bestellingen.
* Barcodes kunnen handmatig worden opgezocht bij Open Food Facts of met de camera worden gescand. De camera-decoder wordt via ZXing geladen en scant lokaal in de browser; alleen de uitgelezen barcode wordt naar Open Food Facts gestuurd. Camerascannen vereist HTTPS of localhost, cameratoestemming en een internetverbinding om ZXing te laden. Handmatige barcode-invoer blijft beschikbaar als alternatief.
