# Intervento 01 Rimozione della chat

## Base delle release

Le ultime build EAS completate con profilo `production` e distribuzione `STORE` riportano entrambe il commit `ed31272b6302c961df279789505f0119e3e191f7` dell’app `com.vigilanzagpg.app`. Il branch locale che punta direttamente a quel commit è `recovery/base-completa-20261107`. I metadati EAS attestano il commit dell’archivio e la configurazione di distribuzione. L’effettiva pubblicazione e il branch usato al momento dell’upload richiedono riscontri distinti.

| Piattaforma | Versione e build | Build EAS |
| --- | --- | --- |
| iOS e iPadOS | 1.0.4 (83) | [50496423](https://expo.dev/accounts/celest16/projects/Vigilanza-gpg/builds/50496423-7533-4822-b575-df998ca45bd3) |
| Android | 1.0.4 (10) | [f7d4ee24](https://expo.dev/accounts/celest16/projects/Vigilanza-gpg/builds/f7d4ee24-363c-42e4-98b9-519858f95462) |

Il branch `intervento/01-rimozione-chat` parte da questo commit comune. Gli APK del profilo `emanuele` sono build interne.

## Disattivazione delle push lato server

Il client precedente invocava `send-push` con `{ tipo: 'messaggio', id }`. La funzione inviava un payload con `data.tipo = 'chat'`. Il sorgente candidato in `supabase/functions/send-push/index.ts` deriva dalla copia locale `vigilanza-ios-integrata`, identica alle copie di verifica iOS e Android. Il file originale ha SHA-256 `5f3c79ab102922cb751538e599e6491a6163eb127cfe7942589b7c34091f35b0`.

La funzione preserva l’autenticazione. Per i tipi privati risponde con `{ success: true, inviate: 0 }` prima di interrogare tabelle, leggere token o contattare Expo. Il ramo che leggeva `messaggi` e costruiva la push privata è rimosso. I flussi per consegne, inviti e turni multiplayer mantengono le stesse verifiche e lo stesso formato di invio. `node scripts/test-send-push.cjs` verifica il gestore con Supabase ed Expo simulati.

Prima della produzione:

1. Confrontare il sorgente recuperato con la revisione distribuita di `send-push`. Integrare la rimozione sulla revisione distribuita se contiene modifiche operative successive. Controllare anche webhook, trigger e job per eventuali percorsi separati. La copia storica contiene uno schema sperimentale di coda con il tipo `messaggio_privato`. Verificarne l’eventuale attivazione e, se presente, fermare soltanto la produzione e l’invio di eventi privati, conservando i record.
2. Verificare in staging che i vecchi client generino zero invii privati e che consegne, inviti, turni multiplayer ed eventuali altri invii operativi continuino a funzionare.
3. Distribuire il backend con autorizzazione separata e conservare la revisione precedente per il ripristino.

Le notifiche riconoscibili già consegnate vengono rimosse sul dispositivo all’apertura e al ritorno in primo piano. Con l’app in background o chiusa, il sistema operativo può mostrare nuove push prima che il client possa intervenire, fino alla disattivazione del produttore server. Il filtro conserva le push operative e i token condivisi. Il badge dell’icona di iOS è un valore aggregato e il client non può sottrarre con certezza la sola componente storica della chat.

Le consegne strutturate restano su `consegne_servizio`. Il vecchio Centro Notifiche classificava anche righe di `messaggi` come consegne in base a un prefisso nel testo libero. Se esistono consegne storiche con quel solo formato, verificarne la provenienza e pianificarne l’eventuale recupero come consegne strutturate in un intervento autorizzato. Il solo prefisso non distingue una consegna da un messaggio privato. Tabelle, righe e conversazioni storiche restano disponibili per eventuale verifica autorizzata.

Al prossimo aggiornamento della scheda App Store, rimuovere dalla descrizione la voce dedicata alla chat. [Scheda App Store](https://apps.apple.com/it/app/vigilanza-gpg/id6803138686)
