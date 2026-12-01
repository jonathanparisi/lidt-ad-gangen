# Forbind dine egne API’er

Angiv adresser og eventuelle nøgler i installationens `.env`. Lidt henter JSON med HTTP GET. Hvis du angiver et token, sender appen det som `Authorization: Bearer <token>` fra serveren. Brug HTTPS til API'er uden for dit lokale netværk. Kører Lidt i Docker, skal adresserne kunne nås fra webcontaineren.

## Varesøgning

Sæt `SHOPPING_API_URL` til din varesøgnings adresse og eventuelt `SHOPPING_API_TOKEN`. Lidt sender søgeteksten i `q` og en grænse i `limit`, f.eks. `GET /varer?q=havre&limit=100`. Indkøbslisten kan bruges med manuelle varer fra start.

```json
{
  "products": [
    {
      "id": "havredrik-1l",
      "name": "Havredrik",
      "store": "Eksempelbutik",
      "price": 13,
      "pack": "1 l"
    },
    {
      "id": "havregryn-1kg",
      "name": "Havregryn",
      "store": "Eksempelbutik",
      "price": 12,
      "pack": "1 kg",
      "isOffer": true,
      "originalPrice": 16,
      "validUntil": "2026-12-07T23:59:59+01:00"
    }
  ]
}
```

Hver vare skal have et stabilt `id`, `name`, `store` og `price` i DKK. `pack`, `isOffer`, `originalPrice`, `validFrom` og `validUntil` er valgfrie. Brug ISO 8601 til tilbudsdatoer. Returnér `{"products":[]}` ved en tom søgning. Tilføj egne butiknavne adskilt med komma i `SHOPPING_EXTRA_STORES`, f.eks. `Eksempelbutik,Torvebutikken`.

## Økonomi

Du kan tilslutte et eget økonomi-API. En adapter kan f.eks. læse posteringer via din bank eller en bankforbindelse, kategorisere udgifter og kombinere dem med dine egne budgetter. Adapteren står for bankens godkendelse, kategorisering og beregninger. Lidt læser de resulterende tal og viser dem i appen.

### Månedsbudget

Sæt `BUDGET_API_URL` til din adapters budgetrute. Lidt kalder den med måneden i formatet `YYYY-MM`, f.eks. `GET /budget?month=2026-12`. `BUDGET_API_TOKEN` er valgfrit.

```json
{
  "currency": "DKK",
  "month": "2026-12",
  "categories": [
    {"name": "Dagligvarer", "group": "variable", "budget": 2400, "spent": 1480, "icon": "shopping-cart"},
    {"name": "Bolig", "group": "fixed", "budget": 6800, "spent": 6800},
    {"name": "Opsparing", "group": "transfer", "budget": 1000, "spent": 1000}
  ]
}
```

Brug `variable` til variable udgifter, `fixed` til faste udgifter og `transfer` til opsparing og overførsler. Returnér `budget: null` for en udgift uden budget. `icon` og `color` er valgfrie.

### Madhistorik og posteringer

Sæt `FOOD_API_URL` og eventuelt `FOOD_API_TOKEN` for at vise madhistorikken og de seneste madkøb. Returnér månederne fra ældst til nyest og posteringerne fra nyest til ældst.

```json
{
  "currency": "DKK",
  "latestBooking": "2026-12-01",
  "months": [
    {
      "month": "2026-12",
      "categories": [
        {"name": "Dagligvarer", "budget": 2400, "spent": 1480, "latestBooking": "2026-12-01"},
        {"name": "Mad ude", "budget": 850, "spent": 430}
      ]
    }
  ],
  "transactions": [
    {"description": "Eksempelbutik", "category": "Dagligvarer", "date": "2026-12-01", "amount": 186.50}
  ]
}
```

`latestBooking` og `transactions` er valgfrie. Lad `AI_INTEGRATION_CONTEXT=0`, hvis eksterne kalender- og økonomioplysninger skal bruges i brugerfladen alene.
