# SmartCalendar

Persoonlijke agenda-app (PWA) in de kleuren van SmartShop, bedoeld voor eigen
gebruik op de OnePlus 13 en op desktop. Alles is gratis: geen account, geen
abonnement, geen externe diensten en geen libraries van een CDN.

## Functies

- Maand-, week- en dagweergave met navigatie en een knop **Vandaag**
- Afspraken toevoegen, wijzigen en verwijderen, met:
  - titel, datum, begin- en eindtijd of hele dag
  - categorie met SmartShop-pastelkleur (Werk, Privé, Familie, Afspraken,
    Herinneringen, Verjaardagen, Taken)
  - locatie en notities
  - herhaling: dagelijks, wekelijks, maandelijks of jaarlijks
    (jaarlijks is handig voor verjaardagen)
  - herinnering: op tijd, 15 minuten, 1 uur of 1 dag vooraf
- Komende afspraken (volgende 30 dagen) en zoeken in afspraken
- Takenlijst met afvinken en optionele datum
- Licht/donker-modus en keuze uit SmartShop-pastelkleuren voor achtergrond
  en rand/balk
- Installeerbaar als app (PWA) en offline bruikbaar na het eerste bezoek
- Back-up exporteren en importeren als JSON-bestand

## Waar staan je gegevens?

Alleen **lokaal in de browser van je toestel** (`localStorage`). Er is geen
account, geen database en geen synchronisatie tussen toestellen. Dat betekent:

- Wis je de browsergegevens, dan zijn je afspraken weg. **Exporteer daarom
  regelmatig een back-up** via *Instellingen & back-up* in de app.
- Op een ander toestel begin je leeg, tenzij je daar je back-up importeert.
- Iedereen die de website opent, ziet alleen zijn eigen lokale gegevens.

## Meldingen

Met de knop **Meldingen inschakelen** geef je de browser toestemming.
Herinneringen worden gecontroleerd **terwijl de app open is** (ook op de
achtergrond in een open tabblad). Betrouwbare meldingen terwijl de app
volledig gesloten is, vragen later een backend met push-berichten; dat zit
bewust nog niet in deze gratis, lokale versie.

Een herhalende afspraak wijzig of verwijder je in deze versie altijd als
volledige reeks, niet één losse keer.

## Lokaal testen

Er is geen build-stap. Start een simpele webserver in deze map, bijvoorbeeld:

```bash
python3 -m http.server 8000
```

Open daarna <http://localhost:8000>. Open `index.html` niet rechtstreeks als
bestand (`file://`), want dan werken de service worker en installatie niet.

## Publiceren via Cloudflare (gratis)

De app bestaat uit statische bestanden in de root van de repository:
`index.html`, `manifest.json`, `service-worker.js`, `icon.svg`,
`wrangler.jsonc` en `.assetsignore`.

Cloudflare Workers serveert deze bestanden als *static assets*; er is geen
Worker-code nodig. `wrangler.jsonc` wijst naar de root (`"directory": "./"`)
en `.assetsignore` zorgt dat onder meer deze README en de Wrangler-config
niet als publiek bestand worden meegeleverd.

Twee manieren om te publiceren:

1. **Via GitHub (aanbevolen):** koppel in het Cloudflare-dashboard de
   GitHub-repository `SmartCalendar` aan een Worker met dezelfde naam
   (`smartcalendar`), met als deploycommando:

   ```bash
   npx wrangler deploy
   ```

   Elke push naar de repository publiceert dan automatisch de nieuwe versie.
   Er is geen build-commando nodig.

2. **Handmatig met Wrangler:** installeer Node.js, log in met
   `npx wrangler login` en voer in deze map uit:

   ```bash
   npx wrangler deploy
   ```

Daarna open je de `workers.dev`-URL op je OnePlus en kies je in Chrome
**Toevoegen aan startscherm** / **App installeren**.

## Beperkingen van deze versie

- Geen synchronisatie, gezinsagenda, weerinformatie of AI-assistent
  (mogelijke latere uitbreidingen).
- Meldingen alleen terwijl de app open is (zie hierboven).
- Gegevens alleen lokaal; back-ups maak je zelf met de exportknop.
