export const TIMEOUT_MULTIPLAYER_MS = 15000;
const FASI = new Set(['AUTH','COLLEGHI','PARTITE','PARTITA','CREA','RISPOSTA','ANNULLA','INIZIALIZZA','MOSSA','REALTIME','PUSH','SCELTA']);
const MESSAGGI = {
  AUTENTICAZIONE: 'Sessione non disponibile o scaduta. Accedi nuovamente.',
  PERMESSI: 'Il backend non autorizza questa operazione multiplayer.',
  TABELLA: 'Una tabella richiesta dal multiplayer non è disponibile nel backend.',
  RPC: 'Una funzione multiplayer richiesta non è disponibile nel backend.',
  REALTIME: 'Gli aggiornamenti in tempo reale non sono disponibili. Lo stato potrebbe non essere aggiornato.',
  RETE: 'Connessione non disponibile. Controlla la rete.',
  TIMEOUT: 'La richiesta non ha risposto entro il tempo previsto.',
  FORMATO: 'Il backend non ha restituito una risposta multiplayer verificabile.',
  CONFLITTO: 'Lo stato della sfida è cambiato. Occorre verificarlo sul server.',
  APPLICAZIONE: 'Non è stato possibile completare questa operazione multiplayer.',
  INCERTO: 'Una precedente operazione ha un esito da verificare. Nessuna nuova scrittura viene inviata da questa schermata.',
  ANNULLATO: 'La schermata multiplayer è stata chiusa.',
};
const CODICI_NOTI = new Set(['42501','42P01','42883','23505','23503','22023','40001','PGRST202','PGRST205','PGRST301','PGRST302']);

export class ErroreDiagnosticoMultiplayer extends Error {
  constructor(diagnostica) {
    super(diagnostica.messaggio);
    this.name = 'ErroreDiagnosticoMultiplayer';
    this.diagnostica = diagnostica;
  }
}

export function diagnosticaMultiplayer(fase, errore = {}, { scrittura = false, categoria } = {}) {
  if (errore instanceof ErroreDiagnosticoMultiplayer) return errore.diagnostica;
  const step = FASI.has(fase) ? fase : 'GENERALE';
  const codiceServer = CODICI_NOTI.has(errore?.code) ? errore.code : null;
  const status = Number.isInteger(errore?.status) && errore.status >= 400 && errore.status <= 599 ? errore.status : null;
  let tipo = Object.prototype.hasOwnProperty.call(MESSAGGI, categoria) ? categoria : null;
  if (!tipo) {
    if (status === 401 || ['PGRST301','PGRST302'].includes(codiceServer) || (/^Auth/.test(errore?.name || '') && errore?.name !== 'AuthRetryableFetchError') || errore?.message === 'Utente non autenticato.') tipo = 'AUTENTICAZIONE';
    else if (status === 403 || codiceServer === '42501') tipo = 'PERMESSI';
    else if (['42P01','PGRST205'].includes(codiceServer)) tipo = 'TABELLA';
    else if (['42883','PGRST202'].includes(codiceServer)) tipo = 'RPC';
    else if (codiceServer === '40001') tipo = 'CONFLITTO';
    else if (errore?.name === 'AuthRetryableFetchError' || /network request failed|failed to fetch|fetch failed|networkerror|load failed/i.test(errore?.message || '')) tipo = 'RETE';
    else if (step === 'REALTIME') tipo = 'REALTIME';
    else if (step === 'AUTH') tipo = 'AUTENTICAZIONE';
    else tipo = 'APPLICAZIONE';
  }
  const incerto = scrittura && (['TIMEOUT','RETE','FORMATO','APPLICAZIONE'].includes(tipo) || status === 408 || status >= 500);
  return {
    fase: step, categoria: tipo, incerto,
    codice: `MP-${step}-${tipo}${codiceServer ? `-${codiceServer}` : ''}${status ? `-HTTP${status}` : ''}`,
    messaggio: MESSAGGI[tipo] + (incerto ? ' Esito da verificare: il server potrebbe avere ricevuto la richiesta. Nessun reinvio automatico.' : ''),
  };
}

export function erroreMultiplayer(fase, categoria, scrittura = false) {
  return new ErroreDiagnosticoMultiplayer(diagnosticaMultiplayer(fase, {}, { categoria, scrittura }));
}

export function testoDiagnosticoMultiplayer(diagnostica) {
  return `${diagnostica.messaggio} Codice: ${diagnostica.codice}`;
}

export function verificaPartitaMultiplayer(data, fase, gioco, attesi = {}) {
  if (!data || typeof data.id !== 'string' || !data.id.trim() || data.gioco !== gioco ||
      !['in_attesa','in_corso','finita','rifiutata','annullata'].includes(data.stato) ||
      Object.entries(attesi).some(([campo, valore]) => data[campo] !== valore) ||
      (fase === 'INIZIALIZZA' && data.stato_partita?.inizializzato !== true)) {
    throw erroreMultiplayer(fase, 'FORMATO', true);
  }
  return data;
}

// Nessun dato remoto, JWT, URL, utente o causa originale viene copiato negli errori.
// Il timeout termina l'attesa locale: non certifica l'annullamento sul server.
export function creaSessioneDiagnostica({ timeoutMs = TIMEOUT_MULTIPLAYER_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let chiusa = false;
  const pendenti = new Set();
  function run(fase, operazione, { scrittura = false } = {}) {
    if (chiusa) return Promise.reject(erroreMultiplayer(fase, 'ANNULLATO'));
    return new Promise((resolve, reject) => {
      let finita = false, timer;
      const completa = (fn, valore) => {
        if (finita) return;
        finita = true; clearTimer(timer); pendenti.delete(annulla); fn(valore);
      };
      const annulla = () => completa(reject, erroreMultiplayer(fase, 'ANNULLATO'));
      pendenti.add(annulla);
      timer = setTimer(() => completa(reject, erroreMultiplayer(fase, 'TIMEOUT', scrittura)), timeoutMs);
      Promise.resolve().then(() => {
        if (chiusa || finita) throw erroreMultiplayer(fase, 'ANNULLATO');
        return operazione();
      }).then(
        data => completa(resolve, data),
        error => completa(reject, new ErroreDiagnosticoMultiplayer(diagnosticaMultiplayer(fase, error, { scrittura })))
      );
    });
  }
  return { run, close() { chiusa = true; for (const annulla of [...pendenti]) annulla(); } };
}
