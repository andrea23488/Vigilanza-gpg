import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { bozzaProfiloGuidato, modificheProfiloGuidato, percentualeProfilo, RUOLI_PROFILO } from './profiloGuidato';

export default function ProfiloGuidatoScreen({ palette, profilo, salvato, metadata, iniziale, scegliFoto, onSalva, onEsci }) {
  const [bozza, setBozza] = useState(() => bozzaProfiloGuidato(profilo, metadata));
  const [foto, setFoto] = useState(null);
  const [errore, setErrore] = useState('');
  const [occupato, setOccupato] = useState(false);
  const blocco = useRef(false);
  const cambiati = useRef(new Set());
  const fotoVisibile = foto || profilo.foto_url;
  const percentuale = percentualeProfilo({ ...bozza, foto_url: fotoVisibile });

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!iniziale && !blocco.current) onEsci();
      return true;
    });
    return () => back.remove();
  }, [iniziale, onEsci]);

  function cambia(campo, valore) {
    cambiati.current.add(campo);
    setBozza(dati => ({ ...dati, [campo]: valore }));
  }

  async function esegui(operazione) {
    if (blocco.current) return;
    blocco.current = true;
    setErrore('');
    setOccupato(true);
    try {
      await operazione();
    } catch (error) {
      setErrore(error?.message || 'Operazione non riuscita. Riprova.');
    } finally {
      blocco.current = false;
      setOccupato(false);
    }
  }

  function campo(id, label, options = {}) {
    return <View style={styles.field}>
      <Text style={{ color: palette.text, fontWeight: '700' }}>{label}</Text>
      <TextInput value={bozza[id]} accessibilityLabel={label} editable={!occupato}
        onChangeText={value => cambia(id, value)} maxLength={id === 'nome' || id === 'cognome' ? 80 : 160}
        style={[styles.input, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface }]} {...options} />
    </View>;
  }

  return <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
    <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentContainerStyle={styles.content}>
      {!iniziale && <Pressable accessibilityRole="button" disabled={occupato} onPress={onEsci} style={styles.back}>
        <Ionicons name="arrow-back" size={22} color={palette.text} />
        <Text style={{ color: palette.text }}>Indietro</Text>
      </Pressable>}
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {iniziale ? 'Benvenuto in Vigilanza GPG' : 'Completa il tuo profilo'}
      </Text>
      <Text style={{ color: palette.textMuted }}>Nome e cognome sono obbligatori. Puoi aggiungere gli altri dati anche più tardi.</Text>
      <View accessible accessibilityRole="progressbar" accessibilityLabel="Completamento profilo"
        accessibilityValue={{ min: 0, max: 100, now: percentuale }}>
        <Text style={{ color: palette.text, fontWeight: '700', marginBottom: 8 }}>Profilo · {percentuale}%</Text>
        <View style={[styles.progress, { backgroundColor: palette.surfaceRaised }]}>
          <View style={{ width: `${percentuale}%`, height: '100%', backgroundColor: palette.accent }} />
        </View>
      </View>
      <Pressable accessibilityRole="button" disabled={occupato} style={[styles.photo, { borderColor: palette.border, backgroundColor: palette.surface }]}
        onPress={() => esegui(async () => { const uri = await scegliFoto(); if (uri) setFoto(uri); })}>
        {fotoVisibile ? <Image source={{ uri: fotoVisibile }} style={styles.avatar} />
          : <Ionicons name="camera-outline" size={23} color={palette.text} />}
        <Text style={{ color: palette.text, fontWeight: '700' }}>{fotoVisibile ? 'Cambia foto' : 'Aggiungi una foto'}</Text>
      </Pressable>
      <View style={styles.row}>{campo('nome', 'Nome', { autoCapitalize: 'words', autoComplete: 'given-name' })}
        {campo('cognome', 'Cognome', { autoCapitalize: 'words', autoComplete: 'family-name' })}</View>
      {campo('ruolo', 'Professione')}
      <View style={styles.row}>{RUOLI_PROFILO.map((ruolo, indice) => (
        <Pressable key={ruolo} accessibilityRole="button" accessibilityState={{ selected: bozza.ruolo === ruolo }}
          disabled={occupato} onPress={() => cambia('ruolo', ruolo)}
          style={[styles.tag, { borderColor: bozza.ruolo === ruolo ? palette.accent : palette.border, backgroundColor: palette.surface }]}>
          <Text style={{ color: palette.text }}>{indice ? 'Fiduciario' : 'GPG'}</Text>
        </Pressable>
      ))}</View>
      <View style={styles.row}>{campo('azienda', 'Azienda')}{campo('sede', 'Sede lavorativa')}</View>
      {campo('codice_gpg', 'Codice GPG o matricola', { autoCapitalize: 'characters', autoCorrect: false })}
      {!!errore && <Text accessibilityRole="alert" style={{ color: palette.error }}>{errore}</Text>}
      <Pressable accessibilityRole="button" accessibilityState={{ busy: occupato }} disabled={occupato}
        onPress={() => esegui(() => onSalva(modificheProfiloGuidato(bozza, salvato, iniziale, cambiati.current), foto))}
        style={[styles.submit, { backgroundColor: palette.accent }]}>
        {occupato ? <ActivityIndicator color={palette.onAccent} /> : <Text style={{ color: palette.onAccent, fontWeight: '800' }}>
          {iniziale ? 'Salva e continua' : 'Salva profilo'}
        </Text>}
      </Pressable>
      {iniziale && <Pressable accessibilityRole="button" disabled={occupato} onPress={onEsci} style={styles.back}>
        <Text style={{ color: palette.textMuted }}>Esci dall’account</Text>
      </Pressable>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 620, alignSelf: 'center', padding: 20, gap: 14 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 28, fontWeight: '800' },
  progress: { height: 7, borderRadius: 4, overflow: 'hidden' },
  photo: { minHeight: 52, borderWidth: 1, borderRadius: 14, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  field: { flexGrow: 1, flexBasis: 140, gap: 6 },
  input: { borderWidth: 1, borderRadius: 12, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  tag: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 },
  submit: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 14, padding: 10 },
});
