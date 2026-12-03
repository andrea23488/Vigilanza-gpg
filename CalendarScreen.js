import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PALETTE_ORIGINALE, testoTema } from './temi';
import { coloriGiornata, indicatoreServizio, coloreSuSfondo } from './coloriCalendario';
import TurniRapidiPreview from './TurniRapidiPreview';
import { alternaDataRapida, chiaveDataRapida, chiaveRecordRapido, creaAnteprimaRapidi, modelliAssenzeRapide } from './turniRapidiAnteprima';
import { celleMeseCalendario, nomePostazioneCalendario, trascinamentoCalendario, swipeCalendario } from './calendarioVista';
import { calcolaLayoutGrigliaCalendario } from './calendarioLayout';

const CHIAVE_GUIDA_RAPIDI = '@vigilanza_guida_turni_rapidi_v1';

// Presentazione dei dati dell'app. Nessun archivio, payload o servizio di scrittura.
export default function CalendarScreen({ anno, mese, records, impegniPersonali,
  filtroAgenda, giornoSelezionato, summary, turniRapidi, paletteHome, tuttiTurni = records,
  onManualDay, onSelectDay, onMonthChange, onBack, nomeTipo, children, overlay, operazioniRapide = null,
  onOpenShiftList, onAddToDay, onConfigureQuickShifts, onOpenShift, onOpenPersonal, diagnosticsIdentity = null, diagnoseDeletion = null, quickGuideStorage = null, quickMotion = false, quickSessionId = null }) {
  const palette = paletteHome || PALETTE_ORIGINALE;
  const { fontScale, width = 390 } = useWindowDimensions();
  const cellWidth = (Math.min(width, 720) - 42) / 7 - 6;
  const showTimes = cellWidth >= 30 * fontScale;
  const inlineTimes = cellWidth >= 70 * fontScale;
  const [menu, setMenu] = useState(false);
  const [configurazione, setConfigurazione] = useState(false);
  const [panel, setPanel] = useState(false);
  const [selected, setSelected] = useState(null);
  const [notice, setNotice] = useState('');
  const [dates, setDates] = useState([]);
  const [targets, setTargets] = useState([]);
  const [preview, setPreview] = useState(null);
  const [rapidState, setRapidState] = useState(operazioniRapide ? operazioniRapide.getState() : {busy:false,lastId:null});
  const [multipleDelete, setMultipleDelete] = useState(false);
  const [deletionRows, setDeletionRows] = useState([]);
  const [diagnosticMode, setDiagnosticMode] = useState(false);
  const [diagnosticBusy, setDiagnosticBusy] = useState(false);
  const [diagnosticReport, setDiagnosticReport] = useState([]);
  const [dailyDay, setDailyDay] = useState(null);
  const [layoutHeights, setLayoutHeights] = useState({ viewport: null, top: null, bottom: null });
  const [guidaRapidi, setGuidaRapidi] = useState(false);
  const [erroreGuida, setErroreGuida] = useState(false);
  const [salvatiSessione, setSalvatiSessione] = useState({});
  const animazione = useRef(null);
  if (Animated && animazione.current === null) animazione.current = new Animated.Value(0);
  const pulsazioneAttiva = quickMotion && !panel && !!animazione.current;
  const assenzeRapide = modelliAssenzeRapide();
  const modelloAttivo = turniRapidi.find(t => t.id === selected) || assenzeRapide.find(t => t.id === selected);
  const giornateSalvate = new Set(Object.values(salvatiSessione));

  useEffect(() => {
    if (!operazioniRapide || !quickGuideStorage) return undefined;
    let attivo = true;
    quickGuideStorage.getItem(CHIAVE_GUIDA_RAPIDI).then(valore => {
      if (attivo && valore !== '1') setGuidaRapidi(true);
    }).catch(() => {});
    return () => { attivo = false; };
  }, [operazioniRapide, quickGuideStorage]);

  useEffect(() => {
    if (!pulsazioneAttiva) return undefined;
    const valore = animazione.current;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(valore, { toValue: 1, duration: 950, useNativeDriver: true, isInteraction: false }),
      Animated.timing(valore, { toValue: 0, duration: 950, useNativeDriver: true, isInteraction: false }),
    ]));
    loop.start();
    return () => { loop.stop(); valore.setValue(0); };
  }, [pulsazioneAttiva]);

  async function chiudiGuidaRapidi() {
    try {
      await quickGuideStorage?.setItem(CHIAVE_GUIDA_RAPIDI, '1');
      setErroreGuida(false);
      setGuidaRapidi(false);
    } catch {
      setErroreGuida(true);
    }
  }

  const [numeroInAttesa, setNumeroInAttesa] = useState(0);
  const coda = useRef([]);
  const attivo = useRef(true);
  const sessione = useRef(quickSessionId);
  sessione.current = quickSessionId;
  useEffect(() => {
    attivo.current = true;
    return () => { attivo.current = false; coda.current = []; };
  }, []);
  const diagnosticLock = useRef(false);
  const diagnosticModeRef = useRef(false);
  const diagnosticReadOnly = !!diagnosticsIdentity && !!diagnoseDeletion && diagnosticMode && selected === 'delete';
  const runDeleteDiagnostic = async () => {
    if (!diagnosticReadOnly || diagnosticLock.current || rapidState.busy) return;
    diagnosticLock.current = true; setDiagnosticBusy(true);
    setDiagnosticReport(['Verifica in corso: sole letture. Attendi l’esito.']);
    try {
      const expected = deletionRows.filter(t => targets.includes(chiaveRecordRapido(t)));
      // Questo ramo non chiama mai il coordinatore delle scritture.
      const report = await diagnoseDeletion(JSON.parse(JSON.stringify(expected)), setDiagnosticReport);
      setDiagnosticReport(report);
    } catch { setDiagnosticReport(['Diagnostica interrotta. Nessuna DELETE inviata.']); }
    finally { diagnosticLock.current = false; setDiagnosticBusy(false); }
  };
  useEffect(() => {
    if (!operazioniRapide) return undefined;
    setRapidState(operazioniRapide.getState());
    return operazioniRapide.subscribe(setRapidState);
  }, [operazioniRapide]);

  const resetSelection = () => { setSelected(null); setDates([]); setTargets([]); setPreview(null); setNotice(''); setMultipleDelete(false); setDeletionRows([]); };
  const cambiaPannello = aperto => {
    if (rapidState.busy || diagnosticLock.current || confirmation.current) return;
    setDailyDay(null);
    setPanel(aperto);
    setSalvatiSessione({});
    resetSelection();
  };
  const chooseModel = id => {
    if (rapidState.busy || diagnosticLock.current || confirmation.current) return;
    if (id !== selected) {
      if (operazioniRapide && (id === 'delete' || selected === 'delete')) setDates([]);
      setSelected(id); setTargets([]); setPreview(null); setDeletionRows([]); setMultipleDelete(false);
    }
    setNotice('');
  };
  const confirmation = useRef(false);
  const prepare = (chosenTargets = targets) => creaAnteprimaRapidi({
    mode: selected === 'delete' ? 'delete' : 'insert',
    model: selected === 'delete' ? null : preview?.draft || modelloAttivo,
    dates, targets: chosenTargets, records: tuttiTurni,
  });
  const deletePlan = (chosenDates, chosenTargets) => creaAnteprimaRapidi({
    mode: 'delete', dates: chosenDates, targets: chosenTargets, records: tuttiTurni,
  });
  const toggleRecord = key => {
    if (rapidState.busy || diagnosticLock.current || confirmation.current) return;
    const next = targets.includes(key) ? targets.filter(t => t !== key) : [...targets, key];
    setTargets(next);
    if (operazioniRapide && selected === 'delete') {
      const record = tuttiTurni.find(t => chiaveRecordRapido(t) === key && t.tipo === 'turno');
      setDeletionRows(current => [
        ...current.filter(t => chiaveRecordRapido(t) !== key),
        ...(next.includes(key) && record ? [JSON.parse(JSON.stringify(record))] : []),
      ]);
      setPreview(current => ({ ...current, plan: deletePlan(dates, next), warning: '', stale: false }));
    } else setPreview({ plan: prepare(next), warning: '' });
  };
  const openDeleteDay = key => {
    if (rapidState.busy || diagnosticLock.current || confirmation.current) return;
    if (multipleDelete && dates.includes(key)) {
      setDates(current => current.filter(d => d !== key));
      setTargets(current => current.filter(t => !t.startsWith(`${key}|`)));
      setDeletionRows(current => current.filter(t => !chiaveRecordRapido(t).startsWith(`${key}|`)));
      setNotice(''); return;
    }
    const choices = deletePlan([key], []).rows[0]?.choices || [];
    if (!choices.length) { setNotice('Nessun turno in questa giornata.'); return; }
    const nextDates = multipleDelete ? [...dates, key].sort() : [key];
    const auto = choices.length === 1 && choices[0].identifiable ? [choices[0].key] : [];
    const nextTargets = [...(multipleDelete ? targets : []), ...auto];
    const selectedRows = tuttiTurni.filter(t => auto.includes(chiaveRecordRapido(t)));
    setDates(nextDates); setTargets(nextTargets);
    setDeletionRows(current => [...(multipleDelete ? current : []), ...JSON.parse(JSON.stringify(selectedRows))]);
    setNotice('');
    if (multipleDelete && auto.length) { setPreview(null); return; }
    setPreview({ plan: deletePlan(nextDates, nextTargets), warning: '',
      deletePhase: choices.length === 1 ? 'confirm' : 'choose', activeDate: key });
  };
  const closeDeletePreview = () => {
    if (rapidState.busy || diagnosticLock.current || confirmation.current) return;
    if (preview?.activeDate && !targets.some(t => t.startsWith(`${preview.activeDate}|`))) {
      setDates(current => current.filter(d => d !== preview.activeDate));
    }
    if (preview?.undo && preview.returnSelection) setSelected(preview.returnSelection);
    setPreview(null);
  };
  const rapidInsert = async (draft, key) => {
    if (!operazioniRapide || (!coda.current.length && confirmation.current)) return;
    if (coda.current.some(voce => voce.key === key)) return;
    if (!confirmation.current && rapidState.busy) return;
    coda.current.push({ draft, key });
    setNumeroInAttesa(coda.current.length);
    if (confirmation.current) return;

    confirmation.current = true;
    const proprietario = sessione.current;
    const stessaSessione = () => attivo.current && sessione.current === proprietario;
    setTargets([]); setPreview(null); setNotice('');
    let errore = '';
    try {
      while (stessaSessione() && coda.current.length) {
        const voce = coda.current[0];
        const result = await operazioniRapide.inserisci(voce.draft, voce.key);
        if (!stessaSessione()) return;
        coda.current.shift();
        setNumeroInAttesa(coda.current.length);
        if (result.status === 'saved') {
          setSalvatiSessione(current => ({ ...current, [String(result.record.id)]: voce.key }));
          continue;
        }
        errore = `${voce.key.split('-').reverse().join('/')}: ${result.message || operazioniRapide.getState().message || 'Inserimento non completato.'}`;
        // Un conflitto è certo. Per gli altri esiti fermiamo la coda senza ritentare.
        if (result.status !== 'conflict') break;
      }
    } catch (error) {
      errore = error?.message || 'Inserimento non completato.';
    } finally {
      if (stessaSessione()) {
        const rimaste = coda.current.length;
        setNotice(errore ? `${errore}${rimaste ? ` Date in attesa non inviate: ${rimaste}.` : ''}` : operazioniRapide.getState().message);
        setNumeroInAttesa(0);
      }
      coda.current = [];
      confirmation.current = false;
    }
  };
  const openOriginalShift = choice => {
    if (rapidState.busy || diagnosticLock.current || confirmation.current || typeof onOpenShift !== 'function') return;
    const matching = tuttiTurni.filter(t => t.tipo === 'turno' && chiaveRecordRapido(t) === choice.key);
    if (matching.length !== 1) { setNotice('Turno non più disponibile. Aggiorna il calendario.'); return; }
    resetSelection(); onOpenShift(matching[0]);
  };
  const confirmSimulation = async () => {
    if (diagnosticModeRef.current && diagnosticsIdentity && diagnoseDeletion && selected === 'delete') { await runDeleteDiagnostic(); return; }
    if (diagnosticLock.current || !preview || confirmation.current || rapidState.busy || preview.stale) return;
    const fresh = prepare();
    if (operazioniRapide && fresh.mode === 'delete') {
      const expected = deletionRows.filter(t => targets.includes(chiaveRecordRapido(t)));
      const fingerprint = row => JSON.stringify(Object.keys(row).sort().map(k => [k, row[k]]));
      const changed = expected.length !== fresh.operationCount || expected.some(row => {
        const current = tuttiTurni.filter(t => chiaveRecordRapido(t) === chiaveRecordRapido(row));
        return current.length !== 1 || fingerprint(current[0]) !== fingerprint(row);
      });
      if (changed || JSON.stringify(fresh) !== JSON.stringify(preview.plan)) {
        setPreview({ ...preview, stale: true, warning: 'Il turno è cambiato. Selezionalo di nuovo.' }); return;
      }
    }
    if (JSON.stringify(fresh) !== JSON.stringify(preview.plan)) {
      setPreview({ ...preview, plan: fresh, warning: 'I dati disponibili sono cambiati. Ricontrolla il riepilogo e conferma di nuovo.' });
      return;
    }
    if (!fresh.canConfirm) return;
    if (operazioniRapide) {
      if (fresh.mode === 'delete' && !rapidState.canDelete) return;
      confirmation.current = true;
      try {
        let result;
        if (fresh.mode === 'insert') {
          if (fresh.rows.length !== 1) return;
          result = await operazioniRapide.inserisci(preview.draft || fresh.model, fresh.rows[0].date,
            { confirmedExistingFingerprint: preview.existingFingerprint });
        } else {
          const expected = deletionRows.filter(t => targets.includes(chiaveRecordRapido(t)));
          result = await operazioniRapide.eliminaSelezionati(expected);
          if (result.completed?.length) {
            const eliminati = new Set(result.completed.map(String));
            setSalvatiSessione(current => Object.fromEntries(
              Object.entries(current).filter(([id]) => !eliminati.has(id))
            ));
          }
        }
        if (result.status === 'saved' || result.status === 'deleted') {
          setPreview(null); setDates([]); setTargets([]); setDeletionRows([]);
          if (fresh.mode === 'delete' && preview.returnSelection) setSelected(preview.returnSelection);
          setNotice(operazioniRapide.getState().message);
        } else if (result.status === 'confirmation-required' || result.status === 'needs-details') {
          setPreview({ ...preview, plan: result.plan || preview.plan,
            existingFingerprint: result.existingFingerprint || null,
            occupiedConfirmation: result.status === 'confirmation-required',
            needsDetails: result.status === 'needs-details',
            warning: result.message || 'Controlla i dati e conferma.' });
        } else {
          let remainingPlan = preview.plan;
          if (fresh.mode === 'delete' && result.completed?.length) {
            const completed = new Set(result.completed.map(String));
            const remainingRows = deletionRows.filter(t => !completed.has(String(t.id)));
            const remainingTargets = remainingRows.map(chiaveRecordRapido);
            const remainingDates = dates.filter(date => remainingTargets.some(key => key.startsWith(`${date}|`)));
            setDeletionRows(remainingRows); setTargets(remainingTargets); setDates(remainingDates);
            remainingPlan = creaAnteprimaRapidi({ mode: 'delete', dates: remainingDates, targets: remainingTargets,
              records: tuttiTurni.filter(t => !completed.has(String(t.id))) });
          }
          setPreview({ ...preview, plan: remainingPlan, stale: fresh.mode === 'delete',
            warning: result.message || operazioniRapide.getState().message || 'Operazione non completata. Verifica il riepilogo.' });
        }
      } catch (error) {
        setPreview({ ...preview, stale: fresh.mode === 'delete', warning: error.message || 'Operazione non completata. Nessun successo confermato.' });
      } finally { confirmation.current = false; }
      return;
    }

    // Solo messaggio e stato visuale: nessuna chiamata a salvataggi o cancellazioni.
    setNotice(`Simulazione completata: ${fresh.operationCount} operazioni su ${fresh.rows.length} date. Nessun dato reale è stato modificato.`);
    setPreview(null); setDates([]); setTargets([]);
  };
  const suppressTap = useRef(0);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, gesture) => trascinamentoCalendario(gesture.dx, gesture.dy),
    onPanResponderGrant: () => { suppressTap.current = Date.now() + 350; },
    onPanResponderMove: () => { suppressTap.current = Date.now() + 350; },
    onPanResponderRelease: (_event, gesture) => {
      suppressTap.current = Date.now() + 350;
      const delta = swipeCalendario(gesture.dx, gesture.dy);
      if (delta) onMonthChange(delta);
    },
    onPanResponderTerminate: () => { suppressTap.current = Date.now() + 350; },
    onPanResponderTerminationRequest: () => true,
  }), [onMonthChange]);
  const cells = celleMeseCalendario(anno, mese);
  const title = new Date(anno, mese, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const weekCount = cells.length / 7;
  const scaledFont = Math.max(1, fontScale || 1);
  const serviziPerGiorno = new Map();
  if (panel || filtroAgenda !== 'personale') {
    for (const turno of records) {
      const giorno = Number(turno.giorno);
      const servizi = serviziPerGiorno.get(giorno) || [];
      servizi.push({ turno, postazione: nomePostazioneCalendario(turno) });
      serviziPerGiorno.set(giorno, servizi);
    }
  }
  const righePostazione = numeroTurni => cellWidth < 46 * scaledFont && numeroTurni > 1 ? 1 : 2;
  const altezzaRigaPostazione = 12 * scaledFont;
  const spazioPostazioni = Array(weekCount).fill(0);
  const cellContentMinimum = cells.reduce((maximum, day, index) => {
    if (!day) return maximum;
    const servizi = serviziPerGiorno.get(day) || [];
    const personal = filtroAgenda !== 'lavoro' && impegniPersonali.some(t => Number(t.giorno) === day);
    const marks = showTimes ? servizi.slice(0, 2) : [];
    const count = servizi.length > 0 && (!showTimes || servizi.length > 2);
    const children = 1 + marks.length + (count ? 1 : 0) + (personal ? 1 : 0);
    const markHeight = marks.reduce((sum, { turno }) => {
      const lines = turno.tipo === 'turno' && !inlineTimes ? 2 : 1;
      return sum + (12 * scaledFont * lines) + 2;
    }, 0);
    const contentHeight = (18 * scaledFont) + 12 + (Math.max(0, children - 1) * 4)
      + markHeight + (count ? 24 * scaledFont : 0) + (personal ? 13 : 0) + (panel ? 36 : 0);
    const extra = marks.filter(({ postazione }) => postazione).length
      * righePostazione(marks.length) * altezzaRigaPostazione;
    const week = Math.floor(index / 7);
    spazioPostazioni[week] = Math.max(spazioPostazioni[week], contentHeight + extra);
    return Math.max(maximum, contentHeight);
  }, 56 * scaledFont);
  const weekMinHeights = spazioPostazioni.map(height => Math.max(height, cellContentMinimum));
  const updateLayoutHeight = key => event => {
    const value = event.nativeEvent.layout.height;
    setLayoutHeights(previous => previous[key] !== null && Math.abs(previous[key] - value) < 1
      ? previous
      : { ...previous, [key]: value });
  };
  const gridLayout = calcolaLayoutGrigliaCalendario({
    viewportHeight: layoutHeights.viewport,
    topHeight: layoutHeights.top,
    bottomHeight: layoutHeights.bottom,
    contentPaddingBottom: 12,
    weekCount,
    minCellHeight: cellContentMinimum,
    weekMinHeights,
    rowGap: 4,
  });
  const layoutReady = layoutHeights.viewport !== null && layoutHeights.top !== null && layoutHeights.bottom !== null;
  const dailyShifts = dailyDay === null ? [] : records.filter(t => Number(t.giorno) === Number(dailyDay));
  const dailyPersonal = dailyDay === null ? [] : impegniPersonali.filter(t => Number(t.giorno) === Number(dailyDay));
  const dailyDateLabel = dailyDay === null ? '' : new Date(anno, mese, Number(dailyDay)).toLocaleDateString('it-IT', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const today = new Date();
  const previewNotice = operazioniRapide ? selected === 'delete' ? rapidState.canDelete ? 'Tocca una giornata e conferma il servizio.' : 'Per sicurezza, apri il turno per gestirlo.' : 'Scegli un modello e tocca una giornata: il turno viene salvato dopo i controlli.' : 'Seleziona un modello e le date. La conferma è solo una simulazione. Nessun turno viene salvato o eliminato.';
  const dayPress = async day => {
    if (Date.now() < suppressTap.current) return;
    if (panel) {
      if (!selected) { setNotice('Scegli prima un modello oppure Elimina. Nessun turno viene salvato o eliminato.'); return; }
      const key = chiaveDataRapida(anno, mese, day);
      if (operazioniRapide && selected !== 'delete') {
        const model = modelloAttivo;
        if (!model) { setNotice('Modello non disponibile.'); return; }
        await rapidInsert({ ...model }, key);
        return;
      }

      if (operazioniRapide && selected === 'delete') { openDeleteDay(key); return; }
      setDates(current => alternaDataRapida(current, key));
      if (dates.includes(key)) setTargets(current => current.filter(t => !t.startsWith(`${key}|`)));
      setPreview(null); setNotice('');
    } else {
      onManualDay(day);
      setDailyDay(day);
    }
  };
  const changeDraft = patch => setPreview(current => {
    if (!current || rapidState.busy) return current;
    const draft = { ...current.draft, ...patch };
    return { ...current, draft, warning: '', needsDetails: false, plan: creaAnteprimaRapidi({ mode:'insert', model:draft,
      dates:current.plan.rows.map(row => row.date), records:tuttiTurni }) };
  });
  const reviewUndo = () => {
    const row = tuttiTurni.find(t => String(t.id) === String(rapidState.lastId));
    if (!row || rapidState.busy) return;
    const date = chiaveDataRapida(Number(row.anno), Number(row.mese) - 1, Number(row.giorno));
    const key = `${date}|${row.id}`;
    setSelected('delete'); setDates([date]); setTargets([key]);
    setPreview({ undo:true, returnSelection:selected, warning:'Controlla il servizio da eliminare: gli altri turni resteranno invariati.',
      plan:creaAnteprimaRapidi({ mode:'delete', dates:[date], targets:[key], records:tuttiTurni }) });
  };
  const button = (label, icon, action) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action} style={styles.iconButton}>
    <Ionicons name={icon} size={23} color={testoTema(palette, palette.homeAccent, 3)} />
  </Pressable>;
  const accentoRapido = testoTema(palette, palette.homeAccent);
  const barraModelli = (modelli, assenze = false) => modelli.map(t => {
    const segno = indicatoreServizio({ ...t, tipo: t.tipo || 'turno' }, palette.surface);
    const attivo = selected === t.id;
    return <Pressable key={t.id} accessibilityRole="button"
      accessibilityLabel={assenze ? t.nome : `${operazioniRapide ? 'Turno rapido' : 'Anteprima turno rapido'} ${t.nome}, ${t.inizio} ${t.fine}`}
      accessibilityState={{ selected: attivo, disabled: rapidState.busy }} disabled={rapidState.busy}
      onPress={() => chooseModel(t.id)}
      style={[styles.quick, { borderColor: attivo ? palette.homeAccent : segno.bordo, borderWidth: attivo ? 2 : 1, backgroundColor: segno.sfondo }]}>
      <Text style={[styles.quickText, { color: coloreSuSfondo(segno.testo, segno.sfondo) }]}>{attivo ? '✓ ' : ''}{t.nome}</Text>
      <Text style={[styles.quickTime, { color: coloreSuSfondo(segno.testo, segno.sfondo) }]}>{assenze ? segno.etichetta : `${t.inizio}–${t.fine}`}</Text>
    </Pressable>;
  });
  return <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
    <ScrollView style={styles.scroll} onLayout={updateLayoutHeight('viewport')} scrollEnabled={gridLayout.scrollEnabled}
      keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
      <View onLayout={updateLayoutHeight('top')}>
      <View style={styles.header}>
        {button('Torna alla Home', 'arrow-back', onBack)}
        <View style={styles.heading}><Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Agenda</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Turni rapidi" accessibilityState={{ expanded: panel, disabled: rapidState.busy }}
          disabled={rapidState.busy} onPress={() => cambiaPannello(!panel)}
          style={[styles.chip, { borderColor: palette.homeAccent, backgroundColor: panel ? palette.surfaceRaised : palette.surface, shadowColor: palette.homeAccent }]}>
          {pulsazioneAttiva && <Animated.View pointerEvents="none" style={[styles.rapidGlow, { borderColor: palette.homeAccent,
            opacity: animazione.current.interpolate({ inputRange: [0, 1], outputRange: [0.12, 0.6] }),
            transform: [{ scale: animazione.current.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }] }]} />}
          <Ionicons name="flash" size={17} color={accentoRapido} accessible={false} />
          <Text style={[styles.chipText, { color: accentoRapido }]}>Turni rapidi</Text>
        </Pressable>
        {button('Informazioni sui turni rapidi', 'information-circle-outline', () => setGuidaRapidi(true))}
        {button('Menu calendario', 'ellipsis-horizontal', () => setMenu(true))}
      </View>
      {guidaRapidi && <View style={[styles.rapidGuide, { borderColor: palette.homeAccent, backgroundColor: palette.surfaceRaised }]}>
        <View style={styles.rapidArrow} accessible={false} importantForAccessibility="no-hide-descendants">
          {pulsazioneAttiva ? <Animated.View style={{ transform: [{ translateY: animazione.current.interpolate({ inputRange: [0, 1], outputRange: [1, -4] }) }] }}>
            <Ionicons name="arrow-up" size={22} color={accentoRapido} />
          </Animated.View> : <Ionicons name="arrow-up" size={22} color={accentoRapido} />}
        </View>
        <Text style={[styles.help, { color: palette.text }]}>Inserisci tutti i tuoi turni in pochi secondi! Scegli un turno rapido e tocca tutte le giornate desiderate.</Text>
        {erroreGuida && <Text accessibilityRole="alert" style={{ color: palette.error }}>Impossibile memorizzare la scelta. Riprova.</Text>}
        <Pressable accessibilityRole="button" onPress={chiudiGuidaRapidi} style={styles.guideAction}>
          <Text style={[styles.quickText, { color: accentoRapido }]}>Ho capito</Text>
        </Pressable>
      </View>}
      <View style={styles.month}>
        {button('Mese precedente', 'chevron-back', () => onMonthChange(-1))}
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.monthTitle, { color: palette.text }]}>{title}</Text>
        {button('Mese successivo', 'chevron-forward', () => onMonthChange(1))}
      </View>
      <View testID="calendar-summary" style={styles.summaryCards}>
        {[
          ['Ore totali', summary.ore, 'time-outline', palette.homeAccent],
          ['Extra', summary.extra, 'rocket', palette.homeAccentSecondary || palette.homeAccent],
          ['Notti', summary.notti, 'moon', palette.homeAccent],
        ].map(([label, value, icon, color]) => <View key={label} testID={`calendar-stat-${label}`} accessible accessibilityLabel={`${label}: ${value}, ${title}`}
          style={[styles.summaryCard, { borderColor: color, backgroundColor: palette.surface, minHeight: 72 * Math.max(1, fontScale) }]}>
          <Ionicons name={icon} size={17} color={color} />
          <Text style={[styles.summaryLabel, { color: palette.textMuted }]}>{label}</Text>
          <Text style={[styles.summaryValue, { color: palette.text }]}>{value}</Text>
        </View>)}
      </View>
      {panel && <View style={[styles.quickPanel, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        {!!diagnosticsIdentity && !!diagnoseDeletion && <View style={{padding:12, gap:8}}>
          <Pressable accessibilityRole="switch" accessibilityLabel="Diagnostica Turni rapidi in sola lettura"
            accessibilityState={{checked:diagnosticMode, disabled:diagnosticBusy || rapidState.busy}}
            disabled={diagnosticBusy || rapidState.busy}
            onPress={() => { if (diagnosticLock.current || rapidState.busy) return; diagnosticModeRef.current = !diagnosticModeRef.current; setDiagnosticMode(diagnosticModeRef.current); setDiagnosticReport([]); }} style={{padding:12}}>
            <Text style={{color:palette.text}}>Diagnostica sola lettura: {diagnosticMode ? 'ATTIVA' : 'disattiva'}</Text>
          </Pressable>
          {diagnosticMode && <>
            <Text selectable style={{color:palette.text}}>{diagnosticsIdentity}</Text>
            <Text style={{color:palette.text}}>Scegli Elimina e seleziona i servizi. La conferma diventa “Analizza senza eliminare”. Gli identificativi sono indicati con alias S1, S2, senza mostrarne i valori.</Text>
            {selected === 'delete' && <>
              <Pressable accessibilityRole="button" accessibilityLabel="Analizza selezione senza eliminare"
                disabled={diagnosticBusy || rapidState.busy} onPress={runDeleteDiagnostic} style={{padding:12}}>
                <Text style={{color:palette.text}}>Analizza selezione senza eliminare</Text>
              </Pressable>
              {diagnosticReport.map((line,index) => <Text key={index} selectable style={{color:palette.text}}>{line}</Text>)}
            </>}
          </>}
        </View>}
        <View style={styles.panelTitle}>
          <Text accessibilityRole="header" style={[styles.quickText, { color: accentoRapido }]}>{operazioniRapide ? 'Turni rapidi attivi' : 'Turni rapidi · anteprima senza salvataggio'}</Text>
          {button('Chiudi turni rapidi', 'close', () => cambiaPannello(false))}
        </View>
        {operazioniRapide && selected !== 'delete' && <Text style={[styles.help, { color: palette.text }]}>Scegli un turno e tocca tutte le giornate desiderate</Text>}
        {!!modelloAttivo && <Text accessibilityLiveRegion="polite" style={[styles.modeText, { color: accentoRapido }]}>
          Selezionato · {modelloAttivo.nome}{modelloAttivo.inizio ? ` · ${modelloAttivo.inizio}–${modelloAttivo.fine}` : ''}
        </Text>}
        <Text style={[styles.quickGroup, { color: palette.textMuted }]}>Turni di lavoro</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.quickList}>
          {barraModelli(turniRapidi)}
          <Pressable accessibilityRole="button" accessibilityLabel={operazioniRapide ? 'Elimina · selezione dei servizi' : 'Elimina · anteprima senza cancellazioni'} accessibilityState={{ selected: selected === 'delete' }}
            onPress={() => chooseModel('delete')} style={[styles.quick, { borderColor: palette.error, backgroundColor: palette.surfaceRaised }]}>
            <Ionicons name="trash-outline" size={20} color={palette.error} /><Text style={[styles.quickText, { color: palette.text }]}>Elimina</Text>
          </Pressable>
        </ScrollView>
        <Text style={[styles.quickGroup, { color: palette.textMuted }]}>Riposi e assenze</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.quickList}>{barraModelli(assenzeRapide, true)}</ScrollView>
        {operazioniRapide && <Text testID="rapid-saved-count" accessibilityLiveRegion="polite" style={[styles.quickGroup, { color: palette.text }]}>
          Giornate salvate · {giornateSalvate.size}
        </Text>}
        <Text accessibilityLiveRegion="polite" style={[styles.help, { color: palette.textMuted }]}>{(numeroInAttesa > 0 ? `In salvataggio o in coda · ${numeroInAttesa}` : notice) || (rapidState.uncertain ? rapidState.message : '') || previewNotice}</Text>
        {(!operazioniRapide || selected === 'delete') && <Text testID="rapid-selection-count" accessibilityLiveRegion="polite" style={[styles.help, { color: palette.text }]}>{dates.length} date selezionate</Text>}
        {operazioniRapide && selected === 'delete' && rapidState.canDelete && <Pressable accessibilityRole="button"
          accessibilityLabel="Più date" accessibilityState={{ selected: multipleDelete, disabled: rapidState.busy }} disabled={rapidState.busy}
          onPress={() => { setMultipleDelete(!multipleDelete); setDates([]); setTargets([]); setDeletionRows([]); setPreview(null); setNotice(''); }} style={styles.menuRow}>
          <Text style={{ color: testoTema(palette, palette.homeAccent) }}>{multipleDelete ? '✓ Più date' : 'Più date'}</Text>
        </Pressable>}
        {operazioniRapide && selected === 'delete' && multipleDelete && targets.length > 0 && <Pressable accessibilityRole="button"
          accessibilityLabel="Riepilogo selezione" disabled={rapidState.busy}
          onPress={() => setPreview({ plan: prepare(), warning: '', deletePhase: 'confirm' })} style={styles.menuRow}>
          <Text style={{ color: testoTema(palette, palette.homeAccent) }}>Riepilogo · {targets.length} servizi</Text>
        </Pressable>}
        {!!selected && !operazioniRapide && dates.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel={selected === 'delete' ? 'Rivedi eliminazioni' : 'Applica turni'}
          onPress={() => setPreview({ plan: prepare(), warning: '' })} style={[styles.menuRow, { backgroundColor: palette.surfaceRaised, borderRadius: 12 }]}>
          <Text style={[styles.quickText, { color: testoTema(palette, palette.homeAccent) }]}>{selected === 'delete' ? 'Rivedi eliminazioni' : 'Applica turni'}</Text>
          <Ionicons name="chevron-forward" size={20} color={testoTema(palette, palette.homeAccent, 3)} />
        </Pressable>}
        {operazioniRapide && rapidState.uncertain && <Pressable accessibilityRole="button" accessibilityLabel="Verifica esito" disabled={rapidState.busy}
          onPress={() => operazioniRapide.verificaEsito()} style={styles.menuRow}><Text style={{color:testoTema(palette, palette.homeAccent)}}>Verifica esito</Text></Pressable>}
        {operazioniRapide && rapidState.lastId != null && rapidState.canUndo && <Pressable accessibilityRole="button"
          accessibilityLabel="ANNULLA ultimo inserimento" disabled={rapidState.busy} onPress={() => { reviewUndo();
            const row = tuttiTurni.find(t => String(t.id) === String(rapidState.lastId));
            setDeletionRows(row ? [JSON.parse(JSON.stringify(row))] : []);
          }} style={styles.menuRow}><Text style={{color:palette.textMuted}}>ANNULLA ultimo inserimento</Text></Pressable>}
        {operazioniRapide && <Pressable accessibilityRole="button" disabled={rapidState.busy || diagnosticBusy || numeroInAttesa > 0}
          onPress={() => cambiaPannello(false)} style={styles.guideAction}>
          <Text style={[styles.quickText, { color: accentoRapido }]}>Termina inserimento rapido</Text>
        </Pressable>}
      </View>}
      <View style={styles.week}>{['LU', 'MA', 'ME', 'GI', 'VE', 'SA', 'DO'].map(day => <Text key={day} style={[styles.weekday, { color: palette.textMuted }]}>{day}</Text>)}</View>
      </View>
      {layoutReady && !gridLayout.fits && <Text testID="calendar-layout-scroll-notice" accessibilityLiveRegion="polite"
        style={[styles.layoutNotice, { color: palette.textMuted, fontSize: 12 * scaledFont }]}>Spazio ridotto: scorri per visualizzare tutte le settimane del calendario.</Text>}
      <View testID="calendar-grid" {...pan.panHandlers} style={[styles.grid, { height: gridLayout.gridHeight }]}>
        {Array.from({ length: cells.length / 7 }, (_, week) => <View key={week} style={[styles.weekRow, { flexBasis: weekMinHeights[week], minHeight: weekMinHeights[week] }]}>
          {cells.slice(week * 7, week * 7 + 7).map((day, column) => {
            if (!day) return <View key={`empty-${column}`} style={styles.empty} />;
            const servizi = serviziPerGiorno.get(day) || [];
            const work = servizi.map(({ turno }) => turno);
            const personal = filtroAgenda === 'lavoro' ? [] : impegniPersonali.filter(t => Number(t.giorno) === day);
            const colori = coloriGiornata(work, palette);
            const suFondo = (color, min = 4.5) => coloreSuSfondo(color, colori.sfondo, min);
            const labels = servizi.map(({ turno, postazione }) => turno.tipo === 'turno'
              ? [`${turno.inizio}–${turno.fine}`, postazione].filter(Boolean).join(', ')
              : nomeTipo(turno.tipo));
            const isToday = day === today.getDate() && mese === today.getMonth() && anno === today.getFullYear();
            const rapidSelected = panel && (!operazioniRapide || selected === 'delete') && dates.includes(chiaveDataRapida(anno, mese, day));
            const active = panel ? rapidSelected : Number(giornoSelezionato) === day;
            return <Pressable key={day} testID={`calendar-day-${day}`} accessibilityRole="button"
              accessibilityLabel={`${day} ${title}, ${labels.length ? labels.join('; ') : 'nessun turno'}${personal.length ? `, ${personal.length} impegni personali` : ''}`}
              disabled={!!operazioniRapide && rapidState.busy && (!panel || !modelloAttivo)} accessibilityState={{ selected: active, busy: !!operazioniRapide && rapidState.busy && rapidState.pendingDate === chiaveDataRapida(anno,mese,day) }} accessibilityHint={panel ? (operazioniRapide && selected !== 'delete' ? 'Salva il modello selezionato in questa giornata dopo i controlli' : 'Seleziona o deseleziona la data da rivedere') : 'Apri i turni e gli impegni della giornata. Tieni premuto per selezionare la data'}
              onPress={() => dayPress(day)} onLongPress={() => { if (!panel) onSelectDay(day); }} style={({ pressed }) => [styles.day, { minHeight: cellContentMinimum, borderWidth: rapidSelected ? 2 : 1, borderStyle: active ? 'dashed' : 'solid', borderColor: pressed || active || isToday ? suFondo(palette.homeAccent, 3) : colori.bordo, backgroundColor: colori.sfondo }]}>
              <Text style={[styles.dayNumber, { color: suFondo(isToday ? palette.homeAccent : palette.text), textDecorationLine: isToday ? 'underline' : 'none' }]}>{day}</Text>
              {operazioniRapide && rapidState.busy && rapidState.pendingDate === chiaveDataRapida(anno,mese,day) && <ActivityIndicator testID="rapid-saving" size="small" color={suFondo(palette.homeAccent, 3)} />}
              {operazioniRapide && panel && giornateSalvate.has(chiaveDataRapida(anno, mese, day)) && <Ionicons name="checkmark-circle" size={16} color={suFondo(palette.homeAccent, 3)} />}
              {rapidSelected && <Ionicons name="checkmark-circle" size={16} color={suFondo(palette.homeAccent, 3)} />}
              {showTimes && servizi.slice(0, 2).map(({ turno: shift, postazione }, index) => {
                const mark = indicatoreServizio(shift, colori.sfondo);
                return <View key={String(shift.id ?? index)} testID={`calendar-shift-${day}-${index}`} style={[styles.shiftMark, { borderColor: coloreSuSfondo(mark.bordo, mark.sfondo, 3), backgroundColor: mark.sfondo }]}>
                  <Text style={[styles.shiftLabel, { color: coloreSuSfondo(mark.testo, mark.sfondo) }]}>{shift.tipo === 'turno' ? (inlineTimes ? `${shift.inizio}–${shift.fine}` : `${shift.inizio}\n${shift.fine}`) : mark.etichetta || nomeTipo(shift.tipo)}</Text>
                  {!!postazione && <Text testID={`calendar-postazione-${day}-${index}`} numberOfLines={righePostazione(Math.min(servizi.length, 2))}
                    ellipsizeMode="tail" style={[styles.shiftPostazione, { color: coloreSuSfondo(palette.textMuted, mark.sfondo) }]}>{postazione}</Text>}
                </View>;
              })}
              {!!labels.length && (!showTimes || labels.length > 2) && <Text testID={`calendar-count-${day}`} style={[styles.shiftLabel, { color: suFondo(palette.textMuted) }]}>{labels.length}{'\n'}servizi</Text>}
              {!!personal.length && <Ionicons name="calendar-outline" size={13} color={suFondo(palette.homeAccentSecondary || palette.homeAccent, 3)} />}
            </Pressable>;
          })}
        </View>)}
      </View>
      <View onLayout={updateLayoutHeight('bottom')}>{children}</View>
    </ScrollView>
    <Modal visible={dailyDay !== null && !panel} transparent animationType="fade"
      onRequestClose={() => setDailyDay(null)}>
      <View style={styles.dailyShade}>
        <Pressable accessibilityRole="button" accessibilityLabel="Chiudi giornata" onPress={() => setDailyDay(null)} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal testID="calendar-day-modal" style={[styles.dailyBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={styles.dailyHeader}>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={[styles.dailyTitle, { color: palette.text }]}>{dailyDateLabel}</Text>
              <Text style={[styles.help, { color: palette.textMuted }]}>Turni e impegni della giornata</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Chiudi giornata" onPress={() => setDailyDay(null)} style={styles.dailyClose}>
              <Ionicons name="close" size={23} color={palette.text} />
            </Pressable>
          </View>
          <ScrollView style={styles.dailyList} contentContainerStyle={{ gap: 8 }}>
            {dailyShifts.map((record, index) => {
              const mark = indicatoreServizio(record, coloriGiornata([record], palette).sfondo);
              const time = record.tipo === 'turno' && (record.inizio || record.fine)
                ? `${record.inizio || '—'}–${record.fine || '—'}`
                : nomeTipo(record.tipo);
              const label = record.tipo === 'turno'
                ? (record.indirizzo_servizio || record.luogo || 'Servizio')
                : nomeTipo(record.tipo);
              return <Pressable key={`lavoro-${record.id ?? index}`} accessibilityRole="button"
                accessibilityLabel={`Apri ${record.tipo === 'turno' ? 'turno' : 'servizio'} ${time}, ${label}`}
                onPress={() => { setDailyDay(null); if (onOpenShift) onOpenShift(record); }}
                style={[styles.dailyItem, { backgroundColor: mark.sfondo, borderColor: mark.bordo }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.dailyItemTime, { color: coloreSuSfondo(mark.testo, mark.sfondo) }]}>{time}</Text>
                  <Text style={[styles.dailyItemTitle, { color: coloreSuSfondo(palette.text, mark.sfondo) }]}>{label}</Text>
                </View>
                <Ionicons name="chevron-forward" size={19} color={coloreSuSfondo(mark.testo, mark.sfondo, 3)} />
              </Pressable>;
            })}
            {!dailyShifts.length && <Text style={[styles.dailyEmpty, { color: palette.textMuted }]}>Nessun turno o servizio.</Text>}
            {dailyPersonal.map((evento, index) => {
              const time = evento.tuttoIlGiorno ? 'Tutto il giorno' : `${evento.inizio || 'Orario non indicato'}${evento.fine ? `–${evento.fine}` : ''}`;
              const label = `${evento.titolo || 'Impegno personale'}${evento.luogo ? ` · ${evento.luogo}` : ''}`;
              return <Pressable key={`personale-${evento.id ?? index}`} accessibilityRole="button"
                accessibilityLabel={`Apri impegno personale ${time}, ${evento.titolo || 'Impegno personale'}`}
                onPress={() => { setDailyDay(null); if (onOpenPersonal) onOpenPersonal(evento); }}
                style={[styles.dailyItem, { backgroundColor: palette.surfaceRaised, borderColor: palette.homeAccentSecondary || palette.homeAccent }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.dailyItemTime, { color: palette.homeAccentSecondary || palette.homeAccent }]}>{time}</Text>
                  <Text style={[styles.dailyItemTitle, { color: palette.text }]}>{label}</Text>
                </View>
                <Ionicons name="chevron-forward" size={19} color={palette.homeAccentSecondary || palette.homeAccent} />
              </Pressable>;
            })}
            {!dailyPersonal.length && <Text style={[styles.dailyEmpty, { color: palette.textMuted }]}>Nessun impegno personale.</Text>}
          </ScrollView>
          {typeof onAddToDay === 'function' && <Pressable accessibilityRole="button" accessibilityLabel="Aggiungi turno o impegno"
            onPress={() => { const day = dailyDay; setDailyDay(null); onAddToDay(day); }}
            style={[styles.dailyAdd, { backgroundColor: palette.surfaceRaised, borderColor: palette.homeAccent }]}>
            <Ionicons name="add-circle-outline" size={21} color={palette.homeAccent} />
            <Text style={[styles.dailyAddText, { color: palette.text }]}>Aggiungi turno o impegno</Text>
          </Pressable>}
        </View>
      </View>
    </Modal>
    <TurniRapidiPreview plan={operazioniRapide && preview?.plan.mode !== 'delete' ? null : preview?.plan || null} warning={preview?.warning || ''} palette={palette}
      confirmLabel={operazioniRapide ? preview?.plan.mode === 'delete' ? 'Conferma eliminazione' : preview?.occupiedConfirmation ? 'Conferma aggiunta' : 'Salva turno' : 'Conferma simulazione'}
      disabledReason={rapidState.busy ? 'Operazione in corso…' : operazioniRapide && preview?.plan.mode === 'delete' && !rapidState.canDelete ? rapidState.deleteReason : ''}
      realMode={!!operazioniRapide} draft={preview?.draft} onChangeModel={operazioniRapide ? changeDraft : null}
      deleteFlow={operazioniRapide && selected === 'delete' ? {
        phase: preview?.deletePhase || 'confirm', activeDate: preview?.activeDate,
        multiple: multipleDelete, busy: rapidState.busy || diagnosticBusy,
        diagnosticMode: diagnosticReadOnly, diagnosticReport, diagnosticsIdentity,
        blocked: !rapidState.canDelete || !!preview?.stale,
        blockedReason: preview?.stale ? '' : 'Per sicurezza, apri il turno per gestirlo.',
        onOpenShift: typeof onOpenShift === 'function' ? openOriginalShift : null,
        onKeepSelection: closeDeletePreview,
        onAddDates: () => { if (!rapidState.busy && !diagnosticLock.current && !confirmation.current) { setMultipleDelete(true); setPreview(null); } },
      } : null}
      onToggleRecord={toggleRecord} onConfirm={confirmSimulation}
      onCancel={() => { if (operazioniRapide && selected === 'delete') closeDeletePreview(); else if (!rapidState.busy) setPreview(null); }} />
    <Modal visible={menu} transparent animationType="none" onRequestClose={() => setMenu(false)}>
      <SafeAreaView style={styles.menuShade}>
        <Pressable accessibilityRole="button" accessibilityLabel="Chiudi menu calendario" onPress={() => setMenu(false)} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.menuBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          {[["Lista turni", onOpenShiftList], ["Aggiungi turno o impegno", onAddToDay]].map(([label, action]) => typeof action === 'function' && (
            <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={rapidState.busy} onPress={() => { setMenu(false); action(); }} style={styles.menuRow}>
              <Text style={[styles.menuLabel, { color: palette.text }]}>{label}</Text><Ionicons name="chevron-forward" size={18} color={testoTema(palette, palette.homeAccent, 3)} />
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="CONFIGURA TURNI RAPIDI" disabled={rapidState.busy} onPress={() => { setMenu(false); if (onConfigureQuickShifts) onConfigureQuickShifts(); else setConfigurazione(true); }} style={styles.menuRow}>
            <Text style={[styles.menuLabel, { color: palette.text }]}>CONFIGURA TURNI RAPIDI</Text><Ionicons name="chevron-forward" size={18} color={testoTema(palette, palette.homeAccent, 3)} />
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
    <Modal visible={configurazione} animationType="none" onRequestClose={() => setConfigurazione(false)}>
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}><ScrollView contentContainerStyle={styles.page}>
        {button('Torna al Calendario', 'arrow-back', () => setConfigurazione(false))}
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Configura turni rapidi</Text>
        <Text style={[styles.help, { color: palette.textMuted }]}>Anteprima di sola lettura dei modelli esistenti. La configurazione dei modelli non viene modificata da questa schermata.</Text>
        {turniRapidi.map(t => <View key={t.id} style={[styles.quickPanel, { borderColor: palette.border, backgroundColor: palette.surface }]}>
          <Text style={[styles.quickText, { color: palette.text }]}>{t.nome} · {t.inizio}–{t.fine}</Text>
          <Text style={[styles.help, { color: palette.textMuted }]}>{[t.operativita, t.postazione].filter(Boolean).join(' · ')}</Text>
        </View>)}
      </ScrollView></SafeAreaView>
    </Modal>
    {overlay}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#03081B' }, scroll: { flex: 1 }, page: { flexGrow: 1, paddingHorizontal: 12, paddingBottom: 12, maxWidth: 720, width: '100%', alignSelf: 'center' }, layoutNotice: { minHeight: 38, paddingHorizontal: 8, paddingVertical: 6, textAlign: 'center' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingVertical: 4 }, heading: { flex: 1, minWidth: 76 }, title: { color: '#F2F7FF', fontSize: 22, fontWeight: '800' }, demo: { color: '#B9CBE5', fontSize: 9, marginTop: 3 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 2, shadowOpacity: 0.3, shadowRadius: 6, elevation: 2, borderColor: '#3A6C9B', borderRadius: 14, paddingHorizontal: 10, justifyContent: 'center', backgroundColor: '#101F3A' }, activeChip: { borderColor: '#89E9FF', backgroundColor: '#1C3054' }, chipText: { color: '#A2E5FF', fontSize: 12, fontWeight: '700' },
  rapidGlow: { position: 'absolute', top: -1, bottom: -1, left: -1, right: -1, borderWidth: 2, borderRadius: 14 },
  rapidGuide: { borderWidth: 1, borderRadius: 14, marginBottom: 8, paddingHorizontal: 12, paddingBottom: 4 },
  rapidArrow: { alignSelf: 'flex-end', marginRight: 98, marginTop: 4 },
  guideAction: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 4 },
  quickGroup: { fontSize: 12, fontWeight: '700', marginVertical: 5 },
  month: { flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 8 }, monthTitle: { flex: 1, color: '#F2F7FF', fontSize: 20, fontWeight: '700', textAlign: 'center', textTransform: 'capitalize' },
  summaryCards: {flexDirection:'row',gap:8,marginBottom:10},summaryCard:{flex:1,minWidth:0,paddingHorizontal:6,paddingVertical:7,borderRadius:14,borderWidth:1,backgroundColor:'#0B1530',alignItems:'center',justifyContent:'center',gap:3},summaryLabel:{color:'#CBD8EC',fontSize:10,fontWeight:'600'},summaryValue:{color:'#F2F7FF',fontSize:19,fontWeight:'800'},
  quickPanel: { backgroundColor: '#0B1530', borderWidth: 1, borderColor: '#2F527C', borderRadius: 18, paddingHorizontal: 10, marginBottom: 10 }, panelTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, help: { color: '#C7D6EB', fontSize: 12, flexShrink: 1 }, quickList: { gap: 8, paddingBottom: 4 }, quick: { minHeight: 52, minWidth: 76, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, alignItems: 'center', justifyContent: 'center', gap: 3 }, quickText: { color: '#F2F7FF', fontSize: 14, fontWeight: '800' }, quickTime: { color: '#BBCDE7', fontSize: 10 }, modeText: { color: '#A4DAEF', fontSize: 11, marginVertical: 8 },
  week: { flexDirection: 'row', marginBottom: 6 }, weekday: { flex: 1, textAlign: 'center', color: '#9DB9DA', fontSize: 11, fontWeight: '700' }, grid: { flexGrow: 1, gap: 4 }, weekRow: { flex: 1, flexDirection: 'row', gap: 3 }, empty: { flex: 1 }, day: { flex: 1, minWidth: 0, borderRadius: 10, borderWidth: 1, paddingVertical: 6, paddingHorizontal: 2, gap: 4, alignItems: 'center' }, dayNumber: { color: '#F2F7FF', fontSize: 14, fontWeight: '700' }, shiftMark: { maxWidth: '100%', borderBottomWidth: 2, paddingBottom: 2 }, shiftLabel: { color:'#BDCCE3',fontSize: 10, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  shiftPostazione: { fontSize: 9, lineHeight: 11, fontWeight: '600', textAlign: 'center', includeFontPadding: false },
  menuShade: { flex: 1, padding: 20, backgroundColor: '#00000099', alignItems: 'flex-end' }, menuBox: { width: '100%', maxWidth: 320, borderRadius: 20, borderWidth: 1, borderColor: '#345C8D', padding: 10, backgroundColor: '#0C1630' }, menuRow: { minHeight: 52, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }, menuLabel: { color: '#F2F7FF', flexShrink: 1, fontSize: 15 },
  dailyShade: { flex: 1, justifyContent: 'center', padding: 18, backgroundColor: '#00000099' }, dailyBox: { width: '100%', maxWidth: 560, maxHeight: '82%', alignSelf: 'center', borderRadius: 22, borderWidth: 1, padding: 16 }, dailyHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }, dailyTitle: { fontSize: 18, fontWeight: '900', textTransform: 'capitalize' }, dailyClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, dailyList: { flexGrow: 0, flexShrink: 1 }, dailyEmpty: { paddingVertical: 8, fontSize: 13 }, dailyItem: { minHeight: 62, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 10 }, dailyItemTime: { fontSize: 11, fontWeight: '900' }, dailyItemTitle: { fontSize: 14, fontWeight: '700', marginTop: 3 }, dailyAdd: { minHeight: 50, borderWidth: 1, borderRadius: 15, marginTop: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, dailyAddText: { fontSize: 14, fontWeight: '900' },
});
