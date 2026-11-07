import { supabase } from './supabase';
import {
  creaErroreBackendTurni,
  eseguiRichiestaTurni,
} from './turniRete';

async function getAuthContext() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  if (!session?.user) {
    throw new Error('Utente non autenticato.');
  }

  return {
    user: session.user,
    accessToken: session.access_token,
  };
}

function buildHeaders(accessToken, includeJson = false) {
  const headers = {
    apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    Authorization: `Bearer ${accessToken}`,
  };

  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }

  return headers;
}

export async function caricaTurniUtente() {
  const { user, accessToken } = await getAuthContext();

  const url =
    `${process.env.EXPO_PUBLIC_SUPABASE_URL}` +
    `/rest/v1/turni` +
    `?select=*` +
    `&user_id=eq.${user.id}` +
    `&order=anno.asc,mese.asc,giorno.asc,inizio.asc.nullslast`;

  const { response, testo } = await eseguiRichiestaTurni({
    url,
    operazione: 'il caricamento dei turni',
    opzioni: {
      method: 'GET',
      headers: buildHeaders(accessToken),
    },
  });

  if (!response.ok) {
    throw creaErroreBackendTurni({
      operazione: 'il caricamento dei turni',
      status: response.status,
      dettagli: testo,
    });
  }

  return testo ? JSON.parse(testo) : [];
}

export async function creaTurnoUtente(payload) {
  const { user, accessToken } = await getAuthContext();

  const payloadCompleto = {
    ...payload,
    user_id: user.id,
  };

  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/turni`;
  const { response, testo } = await eseguiRichiestaTurni({
    url,
    operazione: 'il salvataggio del turno',
    opzioni: {
      method: 'POST',
      headers: {
        ...buildHeaders(accessToken, true),
        Prefer: 'return=representation',
      },
      body: JSON.stringify(payloadCompleto),
    },
  });

  if (!response.ok) {
    throw creaErroreBackendTurni({
      operazione: 'il salvataggio del turno',
      status: response.status,
      dettagli: testo,
    });
  }

  const righe = testo ? JSON.parse(testo) : [];

  if (!Array.isArray(righe) || righe.length === 0) {
    throw new Error('Supabase non ha restituito il turno creato.');
  }

  return righe[0];
}

export async function aggiornaTurnoUtente(id, payload) {
  const { user, accessToken } = await getAuthContext();

  const payloadCompleto = {
    ...payload,
    user_id: user.id,
  };

  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/turni?id=eq.${id}&user_id=eq.${user.id}`;
  const { response, testo } = await eseguiRichiestaTurni({
    url,
    operazione: 'la modifica del turno',
    opzioni: {
      method: 'PATCH',
      headers: {
        ...buildHeaders(accessToken, true),
        Prefer: 'return=representation',
      },
      body: JSON.stringify(payloadCompleto),
    },
  });

  if (!response.ok) {
    throw creaErroreBackendTurni({
      operazione: 'la modifica del turno',
      status: response.status,
      dettagli: testo,
    });
  }

  const righe = testo ? JSON.parse(testo) : [];

  if (!Array.isArray(righe) || righe.length === 0) {
    throw new Error('Turno non trovato o non modificabile.');
  }

  return righe[0];
}

export async function eliminaTurnoUtente(id, options) {
  if (options) return eliminaTurnoVerificato(id, options);
  const { user, accessToken } = await getAuthContext();
  if (!((typeof id === 'string' && id.trim()) || (typeof id === 'number' && Number.isFinite(id)))) throw new Error('Identificativo turno non valido.');
  const query = new URLSearchParams({ id: `eq.${id}`, user_id: `eq.${user.id}` });
  const url = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/turni?${query}`;
  const { response, testo } = await eseguiRichiestaTurni({ url, operazione: 'l’eliminazione del turno',
    opzioni: { method: 'DELETE', headers: { ...buildHeaders(accessToken), Prefer: 'return=representation' } } });
  if (!response.ok) throw creaErroreBackendTurni({ operazione: 'l’eliminazione del turno', status: response.status, dettagli: testo });
  const deleted = testo ? JSON.parse(testo) : null;
  if (!Array.isArray(deleted) || deleted.length !== 1 || String(deleted[0].id) !== String(id) || deleted[0].user_id !== user.id) {
    throw new Error('Il server non ha confermato la cancellazione. Aggiorna il calendario e verifica i permessi.');
  }
  const verification = await eseguiRichiestaTurni({ url: `${url}&select=id`, operazione: 'la verifica dell’eliminazione',
    opzioni: { method: 'GET', headers: buildHeaders(accessToken) } });
  if (!verification.response.ok) throw creaErroreBackendTurni({ operazione: 'la verifica dell’eliminazione', status: verification.response.status, dettagli: verification.testo });
  const remaining = JSON.parse(verification.testo);
  const current = await getAuthContext();
  if (current.user.id !== user.id || !Array.isArray(remaining) || remaining.length) throw new Error('Cancellazione non verificata sul server. Aggiorna il calendario.');
  return true;
}

// Confronto atomico sullo snapshot letto dal server, con JWT e RLS originali.
// Nessun GET seguito da DELETE incondizionata: tutti i valori attesi sono nel WHERE.
function filtroValoreAtteso(value) {
  if (value === null) return 'is.null';
  // eq semplice conserva il valore letterale: le virgolette non sono delimitatori.
  // URLSearchParams codifica separatori e caratteri speciali senza alterare il valore.
  if (typeof value === 'string') return `eq.${value}`;
  if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return `eq.${value}`;
  throw new Error('Formato del turno non confrontabile in sicurezza. Aggiorna il calendario.');
}

async function eliminaTurnoVerificato(id, { expected, expectedUserId }) {
  const { user, accessToken } = await getAuthContext();
  const validId = (typeof id === 'string' && !!id.trim()) || (typeof id === 'number' && Number.isFinite(id));
  if (!validId || !accessToken || !expected || String(expected.id) !== String(id) ||
      expected.tipo !== 'turno' || expected.user_id !== user.id || expectedUserId !== user.id ||
      !['anno', 'mese', 'giorno', 'inizio', 'fine'].every(key => Object.prototype.hasOwnProperty.call(expected, key))) {
    throw new Error('Turno o sessione non validi per l’eliminazione. Aggiorna il calendario.');
  }
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(expected)) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(key)) throw new Error('Campo del turno non confrontabile in sicurezza.');
    query.set(key, filtroValoreAtteso(value));
  }
  const base = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/turni`;
  const { response, testo } = await eseguiRichiestaTurni({
    url: `${base}?${query.toString()}`,
    operazione: 'l’eliminazione del turno',
    opzioni: { method: 'DELETE', headers: { ...buildHeaders(accessToken), Prefer: 'return=representation' } },
  });
  if (!response.ok) throw creaErroreBackendTurni({operazione: 'l’eliminazione del turno', status: response.status, dettagli: testo});
  const deleted = testo ? JSON.parse(testo) : null;
  if (!Array.isArray(deleted) || deleted.length > 1 || deleted.some(row =>
    String(row.id) !== String(id) || row.user_id !== user.id)) {
    throw new Error('Esito eliminazione non verificabile. Aggiorna il calendario.');
  }
  const check = new URLSearchParams({select: 'id,user_id', id: filtroValoreAtteso(id), user_id: filtroValoreAtteso(user.id)});
  const verification = await eseguiRichiestaTurni({
    url: `${base}?${check.toString()}`, operazione: 'la verifica dell’eliminazione',
    opzioni: {method: 'GET', headers: buildHeaders(accessToken)},
  });
  if (!verification.response.ok) throw creaErroreBackendTurni({operazione: 'la verifica dell’eliminazione', status: verification.response.status, dettagli: verification.testo});
  const remaining = JSON.parse(verification.testo);
  const current = await getAuthContext();
  if (current.user.id !== user.id || !Array.isArray(remaining) || remaining.length > 1 ||
      remaining.some(row => String(row.id) !== String(id) || row.user_id !== user.id)) {
    throw new Error('Sessione o risposta di verifica cambiata. Aggiorna il calendario.');
  }
  // Assenza senza riga DELETE restituita: non attribuire a questa richiesta una cancellazione.
  return {deleted: deleted.length === 1 && remaining.length === 0,
    absent: deleted.length === 0 && remaining.length === 0};
}

// Diagnostica separata dal coordinatore: nessuna create/update/remove e solo GET.
// I report contengono solo contatori, alias S1/S2, esiti e codici tecnici validati.
export async function diagnosticaEliminazioneTurni({ expectedRows, expectedUserId, preconditions = {}, onProgress }) {
  const report = ['Modalità sola lettura: nessuna DELETE viene inviata.'];
  const emit = (...lines) => { report.push(...lines); try { onProgress?.([...report]); } catch { /* Il pannello non altera le letture. */ } };
  let phase = 'controlli locali';
  const fingerprint = row => JSON.stringify(Object.keys(row).sort().map(k => [k, row[k]]));
  const type = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const fail = message => { emit(`Blocco: ${message}`); return report; };
  try {
    if (preconditions.busy || preconditions.saving) return fail('operazione o salvataggio già in corso.');
    if (preconditions.offline) return fail('modalità offline.');
    if (preconditions.uncertain) return fail('precedente inserimento con esito incerto.');
    if (!Array.isArray(expectedRows) || !expectedRows.length) return fail('nessun servizio selezionato.');
    if (expectedRows.length > 32) return fail('seleziona al massimo 32 servizi per una verifica.');
    if (!expectedUserId) return fail('sessione locale assente.');
    emit(`Fase 1: ${expectedRows.length} snapshot selezionati; nessun valore personale mostrato.`);
    phase = 'sessione';
    const { user, accessToken } = await getAuthContext();
    if (!accessToken || expectedUserId !== user.id) return fail('sessione assente o cambiata.');
    emit('Fase 2: sessione presente e coerente con la selezione.');
    // Anche i controlli dei filtri usano questo unico metodo, fissato a GET.
    const get = async query => {
      const result = await eseguiRichiestaTurni({
        url: `${process.env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/turni?${query.toString()}`,
        operazione: 'la diagnostica in sola lettura',
        opzioni: { method: 'GET', headers: buildHeaders(accessToken) },
      });
      emit(`${phase}: HTTP ${result.response.status}.`);
      if (!result.response.ok) {
        let code;
        try { code = JSON.parse(result.testo)?.code; } catch { /* Non mostrare il corpo remoto. */ }
        if (/^(?:PGRST[0-9]{3}|[0-9A-Z]{5})$/.test(code || '')) emit(`Codice server: ${code}.`);
        throw { diagnosticHttp: true };
      }
      const rows = JSON.parse(result.testo);
      if (!Array.isArray(rows)) throw { diagnosticFormat: true };
      return rows;
    };
    phase = 'Fase 3, rilettura snapshot';
    const rows = await get(new URLSearchParams({ select: '*', user_id: `eq.${user.id}`,
      order: 'anno.asc,mese.asc,giorno.asc,inizio.asc.nullslast' }));
    emit('Fase 3: rilettura completata; confronto su tutti i campi, come nel coordinatore.');
    let blocked = false;
    const seen = new Set();
    for (let index = 0; index < expectedRows.length; index++) {
      const expected = expectedRows[index];
      const label = `S${index + 1}`;
      const validId = (typeof expected?.id === 'string' && !!expected.id.trim()) ||
        (typeof expected?.id === 'number' && Number.isFinite(expected.id));
      const matches = rows.filter(row => String(row.id) === String(expected?.id));
      emit(`${label}: id di tipo ${type(expected?.id)}; valido ${validId ? 'sì' : 'no'}; corrispondenze server ${matches.length}.`);
      if (!validId || seen.has(String(expected.id)) || expected.tipo !== 'turno' || expected.user_id !== user.id ||
          !['anno','mese','giorno','inizio','fine'].every(key => Object.prototype.hasOwnProperty.call(expected,key))) {
        emit(`${label}: blocco identificativo duplicato, tipo, proprietario o campi obbligatori.`); blocked = true; continue;
      }
      seen.add(String(expected.id));
      if (matches.length !== 1 || fingerprint(matches[0]) !== fingerprint(expected)) {
        emit(`${label}: snapshot assente, duplicato o modificato; il confronto preventivo non passa.`); blocked = true; continue;
      }
      const query = new URLSearchParams();
      let comparable = true;
      const counts = {};
      for (const [key, value] of Object.entries(expected)) {
        const kind = type(value); counts[kind] = (counts[kind] || 0) + 1;
        try {
          if (!/^[a-z_][a-z0-9_]*$/i.test(key)) throw Error();
          query.set(key, filtroValoreAtteso(value));
        } catch { comparable = false; }
      }
      emit(`${label}: tipi osservati ${['string','number','boolean','null','object','array','undefined'].filter(k => counts[k]).map(k => `${k}=${counts[k]}`).join(', ')}.`);
      if (!comparable) { emit(`${label}: almeno un campo non è confrontabile dal filtro attuale.`); blocked = true; continue; }
      emit(`${label}: snapshot invariato, proprietario coerente, ${Object.keys(expected).length} filtri costruiti.`);
      // Stessi filtri della DELETE; select e limit sono solo proiezione e limite della GET.
      query.set('select', 'id,user_id'); query.set('limit', '2');
      phase = `Fase 4, ${label}, prova filtri GET`;
      const filtered = await get(query);
      if (filtered.length !== 1 || String(filtered[0].id) !== String(expected.id) || filtered[0].user_id !== user.id) {
        emit(`${label}: i filtri non individuano un unico servizio visibile.`); blocked = true;
      } else emit(`${label}: filtri accettati dal server e servizio visibile.`);
    }
    phase = 'verifica finale sessione';
    const current = await getAuthContext();
    if (current.user.id !== user.id) return fail('sessione cambiata durante la verifica. Ripetere la lettura.');
    emit(blocked ? 'Esito: rilevati blocchi preliminari.' : 'Esito: controlli preliminari superati al momento della lettura.');
    emit('I tipi osservati non sono lo schema PostgreSQL. La GET verifica campi e filtri; non verifica policy RLS DELETE, trigger o permessi di cancellazione. Nessuna cancellazione provata.');
    return report;
  } catch (error) {
    emit(`Interruzione nella fase: ${phase}.`);
    emit(error?.diagnosticHttp ? 'Il server ha rifiutato la lettura o i filtri.' :
      error?.codice === 'TIMEOUT' ? 'Tempo scaduto durante la lettura.' :
      error?.codice === 'RETE' ? 'Lettura non riuscita per errore di rete.' : 'Sessione o formato dei dati non verificabile.');
    return report;
  }
}
