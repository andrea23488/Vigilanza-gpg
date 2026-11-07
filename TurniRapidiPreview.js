import React from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { STATI_ANTEPRIMA_RAPIDI } from './turniRapidiAnteprima';

const data = key => key.split('-').reverse().join('/');
const servizio = t => `${t.inizio}–${t.fine}${t.luogo ? ` · ${t.luogo}` : ''}${t.postazione ? ` · ${t.postazione}` : ''}`;

export default function TurniRapidiPreview({ plan, warning = '', disabledReason = '', confirmLabel = 'Conferma simulazione', realMode = false, palette, onToggleRecord, onConfirm, onCancel, draft, onChangeModel, deleteFlow }) {
  if (!plan) return null;
  if (realMode && plan.mode === 'delete' && deleteFlow) return <EliminazioneRapida
    plan={plan} flow={deleteFlow} warning={warning} palette={palette}
    onToggleRecord={onToggleRecord} onConfirm={onConfirm} onCancel={onCancel} />;
  const text = { color: palette.text }, muted = { color: palette.textMuted };
  return <Modal visible animationType="none" onRequestClose={onCancel}>
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.page}>
        <Text accessibilityRole="header" style={[styles.title, text]}>{realMode ? plan.mode === 'delete' ? 'Elimina turni selezionati' : 'Anteprima turno' : plan.mode === 'delete' ? 'Elimina turni · simulazione' : 'Applica turni · simulazione'}</Text>
        <Text style={muted}>{realMode ? plan.mode === 'delete' ? 'Controlla i singoli servizi prima di confermare. Gli altri turni restano invariati.' : 'Modifica i dati se necessario e conferma. Il turno sarà salvato nel tuo account dopo la conferma.' : 'Solo anteprima: la conferma non salva e non elimina dati reali.'}</Text>
        {!!disabledReason && <Text accessibilityLiveRegion="polite" style={[styles.reason, text]}>{disabledReason}</Text>}
        {!!warning && <Text accessibilityLiveRegion="assertive" style={[styles.reason, text]}>{warning}</Text>}
        {realMode && plan.mode === 'insert' && draft && onChangeModel && <View style={[styles.card, { borderColor: palette.border, backgroundColor: palette.surface }]}>
          {[['inizio', 'Inizio'], ['fine', 'Fine'], ['operativita', 'Operatività'], ['postazione', 'Postazione / indirizzo'], ['localitaMeteo', 'Località meteo']].map(([field, label]) => <View key={field}>
            <Text style={text}>{label}</Text>
            <TextInput accessibilityLabel={label} value={draft[field] || ''} editable={!disabledReason}
              onChangeText={value => onChangeModel({ [field]: value })} autoCorrect={false}
              placeholder={field === 'inizio' || field === 'fine' ? 'HH:MM' : ''} placeholderTextColor={palette.textMuted}
              style={{ color:palette.text, minHeight:48, padding:10, borderWidth:1, borderColor:palette.border, borderRadius:8 }} />
          </View>)}
        </View>}
        {plan.model && <View style={[styles.card, { borderColor: palette.border, backgroundColor: palette.surface }]}>
          <Text style={[styles.heading, text]}>{plan.model.nome} · {plan.model.inizio}–{plan.model.fine}</Text>
          {!!plan.model.operativita && <Text style={text}>{plan.model.operativita}</Text>}
          <Text style={muted}>Postazione: {plan.model.postazione || 'non specificata'}</Text>
        </View>}
        <Text accessibilityLiveRegion="polite" style={[styles.heading, text]}>{plan.rows.length} date · {plan.operationCount} operazioni proposte · {plan.blocked} date da verificare</Text>
        {plan.rows.map(row => <View key={row.date} style={[styles.card, { borderColor: row.blocked ? palette.error : palette.border, backgroundColor: palette.surface }]}>
          <Text accessibilityRole="header" style={[styles.heading, text]}>{data(row.date)}</Text>
          <Text style={muted}>{row.states.map(s => STATI_ANTEPRIMA_RAPIDI[s]).join(' · ')}</Text>
          {previewExisting(row, plan.mode) && <View accessibilityLabel="Turni già presenti, non modificati" style={{ gap: 6 }}>
            <Text style={[styles.heading, text]}>Turni già presenti · restano invariati</Text>
            {row.existing.filter(t => t.tipo === 'turno').map((t, i) => <Text key={`${row.date}-existing-${i}`} style={muted}>
              {servizio(t)}
            </Text>)}
          </View>}
          {row.candidate && <Text style={text}>Aggiunta proposta: {row.candidate.tipo === 'turno' ? servizio(row.candidate) : row.candidate.tipo}. I record esistenti restano invariati.</Text>}
          {row.conflicts.map((t, i) => <Text key={`${t.key}-${i}`} style={text}>Conflitto: {data(t.date)} · {t.tipo === 'turno' ? servizio(t) : t.tipo}</Text>)}
          {plan.mode === 'delete' && row.choices.map((t, i) => <Pressable key={`${t.key}-${i}`} accessibilityRole="checkbox"
            accessibilityLabel={`Elimina servizio ${t.id || 'senza ID'} del ${data(row.date)}, ${servizio(t)}`}
            accessibilityState={{ checked: t.selected, disabled: !t.identifiable }} disabled={!t.identifiable}
            onPress={() => onToggleRecord(t.key)} style={[styles.choice, { borderColor: t.selected ? palette.homeAccent : palette.border, backgroundColor: palette.surfaceRaised }]}>
            <Text style={text}>{t.selected ? '☑' : '☐'} {servizio(t)} · ID {t.id || 'non disponibile'}</Text>
            {!t.identifiable && <Text style={muted}>Identificativo mancante o ambiguo: operazione non consentita.</Text>}
          </Pressable>)}
          {!!row.reason && <Text accessibilityLiveRegion="polite" style={[styles.reason, text]}>{row.reason}</Text>}
        </View>)}
        <Pressable accessibilityRole="button" accessibilityLabel={confirmLabel} accessibilityState={{ disabled: !plan.canConfirm || !!disabledReason }} disabled={!plan.canConfirm || !!disabledReason}
          onPress={onConfirm} style={[styles.button, { backgroundColor: palette.homeAccent, opacity: plan.canConfirm && !disabledReason ? 1 : 0.45 }]}>
          <Text style={{ color: palette.onAccent || palette.text }}>{confirmLabel}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Annulla e torna al Calendario" onPress={onCancel} style={[styles.button, { borderWidth: 1, borderColor: palette.border }]}>
          <Text style={text}>Annulla e torna al Calendario</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

function previewExisting(row, mode) {
  return mode === 'insert' && Array.isArray(row.existing) && row.existing.some(t => t.tipo === 'turno');
}

function EliminazioneRapida({ plan, flow, warning, palette, onToggleRecord, onConfirm, onCancel }) {
  const text = { color: palette.text }, muted = { color: palette.textMuted };
  const choosing = flow.phase === 'choose';
  const visibleRows = choosing ? plan.rows.filter(row => row.date === flow.activeDate) : plan.rows;
  const format = t => `${String(t.inizio).slice(0, 5)}–${String(t.fine).slice(0, 5)} · ${t.postazione || t.luogo || 'Postazione non indicata'}`;
  const night = t => t.inizio && t.fine && String(t.fine).slice(0, 5) <= String(t.inizio).slice(0, 5);
  const count = plan.operationCount;
  const label = flow.multiple && choosing ? 'Aggiungi alla selezione' : flow.diagnosticMode ? 'Analizza senza eliminare' : 'Conferma eliminazione';
  const canConfirm = flow.multiple && choosing
    ? visibleRows.some(row => row.operations.length > 0) : plan.canConfirm;
  const open = t => !flow.busy && t.identifiable !== false && flow.onOpenShift && <Pressable accessibilityRole="button"
    accessibilityLabel={`Apri turno ${t.id} del ${data(t.date)}, ${format(t)}`}
    onPress={() => flow.onOpenShift(t)} style={[styles.button, { borderWidth: 1, borderColor: palette.border }]}>
    <Text style={text}>Apri turno</Text>
  </Pressable>;
  return <Modal visible animationType="none" onRequestClose={() => { if (!flow.busy) onCancel(); }}>
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.title, text]}>{flow.diagnosticMode ? 'Diagnostica sola lettura' : flow.blocked ? 'Gestisci turno' : choosing ? 'Scegli il servizio' : count > 1 ? 'Conferma eliminazioni' : 'Conferma eliminazione'}</Text>
        {!!warning && <Text accessibilityLiveRegion="assertive" style={[styles.reason, text]}>{warning}</Text>}
        {flow.diagnosticMode && <View testID="iphone-delete-diagnostics" style={{gap:8}}>
          <Text selectable style={text}>{flow.diagnosticsIdentity}</Text>
          <Text style={text}>Solo GET. Nessuna DELETE. Nessuna modifica del calendario o del server.</Text>
          {(flow.diagnosticReport || []).map((line, index) => <Text key={index} selectable style={text}>{line}</Text>)}
        </View>}
        {flow.blocked && !!flow.blockedReason && <Text accessibilityLiveRegion="polite" style={muted}>{flow.blockedReason}</Text>}
        {visibleRows.map(row => <View key={row.date} style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Text accessibilityRole="header" style={[styles.heading, text]}>{data(row.date)}</Text>
          {(choosing || flow.blocked ? row.choices : row.operations).map(t => <View key={t.key || t.id}>
            {choosing && !flow.blocked ? <Pressable accessibilityRole="checkbox"
              accessibilityLabel={`Seleziona servizio ${t.id} del ${data(row.date)}, ${format(t)}`}
              accessibilityState={{ checked: t.selected, disabled: !t.identifiable || flow.busy }} disabled={!t.identifiable || flow.busy}
              onPress={() => onToggleRecord(t.key)} style={[styles.choice, { borderColor: t.selected ? palette.homeAccent : palette.border, backgroundColor: palette.surfaceRaised }]}>
              <Text style={text}>{t.selected ? '☑' : '☐'} {format(t)}</Text>
            </Pressable> : <Text style={text}>{format(t)}</Text>}
            {night(t) && <Text style={muted}>Termina il giorno successivo</Text>}
            {flow.blocked && open(t)}
            {t.identifiable === false && <Text style={muted}>Turno non identificabile. Aggiorna il calendario.</Text>}
          </View>)}
        </View>)}
        {flow.busy && <View accessibilityLiveRegion="polite"><ActivityIndicator testID="rapid-deleting" color={palette.homeAccent} />
          <Text style={text}>{flow.diagnosticMode ? 'Analisi in sola lettura…' : 'Eliminazione in corso…'}</Text></View>}
        {(!flow.blocked || flow.diagnosticMode) && <Pressable accessibilityRole="button" accessibilityLabel={label}
          accessibilityState={{ disabled: !canConfirm || flow.busy }} disabled={!canConfirm || flow.busy}
          onPress={flow.multiple && choosing ? flow.onKeepSelection : onConfirm}
          style={[styles.button, { backgroundColor: palette.homeAccent, opacity: canConfirm && !flow.busy ? 1 : 0.45 }]}>
          <Text style={{ color: palette.onAccent || palette.text }}>{label}</Text>
        </Pressable>}
        {!flow.multiple && !flow.blocked && !flow.busy && <Pressable accessibilityRole="button" accessibilityLabel="Seleziona altre date"
          onPress={flow.onAddDates} style={styles.button}><Text style={muted}>Seleziona altre date</Text></Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel="Annulla e torna al Calendario" disabled={flow.busy}
          accessibilityState={{ disabled: flow.busy }} onPress={onCancel} style={[styles.button, { borderWidth: 1, borderColor: palette.border, opacity: flow.busy ? 0.45 : 1 }]}>
          <Text style={text}>Torna al calendario</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, page: { padding: 16, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' },
  title: { fontSize: 24, fontWeight: '800' }, heading: { fontSize: 15, fontWeight: '700' },
  card: { padding: 12, borderRadius: 16, borderWidth: 1, gap: 8 },
  choice: { minHeight: 48, borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
  reason: { fontWeight: '600' }, button: { minHeight: 48, borderRadius: 12, padding: 12, alignItems: 'center', justifyContent: 'center' },
});
