# Scambiaposti — piano di monetizzazione

*Bozza, dicembre 2026. Le cifre sono stime indicative da verificare al momento di attivare ogni opzione.*

## Il punto di partenza

L'app si usa **poche volte l'anno e per pochi minuti a volo**: al check-in, all'imbarco e in attesa di una risposta. Questo cambia molto i conti:

- **Pubblicità:** rende in base a quante volte viene vista. Con un uso così raro gli incassi restano bassi.
- **Valore del servizio:** è alto nel momento giusto. Chi viaggia con un bambino o con il partner e si trova lontano è disposto a pagare qualcosa per sedersi vicino.
- **Contesto noto:** l'app sa volo, destinazione e data, quindi i suggerimenti di viaggio sono pertinenti.

Per questo l'ordine consigliato è: **prima gli utenti, poi un'offerta a pagamento legata al volo, la pubblicità solo come aggiunta.**

## Le opzioni

### 1. "Pass del volo" a pagamento singolo — fonte principale consigliata

Un acquisto per volo, ad esempio 1,99–2,99 €, che sblocca:
- più di 2 carte per account, cioè tutta la famiglia (oggi il limite tecnico è 4);
- priorità nelle proposte di scambio quando ci sono più gruppi in attesa;
- notifiche push in tempo reale anche ad app chiusa;
- in futuro, la vista della cabina con i posti liberi previsti.

**Regola:** il servizio base deve restare gratuito, cioè due persone, scambio alla pari e notifiche locali. Gli scambi funzionano solo se sull'app ci sono molti passeggeri, quindi non va mai messa a pagamento la possibilità di *accettare* uno scambio.

**Come:** acquisti in-app di Apple e Google, gestiti con **RevenueCat**, che ha una libreria compatibile con Expo, gestisce ricevute e rimborsi ed è gratuito sotto una soglia di incassi.

**Obblighi:**
- **Commissione degli store:** Apple e Google trattengono il 15% (programmi per piccoli sviluppatori, sotto 1 M$ l'anno) o il 30%.
- **Prodotti da configurare:** vanno creati in App Store Connect e Google Play Console.
- **Profilo fiscale:** serve per incassare dagli store, cioè partita IVA, oppure verificare con un commercialista il regime per persone fisiche.
- **Diritto di recesso UE:** per i contenuti digitali va gestito tramite gli store, che se ne occupano loro.

**Tempi:** circa 1–2 settimane di sviluppo, dopo la prima build EAS.

### 2. Affiliazioni di viaggio

Suggerimenti contestuali, pagati a commissione:
- **eSIM** per la destinazione;
- **transfer** aeroporto–città;
- **accesso alle lounge**;
- **assicurazione** di viaggio.

**Dove:** nella schermata di conferma, a scambio riuscito, e nella home dopo il volo. **Mai** durante la scansione o mentre si decide uno scambio.

**Come:** programmi di affiliazione dei fornitori o reti di affiliazione. Il collegamento è un semplice link tracciato, quindi non serve codice nativo e funziona anche in Expo Go.

**Obblighi:**
- **Trasparenza:** va indicato chiaramente che è un contenuto sponsorizzato.
- **Privacy:** non si passano dati personali ai partner, solo la destinazione nel link quando serve.
- **Assicurazioni:** consigliarne una può far scattare la normativa sulla distribuzione assicurativa. Meglio partire da eSIM, transfer e lounge.

**Tempi:** pochi giorni.

### 3. Pubblicità (banner)

**Come:** **Google AdMob** con `react-native-google-mobile-ads`.
- Contiene codice nativo, quindi **non funziona in Expo Go**: serve una build EAS.
- Formati consigliati: banner piccolo in fondo alle schermate "tranquille". **Niente interstitial**, cioè le pubblicità a tutto schermo, in un'app usata di fretta al gate.

**Dove sì:** home senza volo attivo, profilo e impostazioni, conferma a scambio riuscito.
**Dove no:** scansione, richiesta di scambio, attesa di risposta, modalità gate.

**Obblighi:**
- **Consenso GDPR (UE):** serve una piattaforma di gestione del consenso certificata. AdMob ne offre una integrata, User Messaging Platform.
- **iOS, App Tracking Transparency:** serve la richiesta di permesso al tracciamento con il relativo testo in `app.json`. Senza permesso le pubblicità restano, ma non personalizzate, e rendono meno.
- **Dichiarazioni negli store:** vanno aggiornate la "Privacy nutrition label" di Apple e la sezione "Sicurezza dei dati" di Google, indicando la raccolta per pubblicità.
- **Informativa privacy:** va aggiornata nominando Google come terza parte.
- **Utenti premium:** chi ha il "Pass del volo" non deve vedere pubblicità.

**Rendimento atteso:** basso. Per app di nicchia in Europa i banner rendono tipicamente qualche decimo di euro, al massimo 1–2 €, ogni mille visualizzazioni. Con poche migliaia di utenti e poche aperture l'anno si parla di pochi euro al mese.

**Tempi:** circa 1 settimana, compresi consenso e dichiarazioni.

### 4. Opzioni per più avanti

- **Accordi con compagnie aeree o aeroporti:** il servizio riduce le richieste di cambio posto al gate. È interessante quando i numeri sono significativi, ma richiede tempi lunghi.
- **Abbonamento per chi vola spesso:** ha senso solo se emerge un gruppo di utenti frequenti.

## Ordine consigliato

| Fase | Quando | Cosa |
|---|---|---|
| 0 | Adesso | Niente monetizzazione: far crescere gli utenti e misurare quanti scambi riescono. Preparare informativa privacy e link di cancellazione account (servono comunque). |
| 1 | Con la prima build EAS e la pubblicazione | Affiliazioni nella schermata di conferma: rischio basso, nessun impatto sull'esperienza. |
| 2 | Quando ci sono utenti ricorrenti | "Pass del volo" con RevenueCat. |
| 3 | Solo se servono entrate in più | Banner AdMob nelle schermate tranquille, nascosti a chi paga. |

## Prerequisiti comuni

- **Server online con HTTPS:** oggi gira sul PC.
- **Build native con EAS:** account sviluppatore Apple (99 $/anno) e Google Play (25 $ una tantum).
- **Informativa privacy e termini d'uso** pubblicati online.
- **Pagina web per la cancellazione dell'account:** è richiesta da Google Play.
- **Inquadramento fiscale** per incassare dagli store e dalle affiliazioni.

## Cosa misurare per decidere

- **Utenti:** utenti attivi per volo e voli con almeno 2 utenti dell'app (senza questi non ci sono scambi).
- **Efficacia:** percentuale di gruppi che riescono a sedersi vicini.
- **Interesse per il premium:** quanti account aggiungono più carte, un segnale di domanda per il "Pass del volo".
- **Affiliazioni:** clic sui suggerimenti di viaggio.
