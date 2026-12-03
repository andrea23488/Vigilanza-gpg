import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Image, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { caricaColleghi } from '../colleghiApi';
import { testoTema } from '../temi';
import { azioneCarteGioco, caricaPartitaGioco, creaSfidaGioco, gestisciPartitaGioco } from '../giochiMultiplayerApi';
import { creaSessioneDiagnostica, diagnosticaMultiplayer, testoDiagnosticoMultiplayer } from './multiplayerDiagnostics';
import { opzioniScopaOnline } from './giochiOnlineEngine';
import NapoletanaCard from './NapoletanaCard';

const ricercaNormalizzata = testo => testo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nomeCollega = c => [c?.profilo?.nome, c?.profilo?.cognome].filter(Boolean).join(' ') || 'Collega';
const altroId = (p, id) => p.sfidante_id === id ? p.sfidato_id : p.sfidante_id;
const punti = p => p?.stato_partita?.punteggio || p?.stato_partita?.punti;

function statoPartita(p, utenteId) {
  if (p.stato === 'in_attesa') return p.sfidato_id === utenteId ? 'Invito ricevuto' : 'In attesa di accettazione';
  if (p.stato === 'in_corso') return p.pausa ? 'In pausa' : p.turno_user_id === utenteId ? 'Tocca a te' : 'Tocca al collega';
  if (p.stato === 'rifiutata') return 'Sfida rifiutata';
  if (p.stato === 'annullata') return 'Sfida annullata';
  return 'Partita conclusa';
}

export default function GiocoColleghiScreen({
  gioco, palette, utenteId, giochiOnline, onBack, onPartitaVisibile, onChiudiPartita, partitaInizialeId,
}) {
  const [colleghi, setColleghi] = useState([]);
  const [caricamentoColleghi, setCaricamentoColleghi] = useState(true);
  const [avviso, setAvviso] = useState(null);
  const [erroreColleghi, setErroreColleghi] = useState(false);
  const [cerca, setCerca] = useState(false);
  const [testo, setTesto] = useState('');
  const [id, setId] = useState(partitaInizialeId);
  const [dettaglio, setDettaglio] = useState(null);
  const [errorePartita, setErrorePartita] = useState(false);
  const [azione, setAzione] = useState(false);
  const [menu, setMenu] = useState(null);
  const [scelta, setScelta] = useState(null);
  const [tentativo, setTentativo] = useState(0);
  const richieste = useRef(null);
  const occupato = useRef(false);
  const idCorrente = useRef(id);
  const leggi = useRef(null);
  const preparazione = useRef(null);
  idCorrente.current = id;

  const titolo = gioco === 'scopa' ? 'Scopa' : 'Briscola';
  const fg = palette?.text ?? '#FFFFFF';
  const muted = palette?.muted ?? fg;
  const accent = palette?.accent ?? (gioco === 'scopa' ? '#7BE0A3' : '#79B7FF');
  const surface = palette?.surfaceRaised ?? '#182747';
  const accentoTesto = testoTema(palette, accent);
  const elenco = giochiOnline.partite.filter(p => p.gioco === gioco);
  const partita = dettaglio?.id === id && dettaglio?.gioco === gioco ? dettaglio : null;
  const stato = partita?.stato_partita;
  const turno = partita?.stato === 'in_corso' && partita.turno_user_id === utenteId;
  const partitaVisibile = id || null;

  useEffect(() => {
    const sessione = creaSessioneDiagnostica();
    richieste.current = sessione;
    return () => { sessione.close(); richieste.current = null; };
  }, []);

  useEffect(() => {
    setId(partitaInizialeId);
  }, [partitaInizialeId]);

  useEffect(() => {
    onPartitaVisibile(partitaVisibile);
    return () => onPartitaVisibile(null);
  }, [partitaVisibile, onPartitaVisibile]);

  useEffect(() => {
    let attivo = true;
    const aggiorna = async () => {
      setCaricamentoColleghi(true);
      try {
        const lista = await richieste.current.run('COLLEGHI', caricaColleghi);
        if (!attivo) return;
        const accettati = lista.filter(c => c.stato === 'accettato' && c.altro_user_id);
        setColleghi([...new Map(accettati.map(c => [c.altro_user_id, c])).values()]);
        setErroreColleghi(false);
      } catch {
        if (attivo) setErroreColleghi(true);
      } finally {
        if (attivo) setCaricamentoColleghi(false);
      }
    };
    void aggiorna();
    const cambio = AppState.addEventListener('change', s => { if (s === 'active') void aggiorna(); });
    return () => { attivo = false; cambio.remove(); };
  }, [tentativo]);

  useEffect(() => {
    setErrorePartita(false);
    if (!id) return undefined;
    let attivo = true;
    let controller;
    let daAggiornare = false;
    async function aggiorna() {
      if (!attivo || AppState.currentState !== 'active') return;
      if (controller) {
        daAggiornare = true;
        return;
      }
      const lettura = new AbortController();
      controller = lettura;
      const timeout = setTimeout(() => lettura.abort(), 6500);
      try {
        const p = await caricaPartitaGioco(id, lettura.signal);
        if (!attivo || AppState.currentState !== 'active') return;
        if (p?.gioco !== gioco) {
          setErrorePartita(true);
          setDettaglio(null);
          return;
        }
        setDettaglio(old => old?.id === id && old.versione > p.versione ? old : p);
        setErrorePartita(false);
      } catch {
        if (attivo && AppState.currentState === 'active') setErrorePartita(true);
      } finally {
        clearTimeout(timeout);
        controller = null;
        if (daAggiornare) {
          daAggiornare = false;
          void aggiorna();
        }
      }
    }
    leggi.current = aggiorna;
    return () => {
      attivo = false;
      leggi.current = null;
      controller?.abort();
    };
  }, [id, gioco]);

  // Il feed globale rilegge anche dopo la riconnessione e in assenza di eventi Realtime.
  useEffect(() => {
    if (id) void leggi.current?.();
  }, [id, giochiOnline.partite]);

  useEffect(() => {
    setScelta(null);
    setAvviso(null);
  }, [id, partita?.versione]);

  async function esegui(fase, operazione, dopo, mostraErrore = true) {
    const sessione = richieste.current;
    if (!sessione || occupato.current) return;
    occupato.current = true;
    setAzione(true);
    setAvviso(null);
    try {
      const risultato = await sessione.run(fase, operazione, { scrittura: true });
      if (richieste.current === sessione) dopo?.(risultato);
    } catch (error) {
      if (richieste.current === sessione) {
        const dettaglioErrore = testoDiagnosticoMultiplayer(diagnosticaMultiplayer(fase, error));
        const messaggio = 'Controlla lo stato aggiornato prima di riprovare.';
        if (mostraErrore) Alert.alert('Operazione da verificare', `${messaggio} ${dettaglioErrore}`);
        else if (fase === 'MOSSA') setAvviso('Mossa da verificare. ' + messaggio);
      }
    } finally {
      if (richieste.current === sessione) await leggi.current?.();
      occupato.current = false;
      if (richieste.current === sessione) {
        setAzione(false);
        giochiOnline.aggiorna();
      }
    }
  }

  const inizializzata = stato?.inizializzato === true;
  const impostaTavolo = () => esegui('INIZIALIZZA', () => azioneCarteGioco(partita, 'inizializza'), null, false);
  useEffect(() => {
    if (!id) preparazione.current = null;
    if (azione || partita?.stato !== 'in_corso' || inizializzata || preparazione.current === id) return;
    preparazione.current = id;
    void impostaTavolo();
  }, [id, partita?.stato, inizializzata, azione]);

  function apri(p) {
    setMenu(null);
    setCerca(false);
    setId(p.id);
  }

  function tornaAllaLista() {
    setId(null);
    setDettaglio(null);
    onChiudiPartita?.();
  }

  function indietro() {
    if (menu) setMenu(null);
    else if (id) tornaAllaLista();
    else if (cerca) setCerca(false);
    else onBack?.();
  }

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { indietro(); return true; });
    return () => back.remove();
  });

  function conferma(titoloAlert, testoAlert, procedi, distruttiva = false) {
    Alert.alert(titoloAlert, testoAlert, [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Conferma', style: distruttiva ? 'destructive' : 'default', onPress: procedi },
    ]);
  }

  function sfida(collega) {
    const esistente = elenco.find(p => p.stato === 'in_corso' && altroId(p, utenteId) === collega.altro_user_id);
    if (esistente) {
      conferma('Partita già in corso', 'Vuoi aprire la partita con questo collega?', () => apri(esistente));
      return;
    }
    conferma(`Sfida a ${titolo}`, `Inviare la sfida a ${nomeCollega(collega)}?`, () => {
      void esegui('CREA', () => creaSfidaGioco(gioco, collega.altro_user_id), ({ partita: p, creata }) => {
        if (idCorrente.current) return;
        if (creata) apri(p);
        else conferma('Sfida o partita già presente', 'Vuoi aprirla?', () => apri(p));
      });
    });
  }

  function gestisci(p, comando, apriDopo = false) {
    void esegui('RISPOSTA', () => gestisciPartitaGioco(p.id, comando), nuovo => {
      if (!nuovo && idCorrente.current === p.id) tornaAllaLista();
      if (nuovo && idCorrente.current === p.id) {
        setDettaglio(old => old?.id === nuovo.id && old.versione > nuovo.versione ? old : nuovo);
      }
      if (apriDopo && nuovo) apri(nuovo);
    });
  }

  function gioca(carta, presa) {
    if (!turno || occupato.current || errorePartita) return;
    const opzioni = gioco === 'scopa' ? opzioniScopaOnline(stato, utenteId, carta.id) : [];
    if (!presa && opzioni.length > 1) {
      setScelta({ carta, opzioni });
      return;
    }
    void esegui('MOSSA', () => azioneCarteGioco(partita, 'gioca', carta.id, (presa || opzioni[0] || []).map(c => c.id)),
      () => setScelta(null), false);
  }

  const collegaDi = p => colleghi.find(c => c.altro_user_id === altroId(p, utenteId));
  const filtro = ricercaNormalizzata(testo).trim().split(/\s+/);
  const trovati = colleghi.filter(c => filtro.every(parola => ricercaNormalizzata(nomeCollega(c)).includes(parola)));
  const mie = p => !p.pausa && p.turno_user_id === utenteId;
  const gruppi = [
    ['Partite attive', elenco.filter(p => p.stato === 'in_corso').sort((a, b) => Number(mie(b)) - Number(mie(a)))],
    ['Inviti pendenti', elenco.filter(p => p.stato === 'in_attesa')],
    ['Storico', elenco.filter(p => !['in_corso', 'in_attesa'].includes(p.stato))],
  ];
  const etichetta = (value, style) => <Text style={[{ color: fg }, style]}>{value}</Text>;
  const bottone = (label, onPress, primary = false, disabled = false) => (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
      style={[styles.button, { backgroundColor: surface, borderColor: primary ? accent : 'transparent', opacity: disabled ? 0.55 : 1 }]}>
      {etichetta(label, styles.strong)}
    </Pressable>
  );
  const avatar = c => c?.profilo?.foto_url
    ? <Image source={{ uri: c.profilo.foto_url }} style={styles.avatar} />
    : <Ionicons name="person-circle-outline" size={40} color={accent} />;
  const schedaGioco = (p, key = p.id) => {
    const c = collegaDi(p);
    const score = punti(p);
    const attiva = p.stato === 'in_corso';
    const attesa = p.stato === 'in_attesa';
    return <View key={key} style={[styles.panel, { backgroundColor: surface }]}>
      <View style={styles.row}>
        {avatar(c)}
        <View style={styles.fill}>
          {etichetta(nomeCollega(c), styles.strong)}
          {etichetta(statoPartita(p, utenteId), { color: mie(p) ? accentoTesto : muted })}
          {score && etichetta(`Tu ${score[utenteId]} · ${score[altroId(p, utenteId)]} collega`)}
        </View>
        <Pressable accessibilityLabel="Opzioni partita" accessibilityRole="button" onPress={() => setMenu(menu === p.id ? null : p.id)} style={styles.icon}>
          <Ionicons name="ellipsis-horizontal" size={24} color={fg} />
        </Pressable>
      </View>
      {(!id || id !== p.id) && bottone(attiva ? p.pausa ? 'Riprendi' : mie(p) ? 'Gioca' : 'Apri' : 'Apri', () =>
        p.pausa && attiva ? gestisci(p, 'riprendi', true) : apri(p), mie(p), azione && p.pausa)}
      {menu === p.id && <>
        {id !== p.id && bottone('Apri partita', () => apri(p))}
        {attiva && bottone(p.pausa ? 'Riprendi notifiche e partita' : 'Metti in pausa le notifiche',
          () => { setMenu(null); gestisci(p, p.pausa ? 'riprendi' : 'pausa', p.pausa); }, false, azione)}
        {attiva && bottone('Abbandona partita', () => conferma('Abbandonare la partita?',
          'La partita verrà conclusa per entrambi i giocatori.', () => gestisci(p, 'abbandona'), true), false, azione)}
        {attesa && p.sfidante_id === utenteId && bottone('Annulla sfida', () => gestisci(p, 'annulla'), false, azione)}
        {!attiva && !attesa && bottone('Elimina dallo storico personale', () => gestisci(p, 'nascondi'), false, azione)}
      </>}
    </View>;
  };

  return <SafeAreaView style={{ flex: 1, backgroundColor: palette?.background ?? '#071426' }}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Indietro" onPress={indietro} style={styles.icon}>
          <Ionicons name="chevron-back" size={25} color={fg} />
        </Pressable>
        {etichetta(cerca && !id ? 'Sfida un collega' : `${titolo} con colleghi`, [styles.title, styles.fill])}
      </View>

      {!id && (cerca ? <>
        <TextInput value={testo} onChangeText={setTesto} placeholder="Cerca per nome o cognome"
          accessibilityLabel="Cerca collega" placeholderTextColor={muted}
          style={[styles.input, { color: fg, backgroundColor: surface }]} />
        {erroreColleghi && bottone('Ricarica colleghi', () => setTentativo(n => n + 1))}
        {caricamentoColleghi && <ActivityIndicator color={accent} />}
        {!caricamentoColleghi && !erroreColleghi && !trovati.length && etichetta(testo.trim() ? 'Nessun collega trovato' : 'Nessun collega disponibile')}
        {trovati.map(c => <Pressable key={c.altro_user_id} disabled={azione} accessibilityRole="button"
          onPress={() => sfida(c)} style={[styles.panel, styles.row, { backgroundColor: surface }]}>
          {avatar(c)}
          {etichetta(nomeCollega(c), [styles.fill, styles.strong])}
          <Ionicons name="chevron-forward" size={20} color={accent} />
        </Pressable>)}
      </> : <>
        {bottone('Sfida un collega', () => { setTesto(''); setCerca(true); }, true)}
        {giochiOnline.errore && bottone('Ricarica partite', giochiOnline.aggiorna)}
        {gruppi.map(([nome, righe]) => <View key={nome} style={styles.section}>
          {etichetta(nome, styles.heading)}
          {righe.length ? righe.map(p => schedaGioco(p)) : etichetta('Nessuna', { color: muted })}
        </View>)}
      </>)}

      {id && errorePartita && bottone('Partita non disponibile · Riprova', () => leggi.current?.())}
      {id && !partita && !errorePartita && <ActivityIndicator color={accent} />}
      {partita && <>
        {schedaGioco(partita)}
        {partita.stato === 'in_attesa' && partita.sfidato_id === utenteId && <>
          {bottone('Accetta sfida', () => gestisci(partita, 'accetta'), true, azione)}
          {bottone('Rifiuta sfida', () => gestisci(partita, 'rifiuta'), false, azione)}
        </>}
        {partita.stato === 'in_corso' && !inizializzata && <>
          {azione ? <ActivityIndicator color={accent} /> : bottone('Prepara le carte', impostaTavolo, true)}
        </>}
        {partita.stato === 'finita' && etichetta(partita.abbandonata_da
          ? partita.abbandonata_da === utenteId ? 'Hai abbandonato' : 'Il collega ha abbandonato'
          : partita.vincitore_id === utenteId ? 'Hai vinto' : partita.vincitore_id ? 'Ha vinto il collega' : 'Pareggio', styles.heading)}
        {inizializzata && partita.stato === 'in_corso' && <>
          {etichetta(`Carte del collega · ${stato.carte_collega}`, styles.heading)}
          <View style={styles.cards}>{Array.from({ length: stato.carte_collega }, (_, i) =>
            <NapoletanaCard key={i} coperta piccola />)}</View>
          {gioco === 'briscola' && <View style={styles.row}>
            {etichetta('Briscola', styles.heading)}
            <NapoletanaCard carta={stato.briscola} piccola />
          </View>}
          <View style={[styles.panel, { backgroundColor: surface }]}>
            {etichetta(gioco === 'scopa' ? 'Tavolo' : 'Presa in corso', styles.heading)}
            <View style={styles.cards}>{(stato.tavolo || []).map(c =>
              <NapoletanaCard key={(c.carta || c).id} carta={c.carta || c} piccola />)}</View>
            {gioco === 'scopa' && etichetta(`Scope · Tu ${stato.scope[utenteId]} · Collega ${stato.scope[altroId(partita, utenteId)]}`)}
            {gioco === 'briscola' && !stato.tavolo?.length && stato.ultimaPresa &&
              etichetta(`Ultima presa · ${stato.ultimaPresa.vincitoreUserId === utenteId ? 'Tu' : 'Collega'} · ${stato.ultimaPresa.punti} punti`)}
          </View>
          {scelta && turno && <>
            {etichetta('Scegli la presa', styles.heading)}
            {scelta.opzioni.map(presa => <Pressable key={presa.map(c => c.id).join('|')} accessibilityRole="button"
              accessibilityLabel={presa.map(c => `${c.nome} di ${c.semeNome}`).join(', ')}
              disabled={azione || errorePartita} onPress={() => gioca(scelta.carta, presa)}
              style={[styles.panel, styles.cards, { backgroundColor: surface }]}>
              {presa.map(c => <NapoletanaCard key={c.id} carta={c} piccola />)}
            </Pressable>)}
          </>}
          {avviso && <Text accessibilityLiveRegion="polite" style={{ color: muted }}>{avviso}</Text>}
          {etichetta('Le tue carte', styles.heading)}
          <View style={styles.cards}>{(stato.mani?.[utenteId] || []).map(c =>
            <NapoletanaCard key={c.id} carta={c} disabled={!turno || azione || errorePartita} onPress={() => gioca(c)} />)}</View>
          {azione && <ActivityIndicator color={accent} />}
        </>}
      </>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 700, alignSelf: 'center', padding: 14, paddingBottom: 32, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  section: { gap: 8, marginTop: 6 },
  fill: { flex: 1 },
  strong: { fontWeight: '700' },
  title: { fontSize: 24, fontWeight: '900' },
  heading: { fontSize: 17, fontWeight: '800' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  panel: { padding: 12, borderRadius: 16, gap: 8 },
  button: { minHeight: 44, padding: 10, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  input: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
});
