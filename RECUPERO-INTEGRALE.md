# Vigilanza GPG — base integrata del 7 novembre 2026

Branch locale: `recovery/base-completa-20261107`. Base Git: `d24ca299380d97d7fa6cb4486eebaad8006df699`, discendente di `ee879ec`. Il connettore GitHub ha confermato che il branch remoto `fix/aggiornamento-ufficiale-gpg` coincide con questo SHA all'inizio del recupero.

Gli originali non sono stati modificati. Stato Git iniziale, diff binari, file non tracciati, reflog e riferimenti sono salvati nella directory adiacente `source-00` … `source-10`; le modifiche ufficiali non committate sono conservate anche in `../official-working`. Sono presenti undici checkout/worktree Git, incluse tutte e tre le copie richieste. Il vecchio worktree `/tmp/vigilanza-blocco1a-multiplayer-push` risulta assente: il commit è comunque disponibile. Le copie senza Git e le patch sono censite in `docs/recovery/available-copies.json` e `available-patches.json`. Nessun reset, clean, force push, cancellazione di branch o merge su main.

## Matrice di recupero

Il riferimento di codice precedente è il checkout ufficiale trovato all'avvio. Non è disponibile l'IPA della build 81: non è stato eseguito un confronto forense o visivo del suo binario.

| Area / stato precedente | Sorgente recuperata | File principali integrati | Verifica e limite |
| --- | --- | --- | --- |
| Home monolitica precedente, senza percorso moderno | Copia iOS reale, comprensiva degli aggiornamenti privati | `App.js`, `HomeScreen.js`, `HomeArtwork.js`, `ElectricConnections.js`, `homeElectric.js`, `homeModel.js` | JSX reale, navigazione, riepiloghi, anelli controrotanti, glow, energia/Reduce Motion e sospensione in background testati con runtime simulato; resa iPhone da collaudare |
| Tavolozza assente dal percorso ufficiale | Copia iOS reale e test colori Android | `temi.js`, `preferenzeAspetto.js`, `AspettoColoriScreen.js`, `AppearanceScreen.tsx`, `ThemeEffects.tsx`, `index.js` | Salvataggio, nuova istanza, errori storage, anteprima/annullamento, preset e colori manuali; nessuna migrazione distruttiva |
| Calendario ufficiale alternativo | Calendario compatto iOS più recente, correzioni ufficiali `ee879ec` | `CalendarScreen.js`, `calendarioLayout.js`, `calendarioVista.js`, `coloriCalendario.js`, `App.js`, `turniRapidiOperazioni.js`, `turniApi.js` | Frecce/swipe, più servizi, sovrapposizioni, tap immediato, configurazione modelli e cancellazione condizionata. HTTP locale con archivio su disco e riapertura; nessuna scrittura remota |
| Chat precedente nell'ufficiale; rimossa nelle copie private | Inversione mirata del commit `2978721` sulla copia iOS recente | `App.js`, `chatApi.js`, `ChatConversationActions.js`, `chatPersonaliUiModel.js`, `SocialScreen.tsx`, `socialOptions.ts`, `HomeScreen.js` | Chat/lista/navigazione e privacy recuperate; conversazioni e relazioni non modificate. Archivio e azioni personali ancora sperimentali rimangono disabilitati, senza introdurre schemi backend |
| Condivisioni con presentazione precedente | Miglioramenti Android del 3 novembre | `TurniCondivisiView.js`, `turniCondivisiPresentazione.js`, `turniCondivisiModel.js` | Notti su due date, postazioni, riposi e contatori; duplicati eliminati dalla sola presentazione per identità del record. ID diversi con stessi orari conservati; ID mancanti distinti per condivisione. Nessuna eliminazione nel database |
| Push non incluso tra le dipendenze ufficiali | Client push precedente alla rimozione chat | `pushNotifications.js`, `app.json`, `package.json`, lockfile | Client e plugin ripristinati, nessuna soppressione delle notifiche chat. Consegna APNs/FCM, permessi, token e backend non collaudati |
| Scopa/Briscola con miglioramenti privati mancanti | Copia iOS aggiornata al 4 novembre | `games/ScopaGame.js`, `ScopaPlayLayout.js`, `BriscolaGame.js`, `BriscolaPlayLayout.js` | Logica, riepiloghi, geometria, pagine carte, timer e callback testati; partite native/online reali da collaudare |
| Space Patrol e feedback corretti in `ee879ec` | Correzioni ufficiali preservate | `games/SpacePatrolGame.js`, `spacePatrolEngine.js`, `FeedbackScreen.js`, `App.js` | Trascinamento continuo e motore a frame, collisioni e compositore email preservati; nessuna email inviata |
| Block: layout responsive iOS e timer sicuri Android presenti in copie differenti | Merge a tre vie con baseline della patch crash | `games/BlockGame.js`, `games/useMinigameLifecycle.js` | Conservati insieme layout misurato e gestione timer, pressioni prolungate, record e riavvio. Test di geometria e comportamento |
| Altri minigiochi / Indietro | Giochi iOS più hook Android e correzione riferimenti mancanti | `App.js`, `games/PongGame.js`, `games/useMinigameLifecycle.js` | 18 destinazioni locali, uscite ripetute, rientri, palette, callback obsolete, cleanup e StrictMode. Nessuna garanzia assoluta di assenza crash su hardware non provato |
| Strumenti, rapporti, consegne, agenda, profili, foto, login | Copia iOS reale e cronologia delle funzioni già integrate | `App.js`, `AgendaPersonaleModal.js`, `agendaPersonale.js`, `postazioniMedia.js`, `profiliApi.js`, `profiloUtente.js`, `LoginScreen.js`, schermate impostazioni | Test di adapter/archivi e navigazione pertinenti; foto locali permanenti conservate. Permessi, storage remoto e riavvio fisico ancora da verificare |
| Apple Watch | Target ufficiali conservati e `watchTurni.js` della copia recente | `targets/watch`, `targets/watch-widget`, `watchTurni.js`, `runtimeMode.js`, `react-native.config.js` | Target identici alla cronologia Watch disponibile; bridge abilitato su iOS, escluso su Android. Selezione prossimo turno testata; nessun Xcode, firma o dispositivo Watch verificato |
| Stipendio legacy operativo | Sorgente ufficiale non committata e implementazioni private consolidate | `stipendioCalcoli.js`, `App.js`, moduli fiduciari/ore/straordinari | GPG 2.0 non importato nell'App; formule legacy e chiavi configurazione conservate. Test ore, notti, festivi, extra e persistenza locale |
| GPG 2.0 futuro | `d24ca29` più lavoro ufficiale non committato salvato | `experimental/gpg-v2/**` | Conservato separatamente; suite fiscale isolata. Nessuna attivazione o correzione artificiale del netto operativo |
| Importa turni da documenti | Cronologia `feature/importa-turni-recupero` conservata come riferimento Git | Nessun collegamento aggiunto | Esperimento escluso dal runtime e dal bundle. Nessuna sua migrazione/plugin nativo trasferita |

## Riproducibilità e limiti

Eseguire `npm run typecheck`, `npm run test:recovery` e `npm run test:recovery:release`. Quest'ultimo avvia esclusivamente un server HTTP locale con dati sintetici; un sandbox che vieta porte locali richiede un'esecuzione autorizzata fuori dal sandbox. I log e i risultati sono in `verification/recovery/`.

Il lockfile è stato verificato con `npm install --package-lock-only --ignore-scripts --offline` in una directory isolata, senza toccare le dipendenze degli originali. Per i test è stata riutilizzata una directory `node_modules` preesistente tramite collegamento locale, non inclusa in Git.

Gli export Metro/Hermes sono verifiche locali di compilazione JavaScript e asset, con chiave pubblica fittizia e senza eseguire l'app contro produzione. Non sono IPA/APK, non sono distribuibili come aggiornamento operativo e non certificano plugin nativi, provisioning o resa visiva. L'identità ufficiale è `com.vigilanzagpg.app`, versione `1.0.4`; il numero della prossima build non è stato prenotato né incrementato su EAS.

La verifica visiva automatizzata non è disponibile nell'ambiente attuale: Chrome/Chromium e Playwright non sono installati; il tentativo Playwright ha confermato il pacchetto mancante. Nessun confronto visivo è stato dichiarato superato. Occorre il collaudo reale iPhone/Android per Home, giochi, salvataggio/riapertura autorizzati, chat, push e Watch.

La configurazione stipendiale mantiene il formato e l'archivio locale esistenti. Resta il limite già documentato delle copie private: chiave globale per installazione, senza sincronizzazione multi-dispositivo né isolamento per account dimostrato. Non viene introdotta una migrazione automatica che possa assegnare dati al proprietario sbagliato.

Non recuperabile da questa sessione: una prova visiva della build 81, implementazioni private ulteriori non presenti negli archivi censiti, la prova del funzionamento dei servizi remoti o delle credenziali native. Le funzioni già esistenti non sono dichiarate corrette solo perché compilano.

Nessuna build EAS, submit Apple, pubblicazione, migrazione SQL o modifica a Supabase di produzione. Il branch è locale: nessun push o merge remoto è stato eseguito.

## Esito finale registrato

- 42/42 suite di recupero superate; 4/4 verifiche release/HTTP locale superate. Le 347 verifiche GPG 2.0 incluse sono esclusivamente sperimentali. La fixture fiduciari è stata recuperata dalla stessa copia dei moduli prima di rieseguire l'unica suite inizialmente fallita.
- TypeScript superato. Lockfile verificato offline in directory isolata.
- Export Hermes iOS e Android completati. Le mappe dei bundle confermano che le sorgenti principali corrispondono esattamente al checkout e che gli esperimenti GPG 2.0/Importa turni non sono presenti. Impronte e percorsi in `verification/recovery/bundle-ios.json` e `bundle-android.json`.
- Le undici sorgenti originali mantengono SHA, stato Git e diff tracciato iniziali: `verification/recovery/originals-preserved.json`.
- Stato macchina della consegna: `verification/recovery/delivery-status.json`. Pronta per collaudo sui dispositivi; pubblicazione e build nativa non autorizzate né eseguite.
- Le suite storiche specifiche delle copie private, compreso il test che imponeva la rimozione della chat, sono conservate per provenienza ma non sono criteri di accettazione della versione ufficiale. I test di recupero verificano invece la chat presente.
