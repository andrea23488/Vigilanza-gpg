import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { accettaCollega, caricaColleghi, richiediCollegamento, rifiutaCollega } from './colleghiApi';
import { usePortaleColleghi } from './PopupColleghi';
import { prossimaRichiesta } from './richiesteColleghi';
import { CODICE_PROFILO_INCOMPLETO } from './supabase/functions/_shared/identitaProfilo';

export function useRichiesteColleghi({ userId, sbloccato, palette, onLista, identitaSalvata, onCompletaProfilo }) {
  const mostra = usePortaleColleghi();
  const sessione = useRef(null);
  const [dialogo, setDialogo] = useState(null);
  const [occupato, setOccupato] = useState(false);
  const [errore, setErrore] = useState('');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [snapshot, setSnapshot] = useState(null);
  const [priorita, setPriorita] = useState(null);

  useEffect(() => {
    sessione.current = userId ? { id: userId, rimandate: new Set(), versione: 0, lettureConfermate: 0 } : null;
    setDialogo(null);
    onLista([]);
    setSnapshot(null);
    setPriorita(null);
    setOccupato(false);
    setErrore('');
    return () => { sessione.current = null; };
  }, [userId, onLista]);

  const aggiorna = useCallback(async () => {
    const corrente = sessione.current;
    if (!corrente || corrente.scrittura) return;
    if (corrente.lettura) return corrente.lettura;
    const versione = corrente.versione;
    const lettura = caricaColleghi().then(lista => {
      if (sessione.current !== corrente || corrente.versione !== versione) return;
      onLista(lista);
      setSnapshot({ lista, sessione: corrente, numero: ++corrente.lettureConfermate });
      return lista;
    });
    corrente.lettura = lettura;
    try {
      return await lettura;
    } finally {
      if (corrente.lettura === lettura) corrente.lettura = null;
    }
  }, [onLista]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', stato => {
      if (stato !== 'active') {
        const corrente = sessione.current;
        if (corrente) {
          corrente.versione++;
          corrente.lettura = null;
        }
        setSnapshot(null);
      }
      setForeground(stato === 'active');
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!userId || !foreground) return undefined;
    const leggi = () => { aggiorna().catch(error => console.log('Aggiornamento collegamenti non riuscito:', error?.code)); };
    leggi();
    const timer = setInterval(leggi, 4000);
    return () => clearInterval(timer);
  }, [userId, foreground, aggiorna]);

  const apriRichiesta = useCallback((id, destinatarioId) => {
    const corrente = sessione.current;
    if (!corrente || destinatarioId !== corrente.id || id == null) return;
    corrente.rimandate.delete(String(id));
    // Attende un elenco verificato dopo il tap, anche a riapertura da app chiusa.
    setPriorita({ id: String(id), sessione: corrente, dopo: corrente.lettureConfermate });
    aggiorna().catch(() => { /* Il polling riprova al ritorno della rete. */ });
  }, [aggiorna]);

  useEffect(() => {
    const corrente = sessione.current;
    if (!corrente || !snapshot || snapshot.sessione !== corrente || corrente.scrittura ||
      (dialogo?.invio || dialogo?.profiloIncompleto) || !foreground || !sbloccato) return;
    const puntata = priorita?.sessione === corrente ? priorita : null;
    if (puntata && snapshot.numero <= puntata.dopo) return;
    const richiesta = prossimaRichiesta(snapshot.lista, corrente.rimandate, puntata?.id, dialogo?.id);
    const id = richiesta ? String(richiesta.id) : null;
    if (id !== (dialogo?.id ?? null)) {
      setErrore('');
      setDialogo(richiesta ? { id, richiesta, sessione: corrente } : null);
    } else if (richiesta && richiesta !== dialogo?.richiesta) {
      setDialogo({ id, richiesta, sessione: corrente });
    }
    if (puntata) setPriorita(null);
  }, [snapshot, dialogo, priorita, foreground, sbloccato, occupato]);

  function mostraAvvisoProfilo() {
    const corrente = sessione.current;
    if (!corrente || corrente.scrittura) return;
    setErrore('');
    setDialogo({ profiloIncompleto: true, sessione: corrente });
  }

  const chiediConferma = profilo => {
    const corrente = sessione.current;
    if (!corrente || corrente.scrittura || dialogo || !profilo?.user_id) return;
    if (!identitaSalvata) { mostraAvvisoProfilo(); return; }
    setErrore('');
    setDialogo({ invio: true, profilo, sessione: corrente });
  };

  function chiudi() {
    const corrente = sessione.current;
    if (!corrente || corrente.scrittura || dialogo?.sessione !== corrente) return;
    if (dialogo.id != null) corrente.rimandate.add(dialogo.id);
    setPriorita(null);
    setDialogo(null);
  }

  async function modifica(operazione, applica) {
    const corrente = sessione.current;
    if (!corrente || corrente.scrittura) throw new Error('Aggiornamento dei collegamenti in corso.');
    corrente.scrittura = true;
    corrente.versione++;
    corrente.lettura = null;
    setOccupato(true);
    try {
      const risultato = await operazione();
      if (sessione.current !== corrente) return;
      const applicaEsito = lista => applica(lista, risultato);
      onLista(applicaEsito);
      setSnapshot(prev => prev?.sessione === corrente ? { ...prev, lista: applicaEsito(prev.lista) } : prev);
    } finally {
      corrente.scrittura = false;
      if (sessione.current === corrente) {
        setOccupato(false);
        corrente.versione++;
        corrente.lettura = null;
        aggiorna().catch(() => {});
      }
    }
  }

  function risolviRichiesta(id, accetta) {
    return modifica(() => accetta ? accettaCollega(id) : rifiutaCollega(id), (lista, risultato) => accetta
      ? lista.map(c => String(c.id) === String(id) ? { ...c, ...risultato } : c)
      : lista.filter(c => String(c.id) !== String(id)));
  }

  async function decidi(accetta) {
    const corrente = sessione.current;
    if (!corrente || corrente.scrittura || dialogo?.sessione !== corrente) return;
    setErrore('');
    try {
      if (dialogo.invio) {
        await modifica(() => richiediCollegamento(dialogo.profilo.user_id), (lista, risultato) =>
          [risultato, ...lista.filter(c => c.altro_user_id !== risultato.altro_user_id)]);
      } else {
        await risolviRichiesta(dialogo.richiesta.id, accetta);
      }
      if (sessione.current !== corrente) return;
      setPriorita(p => p?.id === dialogo.id ? null : p);
      setDialogo(prev => prev === dialogo ? null : prev);
    } catch (error) {
      if (sessione.current !== corrente) return;
      if (error?.code === CODICE_PROFILO_INCOMPLETO) { mostraAvvisoProfilo(); return; }
      setErrore(error?.message === 'La richiesta non è più pendente.'
        ? error.message : 'Operazione non riuscita. Riprova.');
    }
  }

  useEffect(() => {
    if (!mostra) return undefined;
    const ancoraPendente = snapshot?.lista.some(c => String(c.id) === dialogo?.id && c.ricevuta && c.stato === 'in_attesa');
    const visibile = dialogo && dialogo.sessione === sessione.current && foreground && sbloccato &&
      (dialogo.invio || dialogo.profiloIncompleto || ancoraPendente);
    mostra(visibile ? {
      palette, invio: dialogo.invio, profilo: dialogo.profilo || dialogo.richiesta?.profilo,
      occupato, errore, onChiudi: chiudi, profiloIncompleto: dialogo.profiloIncompleto,
      onCompletaProfilo: () => { chiudi(); onCompletaProfilo(); },
      onConferma: () => decidi(true), onRifiuta: () => decidi(false),
    } : null);
  }, [mostra, dialogo, snapshot, foreground, sbloccato, palette, occupato, errore, userId, onCompletaProfilo]);

  useEffect(() => () => mostra?.(null), [mostra]);

  return { chiediConferma, mostraAvvisoProfilo, apriRichiesta, aggiorna, risolviRichiesta };
}
