# Italpol livello 4 — agosto e settembre 2026

Fonte degli importi: trascrizione fornita dall'utente nella richiesta corrente. Nessun originale PDF o immagine disponibile nel repository. Non è una configurazione fiscale approvata. I dati di controllo sono in `italpol-2026.cjs`; le funzioni già esistenti in `core/retribuzione.cjs` sono state estese senza toccare le ore o i turni.

## Agosto: inventario delle righe

| Voce | Natura | Importo | Origine per una futura previsione |
|---|---|---:|---|
| Base | Competenza | 1.468,88 | Profilo mensile |
| Extra 30% | Competenza | 734,24 | Calendario con regola di liquidazione ancora da confermare |
| Extra/festivo 35% | Competenza | 80,24 | Calendario con causale e cumulo da confermare |
| Extra 40% | Competenza | 11,89 | Calendario con causale e cumulo da confermare |
| Domenicale | Competenza | 24,85 | Calendario e tariffa |
| Piantonamento diurno | Competenza | 8,45 | Calendario e tipo di servizio |
| Compensativa | Competenza | 24,18 | Calendario e requisiti del servizio |
| Piantonamento notturno | Competenza | 54,34 | Calendario e tipo di servizio |
| Arretrati | Competenza | 225,03 | Occasionale, non proiettare ogni mese |
| Control room | Competenza | 30,00 | Calendario solo se il servizio è identificato |
| Imponibile IRPEF | Base fiscale, non denaro aggiuntivo | 2.173,67 | Richiede natura fiscale delle singole righe |
| IRPEF lorda | Imposta prima dei crediti, non seconda trattenuta | 499,94 | Metodo fiscale personale |
| Detrazione lavoro | Credito contro IRPEF | 190,97 | Giorni/reddito annuo personale |
| Ulteriore detrazione | Credito contro IRPEF | 84,93 | Giorni/reddito annuo personale |
| IRPEF netta | Trattenuta | 224,04 | 499,94 − 190,97 − 84,93 |
| Sostitutiva rinnovi | Trattenuta distinta | 6,32 | Occasionali/regime da documentare |
| IVS | Trattenuta | 234,35 | Base e aliquota da documentare |
| CIGS | Trattenuta | 7,65 | Base e aliquota da documentare |
| FIS | Trattenuta | 6,80 | Base e aliquota da documentare |
| Arrotondamento finale | Rettifica netta documentata | +0,33 | Non è una voce lorda né una costante futura |

Competenze ricostruite: **2.662,10**, scarto lordo zero. Trattenute elencate: **479,16**, contro il totale **529,43**: mancano **50,27**. Il saldo delle sole righe elencate, incluso l'arrotondamento, è **2.183,27**: è un saldo incompleto, non una stima. Usando il totale trattenute documentato, la riconciliazione dà **2.133,00**. Il netto reale non entra come input del calcolo dettagliato.

L'IRPEF lorda è aritmeticamente compatibile con il 23% di 2.173,67, ma questo non documenta il metodo annuale/progressivo del sostituto. I contributi elencati sommano 248,80. Competenze meno tali contributi = 2.413,30; rimangono **239,63** da spiegare per arrivare all'imponibile ordinario di 2.173,67. Non si assegna automaticamente questa differenza agli arretrati di 225,03, né si presume imponibile sostitutivo o contributivo uguale al lordo.

## Settembre: inventario delle righe

| Voce | Natura | Importo |
|---|---|---:|
| Paga base mensile | Riferimento informativo, già suddiviso nelle due righe seguenti | 1.468,88 |
| Retribuzione lavorata | Competenza | 621,45 |
| Ferie godute | Competenza per assenza retribuita | 847,43 |
| Congedo parentale | Trattenuta per assenza | 56,50 |
| Congedo INPS 30% | Competenza per assenza | 19,89 |
| Extra 30%, 17 ore | Competenza | 187,64 |
| Domenicale | Competenza | 8,52 |
| Piantonamento diurno | Competenza | 3,90 |
| Compensativa | Competenza | 11,16 |
| Piantonamento notturno | Competenza | 12,54 |
| Control room | Competenza | 10,00 |
| Arrotondamento finale | Rettifica netta documentata | +0,17 |

621,45 + 847,43 = **1.468,88**: sommare nuovamente la base raddoppierebbe la retribuzione ordinaria. Le competenze sommano **1.722,53**, scarto lordo zero. Non si sottraggono i 56,50 dalle competenze per poi sottrarli una seconda volta con le trattenute. Se, come suggeriscono i totali, il congedo è compreso nei 288,70, le altre trattenute da documentare sono **232,20**. Imponibili, IRPEF, crediti, contributi e altre trattenute di settembre non sono stati forniti. Dai totali: 1.722,53 − 288,70 + 0,17 = **1.434,00**. È una riconciliazione, non una previsione del motore.

## Quantità e significato contrattuale

Le tariffe comunicate sono compatibili, arrotondate a cinque decimali, con 1.468,88 / 173 × 1,30, × 1,35 e × 1,40. La documentazione contrattuale pubblica è disponibile presso [ASSIV](https://www.assiv.it/ccnl/) e [FILCAMS, accordo 2023–2026](https://www.filcams.cgil.it/article/vigilanza_privata/vigilanza_privata_e_servizi_di_sicurezza_2023_2026). La compatibilità numerica non attesta quale regola aziendale attribuisce ogni turno alle tre causali: la sola percentuale 35% non identifica univocamente il tipo di lavoro. Non si abilita un profilo per tutte le aziende o tutti i CCNL.

66,52 × 11,03783 = 734,2364516 → **734,24**. L'interpretazione come 66 ore e 52 minuti darebbe **738,06**, quindi è incompatibile con quantità, tariffa e importo comunicati. Il formato dimostrato per la moltiplicazione è decimale; resta da documentare la provenienza delle ore liquidate e l'eventuale arrotondamento delle quantità stampate.

**74,52** è la somma decimale delle tre righe (66,52 + 7 + 1). Non è stata fornita la sua etichetta originale come campo autonomo del cedolino. Non si converte in 74 ore e 52 minuti, né si sostituisce alle **67,5** ore extra del calendario. Lo scarto di **7,02 ore liquidate** richiede prospetto presenze/liquidazione e regole di competenza, cumulo e festività. Il calendario storico continua a produrre 26 turni, 249,5 ore e 67,5 extra.

## Dati esatti ancora necessari

- Agosto: righe delle altre trattenute per 50,27; imponibili e aliquote IVS/CIGS/FIS, basi della sostitutiva e regimi delle singole competenze che spiegano il passaggio al reddito ordinario IRPEF.
- Settembre: imponibili, contributi, IRPEF lorda e netta, detrazioni, addizionali e altre trattenute; conferma dell'inclusione dei 56,50 nel totale 288,70; giorni/base di calcolo delle assenze e prestazione INPS.
- Previsione ripetibile: CCNL/codice/versione effettivi e regole aziendali Italpol; collegamento presenze→ore liquidate (66,52 e 74,52); criteri delle indennità e control room; presenze di settembre; redditi progressivi/annui previsti, giorni fiscali e conguagli. Nessuno di questi dati viene ricavato dal netto reale.

Il modello fiscale ordinario preesistente resta disponibile per configurazioni esplicite; i due inventari qui forniti non ne completano i parametri. Nessun nuovo netto predittivo validato, nessuna attivazione automatica. Nessuna modifica a Supabase o build.
