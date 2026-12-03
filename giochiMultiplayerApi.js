import { supabase } from './supabase';

export function inviaPushGioco(tipo, partita) {
  void supabase.functions.invoke('send-push', {
    body: { tipo, id: partita.id, versione: partita.versione },
  }).then(({ error }) => {
    if (error) console.warn('Push partita non disponibile');
  }).catch(() => console.warn('Push partita non disponibile'));
}

async function rpc(nome, parametri, signal) {
  const richiesta = supabase.rpc(nome, parametri);
  const { data, error } = await (signal ? richiesta.abortSignal(signal) : richiesta);
  if (error) throw error;
  return data;
}

export async function creaSfidaGioco(gioco, collegaId) {
  const risultato = await rpc('sfida_giochi_07', { p_gioco: gioco, p_collega: collegaId });
  if (risultato.creata) inviaPushGioco('sfida_gioco', risultato.partita);
  return risultato;
}

export async function gestisciPartitaGioco(id, azione) {
  const partita = await rpc('gestisci_giochi_07', { p_id: id, p_azione: azione });
  if (azione === 'accetta') inviaPushGioco('turno_gioco', partita);
  return partita;
}

export function caricaPartiteGioco(signal) {
  return rpc('leggi_giochi_07', {}, signal);
}

export async function caricaPartitaGioco(id, signal) {
  const partite = await rpc('leggi_giochi_07', { p_id: id }, signal);
  return partite[0] || null;
}

export async function azioneCarteGioco(partita, azione, carta, presa = []) {
  const { error } = await supabase.functions.invoke('gioca', {
    body: { id: partita.id, versione: partita.versione, azione, carta, presa },
  });
  if (error) throw error;
}

export function aggiornaPresenzaGioco(sessione, sequenza, attiva, id) {
  return rpc('presenza_giochi_07', {
    p_sessione: sessione, p_sequenza: sequenza, p_attiva: attiva, p_id: id,
  });
}

let progressivo = 0;
export function osservaPartiteGioco(utenteId, aggiorna) {
  const canale = supabase.channel(`giochi-${utenteId}-${++progressivo}`);
  for (const campo of ['sfidante_id', 'sfidato_id']) {
    canale.on('postgres_changes', {
      event: '*', schema: 'public', table: 'partite_gioco', filter: `${campo}=eq.${utenteId}`,
    }, aggiorna);
  }
  canale.subscribe(stato => { if (stato === 'SUBSCRIBED') aggiorna(); });
  return () => {
    void supabase.removeChannel(canale).catch(() => console.warn('Chiusura Realtime giochi non disponibile'));
  };
}
