import React, { createContext, useContext, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PALETTE_ORIGINALE } from './temi';
import { nomeCompletoProfilo } from './supabase/functions/_shared/identitaProfilo';

const Portale = createContext(null);

export function PopupColleghiProvider({ children }) {
  const [dialogo, mostra] = useState(null);
  return <Portale.Provider value={mostra}>
    {children}
    {dialogo && <PopupColleghi {...dialogo} />}
  </Portale.Provider>;
}

export function usePortaleColleghi() {
  return useContext(Portale);
}

function PopupColleghi({ palette = PALETTE_ORIGINALE, profilo, invio, occupato, errore, onChiudi, onConferma, onRifiuta, profiloIncompleto, onCompletaProfilo }) {
  const nome = nomeCompletoProfilo(profilo);
  const luogo = [profilo?.azienda, profilo?.sede].filter(Boolean).join(' · ');
  function pulsante(label, onPress, primario = false) {
    return <Pressable accessibilityRole="button" disabled={occupato} onPress={onPress}
      style={[styles.button, { backgroundColor: primario ? palette.accent : palette.surfaceRaised, borderColor: palette.border }]}>
      <Text style={{ color: primario ? palette.onAccent : palette.text, fontWeight: '700' }}>{label}</Text>
    </Pressable>;
  }
  return <Modal transparent animationType="none" onRequestClose={() => { if (!occupato) onChiudi(); }}>
    <SafeAreaView style={styles.overlay}>
      <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <ScrollView bounces={false} contentContainerStyle={styles.content}>
          {profiloIncompleto ? <>
            <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>Prima presentati!</Text>
            <Text style={[styles.message, { color: palette.text }]}>Per aggiungere un collega devi inserire il tuo nome e cognome, così potrà riconoscerti quando riceverà la richiesta.</Text>
            <View style={styles.actions}>{pulsante('Annulla', onChiudi)}{pulsante('Completa il mio profilo', onCompletaProfilo, true)}</View>
          </> : <>
          <View style={styles.header}>
            {profilo?.foto_url ? <Image source={{ uri: profilo.foto_url }} style={styles.avatar} />
              : <View style={[styles.avatar, styles.placeholder, { backgroundColor: palette.surfaceRaised }]}>
                  <Ionicons name="person-add-outline" size={23} color={palette.text} />
                </View>}
            <View style={styles.identita}>
              <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>{nome || (invio ? 'Collega' : 'Richiedente non identificato')}</Text>
              {!!luogo && <Text style={{ color: palette.textMuted }}>{luogo}</Text>}
            </View>
          </View>
          <Text style={[styles.message, { color: palette.text }]}>{invio
            ? `Sei sicuro di voler aggiungere ${nome || 'questo collega'} ai tuoi colleghi?`
            : nome ? `${nome} vorrebbe aggiungerti ai suoi colleghi. Vuoi accettare la richiesta?`
              : 'Il nome del richiedente non è disponibile. Vuoi accettare la richiesta?'}</Text>
          {!!errore && <Text accessibilityRole="alert" style={{ color: palette.error }}>{errore}</Text>}
          {occupato && <ActivityIndicator accessibilityLabel="Operazione in corso" color={palette.accent} />}
          <View style={styles.actions}>
            {invio && pulsante('Annulla', onChiudi)}
            {!invio && pulsante('Rifiuta', onRifiuta)}
            {pulsante(invio ? 'Conferma' : 'Accetta', onConferma, true)}
          </View>
          {!invio && pulsante('Decidi più tardi', onChiudi)}
          </>}
        </ScrollView>
      </View>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, backgroundColor: '#00000099' },
  dialog: { alignSelf: 'center', width: '100%', maxWidth: 480, maxHeight: '90%', borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
  content: { padding: 18, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  identita: { flex: 1 },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 20, fontWeight: '800' },
  message: { fontSize: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 46, flexGrow: 1, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 8 },
});
