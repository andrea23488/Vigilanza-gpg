import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  BackHandler,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { caricaColleghi } from '../colleghiApi';
import NapoletanaCard from './NapoletanaCard';
import { creaSessioneDiagnostica, diagnosticaMultiplayer, erroreMultiplayer, testoDiagnosticoMultiplayer, verificaPartitaMultiplayer } from './multiplayerDiagnostics';
import {
  annullaSfidaGioco,
  caricaPartitaGioco,
  caricaPartiteGioco,
  creaSfidaGioco,
  inizializzaStatoPartitaGioco,
  mioUserIdGioco,
  rispondiSfidaGioco,
  salvaStatoPartitaGioco,
  sottoscriviPartitaGioco,
} from '../giochiMultiplayerApi';
import {
  creaStatoBriscolaOnline,
  creaStatoScopaOnline,
  giocaBriscolaOnline,
  giocaScopaOnline,
  opzioniScopaOnline,
} from './giochiOnlineEngine';

function nomeCollega(c) {
  const p = c?.profilo || {};
  return (
    [p.nome, p.cognome].filter(Boolean).join(' ') ||
    c?.nome_completo ||
    c?.nome ||
    'Collega'
  );
}

function altroId(partita, mioId) {
  if (!partita || !mioId) return null;
  return String(partita.sfidante_id) === String(mioId)
    ? partita.sfidato_id
    : partita.sfidante_id;
}

export default function GiocoColleghiScreen({
  gioco,
  onBack,
  partitaInizialeId = null,
}) {
  const [colleghi, setColleghi] = useState([]);
  const [diagnostica, setDiagnostica] = useState(null);
  const [scritturaIncerta, setScritturaIncerta] = useState(false);
  const [pronto, setPronto] = useState(false);
  const richiesteRef = useRef(null);
  const incertoRef = useRef(false);
  const vivoRef = useRef(true);
  const generazioneRef = useRef(0);
  const occupatoRef = useRef(false);
  const stopRef = useRef(null);
  const [mioId, setMioId] = useState(null);
  const [partite, setPartite] = useState([]);
  const [partita, setPartita] = useState(null);
  const [loading, setLoading] = useState(true);
  const [azione, setAzione] = useState(false);
  const [cartaScopa, setCartaScopa] = useState(null);
  const [opzioniScopa, setOpzioniScopa] = useState([]);

  const titolo = gioco === 'scopa' ? 'Scopa' : 'Briscola';
  const colore = gioco === 'scopa' ? '#7BE0A3' : '#79B7FF';

  const colleghiDisponibili = useMemo(
    () =>
      (Array.isArray(colleghi) ? colleghi : []).filter(
        (c) => c?.stato === 'accettato' && c?.altro_user_id
      ),
    [colleghi]
  );

  function mostraDiagnostica(fase, error, titolo = null) {
    if (!vivoRef.current) return;
    const d = diagnosticaMultiplayer(fase, error);
    if (d.categoria === 'ANNULLATO') return;
    if (d.incerto) { incertoRef.current = true; setScritturaIncerta(true); }
    setDiagnostica(precedente => !titolo && precedente && precedente.fase !== 'REALTIME' ? precedente : d);
    if (titolo) Alert.alert(titolo, testoDiagnosticoMultiplayer(d));
  }

  function richiesta(fase, operazione, scrittura = false) {
    if (scrittura && incertoRef.current) return Promise.reject(erroreMultiplayer(fase, 'INCERTO'));
    if (!richiesteRef.current || !vivoRef.current) return Promise.reject(erroreMultiplayer(fase, 'ANNULLATO'));
    return richiesteRef.current.run(fase, operazione, { scrittura });
  }

  function esciSala() {
    if (!vivoRef.current) return;
    vivoRef.current = false;
    generazioneRef.current += 1;
    richiesteRef.current?.close();
    stopRef.current?.();
    stopRef.current = null;
    onBack?.();
  }

  async function aggiornaPartite(apriId = partita?.id) {
    const generazione = generazioneRef.current;
    const valida = () => vivoRef.current && generazione === generazioneRef.current;
    const lista = await richiesta('PARTITE', async () => {
      const rows = await caricaPartiteGioco();
      if (!Array.isArray(rows)) throw erroreMultiplayer('PARTITE', 'FORMATO');
      return rows;
    });
    if (!valida()) return;
    setPartite(lista.filter((p) => p.gioco === gioco));

    const idDaAprire = apriId;
    if (idDaAprire) {
      const aggiornata =
        lista.find((p) => String(p.id) === String(idDaAprire)) ||
        (await richiesta('PARTITA', () => caricaPartitaGioco(idDaAprire)));
      if (valida() && aggiornata) setPartita(aggiornata);
    }
  }

  useEffect(() => {
    let vivo = true;
    vivoRef.current = true;
    const richieste = creaSessioneDiagnostica();
    richiesteRef.current = richieste;
    setPronto(false);
    setDiagnostica(null);
    setLoading(true);

    (async () => {
      try {
        const id = await richiesta('AUTH', async () => {
          const userId = await mioUserIdGioco();
          if (typeof userId !== 'string' || !userId.trim()) throw erroreMultiplayer('AUTH', 'AUTENTICAZIONE');
          return userId;
        });
        const [listaColleghi, lista] = await Promise.all([
          richiesta('COLLEGHI', async () => {
            const rows = await caricaColleghi();
            if (!Array.isArray(rows)) throw erroreMultiplayer('COLLEGHI', 'FORMATO');
            return rows;
          }),
          richiesta('PARTITE', async () => {
            const rows = await caricaPartiteGioco();
            if (!Array.isArray(rows)) throw erroreMultiplayer('PARTITE', 'FORMATO');
            return rows;
          }),
        ]);
        if (!vivo) return;
        setMioId(id);
        setColleghi(listaColleghi);
        const filtrate = lista.filter((p) => p.gioco === gioco);
        setPartite(filtrate);
        setPronto(true);

        if (partitaInizialeId) {
          const iniziale =
            filtrate.find(
              (p) => String(p.id) === String(partitaInizialeId)
            ) || (await richiesta('PARTITA', () => caricaPartitaGioco(partitaInizialeId)));

          if (vivo && iniziale?.gioco === gioco) {
            setPartita(iniziale);
          }
        }
      } catch (e) {
        if (vivo) mostraDiagnostica('PARTITE', e, 'Multiplayer non disponibile');
      } finally {
        if (vivo) setLoading(false);
      }
    })();

    return () => {
      vivo = false;
      richieste.close();
      vivoRef.current = false;
      generazioneRef.current += 1;
      stopRef.current?.();
      stopRef.current = null;
    };
  }, [gioco, partitaInizialeId]);

  useEffect(() => {
    if (!partita?.id) return undefined;
    let attivo = true;
    const generazione = generazioneRef.current;
    const valida = () => attivo && vivoRef.current && generazione === generazioneRef.current;
    let ready, fail;
    const collegata = new Promise((resolve, reject) => { ready = resolve; fail = reject; });
    void collegata.catch(() => {});
    const attesa = creaSessioneDiagnostica();
    void attesa.run('REALTIME', () => collegata).catch(error => {
      if (valida()) mostraDiagnostica('REALTIME', error);
    });
    let stop = () => {};
    try {
      stop = sottoscriviPartitaGioco(partita.id, nuova => {
        if (!valida()) return;
        setPartita(nuova);
        setPartite(prev => prev.some(p => p.id === nuova.id)
          ? prev.map(p => p.id === nuova.id ? nuova : p) : [nuova, ...prev]);
      }, error => {
        fail(error);
        if (valida()) mostraDiagnostica('REALTIME', error);
      }, status => {
        if (status === 'CLOSED' && valida()) mostraDiagnostica('REALTIME', erroreMultiplayer('REALTIME', 'REALTIME'));
        if (status === 'SUBSCRIBED') {
          ready();
          if (valida()) setDiagnostica(d => d?.fase === 'REALTIME' ? null : d);
        }
      });
    } catch (error) { fail(error); }
    const chiudi = () => {
      if (!attivo) return;
      attivo = false; attesa.close();
      try { stop(); } catch (error) { if (vivoRef.current) mostraDiagnostica('REALTIME', error); }
    };
    stopRef.current = chiudi;
    return () => { chiudi(); if (stopRef.current === chiudi) stopRef.current = null; };
  }, [partita?.id]);

  useEffect(() => {
    if (!partita?.id || partita.stato !== 'in_corso' || partita.stato_partita?.inizializzato) return undefined;
    let attivo = true;
    const attesa = creaSessioneDiagnostica();
    void attesa.run('INIZIALIZZA', () => new Promise(() => {})).catch(error => {
      if (attivo && vivoRef.current) setDiagnostica(d => d || diagnosticaMultiplayer('INIZIALIZZA', error));
    });
    return () => { attivo = false; attesa.close(); };
  }, [partita?.id, partita?.stato, partita?.stato_partita?.inizializzato]);

  useEffect(() => {
    if (
      !partita ||
      partita.stato !== 'in_corso' ||
      partita.stato_partita?.inizializzato ||
      !mioId ||
      String(partita.turno_user_id) !== String(mioId) ||
      String(partita.sfidante_id) !== String(mioId) || incertoRef.current
    ) {
      return;
    }

    let annullato = false;

    (async () => {
      try {
        const stato =
          gioco === 'scopa'
            ? creaStatoScopaOnline(
                partita.sfidante_id,
                partita.sfidato_id
              )
            : creaStatoBriscolaOnline(
                partita.sfidante_id,
                partita.sfidato_id
              );

        const nuova = await richiesta('INIZIALIZZA', async () => verificaPartitaMultiplayer(await inizializzaStatoPartitaGioco({
          partitaId: partita.id,
          versione: partita.versione,
          statoPartita: stato,
          turnoUserId: partita.sfidante_id,
        }), 'INIZIALIZZA', gioco, { id: partita.id }), true);

        if (!annullato) setPartita(nuova);
      } catch (e) {
        if (!annullato) {
          mostraDiagnostica('INIZIALIZZA', e);
          await aggiornaPartite(partita.id).catch(error => mostraDiagnostica('PARTITA', error));
        }
      }
    })();

    return () => {
      annullato = true;
    };
  }, [
    partita?.id,
    partita?.stato,
    partita?.versione,
    partita?.stato_partita?.inizializzato,
    mioId,
    gioco,
  ]);

  const avversario = useMemo(() => {
    const id = altroId(partita, mioId);
    return (
      colleghiDisponibili.find(
        (c) => String(c.altro_user_id) === String(id)
      ) || null
    );
  }, [partita, mioId, colleghiDisponibili]);

  const stato = partita?.stato_partita || {};
  const eMioTurno =
    partita?.stato === 'in_corso' && !scritturaIncerta &&
    String(partita?.turno_user_id) === String(mioId);

  async function sfida(collega) {
    if (occupatoRef.current || !pronto || incertoRef.current) return;
    occupatoRef.current = true;
    let confermata = false;
    const generazione = generazioneRef.current;
    try {
      setAzione(true);
      const nuova = await richiesta('CREA', async () => verificaPartitaMultiplayer(await creaSfidaGioco(
        gioco, collega.altro_user_id
      ), 'CREA', gioco, { sfidante_id: mioId, sfidato_id: collega.altro_user_id }), true);
      if (!vivoRef.current || generazione !== generazioneRef.current) return;
      confermata = true;
      setPartita(nuova);
      await aggiornaPartite(nuova.id);
    } catch (e) {
      mostraDiagnostica('CREA', e, confermata ? 'Sfida confermata, elenco non aggiornato' : 'Esito della sfida');
    } finally {
      occupatoRef.current = false;
      if (vivoRef.current) setAzione(false);
    }
  }

  async function rispondi(accetta) {
    if (occupatoRef.current || incertoRef.current) return;
    occupatoRef.current = true;
    const generazione = generazioneRef.current;
    try {
      setAzione(true);
      const nuova = await richiesta('RISPOSTA', async () => verificaPartitaMultiplayer(await rispondiSfidaGioco(partita.id, accetta), 'RISPOSTA', gioco, { id: partita.id }), true);
      if (!vivoRef.current || generazione !== generazioneRef.current) return;
      setPartita(nuova);
      await aggiornaPartite(nuova.id);
    } catch (e) {
      mostraDiagnostica('RISPOSTA', e, 'Esito della risposta');
    } finally {
      occupatoRef.current = false;
      if (vivoRef.current) setAzione(false);
    }
  }

  async function annulla() {
    if (occupatoRef.current || azione) return;
    const id = partita.id;
    occupatoRef.current = true;
    setAzione(true);
    try {
      await richiesta('ANNULLA', async () => verificaPartitaMultiplayer(await annullaSfidaGioco(id), 'ANNULLA', gioco, { id }), true);
      if (vivoRef.current) tornaLobby();
    } catch (e) {
      // L'accettazione può aver vinto il lock sul server: non annullare una partita avviata.
      try {
        const corrente = await richiesta('PARTITA', () => caricaPartitaGioco(id));
        if (!vivoRef.current) return;
        if (corrente && ['annullata', 'rifiutata'].includes(corrente.stato)) {
          tornaLobby();
          return;
        }
        if (corrente) setPartita(corrente);
        if (corrente?.stato !== 'in_corso') { mostraDiagnostica('ANNULLA', e, 'Esito annullamento'); return; }
        Alert.alert(
          corrente?.stato === 'in_corso' ? 'Sfida già accettata' : 'Sfida non annullata',
          corrente?.stato === 'in_corso'
            ? 'Il collega ha accettato. La partita resta disponibile.'
            : 'Verifica lo stato prima di uscire.'
        );
      } catch {
        mostraDiagnostica('ANNULLA', e, 'Esito annullamento da verificare');
      }
    } finally {
      occupatoRef.current = false;
      if (vivoRef.current) setAzione(false);
    }
  }

  async function salvaMossa(risultato) {
    if (occupatoRef.current || incertoRef.current) return;
    occupatoRef.current = true;
    const generazione = generazioneRef.current;
    try {
      setAzione(true);
      const nuova = await richiesta('MOSSA', async () => verificaPartitaMultiplayer(await salvaStatoPartitaGioco({
        partitaId: partita.id,
        versione: partita.versione,
        statoPartita: risultato.stato,
        prossimoTurnoUserId: risultato.prossimoTurnoUserId,
        finita: risultato.finita,
        vincitoreId: risultato.vincitoreId,
      }), 'MOSSA', gioco, { id: partita.id }), true);
      if (!vivoRef.current || generazione !== generazioneRef.current) return;
      setPartita(nuova);
      setCartaScopa(null);
      setOpzioniScopa([]);
    } catch (e) {
      mostraDiagnostica('MOSSA', e, 'Esito della mossa');
      await aggiornaPartite(partita.id).catch(error => mostraDiagnostica('PARTITA', error));
    } finally {
      occupatoRef.current = false;
      if (vivoRef.current) setAzione(false);
    }
  }

  async function giocaCarta(carta) {
    if (!eMioTurno || azione) return;

    if (gioco === 'briscola') {
      try {
        await salvaMossa(
          giocaBriscolaOnline(stato, mioId, carta.id)
        );
      } catch (e) {
        mostraDiagnostica('SCELTA', e, 'Mossa non valida');
      }
      return;
    }

    try {
      const opzioni = opzioniScopaOnline(stato, mioId, carta.id);

      if (opzioni.length > 1) {
        setCartaScopa(carta);
        setOpzioniScopa(opzioni);
        return;
      }

      await salvaMossa(
        giocaScopaOnline(stato, mioId, carta.id)
      );
    } catch (e) {
      mostraDiagnostica('SCELTA', e, 'Mossa non valida');
    }
  }

  async function scegliPresa(presa) {
    if (!cartaScopa) return;

    try {
      await salvaMossa(
        giocaScopaOnline(
          stato,
          mioId,
          cartaScopa.id,
          presa.map((c) => c.id)
        )
      );
    } catch (e) {
      mostraDiagnostica('SCELTA', e, 'Presa non valida');
    }
  }

  function tornaLobby() {
    generazioneRef.current += 1;
    stopRef.current?.();
    stopRef.current = null;
    setPartita(null);
    setCartaScopa(null);
    setOpzioniScopa([]);
    aggiornaPartite(null).catch(error => mostraDiagnostica('PARTITE', error));
  }

  function indietro() {
    if (occupatoRef.current || azione) return;
    if (!partita) onBack?.();
    else if (partita.stato === 'in_attesa' && String(partita.sfidante_id) === String(mioId)) {
      void annulla();
    } else tornaLobby();
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      indietro();
      return true;
    });
    return () => subscription.remove();
  });

  const pannelloDiagnostico = <View style={{ padding: 12, gap: 8 }}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Torna alla Sala Giochi"
      onPress={esciSala} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>Torna alla Sala Giochi</Text>
    </TouchableOpacity>
    {!!diagnostica && <Text testID="multiplayer-diagnostic" selectable accessibilityLiveRegion="polite" style={{ color: '#FFFFFF' }}>
      {testoDiagnosticoMultiplayer(diagnostica)}
    </Text>}
    {scritturaIncerta && <Text style={{ color: '#FFC66D' }}>Nessun successo confermato per la richiesta incerta. Nessun nuovo invio da questa schermata.</Text>}
    {azione && <Text style={{ color: '#93A8C2' }}>Operazione in corso. Uscire non annulla una richiesta già ricevuta dal server.</Text>}
  </View>;

  if (loading) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: '#071426',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {pannelloDiagnostico}
        <ActivityIndicator color={colore} />
        <Text style={{ color: '#FFFFFF', marginTop: 12, fontWeight: '800' }}>
          Caricamento partite...
        </Text>
      </SafeAreaView>
    );
  }

  if (!partita) {
    const attive = partite.filter((p) =>
      ['in_attesa', 'in_corso'].includes(p.stato)
    );

    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#071426' }}>
        {pannelloDiagnostico}
        <ScrollView
          contentContainerStyle={{ padding: 18, paddingBottom: 60 }}
        >
          <TouchableOpacity
            onPress={indietro}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.08)',
              marginBottom: 14,
            }}
          >
            <Ionicons name="chevron-back" size={25} color="#FFFFFF" />
          </TouchableOpacity>

          <Text
            style={{
              color: colore,
              fontSize: 11,
              fontWeight: '900',
              letterSpacing: 1.2,
            }}
          >
            MULTIPLAYER ASINCRONO
          </Text>
          <Text
            style={{
              color: '#FFFFFF',
              fontSize: 29,
              fontWeight: '900',
              marginTop: 4,
            }}
          >
            {titolo} con colleghi
          </Text>
          <Text
            style={{
              color: '#93A8C2',
              fontSize: 12,
              lineHeight: 18,
              marginTop: 6,
              marginBottom: 18,
            }}
          >
            Non dovete essere online insieme: fai la tua mossa e il collega riceve una notifica quando tocca a lui.
          </Text>

          {attive.length > 0 && (
            <>
              <Text
                style={{
                  color: '#FFFFFF',
                  fontSize: 12,
                  fontWeight: '900',
                  marginBottom: 9,
                }}
              >
                PARTITE E SFIDE
              </Text>

              {attive.map((p) => {
                const idAltro = altroId(p, mioId);
                const c = colleghiDisponibili.find(
                  (x) => String(x.altro_user_id) === String(idAltro)
                );
                const incoming =
                  p.stato === 'in_attesa' &&
                  String(p.sfidato_id) === String(mioId);

                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setPartita(p)}
                    style={{
                      padding: 14,
                      borderRadius: 17,
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      borderWidth: 1,
                      borderColor: incoming
                        ? 'rgba(255,190,90,0.55)'
                        : 'rgba(120,170,255,0.25)',
                      marginBottom: 9,
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>
                      {nomeCollega(c)}
                    </Text>
                    <Text
                      style={{
                        color: incoming ? '#FFC66D' : '#94A8C3',
                        fontSize: 10,
                        marginTop: 4,
                        fontWeight: '800',
                      }}
                    >
                      {p.stato === 'in_attesa'
                        ? incoming
                          ? 'Ti ha sfidato'
                          : 'Sfida inviata'
                        : String(p.turno_user_id) === String(mioId)
                        ? 'Tocca a te'
                        : 'In attesa della mossa del collega'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </>
          )}

          <Text
            style={{
              color: '#FFFFFF',
              fontSize: 12,
              fontWeight: '900',
              marginTop: 12,
              marginBottom: 9,
            }}
          >
            SFIDA UN COLLEGA
          </Text>

          {colleghiDisponibili.length === 0 ? (
            <Text style={{ color: '#93A8C2', fontSize: 12 }}>
              {pronto ? 'Non hai ancora colleghi accettati disponibili. Codice: MP-COLLEGHI-VUOTO' : 'Lista colleghi non disponibile: consulta il messaggio diagnostico.'}
            </Text>
          ) : (
            colleghiDisponibili.map((c) => (
              <TouchableOpacity
                key={c.altro_user_id}
                disabled={azione || scritturaIncerta}
                onPress={() => sfida(c)}
                style={{
                  minHeight: 54,
                  borderRadius: 17,
                  paddingHorizontal: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: 'rgba(38,74,126,0.65)',
                  borderWidth: 1,
                  borderColor: 'rgba(120,180,255,0.28)',
                  marginBottom: 8,
                }}
              >
                <Ionicons
                  name="person-outline"
                  size={19}
                  color={colore}
                />
                <Text
                  style={{
                    color: '#FFFFFF',
                    fontSize: 12,
                    fontWeight: '900',
                    marginLeft: 10,
                    flex: 1,
                  }}
                >
                  {nomeCollega(c)}
                </Text>
                <Text style={{ color: colore, fontWeight: '900', fontSize: 10 }}>
                  SFIDA
                </Text>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  const incoming =
    partita.stato === 'in_attesa' &&
    String(partita.sfidato_id) === String(mioId);
  const outgoing =
    partita.stato === 'in_attesa' &&
    String(partita.sfidante_id) === String(mioId);

  if (partita.stato === 'in_attesa') {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: '#071426',
          padding: 18,
        }}
      >
        {pannelloDiagnostico}
        <TouchableOpacity disabled={azione || scritturaIncerta} onPress={indietro}>
          <Ionicons name="chevron-back" size={28} color="#FFFFFF" />
        </TouchableOpacity>

        <View
          style={{
            marginTop: 30,
            padding: 22,
            borderRadius: 24,
            backgroundColor: 'rgba(255,255,255,0.06)',
            borderWidth: 1,
            borderColor: 'rgba(120,170,255,0.25)',
          }}
        >
          <Text style={{ color: colore, fontSize: 11, fontWeight: '900' }}>
            SFIDA A {titolo.toUpperCase()}
          </Text>
          <Text
            style={{
              color: '#FFFFFF',
              fontSize: 24,
              fontWeight: '900',
              marginTop: 6,
            }}
          >
            {nomeCollega(avversario)}
          </Text>

          {incoming ? (
            <View style={{ marginTop: 22 }}>
              <TouchableOpacity
                disabled={azione || scritturaIncerta}
                onPress={() => rispondi(true)}
                style={{
                  minHeight: 52,
                  borderRadius: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: '#24784C',
                  marginBottom: 9,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>
                  ACCETTA SFIDA
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={azione || scritturaIncerta}
                onPress={() => rispondi(false)}
                style={{
                  minHeight: 52,
                  borderRadius: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(170,55,72,0.65)',
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>
                  RIFIUTA
                </Text>
              </TouchableOpacity>
            </View>
          ) : outgoing ? (
            <>
              <Text
                style={{
                  color: '#9DB0C4',
                  fontSize: 12,
                  lineHeight: 18,
                  marginTop: 12,
                }}
              >
                Aspettiamo che il collega accetti. Puoi chiudere l'app: la partita resterà qui.
              </Text>
              <TouchableOpacity
                disabled={azione || scritturaIncerta}
                onPress={annulla}
                style={{
                  minHeight: 50,
                  borderRadius: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(170,55,72,0.55)',
                  marginTop: 18,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>
                  ANNULLA SFIDA
                </Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      </SafeAreaView>
    );
  }

  if (['rifiutata', 'annullata'].includes(partita.stato)) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: '#071426',
          padding: 18,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {pannelloDiagnostico}
        <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '900' }}>
          Sfida {partita.stato}
        </Text>
        <TouchableOpacity onPress={tornaLobby} style={{ marginTop: 20 }}>
          <Text style={{ color: colore, fontWeight: '900' }}>
            TORNA ALLE PARTITE
          </Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (!stato?.inizializzato && partita.stato === 'in_corso') {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: '#071426',
          padding: 18,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {pannelloDiagnostico}
        {!diagnostica && <ActivityIndicator color={colore} />}
        <Text
          style={{
            color: '#FFFFFF',
            fontWeight: '900',
            marginTop: 13,
            textAlign: 'center',
          }}
        >
          {diagnostica ? 'Preparazione non completata' : 'Preparazione partita...'}
        </Text>
        <Text
          style={{
            color: '#94A8C3',
            fontSize: 11,
            marginTop: 7,
            textAlign: 'center',
          }}
        >
          {String(partita.sfidante_id) === String(mioId)
            ? 'Sto distribuendo le carte.'
            : 'Il collega deve aprire la partita per distribuire le carte.'}
        </Text>
      </SafeAreaView>
    );
  }

  const miaMano = stato?.mani?.[mioId] || [];
  const idAvversario = altroId(partita, mioId);
  const manoAvversario = stato?.mani?.[idAvversario] || [];
  const finita = partita.stato === 'finita';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#071426' }}>
        {pannelloDiagnostico}
      <ScrollView
        contentContainerStyle={{
          padding: 14,
          paddingBottom: 50,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            marginBottom: 14,
          }}
        >
          <TouchableOpacity
            onPress={tornaLobby}
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.08)',
            }}
          >
            <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <View style={{ marginLeft: 11, flex: 1 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '900' }}>
              {titolo} · {nomeCollega(avversario)}
            </Text>
            <Text
              style={{
                color: finita
                  ? '#FFD36A'
                  : eMioTurno
                  ? '#6FEA9A'
                  : '#93A8C2',
                fontSize: 10,
                fontWeight: '900',
                marginTop: 3,
              }}
            >
              {finita
                ? 'PARTITA CONCLUSA'
                : eMioTurno
                ? 'TOCCA A TE'
                : 'IN ATTESA DEL COLLEGA'}
            </Text>
          </View>
        </View>

        {finita && (
          <View
            style={{
              padding: 17,
              borderRadius: 20,
              backgroundColor: 'rgba(255,205,90,0.09)',
              borderWidth: 1,
              borderColor: 'rgba(255,205,90,0.30)',
              marginBottom: 14,
            }}
          >
            <Text
              style={{
                color: '#FFD36A',
                fontSize: 18,
                fontWeight: '900',
                textAlign: 'center',
              }}
            >
              {partita.vincitore_id
                ? String(partita.vincitore_id) === String(mioId)
                  ? '🏆 HAI VINTO'
                  : 'Partita vinta dal collega'
                : 'PAREGGIO'}
            </Text>
          </View>
        )}

        <Text
          style={{
            color: '#8EA2BB',
            fontSize: 9,
            fontWeight: '900',
            marginBottom: 7,
          }}
        >
          CARTE DEL COLLEGA · {manoAvversario.length}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'center',
            marginBottom: 18,
          }}
        >
          {manoAvversario.map((c, i) => (
            <NapoletanaCard
              key={`opp-${c.id}-${i}`}
              carta={c}
              coperta
              piccola
            />
          ))}
        </View>

        {gioco === 'scopa' ? (
          <>
            <View
              style={{
                minHeight: 160,
                borderRadius: 22,
                padding: 12,
                backgroundColor: 'rgba(20,80,53,0.52)',
                borderWidth: 1,
                borderColor: 'rgba(100,220,150,0.22)',
                marginBottom: 16,
              }}
            >
              <Text
                style={{
                  color: '#84A996',
                  fontSize: 9,
                  fontWeight: '900',
                  textAlign: 'center',
                  marginBottom: 9,
                }}
              >
                TAVOLO
              </Text>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                }}
              >
                {(stato.tavolo || []).map((c) => (
                  <NapoletanaCard key={c.id} carta={c} piccola />
                ))}
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <Text style={{ color: '#C8D5DF', fontWeight: '800' }}>
                Scope tue: {stato.scope?.[mioId] || 0}
              </Text>
              <Text style={{ color: '#C8D5DF', fontWeight: '800' }}>
                Scope collega: {stato.scope?.[idAvversario] || 0}
              </Text>
            </View>
          </>
        ) : (
          <>
            <View
              style={{
                padding: 12,
                borderRadius: 19,
                backgroundColor: 'rgba(255,255,255,0.05)',
                marginBottom: 14,
              }}
            >
              <Text
                style={{
                  color: '#90A7BE',
                  fontSize: 9,
                  fontWeight: '900',
                  marginBottom: 7,
                }}
              >
                BRISCOLA
              </Text>
              {stato.briscola ? (
                <NapoletanaCard carta={stato.briscola} piccola />
              ) : null}
            </View>

            <View
              style={{
                minHeight: 150,
                borderRadius: 22,
                padding: 13,
                backgroundColor: 'rgba(18,73,47,0.55)',
                borderWidth: 1,
                borderColor: 'rgba(83,213,133,0.25)',
                marginBottom: 14,
              }}
            >
              <Text
                style={{
                  color: '#78A188',
                  fontSize: 9,
                  fontWeight: '900',
                  textAlign: 'center',
                  marginBottom: 10,
                }}
              >
                PRESA IN CORSO
              </Text>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                }}
              >
                {(stato.tavolo || []).map((g) => (
                  <View
                    key={`${g.userId}-${g.carta.id}`}
                    style={{ alignItems: 'center', marginHorizontal: 8 }}
                  >
                    <Text
                      style={{
                        color: '#B6C4D2',
                        fontSize: 9,
                        fontWeight: '900',
                        marginBottom: 5,
                      }}
                    >
                      {String(g.userId) === String(mioId) ? 'TU' : 'COLLEGA'}
                    </Text>
                    <NapoletanaCard carta={g.carta} piccola />
                  </View>
                ))}
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <Text style={{ color: '#C8D5DF', fontWeight: '800' }}>
                Tu: {stato.punti?.[mioId] || 0}
              </Text>
              <Text style={{ color: '#C8D5DF', fontWeight: '800' }}>
                Collega: {stato.punti?.[idAvversario] || 0}
              </Text>
            </View>
          </>
        )}

        {opzioniScopa.length > 1 && cartaScopa ? (
          <View
            style={{
              padding: 14,
              borderRadius: 20,
              backgroundColor: 'rgba(255,255,255,0.08)',
              borderWidth: 1,
              borderColor: 'rgba(120,220,160,0.30)',
              marginBottom: 15,
            }}
          >
            <Text
              style={{
                color: '#FFFFFF',
                fontSize: 14,
                fontWeight: '900',
                textAlign: 'center',
                marginBottom: 10,
              }}
            >
              Scegli la presa
            </Text>
            {opzioniScopa.map((presa, idx) => (
              <TouchableOpacity
                key={`presa-${idx}`}
                disabled={azione || scritturaIncerta}
                onPress={() => scegliPresa(presa)}
                style={{
                  padding: 10,
                  borderRadius: 15,
                  backgroundColor: '#FFFFFF',
                  marginBottom: 8,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'center',
                    flexWrap: 'wrap',
                  }}
                >
                  {presa.map((c) => (
                    <NapoletanaCard key={c.id} carta={c} piccola />
                  ))}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        <Text
          style={{
            color: '#FFFFFF',
            fontSize: 11,
            fontWeight: '900',
            marginBottom: 9,
          }}
        >
          LE TUE CARTE
        </Text>

        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'center',
            flexWrap: 'wrap',
          }}
        >
          {miaMano.map((carta) => (
            <NapoletanaCard
              key={carta.id}
              carta={carta}
              disabled={!eMioTurno || finita || azione}
              onPress={() => giocaCarta(carta)}
            />
          ))}
        </View>

        {!finita && !eMioTurno && (
          <Text
            style={{
              color: '#91A5BC',
              fontSize: 11,
              textAlign: 'center',
              lineHeight: 17,
              marginTop: 18,
            }}
          >
            Puoi chiudere l'app. Riceverai una notifica quando il collega avrà giocato.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
