# Preparazione backend di collaudo (solo staging)

## Stato e limite verificabile

Preparazione basata sul client al commit `6c61afc`. Il repository contiene una sola migrazione storica (`202609180001_multi_turni.sql`), proposte 02/04/06/07 e le Edge Functions `send-push` e `gioca`; non contiene un dump/schema canonico della produzione. Il progetto di test descritto dall’operatore ha solo `profili` e `turni`, dunque non è ancora una copia funzionalmente rappresentativa. Non collegarsi alla produzione per colmare il divario.

Eseguire `supabase/collaudo/00-raccolta-schema-sola-lettura.sql` nel SQL Editor dopo aver controllato che l’header mostri il progetto `ilmhjsrxhnishnbocrnm`. La query legge definizioni e conteggi, non righe utente. Salvare l’output nella cartella di lavoro sicura del collaudo, fuori dal repository. Il report deve contenere almeno:

* definizioni complete di `profili`, `turni`, `colleghi`, `utenti_bloccati`, `push_tokens`, `consegne_servizio`, `turni_condivisioni`, `colleghi_in_servizio`, `partite_gioco` e ogni tabella privata di stato;
* tutte le colonne, tipi, default, PK/FK/unique/check, indici, RLS/policy e grant;
* trigger e corpi funzione, soprattutto `gpg_test_integrita` e `gpg_test.sincronizza_occupazione()`; non invocare gli helper HTTP Importa;
* firme, ACL e corpi RPC, pubblicazione Realtime/membership e replica identity;
* versione/estensioni Postgres.

La query del repository produce il catalogo generale: se una tabella non esiste nel test, segnalarla come mancante, non crearla a mano. Per Auth URL allowlist, provider e impostazioni push occorre acquisire schermate/configurazione in sola lettura dalla dashboard staging; per `gioca` e `send-push` occorre annotare versione/deployment id e impostazione JWT, senza copiare segreti. Per i payload attesi verificare il codice al tag/release attualmente distribuito, non dati utenti.

## Dipendenze backend della release

| Area | Oggetti richiesti dal client/funzioni | Preparazione presente |
|---|---|---|
| Profili e social | `profili`, `colleghi`, `utenti_bloccati` | proposte 02 e 06; schema base assente |
| Push | `push_tokens`, RPC token, `consegne_servizio`, `colleghi`, dedupe 04 | proposta 04 e `send-push`; verificare produttori legacy |
| Turni | `turni` con `user_id, anno, mese, giorno, inizio, fine, minuti_aggiuntivi_retribuiti, straordinario_manuale_minuti`; `turni_condivisioni` | migrazione multi-turni; non impedisce sovrapposizioni concorrenti |
| Multiplayer | `partite_gioco`, stati/preferenze/presenze/dedupe 07, quattro RPC 07, `gioca`, `send-push` | proposta 07; incompatibile con vecchie scritture se applicata direttamente |
| Frase del giorno | nessun oggetto remoto | offline, nessuna migrazione necessaria |
| Auth/password | redirect `vigilanzagpg://reset-password` | configurazione Dashboard; conservare redirect precedenti |

Questa matrice non sostituisce il catalogo: le tabelle base e le RPC token non sono ricostruibili in modo affidabile dal solo progetto di test vuoto. Prima del test completo, ricreare lo schema con migrazioni ufficiali versionate e dati sintetici; mai copiare profili, turni o token reali.

## Strategia di passaggio multiplayer senza fermare i vecchi client

Non applicare ora `supabase/proposte/intervento-07-multiplayer.sql` in staging: la proposta revoca le RPC legacy, sposta lo stato e azzera `partite_gioco.stato_partita`; inoltre gli stati privati sono inaccessibili direttamente al ruolo client e dipendono dalle RPC. Il dual-write non è sicuro finché non sono noti firma, formato e semantica delle RPC già attive.

Sequenza compatibile da completare dopo l’acquisizione dello schema:

1. Aggiungere tabelle e RPC v07 con nomi isolati, lasciando intatte RPC, grant, tabella e payload legacy. La tabella metadata non deve contenere carte/mani; tutte le letture private passano da RPC autenticata che proietta solo la mano dell’utente. `gioca` deve verificare JWT e identità del partecipante.
2. Aggiornare `send-push` in modo retrocompatibile (vecchi e nuovi payload) e poi distribuire l’Edge Function `gioca`; non ritirare produttori legacy in questa fase.
3. Eseguire migrazione/copia idempotente dello stato sotto finestra di scrittura sospesa o con bridge transazionale verificato. Mai azzerare il vecchio stato mentre un vecchio client può ancora scrivere; mantenere le RPC legacy e sincronizzare lo stato durante la convivenza solo se il formato consente una trasformazione senza perdita.
4. Collaudare coppie di account sintetici: un client vecchio e uno nuovo, invito/risposta, partita attiva, pause/background, riconnessione, conclusione/abbandono, push e accesso RLS da estraneo. Verificare che entrambe le versioni persistano mosse correttamente.
5. Solo dopo aver misurato e portato a zero l’uso delle versioni vecchie, passare alla lettura/scrittura v07 esclusiva e revocare le RPC legacy. È una fase successiva con decisione esplicita, non parte del bootstrap.

Se non è possibile costruire e provare un bridge, la garanzia “vecchie versioni sempre giocabili” non è ottenibile: le alternative sicure sono mantenere il protocollo legacy fino all’adozione del client nuovo oppure una finestra di aggiornamento coordinata. Non esporre stato completo per simulare compatibilità.

## Turni sovrapposti: protezione atomica

L’attuale indice `(user_id, anno, mese, giorno, inizio)` ordina ma non impedisce sovrapposizioni. Un controllo client resta vulnerabile alle due scritture simultanee. La protezione deve essere trigger/RPC DB con lock transazionale per `user_id`, quindi controllo intervalli e insert/update nella stessa transazione. Prima di scrivere il trigger servono dal catalogo e da una verifica solo aggregata:

1. convenzione di mese (0 o 1-based), fuso applicativo e come si rappresentano turni oltre mezzanotte;
2. codici/tipi usati per riposo, ferie, malattia e altre assenze, inclusi campi nullabili;
3. verifica che gli orari siano `HH:mm` o altra forma validata;
4. conteggio delle anomalie esistenti: righe orario malformato, sovrapposizioni attive e coppie stesso turno, senza esportare ID o dati;
5. conferma del ruolo del trigger Importa: `gpg_test_integrita` può riscrivere/creare righe o sollevare errori?

Regola desiderata, da codificare dopo tali risposte: serializzare per utente con `pg_advisory_xact_lock`; convertire inizio/fine a istanti locali coerenti (se fine <= inizio, fine al giorno successivo); rifiutare solo l’intersezione `[inizio,fine)` tra turni lavorativi; non confrontare riposi/assenze non orarie, ammettere turni adiacenti e più turni legittimi nella stessa data. Il lock va preso anche quando si modifica/cancella e deve coprire lo stesso namespace di scrittura. Non aggiungere un unique user-data né un’exclusion su data+ora locale che rompa turni notturni. Non è sicuro produrre un trigger eseguibile senza tipi/codici e timezone ufficiali.

Il trigger `gpg_test_integrita` non va eliminato né alterato in questa preparazione. Dopo averne letto la definizione, testare INSERT/UPDATE sintetici in transazione annullata: turno diurno, notturno, adiacente, overlap, due sessioni simultanee, riposo/assenza. Confermare che i due trigger siano ordinati/compatibili e che il trigger legacy non trasformi un conflitto in duplicato. Nessuna prova deve chiamare gli endpoint Importa.

## Ordine operativo dopo il bootstrap

1. Backup logico di soli metadati/DDL e statistiche, identificazione visibile del ref staging.
2. Ricostruzione delle tabelle base mancanti da sorgente ufficiale versionata; applicare additive migration multi-turni solo dopo confronto colonne, senza cambiare calcoli stipendiali.
3. Audit/bonifica solo dei duplicati che impedirebbero l’indice 02; installare dedupe collegamenti 02/04 e trigger profilo 06, poi controllare RLS con due utenti sintetici e un estraneo.
4. Installare protezione turni serializzata solo dopo specifica semantica e test concorrente.
5. Bootstrap dual-protocol multiplayer, poi Edge Function compatibili e test su vecchio/nuovo client.
6. Aggiornare redirect Auth preservando URL esistenti; eseguire test email sintetiche.
7. Test end-to-end degli otto interventi, in particolare offline frase/PNG (locale), giochi su due dispositivi, push APNs/FCM, Watch e permessi nativi. Nessuna migrazione/deploy/build viene eseguita da questo pacchetto.

## Rollback

Prima di ciascuna fase salvare definizioni e grant prima/dopo. Le aggiunte additive si rollbackano solo se nessun client nuovo vi ha scritto. Dopo scritture v07, non cancellare tabelle/stati: sospendere ingressi, ripristinare la revisione Edge precedente compatibile e reindirizzare il vecchio client solo dopo una prova; conservare v07 per recupero. Non ripristinare `stato_partita` pubblico con mani/carte leggibili. Per trigger turni, disabilitare/rimuovere solo il trigger nuovo dopo avere bloccato nuove scritture e verificato che il vincolo non sia richiesto per proteggere dati già creati; lasciare invariato `gpg_test_integrita`. Per ogni rollback di policy, testare prima accesso proprietario e negazione estraneo.

## Informazioni da richiedere (lettura soltanto)

Dal SQL Editor del progetto `ilmhjsrxhnishnbocrnm`: output del file `supabase/collaudo/00-raccolta-schema-sola-lettura.sql`, incluse definizioni dei corpi funzione. Dal proprietario della release: versione/tag iOS/Android effettivamente distribuito e sorgenti/migrazioni che hanno creato schema base, RPC legacy giochi e registrazione push. Dalla Dashboard test: allowlist Auth, identificativi/versioni delle Edge Functions, impostazioni push senza segreti, e conferma delle publication Realtime. Per la sola regola turni, il proprietario del prodotto deve confermare timezone e codici semantici per assenze/riposi se non derivabili dallo schema e dai client ufficiali.
