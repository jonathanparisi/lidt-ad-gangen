# Lidt ad gangen

Lidt ad gangen er en dansk webapp til at få overblik over hverdagen. Den samler aftaler, opgaver, indkøb og budget ét sted. En AI-coach kan omsætte det, du skriver eller siger, til næste skridt, aftaler og påmindelser.

## Hvad appen kan

- **Overblik og to-dos** samler dagens aftaler, kommende dage, faste rutiner og opgaver, der venter på svar.
- **AI-coach og hukommelse** giver korte forslag til næste skridt og kan huske kontekst på tværs af samtaler. Du kan se og redigere gemte minder.
- **Kalender og rejser** viser aftaler i en dags- eller ugevisning. Med en rutetjeneste kan du se rejseforslag og få hjælp til afgangstid.
- **Indkøb** har én fælles liste for installationen med filtre pr. butik. Du kan tilføje varer manuelt, fra en coachesamtale eller via Planomo-søgning efter katalogvarer og tilbud.
- **Økonomi** viser månedsbudget, forbrug pr. kategori og madhistorik fra en tilsluttet økonomikilde.
- **Påmindelser og stemme** understøtter web-push og en Siri-genvej. Webappen kan tilføjes til hjemmeskærmen på en telefon.

## Skærmbilleder

Skærmbillederne er taget i den rigtige brugerflade med fiktive aftaler, opgaver, varer, priser og budgettal.

### Overblik

![Overblik med coach, opgaver og aftaler i de kommende dage](docs/screenshots/overblik.jpg)

### Kalender

![Ugekalender med fiktive aftaler](docs/screenshots/kalender.jpg)

### Indkøb

![Indkøbsliste med butiksfiltre og fiktive varer](docs/screenshots/indkoeb.jpg)

### Økonomi

![Budgetoversigt med fiktive kategorier og beløb](docs/screenshots/oekonomi.jpg)

## Prøv demoen

Kør kommandoen fra projektmappen med Node.js 18 eller nyere. Demoen viser appens brugerflade med et lokalt eksempel-API. Du kan åbne siderne, filtrere indkøbslisten og afprøve varesøgningen. Ændringer gemmes ikke.

```sh
node demo/server.cjs
```

Åbn [demoen på localhost](http://127.0.0.1:8787). Demoen har sin egen port og kræver ingen database, adgangskode eller API-nøgler.

## Kør appen lokalt

Appen bruger PHP 8.3, SQLite og almindelig JavaScript. Docker Compose starter webappen og et lokalt job til påmindelser. Installationen har én delt adgangskode og ét datasæt.

1. Kopiér `.env.example` til `.env` og sæt `APP_PASSWORD`.
2. Kør `docker compose up --build`.
3. Åbn [appen på localhost](http://127.0.0.1:8087). SQLite-databasen oprettes i Docker-volumenet, når appen tages i brug.

### Valgfrie forbindelser

| Funktion | Indstillinger |
| --- | --- |
| Coach og planlægning | `ANTHROPIC_API_KEY` og `ANTHROPIC_MODEL` til en model, din konto har adgang til |
| Tale og tekstsøgning i hukommelsen | `OPENAI_API_KEY` til tale og semantisk søgning |
| Rejser | `GOOGLE_MAPS_API_KEY` til ruter og `REJSEPLANEN_KEY` til afgange. `TRANSIT_TIMETABLE_FILE` kan pege på en lokal JSON-køreplan i containeren |
| Ekstern kalender | `BRIDGE_BASE_URL` til kalender-API'ets stamme, `BRIDGE_USERNAME` og `BRIDGE_PASSWORD` til Basic Auth og eventuelt `BRIDGE_ORIGIN` ved synkronisering |
| Økonomi | `FOOD_API_URL` og `BUDGET_API_URL` til en kompatibel økonomikilde med henholdsvis `MOTIO_FOOD_TOKEN` og `MOTIO_BUDGET_TOKEN` |
| Push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` og `VAPID_SUBJECT`. Siri-genvejen oprettes via appens indstillinger |

Kalenderbroen og økonomisystemet kører som separate tjenester. Eksempelfilerne og demoen bruger syntetiske data. Se [indstillingerne](.env.example) og [integrationskoden](app/src/integrations.php) for felterne til en egen installation.
