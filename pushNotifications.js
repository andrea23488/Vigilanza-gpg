import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';
import { supabase } from './supabase';

function notificaMessaggisticaPrivata(notification) {
  const tipo = notification?.request?.content?.data?.tipo;
  return tipo === 'chat' || tipo === 'messaggio' || tipo === 'messaggio_privato';
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const tipo = notification?.request?.content?.data?.tipo;
    const mostra = !notificaMessaggisticaPrivata(notification) && tipo !== 'turno_gioco' && tipo !== 'sfida_gioco';
    return {
      shouldShowBanner: mostra,
      shouldShowList: mostra,
      shouldPlaySound: mostra,
      shouldSetBadge: mostra,
    };
  },
});

export function rimuoviNotifichePrivateConsegnate() {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;

  const rimuovi = async () => {
    try {
      const notifiche = await Notifications.getPresentedNotificationsAsync();
      await Promise.all(notifiche
        .filter(notificaMessaggisticaPrivata)
        .map(n => Notifications.dismissNotificationAsync(n.request.identifier)));
    } catch (error) {
      console.log('Pulizia notifiche private non disponibile:', error);
    }
  };

  void rimuovi();
  const subscription = AppState.addEventListener('change', stato => {
    if (stato === 'active') void rimuovi();
  });
  return () => subscription.remove();
}

let tokenCorrente = null;

function projectIdExpo() {
  return (
    Constants?.easConfig?.projectId ||
    Constants?.expoConfig?.extra?.eas?.projectId ||
    null
  );
}

export async function registraPushDispositivo() {
  if (Constants?.expoConfig?.extra?.remotePushEnabled !== true) return null;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    return null;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) {
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Vigilanza GPG',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  let permessi = await Notifications.getPermissionsAsync();

  if (permessi.status !== 'granted') {
    permessi = await Notifications.requestPermissionsAsync();
  }

  if (permessi.status !== 'granted') {
    return null;
  }

  const projectId = projectIdExpo();
  if (!projectId) {
    throw new Error('Project ID Expo non disponibile.');
  }

  const risultato = await Notifications.getExpoPushTokenAsync({
    projectId,
  });

  const expoToken = risultato?.data;
  if (!expoToken) {
    throw new Error('Token push non disponibile.');
  }

  const { error } = await supabase.rpc('registra_push_token', {
    p_token: expoToken,
    p_piattaforma: Platform.OS,
  });

  if (error) {
    throw error;
  }

  tokenCorrente = expoToken;
  return expoToken;
}

export async function disattivaPushDispositivo() {
  if (!tokenCorrente) return;

  try {
    await supabase.rpc('rimuovi_push_token', {
      p_token: tokenCorrente,
    });
  } finally {
    tokenCorrente = null;
  }
}

const tapNotificheGestiti = new Set();

export function ascoltaTapNotifiche(onApri, { giochiAbilitati = true } = {}) {
  let attivo = true;
  const gestisci = response => {
    if (!attivo || notificaMessaggisticaPrivata(response?.notification)) return;
    const richiesta = response?.notification?.request;
    const dati = richiesta?.content?.data;
    if (!dati || typeof onApri !== 'function') return;

    const gioco = dati.tipo === 'turno_gioco' || dati.tipo === 'sfida_gioco';
    if (gioco && !giochiAbilitati) return;
    if ((gioco || dati.tipo === 'richiesta_collega' || dati.tipo === 'collega_accettato') && richiesta.identifier) {
      if (tapNotificheGestiti.has(richiesta.identifier)) return;
      tapNotificheGestiti.add(richiesta.identifier);
    }
    onApri(dati);
  };

  const subscription = Notifications.addNotificationResponseReceivedListener(gestisci);
  Notifications.getLastNotificationResponseAsync()
    .then(gestisci)
    .catch(error => console.log('Errore lettura notifica iniziale:', error));

  return () => { attivo = false; subscription.remove(); };
}
