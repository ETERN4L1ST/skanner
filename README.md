# Lommeskanner

Skanner-app for telefonen (PWA). Den installeres fra nettleseren og virker uten nett etterpå.

- Live kamera med gul ramme rundt arket og automatisk bildetaking
- Retter opp perspektivet med riktig sideforhold (regner ut kameraets brennvidde)
- Venter til kameraet har fokusert før det tar bildet, bruker kameraets fulle oppløsning, trykk på bildet for å fokusere
- Retter ut buede linjer (bokside som bøyer seg mot innbindingen) og fjerner mørke kanter
- Måler tekststørrelse og skjevhet, retter opp teksten og gjør den skarp («Forbedret» og «Tekst»)
- Tekstgjenkjenning (OCR, norsk + engelsk) med Tesseract.js – søkbar PDF og søk i alle dokumenter
- Alt lagres lokalt på telefonen (IndexedDB)
- Del som PDF, bilder eller tekst gjennom andre apper (e-post, Messenger, Drive …)

## Legge den ut

Appen må ligge på en https-adresse for at kamera og installering skal virke. Last opp hele mappen
(eller `skanner-app.zip`) til for eksempel GitHub Pages, Netlify eller Cloudflare Pages. Ingen bygging trengs.

## Installere på telefonen

- **Android (Chrome):** åpne adressen, trykk «Installer» i appen eller «Installer app» i menyen.
- **iPhone (Safari):** åpne adressen, trykk Del-knappen og «Legg til på Hjem-skjerm».

## Kjøre lokalt

    python -m http.server 8765 --directory skanner-app

Åpne http://localhost:8765. Kameraet virker bare på localhost eller https.

Ved endringer: øk `VERSION` i `sw.js`, så får installerte apper den nye versjonen.
