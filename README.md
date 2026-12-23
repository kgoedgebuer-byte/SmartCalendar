# SmartCalendar

Persoonlijke agenda-app (PWA) in de kleuren van SmartShop, bedoeld voor eigen
gebruik op de OnePlus 13 en op desktop. Alles is gratis: geen account, geen
abonnement en geen libraries van een CDN. Synchronisatie tussen toestellen is
optioneel en loopt versleuteld via Cloudflare Workers + D1 (gratis tier).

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
- Komende afspraken (volgende 30 dagen) en zoeken in afspraken. In de
  komende-lijst staan maximaal 2 voorkomens per herhalende reeks (bij
  Google-afspraken per titel, zodat een medicatie van 2x per dag de lijst
  niet vult); de kalender zelf toont altijd alles. De generieke
  Google-notitie "This is an event reminder" wordt niet getoond.
- Belgische feestdagen als aparte alleen-lezen laag (inclusief Kerstavond
  en Tweede kerstdag; beweeglijke dagen via paasberekening). Aan/uit via
  *Instellingen & back-up → Belgische feestdagen tonen*. Feestdagen worden
  niet als afspraken opgeslagen, niet gesynchroniseerd en geven geen
  herinneringen; de aan/uit-voorkeur blijft per toestel.
- **Google Agenda alleen-lezen meekijken**: plak in *Instellingen &
  back-up → Google Agenda-link* het geheime iCal-adres van Google Agenda
  (calendar.google.com → Instellingen → je agenda → Agenda integreren →
  Geheim adres in iCal-indeling). De link wordt als versleuteld
  sync-item bewaard, zodat gekoppelde toestellen hem automatisch hebben;
  de Worker haalt de ICS alleen op verzoek op (alleen
  calendar.google.com, met sync-authenticatie, niets wordt op de server
  bewaard). Google-afspraken verschijnen als blauwe "Google"-laag
  (aan/uit per toestel), zijn niet bewerkbaar en geven geen melding.
  Deel de geheime link met niemand.
- Takenlijst met afvinken en optionele datum. Taken mét datum verschijnen
  ook in de kalender zelf (maand/week/dag, geselecteerde dag en komende
  lijst) als turquoise taak-item met vinkje; afvinken kan daar ook en
  synchroniseert mee. Taken zonder datum blijven alleen in de takenlijst.
  Open taken met een datum in
  het verleden worden bij het openen automatisch naar vandaag verplaatst
  (uit te zetten via *Instellingen & back-up → Open taken meenemen naar
  vandaag*; standaard aan). Zo'n verplaatsing synchroniseert als gewone
  wijziging mee.
- **Moodmeter** bovenaan: toont voor de geselecteerde dag hoe druk het is
  (Ontspannen / Druk / Overvol met een korte tip), op basis van de
  afspraken die dag plus open taken tot en met die dag.
- **Reistijd- en conflictcheck**: waarschuwt bij de geselecteerde dag en in
  de dagweergave voor overlappende afspraken en voor opeenvolgende
  afspraken op verschillende locaties met minder dan 30 minuten ertussen.
- **Foto-bijlage** bij een afspraak (bijv. een uitnodiging of ticket), met
  miniatuur in de lijsten. De foto wordt verkleind en alleen lokaal op dit
  toestel bewaard (IndexedDB): ze synchroniseert **niet** mee en zit
  **niet** in een back-up-export. Een afspraak verwijderen ruimt de foto op.
- Thema-presets **Neon / Minimal / Speels** naast de handmatige
  kleurkeuze (per toestel).
- Licht/donker-modus en keuze uit het volledige SmartShop-pastelpallet
  (31 kleuren) voor achtergrond en rand/balk, plus een vrije kleurkiezer
  voor beide (per toestel). De tekst op de balk en primaire knoppen wordt
  automatisch donker of wit op basis van het contrast met de randkleur.
  De gekozen kleuren gaan ook naar de service
  worker, die de randkleur als `theme_color` én `background_color` in
  het geserveerde `manifest.json` zet: Android/Chrome kleurt de
  bovenste balk met `theme_color` en de onderste navigatiebalk met
  `background_color`, en beide balken moeten de randkleur volgen (de
  achtergrondkleur in de app zelf blijft apart instelbaar). Omdat
  Chrome het manifest bij zijn periodieke updatecontrole vermoedelijk
  buiten de service worker om ophaalt, zet de pagina de manifest-link
  bovendien op `manifest.json?theme=<randkleur>&bg=<randkleur>`; de
  Worker serveert die variant server-side met dezelfde kleuren en
  negeert de `bg`-parameter volledig (`background_color` is altijd
  gelijk aan `theme_color`), zodat ook een oud, door Chrome
  opgeslagen manifestadres met `bg=<achtergrondkleur>` beide balken in
  de randkleur geeft (zonder
  parameters exact het statische manifest met beide balken in de roze
  default, en een stabiel `"id": "."`
  zodat Chrome elke variant als dezelfde app herkent). Android leest dat
  manifest bij installatie en bij periodieke app-updates (hooguit elke
  24 uur bij het starten; de nieuwe WebAPK wordt pas aangevraagd als alle
  vensters gesloten zijn en het toestel aan de lader en op wifi zit),
  dus een kleurwissel kan pas later in de onderste balk zichtbaar
  worden. Forceren zonder opnieuw te installeren: toestel aan lader +
  wifi, kleur opnieuw kiezen, app volledig sluiten, in Chrome
  `about://webapks` openen en bij SmartCalendar op Update tikken, app
  openen en weer volledig sluiten, enkele minuten wachten en opnieuw
  openen.
- Installeerbaar als app (PWA) en offline bruikbaar na het eerste bezoek
- App-icoon: turquoise KGB-schild met kalender (`icon.svg`, pure vector,
  dus scherp op elk formaat en als maskable icoon bruikbaar)
- Back-up exporteren en importeren als JSON-bestand
- Optionele synchronisatie van afspraken en taken tussen toestellen met een
  koppelcode (zie hieronder)

## Waar staan je gegevens?

Standaard alleen **lokaal in de browser van je toestel** (`localStorage`).
Zonder synchronisatie betekent dat:

- Wis je de browsergegevens, dan zijn je afspraken weg. **Exporteer daarom
  regelmatig een back-up** via *Instellingen & back-up* in de app.
- Op een ander toestel begin je leeg, tenzij je daar je back-up importeert
  of synchronisatie koppelt.
- Iedereen die de website opent, ziet alleen zijn eigen lokale gegevens.

Een geëxporteerde back-up bevat **nooit** je koppelcode of
synchronisatiesleutels.

## Synchronisatie met koppelcode

Synchronisatie zet je aan via *Instellingen & back-up → Synchronisatie*:

1. **Nieuwe synchronisatie starten** (alleen de eerste keer, op één
   toestel): vul de eenmalige setupcode in die de beheerder in de database
   heeft gezet. De app maakt op je toestel een willekeurige koppelcode van
   160 bits en toont die **één keer**. Bewaar de code veilig (bijvoorbeeld
   in een wachtwoordmanager) en bevestig daarna pas het starten. Bestaande
   lokale afspraken en taken worden geüpload.
2. **Bestaande synchronisatie koppelen** (op elk extra toestel): voer
   dezelfde koppelcode in. Lokale en gesynchroniseerde gegevens worden
   samengevoegd; per afspraak/taak wint de nieuwste wijziging.
3. **Nu synchroniseren** forceert een synchronisatie. Automatisch gebeurt
   dat ook bij openen, bij terugkeer naar de app, zodra je weer online
   bent, kort na elke wijziging en elke minuut zolang de app open is.
4. **Ontkoppelen op dit toestel** verwijdert alleen de
   synchronisatiesleutels op dat toestel. Je afspraken en taken blijven
   lokaal staan.

Alleen afspraken en taken synchroniseren. Kleuren, thema en andere
voorkeuren blijven per toestel. Offline wijzigingen blijven in een lokale
wachtrij staan en synchroniseren zodra er weer verbinding is.
Verwijderingen synchroniseren mee via een verwijdermarkering (tombstone).
Exacte duplicaten (dezelfde afspraak of taak die op twee toestellen
apart was aangemaakt en bij het koppelen dubbel terechtkwam) worden
automatisch opgeruimd: één kopie blijft, de verwijdering van de andere
synchroniseert mee. Een foto op een verwijderde kopie verhuist eerst
naar de kopie die blijft.

### Privacy en versleuteling

- De koppelcode zelf wordt **nooit verstuurd of op de server bewaard**.
  De app leidt er met HKDF drie gescheiden waarden uit af: een vault-id,
  een auth-secret en een AES-GCM-versleutelingssleutel.
- Elke afspraak/taak wordt **op je toestel versleuteld** (AES-GCM) voordat
  er iets wordt verstuurd. De server (Cloudflare D1) ziet alleen een id,
  het type (afspraak/taak), het wijzigingstijdstip, een
  verwijdermarkering en de versleutelde inhoud — geen titels, datums of
  notities.
- De server bewaart alleen een SHA-256-hash van het auth-secret.
- Er is maximaal **één persoonlijke vault**. De eerste registratie kan
  alleen met een eenmalige setupcode waarvan alleen de SHA-256-hash en
  een vervaltijd in de database staan. Na 10 mislukte setuppogingen sluit
  de setup; de beheerder kan dat in D1 resetten (zie hieronder).

### Koppelcode kwijt?

Zonder koppelcode kan niemand — ook de server niet — de versleutelde
gegevens herstellen. Wat nog kan:

- Op een toestel dat nog gekoppeld is, staat alles lokaal: exporteer daar
  een back-up.
- De beheerder kan de servervault resetten (vault en items verwijderen en
  een nieuwe setupcode zetten, zie hieronder). Daarna start je opnieuw met
  een nieuwe koppelcode en upload je vanaf een toestel met lokale gegevens
  of een geïmporteerde back-up.

Bewaar de koppelcode dus zorgvuldig en deel hem met niemand: wie de code
heeft, kan de agenda op een ander toestel koppelen en lezen.

## Meldingen

Met de knop **Meldingen inschakelen** geef je de browser toestemming.
Herinneringen worden gecontroleerd **terwijl de app open is** (ook op de
achtergrond in een open tabblad). Betrouwbare meldingen terwijl de app
volledig gesloten is, vragen later een backend met push-berichten; dat zit
bewust nog niet in deze gratis versie.

Een herhalende afspraak wijzig of verwijder je in deze versie altijd als
volledige reeks, niet één losse keer.

## Lokaal testen

Er is geen build-stap voor de app zelf. Start een simpele webserver in deze
map, bijvoorbeeld:

```bash
python3 -m http.server 8000
```

Open daarna <http://localhost:8000>. Open `index.html` niet rechtstreeks als
bestand (`file://`), want dan werken de service worker en installatie niet.
De synchronisatie-API (`/api/*`) werkt lokaal alleen met Wrangler
(`npx wrangler dev`), niet met de simpele webserver.

## Publiceren via Cloudflare (gratis)

De Worker serveert de statische bestanden uit de root van de repository
(`index.html`, `manifest.json`, `service-worker.js`, `icon.svg`) en draait
daarnaast de kleine sync-API uit `src/index.js` voor `/api/*`.
`wrangler.jsonc` regelt dat, inclusief de D1-binding `DB` naar de database
`smartcalendar-sync`. `.assetsignore` zorgt dat onder meer deze README,
`schema.sql`, `src/` en de Wrangler-config niet als publiek bestand worden
meegeleverd.

Gratis limieten waar dit ruim binnen blijft (persoonlijk gebruik):

- Workers Free: 100.000 API-verzoeken per dag; statische bestanden zijn
  gratis en onbeperkt.
- D1 Free: 5 miljoen gelezen rijen en 100.000 geschreven rijen per dag,
  5 GB opslag. Bij overschrijding stoppen queries tijdelijk met een
  foutmelding; er ontstaan geen automatische kosten en de lokale app
  blijft werken.

Twee manieren om te publiceren:

1. **Via GitHub (aanbevolen):** koppel in het Cloudflare-dashboard de
   GitHub-repository `SmartCalendar` aan een Worker met dezelfde naam
   (`smartcalendar`), met als deploycommando:

   ```bash
   npx wrangler deploy
   ```

   Elke push naar de repository publiceert dan automatisch de nieuwe
   versie. Er is geen build-commando nodig.

2. **Handmatig met Wrangler:** installeer Node.js, log in met
   `npx wrangler login` en voer in deze map uit:

   ```bash
   npx wrangler deploy
   ```

Daarna open je de `workers.dev`-URL op je OnePlus en kies je in Chrome
**Toevoegen aan startscherm** / **App installeren**.

## Database-schema en eenmalige setup (beheerder)

Pas `schema.sql` eenmalig toe op de D1-database `smartcalendar-sync`,
bijvoorbeeld via het Cloudflare-dashboard (D1 → Console) of met Wrangler:

```bash
npx wrangler d1 execute smartcalendar-sync --remote --file=schema.sql
```

Zet daarna een eenmalige setupcode klaar. Kies zelf een lange, willekeurige
code, bereken daarvan de SHA-256-hash (hex, kleine letters) en bewaar
alleen die hash plus een vervaltijd (milliseconden sinds epoch) in `meta`:

```sql
INSERT INTO meta (key, value) VALUES
  ('setup_hash', '<sha256-hex-van-de-setupcode>'),
  ('setup_expires_at', '<vervaltijd-in-ms-sinds-epoch>')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
DELETE FROM meta WHERE key = 'setup_attempts';
```

De setupcode zelf hoort nergens in de repository of database te staan; geef
hem alleen door aan de eigenaar, die hem één keer in de app invoert. Na een
geslaagde registratie verwijdert de Worker de setupgegevens automatisch.

Resetten (bijvoorbeeld na een lockout of een kwijtgeraakte koppelcode) kan
de beheerder in D1:

```sql
-- Alleen lockout opheffen en nieuwe setupcode klaarzetten:
DELETE FROM meta WHERE key = 'setup_attempts';
-- plus de INSERT hierboven met een nieuwe hash/vervaltijd.

-- Volledige reset (verwijdert de versleutelde servergegevens!):
DELETE FROM items;
DELETE FROM vaults;
-- plus daarna een nieuwe setupcode klaarzetten zoals hierboven.
```

## Beperkingen van deze versie

- Geen gezinsagenda, weerinformatie of AI-assistent (mogelijke latere
  uitbreidingen).
- Meldingen alleen terwijl de app open is (zie hierboven).
- Bij gelijktijdige wijzigingen van dezelfde afspraak op twee toestellen
  wint de nieuwste wijziging als geheel; er is geen samenvoeging per veld.
