# Lidt ad gangen

Lidt ad gangen er en dansk webapp til at få overblik over hverdagen. Den samler aftaler, opgaver, indkøb og budget ét sted. En AI-coach kan omsætte det, du skriver eller siger, til næste skridt, aftaler og påmindelser.

## Hvad appen kan

- **Overblik og to-dos** samler dagens aftaler, kommende dage, faste rutiner og opgaver, der venter på svar.
- **AI-coach og hukommelse** giver korte forslag til næste skridt og kan huske kontekst på tværs af samtaler. Du kan se og redigere gemte minder.
- **Kalender og rejser** viser aftaler i en dags- eller ugevisning. Med en rutetjeneste kan du se rejseforslag og få hjælp til afgangstid.
- **Indkøb** har én fælles liste for installationen med filtre pr. butik. Du kan tilføje varer manuelt eller fra en coachesamtale. Et valgfrit vare-API giver søgning efter katalogvarer og tilbud.
- **Økonomi** viser månedsbudget, forbrug pr. kategori og madhistorik fra dit eget økonomi-API, f.eks. en adapter til en bankforbindelse.
- **Påmindelser og stemme** understøtter web-push og en Siri-genvej. Webappen kan tilføjes til hjemmeskærmen på en telefon.

## Skærmbilleder

Skærmbillederne er taget i den rigtige brugerflade med fiktive aftaler, opgaver, varer, priser og budgettal.

### Desktop · lyst tema

| Overblik | Kalender |
| --- | --- |
| ![Overblik med coach og opgaver i lyst tema](docs/screenshots/desktop-light-overblik.jpg) | ![Ugekalender i lyst tema](docs/screenshots/desktop-light-kalender.jpg) |

| Indkøb | Økonomi |
| --- | --- |
| ![Varesøgning og indkøbsliste i lyst tema](docs/screenshots/desktop-light-indkoeb.jpg) | ![Månedsbudget i lyst tema](docs/screenshots/desktop-light-oekonomi.jpg) |

### Mobil · lyst tema

| Overblik | Kalender | Indkøb | Økonomi |
| --- | --- | --- | --- |
| ![Overblik på mobil](docs/screenshots/mobile-light-overblik.jpg) | ![Dagskalender på mobil](docs/screenshots/mobile-light-kalender.jpg) | ![Indkøbsliste på mobil](docs/screenshots/mobile-light-indkoeb.jpg) | ![Månedsbudget på mobil](docs/screenshots/mobile-light-oekonomi.jpg) |

### Desktop · mørkt tema

| Overblik | Kalender |
| --- | --- |
| ![Overblik med coach og opgaver i mørkt tema](docs/screenshots/overblik.jpg) | ![Ugekalender i mørkt tema](docs/screenshots/kalender.jpg) |

| Indkøb | Økonomi |
| --- | --- |
| ![Varesøgning og indkøbsliste i mørkt tema](docs/screenshots/indkoeb.jpg) | ![Månedsbudget i mørkt tema](docs/screenshots/oekonomi.jpg) |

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
| Varesøgning | `SHOPPING_API_URL`, valgfrit `SHOPPING_API_TOKEN` og `SHOPPING_EXTRA_STORES` til ekstra butiknavne |
| Økonomi | `BUDGET_API_URL` og eventuelt `FOOD_API_URL` til madhistorik og posteringer. Brug `BUDGET_API_TOKEN` og `FOOD_API_TOKEN` ved behov |
| Push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` og `VAPID_SUBJECT`. Siri-genvejen oprettes via appens indstillinger |

Kalenderbroen og eksterne datakilder konfigureres separat. Se [miljøvariablerne](.env.example) og [API-formaterne for varer og økonomi](docs/integrations.md).
