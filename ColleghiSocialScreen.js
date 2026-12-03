import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PALETTE_ORIGINALE } from './temi';
import { nomeProfiloValido, normalizzaNomeProfilo } from './supabase/functions/_shared/identitaProfilo';

function Pulsante({ label, onPress, palette, disabled, outlined }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.button, { backgroundColor: outlined ? palette.surface : palette.accent, borderColor: palette.accent, opacity: disabled ? 0.55 : 1 }]}>
      <Text style={{ color: outlined ? palette.text : palette.onAccent, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

function SchedaCollega({ profilo, palette, azioni, onPress }) {
  const nome = [profilo.nome, profilo.cognome].filter(nomeProfiloValido).map(normalizzaNomeProfilo).join(' ') || 'Collega';
  const luogo = [profilo.azienda, profilo.sede].filter(Boolean).join(' · ');
  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={styles.identity}>
        {profilo.foto_url ? <Image source={{ uri: profilo.foto_url }} style={styles.avatar} />
          : <View style={[styles.avatar, styles.placeholder, { backgroundColor: palette.background }]}>
              <Ionicons name="person-outline" size={20} color={palette.textMuted} />
            </View>}
        <View style={styles.details}>
          <Text style={[styles.name, { color: palette.text }]}>{nome}</Text>
          {!!luogo && <Text style={{ color: palette.textMuted }}>{luogo}</Text>}
          {!!profilo.codice_gpg && <Text style={{ color: palette.textMuted }}>Codice GPG {profilo.codice_gpg}</Text>}
        </View>
      </Pressable>
      {azioni}
    </View>
  );
}

export default function ColleghiSocialScreen({
  paletteHome, ricerca, colleghi, loading, cerca, onBack, onProfile, onGestione,
  onAggiorna, onAggiungi, onAccetta, onRifiuta, utenteId, testoRicerca = '', onTestoRicerca,
}) {
  const palette = paletteHome || PALETTE_ORIGINALE;
  const [testo, setTesto] = useState(testoRicerca);
  const [risultati, setRisultati] = useState([]);
  const [prossimoOffset, setProssimoOffset] = useState(null);
  const [ricercaInCorso, setRicercaInCorso] = useState(false);
  const [erroreRicerca, setErroreRicerca] = useState('');
  const [erroreAzione, setErroreAzione] = useState('');
  const [aggiornamento, setAggiornamento] = useState(false);
  const [azione, setAzione] = useState(null);
  const request = useRef(0);
  const paginaInCorso = useRef(false);
  const relazioneInCorso = useRef(false);
  const query = testo.trim().replace(/\s+/g, ' ');

  function cambiaTesto(valore) {
    if (valore.trim().replace(/\s+/g, ' ') !== query) {
      request.current++;
      setRisultati([]);
      setProssimoOffset(null);
      setErroreRicerca('');
      setRicercaInCorso(Boolean(valore.trim()));
    }
    setTesto(valore);
    onTestoRicerca?.(valore);
  }

  async function caricaPagina(termine, offset, id) {
    paginaInCorso.current = true;
    setRicercaInCorso(true);
    setErroreRicerca('');
    try {
      const pagina = await cerca(termine, offset);
      if (id !== request.current) return;
      setRisultati(precedenti => {
        if (!offset) return pagina.risultati;
        const visti = new Set(precedenti.map(p => p.user_id));
        return [...precedenti, ...pagina.risultati.filter(p => !visti.has(p.user_id))];
      });
      setProssimoOffset(pagina.prossimoOffset);
    } catch {
      if (id === request.current) setErroreRicerca('Ricerca non disponibile. Riprova.');
    } finally {
      if (id === request.current) {
        paginaInCorso.current = false;
        setRicercaInCorso(false);
      }
    }
  }

  useEffect(() => {
    const id = ++request.current;
    paginaInCorso.current = false;
    setRisultati([]);
    setProssimoOffset(null);
    setErroreRicerca('');
    setRicercaInCorso(Boolean(query && ricerca));
    const timer = query && ricerca ? setTimeout(() => caricaPagina(query, 0, id), 350) : null;
    return () => { request.current++; clearTimeout(timer); };
  }, [query, cerca, ricerca]);

  async function aggiorna() {
    if (relazioneInCorso.current) return;
    relazioneInCorso.current = true;
    setAggiornamento(true);
    setErroreAzione('');
    try {
      await onAggiorna();
    } catch {
      setErroreAzione('Impossibile aggiornare i collegamenti. Riprova.');
    } finally {
      relazioneInCorso.current = false;
      setAggiornamento(false);
    }
  }

  useEffect(() => {
    if (ricerca) void aggiorna();
  }, [ricerca, onAggiorna]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => sub.remove();
  }, [onBack]);

  async function esegui(id, operazione) {
    if (relazioneInCorso.current) return;
    relazioneInCorso.current = true;
    setAzione(id);
    setErroreAzione('');
    try {
      await operazione();
    } catch {
      setErroreAzione('Operazione non riuscita. Aggiorna i collegamenti e riprova.');
    } finally {
      relazioneInCorso.current = false;
      setAzione(null);
    }
  }

  const relazioni = new Map(colleghi.map(c => [c.altro_user_id, c]));
  const ricevute = colleghi.filter(c => c.stato === 'in_attesa' && c.ricevuta);
  const righe = ricerca
    ? query ? risultati.map(profilo => ({ profilo, relazione: relazioni.get(profilo.user_id) }))
      : ricevute.map(relazione => ({ profilo: relazione.profilo, relazione }))
    : colleghi.filter(c => c.stato === 'accettato').map(relazione => ({ profilo: relazione.profilo, relazione }));

  const testoSecondario = { color: palette.textMuted };
  const filtro = (
    <View style={[styles.search, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <Ionicons name="search-outline" size={21} color={palette.textMuted} />
      <TextInput value={testo} onChangeText={cambiaTesto} maxLength={100}
        accessibilityLabel="Cerca per nome, cognome o codice GPG"
        placeholder="Nome, cognome o codice GPG" placeholderTextColor={palette.textMuted}
        autoCapitalize="none" autoCorrect={false} returnKeyType="search"
        style={[styles.input, { color: palette.text }]} />
    </View>
  );

  function rendiRiga({ item: { profilo, relazione } }) {
    const id = profilo?.user_id || relazione?.altro_user_id;
    if (!id || id === utenteId) return null;
    const occupato = azione === id;
    const disabled = azione !== null || aggiornamento;
    let azioni = null;
    if (ricerca) {
      if (relazione?.stato === 'accettato') {
        azioni = <Text style={testoSecondario}>Già collegato</Text>;
      } else if (relazione?.stato === 'in_attesa' && relazione.ricevuta) {
        azioni = <View style={styles.actions}>
          <Pulsante label="Accetta" palette={palette} disabled={disabled} onPress={() => esegui(id, () => onAccetta(relazione))} />
          <Pulsante label="Rifiuta" palette={palette} outlined disabled={disabled} onPress={() => esegui(id, () => onRifiuta(relazione))} />
        </View>;
      } else if (relazione?.stato === 'in_attesa') {
        azioni = <Text style={testoSecondario}>Richiesta inviata</Text>;
      } else {
        azioni = <Pulsante label="Aggiungi" palette={palette} disabled={disabled} onPress={() => onAggiungi(profilo)} />;
      }
    }
    return <SchedaCollega profilo={profilo || {}} palette={palette}
      azioni={occupato ? <ActivityIndicator color={palette.accent} accessibilityLabel="Operazione in corso" /> : azioni}
      onPress={relazione?.stato === 'accettato' ? () => onProfile(relazione) : undefined} />;
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]}>
      <View style={styles.container}>
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.back}>
          <Ionicons name="arrow-back" size={23} color={palette.text} />
          <Text style={{ color: palette.text }}>Social</Text>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          {ricerca ? 'Cerca nuovo collega' : 'Profili colleghi'}
        </Text>
        {ricerca && filtro}
        {!!erroreAzione && <Text accessibilityRole="alert" style={testoSecondario}>{erroreAzione}</Text>}
        <FlatList data={righe} renderItem={rendiRiga}
          keyExtractor={({ profilo, relazione }) => profilo?.user_id || relazione.altro_user_id}
          keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}
          refreshControl={ricerca ? <RefreshControl refreshing={aggiornamento} onRefresh={aggiorna} tintColor={palette.accent} colors={[palette.accent]} /> : undefined}
          ListHeaderComponent={ricerca && !query && ricevute.length ? <Text style={[styles.name, { color: palette.text }]}>Richieste ricevute</Text> : null}
          ListEmptyComponent={!(ricercaInCorso || erroreRicerca || aggiornamento || loading) ?
            <Text style={testoSecondario}>{ricerca ? (query ? 'Nessun collega trovato.' : 'Inserisci un nome, un cognome o un codice GPG.') : 'Nessun collega collegato'}</Text> : null}
          ListFooterComponent={ricerca ? <>
            {(ricercaInCorso || aggiornamento) && <ActivityIndicator color={palette.accent} accessibilityLabel="Caricamento" />}
            {!!erroreRicerca && <Text accessibilityRole="alert" style={testoSecondario}>{erroreRicerca}</Text>}
            {!ricercaInCorso && (prossimoOffset !== null || erroreRicerca) &&
              <Pulsante label={erroreRicerca ? 'Riprova' : 'Mostra altri risultati'} palette={palette} outlined
                onPress={() => { if (!paginaInCorso.current) void caricaPagina(query, prossimoOffset ?? 0, request.current); }} />}
          </> : onGestione ? <Pulsante label="Gestisci collegamenti" palette={palette} outlined onPress={onGestione} /> : null}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 20 },
  back: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  title: { fontSize: 28, fontWeight: '800', marginBottom: 16 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, borderRadius: 16, borderWidth: 1 },
  input: { flex: 1, minHeight: 50, fontSize: 16, paddingVertical: 8 },
  list: { gap: 10, paddingVertical: 14 },
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 1, padding: 12 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 10, flexGrow: 1, flexShrink: 1, flexBasis: 146 },
  details: { flex: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '800' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  button: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
});
