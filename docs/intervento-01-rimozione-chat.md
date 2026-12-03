# Intervento 01 Rimozione della chat

## Base delle release

Le ultime build EAS completate con profilo `production` e distribuzione `STORE` riportano entrambe il commit `ed31272b6302c961df279789505f0119e3e191f7` dell’app `com.vigilanzagpg.app`. Il branch locale che punta direttamente a quel commit è `recovery/base-completa-20261107`. I metadati EAS attestano il commit dell’archivio e la configurazione di distribuzione. L’effettiva pubblicazione e il branch usato al momento dell’upload richiedono riscontri distinti.

| Piattaforma | Versione e build | Build EAS |
| --- | --- | --- |
| iOS e iPadOS | 1.0.4 (83) | [50496423](https://expo.dev/accounts/celest16/projects/Vigilanza-gpg/builds/50496423-7533-4822-b575-df998ca45bd3) |
| Android | 1.0.4 (10) | [f7d4ee24](https://expo.dev/accounts/celest16/projects/Vigilanza-gpg/builds/f7d4ee24-363c-42e4-98b9-519858f95462) |

Il branch `intervento/01-rimozione-chat` parte da questo commit comune. Gli APK del profilo `emanuele` sono build interne.

## Disattivazione delle push lato server

Il client precedente invocava l’Edge Function Supabase condivisa `send-push` con `{ tipo: 'messaggio', id }`. Il payload di ritorno gestito dal client aveva `data.tipo = 'chat'`. La base Git contiene i chiamanti e non contiene il sorgente distribuito di `send-push`.

1. Recuperare la revisione distribuita e verificare se webhook, trigger o job accodano push per `messaggi` attraverso altri percorsi. Identificare i produttori dal tipo di evento o dal ramo che legge la tabella, senza esaminare il contenuto delle conversazioni.
2. Applicare la guardia seguente al dispatch autenticato della funzione in staging, prima della lettura della riga, della selezione dei token e dell’invio a Expo. Confermare gli eventuali alias effettivamente accettati e riutilizzare gli header CORS e il formato di risposta della funzione esistente.
3. Provare chiamate dei vecchi client con tipo `messaggio` e verificare zero invii. Provare consegne, inviti e turni multiplayer e ogni altro tipo operativo esistente. Se esiste un produttore alternativo, fermare il solo ramo privato e sopprimere selettivamente le relative notifiche ancora in coda.
4. Promuovere la revisione verificata con autorizzazione separata. Conservare il sorgente distribuito precedente e le configurazioni necessarie al ripristino.

```ts
if (tipo === 'messaggio' || tipo === 'chat') {
  return new Response(null, { status: 204, headers: corsHeaders });
}
```

Le notifiche riconoscibili già consegnate vengono rimosse sul dispositivo all’apertura e al ritorno in primo piano. Con l’app in background o chiusa, il sistema operativo può mostrare nuove push prima che il client possa intervenire, fino alla disattivazione del produttore server. Il filtro conserva le push operative e i token condivisi. Il badge dell’icona di iOS è un valore aggregato e il client non può sottrarre con certezza la sola componente storica della chat.

Le consegne strutturate restano su `consegne_servizio`. Il vecchio Centro Notifiche classificava anche righe di `messaggi` come consegne in base a un prefisso nel testo libero. Se esistono consegne storiche con quel solo formato, verificarne la provenienza e pianificarne l’eventuale recupero come consegne strutturate in un intervento autorizzato. Il solo prefisso non distingue una consegna da un messaggio privato. Tabelle, righe e conversazioni storiche restano disponibili per eventuale verifica autorizzata.

Al prossimo aggiornamento della scheda App Store, rimuovere dalla descrizione la voce dedicata alla chat. [Scheda App Store](https://apps.apple.com/it/app/vigilanza-gpg/id6803138686)
