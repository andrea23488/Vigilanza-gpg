# Percorso previsionale GPG 2.0

`forecastSalary` in `operationalPayroll.cjs` collega gli adattatori esistenti al calcolo lordo e fiscale. Non legge gli inventari dei cedolini. L'ingresso accetta soltanto calendario, identità contrattuale, copertura, configurazione e rettifiche esplicite. Campi come netto reale, competenze totali, trattenute totali e arrotondamento del cedolino sono rifiutati. Il risultato contiene `usedInputs`, `inputSummary`, `issues`, quantità, componenti economiche e, solo se completo, `netCents`.

## Funzionamento

1. Copia immutabile dei record appartenenti all'account; classificazione con soglia extra, fascia notturna, festività e attribuzione al periodo configurate. Nessun cambiamento alle ore salvate o al calendario.
2. Base, extra e premi usano le regole economiche già presenti. Indennità opzionali da calendario: conteggio per giorno o servizio, selettore esplicito per notte/domenica/festività/riposo, criterio `anyMatchingWork`. Per i giorni è obbligatorio scegliere data civile o data di inizio servizio. Nessuna regola Italpol dedotta dal solo totale di indennità.
3. Arretrati, assenze e altre rettifiche lorde richiedono importo, causale, riferimento e classificazione fiscale. Assenza di regole per tassazione separata/sostitutiva blocca il netto; non vengono trattate come ordinarie. Lavorato e ferie possono sostituire, una sola volta, la base mensile mediante `monthlyBaseReplacement`; non si sommano di nuovo alla base. Queste voci devono essere già note all'utente prima del cedolino.
4. Fiscalità ordinaria preesistente: imponibile contributivo derivato dalle singole voci, arrotondamento configurato, contributi, deduzione dei contributi dal reddito ordinario, IRPEF, detrazioni per giorni, cuneo, trattamento integrativo e addizionali espliciti. Le aliquote IRPEF sono quelle delle [fonti già registrate](fonti-fiscalita.json). Ora si possono configurare più componenti contributive, con aliquota e fonte proprie, arrotondate singolarmente sulla medesima base. Nessun default IVS/CIGS/FIS di Italpol.
5. `payRulesReviewed`, `allowancesReviewed`, `ordinaryMonthReviewed` attestano la verifica della configurazione completa. Se mancano, eventuali importi lordi restano parziali; nessun netto viene esposto, neppure nel risultato fiscale annidato. `validatedOnRealPayroll` resta falso: disponibilità aritmetica non è validazione sul campo.

## Ambito fiscale supportato

Metodo ordinario `ordinaryMonthlyAnnualization12`, anni 2025–2026, rapporto continuativo tutto l'anno, base contributiva comune senza soglie o minimali speciali. Annualizzazione su dodici periodi dell'imponibile ordinario del mese per l'IRPEF; redditi annui personali per detrazioni e cuneo restano ingressi espliciti. Non si usa il reddito ricavato a ritroso dalle detrazioni del cedolino. Per regimi sostitutivi/separati o profili contributivi non supportati il risultato è incompleto. Nessuna precisione entro una fascia in euro è attestata per Italpol.

## Integrazione

Il selettore già chiamato dalla schermata stipendio ora usa `forecastSalary`, anziché un calcolo isolato, per il mese completo. Richiede configurazione distribuita e approvata, corrispondenza di azienda/CCNL/livello/account/periodo e dati completi. Maturato parziale e configurazioni assenti/incomplete restano nel fallback, identificato come stima semplificata e previsione 2.0 incompleta. Il catalogo reale resta vuoto: non si promuovono fixture sintetiche a profili reali. La schermata non ha ancora associazione azienda/CCNL, attestazione di copertura e configurazione fiscale personale; questi collegamenti devono essere completati con dati documentati prima di attivare un profilo reale.

## Prova previsionale reale: dati disponibili prima del cedolino

| Campo | Agosto | Settembre |
|---|---|---|
| Presenze | Calendario storico di 26 turni, 249,5 ore, 67,5 extra; invariato | Non disponibili |
| Azienda/livello | Italpol, 4 | Italpol, 4 |
| Paga base comunicata | 1.468,88, utilizzabile solo con conferma del profilo contrattuale | 1.468,88, con assenze da documentare |
| Regole di liquidazione | Non documentata la distribuzione dei minuti del calendario fra 30/35/40% | Mancano i turni e la distribuzione |
| Indennità | Tariffe note dai materiali, criteri di maturazione/servizio non validati | Mancano criteri e presenze |
| Fiscalità personale | Aliquote e basi contributive applicabili, regimi delle voci, reddito annuo e addizionali non configurati | Non configurata |
| Arretrati/assenze | Non si presume che importi appresi dal cedolino fossero già noti preventivamente | Ferie e congedo richiedono dati preventivi e relativa classificazione fiscale |
| Nuovo netto autonomo | Incompleto; `netCents: null` | Incompleto; `netCents: null` |

Il test di agosto trasferisce **solo il calendario** dal riferimento storico, senza importare competenze liquidate o fiscalità del cedolino nel payload previsionale. Le ore servono a verificare il percorso e la conservazione dei conteggi; la fascia notturna storica 21–05 e la soglia giornaliera di 7 ore non diventano per questo regole contrattuali certificate. Nessun confronto numerico del nuovo netto con 2.133 è possibile finché la previsione è incompleta. La vecchia stima 1.900,18 resta il riferimento storico, non un risultato 2.0.

## Test separati dalla riconciliazione

Eseguire `node --test experimental/gpg-v2/tests/previsione.test.cjs`. I test verificano un netto autonomo sintetico calcolato da turni/configurazione, sensibilità a un'ora extra, contributi separati, assenze/rettifiche esplicite, indennità da calendario, rifiuto degli ingressi post cedolino, casi reali incompleti e scelta operativa/fallback. I risultati sintetici non misurano l'accuratezza sui due cedolini. I test sono anche inclusi nella suite GPG2 completa; le 338 verifiche precedenti sono preservate.

Nessuna build, esportazione nativa, merge, pubblicazione o operazione remota su Supabase effettuata.
