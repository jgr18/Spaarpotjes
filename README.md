# Spaarpotjes

Persoonlijke app om spaarpotjes te beheren op telefoon en computer. De app draait op GitHub Pages en bewaart de gegevens in Supabase, afgeschermd per account. In deze repository staat alleen de code, geen persoonlijke gegevens.

**Huidige versie:** v1.06

## Versies

### v1.06 (1 januari 2027)

- In de details van een potje staan het saldo en de boekingen met twee cijfers achter de komma. Inleg en uitgaven staan daar in hele euro's.
- Het overzicht van de potjes staat altijd in hele euro's, ook als een saldo centen heeft.
- Het tabblad Boekingen toont alle bedragen met twee cijfers achter de komma.
- Database: geen wijziging.

### v1.05 (29 december 2026)

- Op de laptop loopt het grijze vlak ook boven en onder het venster door, zodat de app los staat van de rand.
- Alle bedragen en koersen bij Beleggingen staan er met twee cijfers achter de komma, ook bij hele euro's. Koersen onder een euro houden meer cijfers.
- Database: geen wijziging.

### v1.04 (29 december 2026)

- Brede weergave op de laptop: links staan menu, totalen en knoppen vast, rechts scrollen de potjes, boekingen en andere lijsten. Dezelfde app schakelt zelf tussen laptop en telefoon.
- Vaste niveaus bovenaan elk scherm, ook op de telefoon: eerst Spaarpotjes of Beleggingen met het jaar, daaronder het bijbehorende menu. Het menu onderaan is vervallen.
- Op de laptop staan opslaan, verwijderen en annuleren op alle invulschermen links bij elkaar.
- Koersen in één scherm met één datum. Elke belegging en munt staat er één keer in. Opgehaalde cryptokoersen worden eerst ingevuld en pas bewaard met Koersen opslaan.
- Opgelost: de knop Verwachting aanpassen bij een potje is weer helemaal zichtbaar.
- Database: geen wijziging. `database-v1.02.sql` moet wel zijn uitgevoerd.

### v1.03 (29 december 2026)

- Overzicht van de beleggingen per categorie of per platform te bekijken, met eigen waarde, resultaat en verloop.
- Onderdelen staan op alle schermen in een eigen vak met een gekleurde kop, bij de potjes en bij de beleggingen.
- Koersen in twee delen: beleggingen zelf invullen, crypto ophalen of zelf invullen. Elk deel heeft een eigen datum en opslaanknop.
- Euroteken bij elk invulveld op het scherm Koersen.
- Foutmeldingen staan bij het onderdeel waar ze over gaan.
- Database: geen wijziging. `database-v1.02.sql` moet wel zijn uitgevoerd.

### v1.02 (29 december 2026)

- Cryptokoersen in euro's ophalen met één knop, via CoinGecko. Per munt kies je één keer om welke munt het gaat. Aantallen en bedragen worden niet verstuurd.
- Opgelost: heel kleine koersen, zoals 0,000002404, kunnen worden ingevuld en worden volledig getoond.
- Punten tussen de duizendtallen bij aantallen en koersen, ook tijdens het typen.
- Database: `database-v1.02.sql` uitvoeren in Supabase.

### v1.01 (29 december 2026)

- Nieuw onderdeel Beleggingen naast Potjes: totale waarde, eigen inleg, resultaat en geldsaldo per platform.
- Stortingen, opnames, aankopen, verkopen, dividend en kosten boeken in één scherm. Een nieuwe belegging of een nieuw platform voeg je daar meteen toe.
- Mutaties met een datum in de toekomst staan apart als gepland en tellen pas mee na bevestiging.
- Koersen bijwerken in één scherm, en per belegging te wijzigen of te verwijderen.
- De reservekopie bevat ook de beleggingen.
- Database: `database-v1.01.sql` uitvoeren in Supabase.

### v1.0 (29 december 2026)

- Zelfde app als v0.9, met een nieuw versienummer. Dit is het vaste punt om naar terug te kunnen.
- Geen wijziging in de database.

### v0.9 (28 december 2026)

- Overboeken naar je betaalrekening. Dit telt niet als uitgave. Het potje houdt een melding tot het bedrag is aangevuld.
- Aanvullen vanaf de betaalrekening telt niet als nieuwe inleg.
- Jaaroverzicht: per potje wat naar de betaalrekening ging en wat nog openstaat.
- Database: `database-v0.9.sql` uitvoeren in Supabase.

### v0.8.2 (28 december 2026)

- Doel met einddatum: de verwachting geldt op de einddatum in plaats van 31 december. Na die datum wordt geen inleg meer verwacht, ook niet in het jaaroverzicht.
- Geen wijziging in de database.

### v0.8.1 (28 december 2026)

- Opgelost: een uitgave, extra inleg of overboeking vanuit een potje gaat altijd over dat potje. Bij een overboeking kies je alleen nog het potje waar het geld naartoe gaat.
- Een extra verdelen over meerdere potjes kan bij een nieuwe boeking alleen nog via de plusknop.
- Geen wijziging in de database.

### v0.8 (28 december 2026)

- Inschatting van de totale kosten bij doorlopende potjes, vanaf 1 juli, op basis van de uitgaven tot dan toe.
- Verwachte uitgaven aanpassen vanuit het potje zelf: vul in wat er nog komt.
- Opsomming van alle ontvangen en verwachte inleg per potje, met de extra's apart. Nieuwe volgorde in de details van een potje.
- De inlegbalk telt ook extra's mee, in een lichtere kleur.
- Jaaroverzicht: het verschil tussen de verwachte uitgaven en het budget, per potje en samen.
- Geen wijziging in de database.

### v0.7 (28 december 2026)

- Extra's, zoals vakantiegeld en een 13e maand: vooraf plannen met een verdeling over potjes, elk jaar of eenmalig. Te vinden onder Inleg.
- Herinnering op het startscherm vanaf de geplande maand. Alles in één keer boeken, of dat jaar overslaan.
- Onverwachte extra's in één keer over meerdere potjes verdelen.
- Extra's staan apart van de maandinleg bij de potjes, de boekingen en in het jaaroverzicht.
- Database: `database-v0.7.sql` uitvoeren in Supabase.

### v0.6 (27 december 2026)

- Melding op telefoon of computer om 8.00 uur op de vaste inlegdag: de inleg van die maand is geboekt. Aan te zetten bij Instellingen, met een testmelding.
- Supabase boekt de maandinleg zelf, ook als de app niet wordt geopend.
- Database: `database-v0.6.sql` uitvoeren in Supabase en de functie `spaarpotjes-melding` toevoegen.

### v0.5.1 (27 december 2026)

- Opgelost: de geïnstalleerde app werd door de browser verward met andere apps op hetzelfde GitHub-adres.

### v0.5 (27 december 2026)

- Uitgaven per maand: rasterlijnen met bedragen en dunne tussenlijnen. Het bedrag van een maand verschijnt bij aanwijzen met de muis of bij tikken.
- Gestopte potjes blijven dat jaar onderaan het overzicht staan, op alfabet.
- De streep telt inleg mee vanaf de inlegdag en uitgaven vanaf de eerste dag van de maand.
- "Basis" heet voortaan "gewenste buffer".
- Overbodige teksten in het jaaroverzicht verwijderd.

### v0.4 (27 december 2026)

- Kalenderbalken bij elk potje: inleg en uitgaven over twaalf maanden, met een streep die aangeeft hoever het jaar gevorderd is.
- Potjes met een begin- of einddatum tonen alleen de maanden waarin ze lopen.
- Jaaroverzicht met grafieken in plaats van tabellen: alle potjes samen, verloop van het saldo, saldo per potje, overboekingen en jaarvergelijking.
- Verwachte uitgaven per potje in te stellen, voor een realistischere eindstand.
- Database: `database-v0.4.sql` uitvoeren in Supabase.

### v0.3 (27 december 2026)

- Jaaroverzicht toegevoegd, en uitgaven per maand bij elk potje.
- Budget naar rato als een potje later in het jaar begint of het bedrag wijzigt.
- Wijziging van het maandbedrag geldt vanaf de volgende inleg. Wijziging van het jaarbedrag wordt verdeeld over de resterende maanden.
- Bij het starten van een nieuw jaar zijn de uitgaven van het vorige jaar zichtbaar.
- Teksten verbeterd.

### v0.2 (27 december 2026)

- Saldobalk met een streep op de basis: oranje eronder, blauw erboven.
- Uitgavenbalk per potje.
- "Streefbedrag" en "buffer" heten voortaan "basis". Onder de basis komen geeft geen melding meer, een negatief saldo wel.

### v0.1 (27 december 2026)

- Eerste versie: overzicht, potjes, boekingen en overboekingen tussen potjes.
- Automatische maandinleg op een vaste dag, per maand aan te passen.
- Meldingen bij achterstand en bij overboekingen die nog aangevuld moeten worden.
- Jaren afsluiten en heropenen, potjes archiveren.
- Reservekopie downloaden en terugzetten.
