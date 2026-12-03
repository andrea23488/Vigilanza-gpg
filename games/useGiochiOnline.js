import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  aggiornaPresenzaGioco, caricaPartiteGioco, osservaPartiteGioco,
} from '../giochiMultiplayerApi';

const IndicatoreGiochiContext = createContext(() => {});

export function useIndicatoreGiochi() {
  return useContext(IndicatoreGiochiContext);
}

export function GiochiOnlineProvider({ children }) {
  const [indicatore, setIndicatore] = useState(null);
  return (
    <IndicatoreGiochiContext.Provider value={setIndicatore}>
      <View style={{ flex: 1 }}>
        {children}
        {indicatore && <SafeAreaView edges={['bottom', 'left', 'right']}
          style={{ backgroundColor: indicatore.sfondo }}>
          <Pressable accessibilityRole="button" onPress={indicatore.apri}
            style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ color: indicatore.colore, fontWeight: '700' }}>
              {indicatore.testo}
            </Text>
          </Pressable>
        </SafeAreaView>}
      </View>
    </IndicatoreGiochiContext.Provider>
  );
}

export function useGiochiOnline(utenteId, partitaVisibile, apriPartita) {
  const [partite, setPartite] = useState([]);
  const [errore, setErrore] = useState(false);
  const apri = useRef(apriPartita);
  const presenza = useRef(null);
  const refresh = useRef(null);
  apri.current = apriPartita;

  useEffect(() => {
    setPartite([]);
    setErrore(false);
    if (!utenteId) return undefined;
    let attivo = true;
    let lettura;
    let daAggiornare = false;
    let sequenza = 0;
    const sessione = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const mostrate = new Set();

    const segnala = (stato = AppState.currentState) => {
      void aggiornaPresenzaGioco(sessione, ++sequenza, stato === 'active', presenza.current?.id ?? null)
        .catch(() => {});
    };
    presenza.current = { ...presenza.current, segnala };

    const aggiorna = () => {
      if (!attivo || AppState.currentState !== 'active') return;
      if (lettura) {
        daAggiornare = true;
        return;
      }
      lettura = new AbortController();
      const timeout = setTimeout(() => lettura?.abort(), 6500);
      void caricaPartiteGioco(lettura.signal).then(lista => {
        if (!attivo || AppState.currentState !== 'active') return;
        setPartite(lista);
        setErrore(false);
        for (const p of lista) {
          if (p.stato !== 'in_attesa' || p.sfidato_id !== utenteId || mostrate.has(p.id)) continue;
          mostrate.add(p.id);
          if (p.id === presenza.current?.id) continue;
          Alert.alert(p.gioco === 'scopa' ? 'Sfida a Scopa' : 'Sfida a Briscola',
            'Un collega ti ha invitato a giocare.', [
              { text: 'Più tardi', style: 'cancel' },
              { text: 'Apri invito', onPress: () => { if (attivo) apri.current(p); } },
            ]);
          break;
        }
      }).catch(() => { if (attivo) setErrore(true); }).finally(() => {
        clearTimeout(timeout);
        lettura = null;
        if (daAggiornare) {
          daAggiornare = false;
          aggiorna();
        }
      });
    };
    refresh.current = aggiorna;
    const stop = osservaPartiteGioco(utenteId, aggiorna);
    const cambio = AppState.addEventListener('change', stato => {
      segnala(stato);
      if (stato === 'active') aggiorna();
      else lettura?.abort();
    });
    const polling = setInterval(aggiorna, 4500);
    const heartbeat = setInterval(() => {
      if (AppState.currentState === 'active') segnala();
    }, 10000);
    segnala();
    aggiorna();
    return () => {
      attivo = false;
      refresh.current = null;
      segnala('background');
      lettura?.abort();
      stop();
      cambio.remove();
      clearInterval(polling);
      clearInterval(heartbeat);
    };
  }, [utenteId]);

  useEffect(() => {
    presenza.current = { ...presenza.current, id: partitaVisibile };
    if (utenteId && AppState.currentState === 'active') presenza.current.segnala?.();
  }, [utenteId, partitaVisibile]);

  return { partite, errore, aggiorna: () => refresh.current?.() };
}
