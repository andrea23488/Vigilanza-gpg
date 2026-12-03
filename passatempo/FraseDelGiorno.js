import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, Image, Linking, Modal, PixelRatio,
  Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { PALETTE_ORIGINALE, testoTema } from '../temi';
import { fraseDelGiorno, prossimaMezzanotteItaliana } from './calendarioFrasi';

const TITOLO = 'LA FRASE DEL GIORNO';
const STORE_PUBBLICI = [
  { etichetta: 'Scaricala su App Store', url: 'https://apps.apple.com/it/app/vigilanza-gpg/id6803138686' },
];
const FORMATI = [
  { nome: 'Storia verticale', larghezza: 1080, altezza: 1920 },
  { nome: 'Post quadrato', larghezza: 1080, altezza: 1080 },
];
const LOGO = require('../assets/icon.png');
const BLU_NOTTE = ['#07111F', '#102747', '#060E1C'];
const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' });
const ACCENTO_UFFICIALE = PALETTE_ORIGINALE.homeAccent;

function Locandina({ contenuto, accento, larghezza, formato, acquisizione, caricato, erroreLogo }) {
  const social = Boolean(formato);
  const scala = larghezza / 360;
  const lato = (misura) => misura * scala;
  const altezza = social ? larghezza * formato.altezza / formato.larghezza : undefined;
  const quadrata = formato?.altezza === formato?.larghezza && social;
  const dimensioneFrase = contenuto.frase.length > 99 ? 23 : contenuto.frase.length > 72 ? 25 : 28;
  const fontFrase = lato(dimensioneFrase - (quadrata ? 2 : 0));
  const dimensioneVirgolette = lato(quadrata ? 42 : 55);
  const testo = (dimensione, colore, peso, spaziatura = 0) => ({
    fontSize: lato(dimensione), color: colore, fontWeight: peso,
    letterSpacing: lato(spaziatura), textAlign: 'center',
  });

  return (
    <View
      ref={acquisizione}
      collapsable={false}
      style={[stili.locandina, {
        width: larghezza, height: altezza, padding: lato(24), borderRadius: lato(24),
      }]}
    >
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id="notte" x1="0%" y1="0%" x2="95%" y2="100%">
            {BLU_NOTTE.map((colore, indice) => (
              <Stop key={colore} offset={indice / 2} stopColor={colore} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#notte)" />
        {[74, 108, 147, 191, 241].map((raggio) => (
          <Circle key={raggio} cx={larghezza / 2} cy="48%" r={lato(raggio)}
            fill="none" stroke={accento} strokeOpacity={0.14} strokeWidth={lato(0.65)} />
        ))}
      </Svg>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, {
        borderWidth: lato(1), borderColor: accento, opacity: 0.63, borderRadius: lato(24),
      }]} />
      <Text allowFontScaling={!social} accessibilityRole="header" style={testo(12, accento, '800', 2.4)}>
        {TITOLO}
      </Text>
      <Text allowFontScaling={!social} style={[testo(13, '#D3DFED', '500'), { marginTop: lato(6) }]}>
        {contenuto.data}
      </Text>

      <View style={[stili.centro, social && { flex: 1 }, { paddingVertical: lato(social ? 4 : 22) }]}>
        <Text accessible={false} importantForAccessibility="no" allowFontScaling={false}
          style={{ fontFamily: SERIF, color: accento, fontSize: dimensioneVirgolette, lineHeight: dimensioneVirgolette }}>
          “
        </Text>
        <Text allowFontScaling={!social} style={{
          fontFamily: SERIF, fontSize: fontFrase, color: '#FFFFFF', textAlign: 'center',
        }}>
          {contenuto.frase}
        </Text>
      </View>

      <View style={{
        width: lato(32), height: lato(2), borderRadius: lato(1), backgroundColor: accento,
      }} />
      {social && (
        <View style={[stili.centro, { gap: lato(3), paddingTop: lato(11) }]}>
          <Image source={LOGO} onLoad={caricato} onError={erroreLogo} fadeDuration={0} style={{
            width: lato(31), height: lato(31), borderRadius: lato(7), marginBottom: lato(1),
          }} />
          <Text allowFontScaling={false} style={testo(12, '#FFFFFF', '800', 1.6)}>VIGILANZA GPG</Text>
          <Text allowFontScaling={false} style={testo(10, '#D3DFED', '500')}>
            L’app dedicata al mondo della vigilanza
          </Text>
          {STORE_PUBBLICI.map(({ etichetta }) => (
            <Text key={etichetta} allowFontScaling={false} style={testo(10, accento, '700')}>
              {etichetta}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

function useFraseDelGiorno() {
  const [contenuto, setContenuto] = useState(fraseDelGiorno);
  useEffect(() => {
    let timer;
    function aggiorna() {
      clearTimeout(timer);
      const ora = Date.now();
      const nuovo = fraseDelGiorno(ora);
      setContenuto((precedente) => precedente.giorno === nuovo.giorno ? precedente : nuovo);
      // Il controllo periodico copre anche eventuali correzioni dell'orologio.
      timer = setTimeout(aggiorna, Math.min(60_000, prossimaMezzanotteItaliana(ora) - ora));
    }
    aggiorna();
    const ascolto = AppState.addEventListener('change', (stato) => {
      if (stato === 'active') aggiorna();
    });
    return () => {
      clearTimeout(timer);
      ascolto.remove();
    };
  }, []);
  return contenuto;
}

function EsportaFrase({ contenuto, chiudi }) {
  const [formato, setFormato] = useState(FORMATI[0]);
  const [logoPronto, setLogoPronto] = useState(false);
  const [layoutPronto, setLayoutPronto] = useState(false);
  const [inCorso, setInCorso] = useState(false);
  const occupato = useRef(false);
  const acquisizione = useRef(null);
  const { width, height } = useWindowDimensions();
  const densita = PixelRatio.get();
  const larghezzaRender = formato.larghezza / densita;
  const altezzaRender = formato.altezza / densita;
  const larghezzaAnteprima = Math.min(280, width - 72, height * 0.48 * formato.larghezza / formato.altezza);
  const altezzaAnteprima = larghezzaAnteprima * formato.altezza / formato.larghezza;

  async function esporta(salva) {
    if (occupato.current || !logoPronto || !layoutPronto || !acquisizione.current) return;
    occupato.current = true;
    setInCorso(true);
    let uri;
    let acquisisci;
    try {
      const libreria = salva ? require('expo-media-library') : null;
      if (salva && (Platform.OS === 'ios' || Platform.Version < 30)) {
        const permesso = await libreria.requestPermissionsAsync(true);
        if (!permesso.granted) {
          Alert.alert('Accesso alle foto', 'Consenti il salvataggio delle immagini per aggiungere la locandina alle foto.', [
            { text: 'Chiudi', style: 'cancel' },
            ...(!permesso.canAskAgain ? [{ text: 'Apri impostazioni', onPress: () => Linking.openSettings().catch(() => {}) }] : []),
          ]);
          return;
        }
      }

      acquisisci = require('react-native-view-shot');
      // View Shot 4 usa punti su iOS e pixel su Android. Il poster è già
      // impaginato alla risoluzione di destinazione, sotto la scala di anteprima.
      const divisore = Platform.OS === 'ios' ? densita : 1;
      uri = await acquisisci.captureRef(acquisizione.current, {
        format: 'png', result: 'tmpfile',
        width: formato.larghezza / divisore,
        height: formato.altezza / divisore,
      });
      const file = uri.startsWith('file://') ? uri : `file://${uri}`;
      const dimensioni = await Image.getSize(file);
      if (dimensioni.width !== formato.larghezza || dimensioni.height !== formato.altezza) {
        throw new Error('Dimensioni PNG diverse dal formato scelto.');
      }
      if (salva) {
        await libreria.saveToLibraryAsync(file);
        Alert.alert('Immagine salvata', 'La locandina è disponibile nelle foto del dispositivo.');
      } else {
        const condivisione = require('react-native-share').default;
        let allegato = file;
        if (Platform.OS === 'android') {
          // Il FileProvider della condivisione espone la cache interna.
          const dataFile = new Date(contenuto.giorno).toISOString().slice(0, 10);
          allegato = `${FileSystem.cacheDirectory}vigilanza-gpg-${dataFile}-${formato.altezza}.png`;
          await FileSystem.copyAsync({ from: file, to: allegato });
        }
        const link = STORE_PUBBLICI.map(({ etichetta, url }) => `${etichetta}: ${url}`).join('\n');
        await condivisione.open({
          url: allegato, type: 'image/png', title: 'Condividi la frase', failOnCancel: false,
          message: `«${contenuto.frase}»\n\nVigilanza GPG\n${link}`,
        });
      }
    } catch (errore) {
      console.warn('Esportazione locandina non riuscita', errore);
      Alert.alert('Operazione non riuscita', salva ? 'Impossibile salvare la locandina.' : 'Impossibile condividere la locandina.');
    } finally {
      // Su Android la copia nella cache resta disponibile alle app destinatarie.
      if (uri) acquisisci.releaseCapture(uri);
      occupato.current = false;
      setInCorso(false);
    }
  }

  return (
    <Modal animationType="slide" transparent onRequestClose={() => !occupato.current && chiudi()}>
      <View style={stili.sfondoModale}>
        <ScrollView bounces={false} style={stili.scorrimento} contentContainerStyle={stili.modale}>
          <Text accessibilityRole="header" style={stili.titoloModale}>Condividi la frase</Text>
          <View style={stili.formati}>
            {FORMATI.map((opzione) => (
              <Pressable key={opzione.nome} disabled={inCorso} accessibilityRole="button"
                accessibilityState={{ selected: formato === opzione, disabled: inCorso }}
                style={[stili.opzione, formato === opzione && stili.selezionata]}
                onPress={() => {
                  if (!occupato.current && formato !== opzione) {
                    setLogoPronto(false);
                    setLayoutPronto(false);
                    setFormato(opzione);
                  }
                }}>
                <Text style={stili.testoPulsante}>{opzione.nome}</Text>
                <Text style={stili.dimensioni}>{opzione.larghezza} × {opzione.altezza}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ width: larghezzaAnteprima, height: altezzaAnteprima }}
            accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View key={formato.nome} onLayout={() => setLayoutPronto(true)} style={{
              position: 'absolute', width: larghezzaRender, height: altezzaRender,
              left: (larghezzaAnteprima - larghezzaRender) / 2,
              top: (altezzaAnteprima - altezzaRender) / 2,
              transform: [{ scale: larghezzaAnteprima / larghezzaRender }],
            }}>
              <Locandina contenuto={contenuto} accento={ACCENTO_UFFICIALE} larghezza={larghezzaRender}
                formato={formato} acquisizione={acquisizione} caricato={() => setLogoPronto(true)}
                erroreLogo={() => {
                  setLogoPronto(false);
                  Alert.alert('Anteprima non disponibile', 'Impossibile caricare il logo della locandina.');
                }} />
            </View>
          </View>
          {inCorso && <ActivityIndicator color={ACCENTO_UFFICIALE} />}
          <Pulsante onPress={() => esporta(false)} disabilitato={inCorso || !logoPronto || !layoutPronto}>
            Condividi immagine
          </Pulsante>
          <Pulsante onPress={() => esporta(true)} disabilitato={inCorso || !logoPronto || !layoutPronto}>
            Salva immagine
          </Pulsante>
          <Pulsante onPress={chiudi} disabilitato={inCorso}>Chiudi</Pulsante>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Pulsante({ children, onPress, disabilitato, accento = ACCENTO_UFFICIALE }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabilitato} onPress={onPress}
      style={({ pressed }) => [stili.pulsante, {
        borderColor: accento, opacity: disabilitato ? 0.45 : pressed ? 0.75 : 1,
      }]}>
      <Text style={stili.testoPulsante}>{children}</Text>
    </Pressable>
  );
}

export default function FraseDelGiorno({ palette }) {
  const contenuto = useFraseDelGiorno();
  const [scelta, setScelta] = useState(null);
  const [larghezza, setLarghezza] = useState(0);
  const accento = palette
    ? testoTema({ ...PALETTE_ORIGINALE, surfaceRaised: BLU_NOTTE[1] }, palette.manualHomeAccent ?? palette.accent)
    : ACCENTO_UFFICIALE;

  return (
    <View style={stili.sezione} onLayout={(evento) => setLarghezza(evento.nativeEvent.layout.width)}>
      {larghezza > 0 && <Locandina contenuto={contenuto} accento={accento} larghezza={larghezza} />}
      {(Platform.OS === 'ios' || Platform.OS === 'android') && (
        <Pulsante accento={accento} onPress={() => setScelta(contenuto)}>Condividi la frase</Pulsante>
      )}
      {scelta && <EsportaFrase contenuto={scelta} chiudi={() => setScelta(null)} />}
    </View>
  );
}

const stili = StyleSheet.create({
  sezione: { alignSelf: 'center', width: '100%', maxWidth: 520, gap: 10, marginBottom: 22 },
  locandina: { alignItems: 'center', overflow: 'hidden', backgroundColor: BLU_NOTTE[0] },
  centro: { alignItems: 'center', justifyContent: 'center', width: '100%' },
  pulsante: {
    minHeight: 44, alignSelf: 'stretch', justifyContent: 'center', padding: 10,
    backgroundColor: PALETTE_ORIGINALE.surface, borderRadius: 13, borderWidth: 1,
  },
  testoPulsante: { color: '#FFFFFF', textAlign: 'center', fontSize: 14, fontWeight: '700' },
  sfondoModale: { flex: 1, backgroundColor: '#000A', alignItems: 'center', justifyContent: 'center', padding: 16 },
  scorrimento: { flexGrow: 0, width: '100%', maxWidth: 470, maxHeight: '90%' },
  modale: { padding: 16, gap: 10, borderRadius: 22, alignItems: 'center', backgroundColor: BLU_NOTTE[0] },
  titoloModale: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  formati: { flexDirection: 'row', gap: 8, alignSelf: 'stretch' },
  opzione: { flex: 1, borderWidth: 1, borderColor: '#536780', borderRadius: 12, padding: 8, justifyContent: 'center' },
  selezionata: { borderColor: ACCENTO_UFFICIALE, backgroundColor: BLU_NOTTE[1] },
  dimensioni: { color: '#D3DFED', textAlign: 'center', fontSize: 12, marginTop: 4 },
});
