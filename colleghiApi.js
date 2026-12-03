import { supabase } from './supabase';
import { CODICE_PROFILO_INCOMPLETO, nomeCompletoProfilo } from './supabase/functions/_shared/identitaProfilo';

async function getCurrentUser() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error) throw error;
  if (!session?.user) throw new Error('Utente non autenticato.');

  return session.user;
}

function inviaPushCollegamento(tipo, id) {
  // Una richiesta già salvata resta valida se il trasporto push non è disponibile.
  Promise.resolve().then(() => supabase.functions.invoke('send-push', { body: { tipo, id } }))
    .then(({ error }) => { if (error) console.log('Push collegamento non inviata:', tipo); })
    .catch(() => console.log('Push collegamento non inviata:', tipo));
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pulisciRicerca(valore) {
  return String(valore || '')
    .trim()
    .replace(/[(),]/g, ' ')
    .replace(/\s+/g, ' ');
}

export async function caricaColleghi() {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('colleghi')
    .select('id, user_id, collega_id, stato, created_at')
    .or(`user_id.eq.${user.id},collega_id.eq.${user.id}`)
    .order('created_at', { ascending: false });

  if (error) throw error;

  const relazioni = data || [];

  const { data: blocchi, error: erroreBlocchi } =
    await supabase
      .from('utenti_bloccati')
      .select('bloccante_id, bloccato_id')
      .or(`bloccante_id.eq.${user.id},bloccato_id.eq.${user.id}`);

  if (erroreBlocchi) throw erroreBlocchi;

  const utentiBloccati = new Set(
    (blocchi || []).map((b) =>
      b.bloccante_id === user.id
        ? b.bloccato_id
        : b.bloccante_id
    )
  );

  const relazioniFiltrate = relazioni.filter((relazione) => {
    const altroUserId =
      relazione.user_id === user.id
        ? relazione.collega_id
        : relazione.user_id;

    return !utentiBloccati.has(altroUserId);
  });

  const ids = [
    ...new Set(
      relazioniFiltrate
        .map((relazione) =>
          relazione.user_id === user.id
            ? relazione.collega_id
            : relazione.user_id
        )
        .filter(Boolean)
    ),
  ];

  let profili = [];

  if (ids.length > 0) {
    const { data: profiliData, error: profiliError } = await supabase
      .from('profili')
      .select('user_id, nome, cognome, azienda, sede, foto_url, codice_gpg')
      .in('user_id', ids);

    if (profiliError) throw profiliError;
    profili = profiliData || [];
  }

  const profiliPerUtente = new Map(
    profili.map((profilo) => [profilo.user_id, profilo])
  );

  return relazioniFiltrate.map((relazione) => {
    const altroUserId =
      relazione.user_id === user.id
        ? relazione.collega_id
        : relazione.user_id;

    return {
      ...relazione,
      altro_user_id: altroUserId,
      ricevuta: relazione.collega_id === user.id,
      profilo: profiliPerUtente.get(altroUserId) || null,
    };
  });
}

const CAMPI_PROFILO = 'user_id, nome, cognome, codice_gpg, azienda, sede, foto_url';
const DIMENSIONE_PAGINA = 20;
const richiesteInCorso = new Set();

export async function cercaPaginaColleghi(testo, offset = 0) {
  const parole = String(testo ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parole.length) return { risultati: [], prossimoOffset: null };

  const user = await getCurrentUser();
  const { data: blocchi, error: erroreBlocchi } = await supabase
    .from('utenti_bloccati')
    .select('bloccante_id, bloccato_id')
    .or(`bloccante_id.eq.${user.id},bloccato_id.eq.${user.id}`);
  if (erroreBlocchi) throw erroreBlocchi;

  const esclusi = [...new Set([
    user.id,
    ...(blocchi || []).map(b =>
      b.bloccante_id === user.id ? b.bloccato_id : b.bloccante_id
    ),
  ].filter(id => UUID_RE.test(id)))];

  let query = supabase.from('profili').select(CAMPI_PROFILO)
    .not('user_id', 'in', `(${esclusi.join(',')})`);

  const ricercaPerId = parole.length === 1 && UUID_RE.test(parole[0]);
  if (ricercaPerId) query = query.eq('user_id', parole[0].toLowerCase());

  for (const parola of ricercaPerId ? [] : parole) {
    // Escape separati per il pattern SQL ILIKE e per il valore quotato PostgREST.
    const letterale = parola.replace(/[\\%_*]/g, '\\$&');
    const pattern = `"%${letterale.replace(/[\\"]/g, '\\$&')}%"`;
    query = query.or(['nome', 'cognome', 'codice_gpg'].map(campo => `${campo}.ilike.${pattern}`).join(','));
  }

  const { data, error } = await query
    .order('cognome').order('nome').order('user_id')
    .range(offset, offset + DIMENSIONE_PAGINA);
  if (error) throw error;

  const righe = data || [];
  return {
    risultati: righe.slice(0, DIMENSIONE_PAGINA),
    prossimoOffset: righe.length > DIMENSIONE_PAGINA ? offset + DIMENSIONE_PAGINA : null,
  };
}

export async function cercaColleghi(testoRicerca) {
  const user = await getCurrentUser();
  const ricerca = pulisciRicerca(testoRicerca);

  if (!ricerca) {
    throw new Error(
      'Inserisci nome, cognome, UUID utente o codice GPG.'
    );
  }

  let profiliTrovati = [];

  if (UUID_RE.test(ricerca)) {
    const { data, error } = await supabase
      .from('profili')
      .select(CAMPI_PROFILO)
      .eq('user_id', ricerca)
      .limit(1);

    if (error) throw error;
    profiliTrovati = data || [];
  }

  if (profiliTrovati.length === 0) {
    const codice = ricerca.toUpperCase();

    const { data, error } = await supabase
      .from('profili')
      .select(CAMPI_PROFILO)
      .eq('codice_gpg', codice)
      .limit(20);

    if (error) throw error;
    profiliTrovati = data || [];
  }

  if (profiliTrovati.length === 0) {
    const parole = ricerca
      .split(/\s+/)
      .map((x) => x.trim())
      .filter(Boolean);

    let query = supabase
      .from('profili')
      .select(CAMPI_PROFILO)
      .neq('user_id', user.id);

    if (parole.length >= 2) {
      const nome = parole[0];
      const cognome = parole.slice(1).join(' ');

      query = query
        .ilike('nome', `%${nome}%`)
        .ilike('cognome', `%${cognome}%`);
    } else {
      const q = parole[0];

      query = query.or(
        `nome.ilike.%${q}%,cognome.ilike.%${q}%,codice_gpg.ilike.%${q}%`
      );
    }

    const { data, error } = await query.limit(20);

    if (error) throw error;
    profiliTrovati = data || [];
  }

  profiliTrovati = profiliTrovati.filter(
    (profilo) => profilo?.user_id && profilo.user_id !== user.id
  );

  return profiliTrovati;
}

export async function aggiungiCollega(testoRicerca) {
  const user = await getCurrentUser();
  const profiliTrovati = await cercaColleghi(testoRicerca);

  if (profiliTrovati.length === 0) {
    throw new Error(
      'Nessun collega trovato. Prova con nome e cognome, codice GPG o UUID.'
    );
  }

  if (profiliTrovati.length > 1) {
    const esempi = profiliTrovati
      .slice(0, 3)
      .map((profilo) =>
        [profilo?.nome, profilo?.cognome].filter(Boolean).join(' ').trim()
      )
      .filter(Boolean)
      .join(', ');

    throw new Error(
      `Ho trovato più colleghi${esempi ? `: ${esempi}` : ''}. Specifica meglio la ricerca.`
    );
  }

  return inviaRichiestaCollega(user, profiliTrovati[0]);
}

export async function richiediCollegamento(collegaId) {
  const user = await getCurrentUser();
  if (!UUID_RE.test(collegaId) || collegaId.toLowerCase() === user.id.toLowerCase()) {
    throw new Error('Collega non valido.');
  }

  const { data: profilo, error } = await supabase.from('profili')
    .select(CAMPI_PROFILO).eq('user_id', collegaId).maybeSingle();
  if (error) throw error;
  if (!profilo) throw new Error('Profilo del collega non disponibile.');
  return inviaRichiestaCollega(user, profilo);
}

async function inviaRichiestaCollega(user, profilo) {
  const collegaId = profilo.user_id;
  if (collegaId === user.id) throw new Error('Collega non valido.');

  const chiave = [user.id, collegaId].sort().join(':');
  if (richiesteInCorso.has(chiave)) throw new Error('Richiesta già in corso.');
  richiesteInCorso.add(chiave);
  try {
    return await inserisciRichiestaCollega(user, profilo);
  } finally {
    richiesteInCorso.delete(chiave);
  }
}

function erroreIdentitaMittente() {
  return Object.assign(new Error('Prima di inviare una richiesta, salva nome e cognome nel tuo profilo.'), {
    code: CODICE_PROFILO_INCOMPLETO,
  });
}

async function inserisciRichiestaCollega(user, profiloCollega) {
  const collegaId = profiloCollega.user_id;
  const { data: mittente, error: erroreMittente } = await supabase.from('profili')
    .select('nome, cognome').eq('user_id', user.id).maybeSingle();
  if (erroreMittente) throw erroreMittente;
  if (!nomeCompletoProfilo(mittente)) throw erroreIdentitaMittente();
  // Se esiste un blocco in una delle due direzioni,
  // la relazione non può essere ricreata.
  const { data: blocchi, error: erroreBlocchi } =
    await supabase
      .from('utenti_bloccati')
      .select('id')
      .or(
        `and(bloccante_id.eq.${user.id},bloccato_id.eq.${collegaId}),and(bloccante_id.eq.${collegaId},bloccato_id.eq.${user.id})`
      )
      .limit(1);

  if (erroreBlocchi) throw erroreBlocchi;

  if ((blocchi || []).length > 0) {
    throw new Error(
      'Non è possibile aggiungere questo utente perché tra i due account esiste un blocco.'
    );
  }

  const { data: esistenti, error: erroreEsistenti } =
    await supabase
      .from('colleghi')
      .select('id, user_id, collega_id, stato')
      .or(
        `and(user_id.eq.${user.id},collega_id.eq.${collegaId}),and(user_id.eq.${collegaId},collega_id.eq.${user.id})`
      );

  if (erroreEsistenti) throw erroreEsistenti;

  if ((esistenti || []).some(r => r.stato === 'accettato')) {
    throw new Error('Siete già colleghi.');
  }

  if ((esistenti || []).some(r => r.stato === 'in_attesa')) {
    throw new Error('Esiste già una richiesta in attesa.');
  }

  const { data, error } = await supabase
    .from('colleghi')
    .insert({
      user_id: user.id,
      collega_id: collegaId,
      stato: 'in_attesa',
    })
    .select()
    .single();

  if (error?.message === CODICE_PROFILO_INCOMPLETO) throw erroreIdentitaMittente();
  if (error?.code === '23505') throw new Error('Esiste già un collegamento o una richiesta.');
  if (error) throw error;

  if (data?.id == null || data.stato !== 'in_attesa') {
    throw new Error('Invio non confermato. Aggiorna i collegamenti.');
  }
  inviaPushCollegamento('richiesta_collega', data.id);
  return { ...data, profilo: profiloCollega, altro_user_id: collegaId, ricevuta: false };
}

export async function rimuoviCollega(idRelazione) {
  const user = await getCurrentUser();

  const { error } = await supabase
    .from('colleghi')
    .delete()
    .eq('id', idRelazione)
    .or(`user_id.eq.${user.id},collega_id.eq.${user.id}`);

  if (error) throw error;

  return true;
}

export async function accettaCollega(idRelazione) {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('colleghi')
    .update({ stato: 'accettato' })
    .eq('id', idRelazione)
    .eq('collega_id', user.id)
    .eq('stato', 'in_attesa')
    .select()
    .maybeSingle();

  if (error) throw error;
  if (data?.id == null || data.stato !== 'accettato') throw new Error('La richiesta non è più pendente.');
  inviaPushCollegamento('collega_accettato', data.id);
  return data;
}

export async function rifiutaCollega(idRelazione) {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('colleghi')
    .delete()
    .eq('id', idRelazione)
    .eq('collega_id', user.id)
    .eq('stato', 'in_attesa')
    .select('id')
    .maybeSingle();

  if (error) throw error;
  if (data?.id == null) throw new Error('La richiesta non è più pendente.');
  return true;
}


// ===== SICUREZZA / MODERAZIONE UTENTI =====

export async function bloccaUtente(collegaId) {
  const user = await getCurrentUser();

  if (!collegaId || collegaId === user.id) {
    throw new Error('Utente non valido.');
  }

  const { error } = await supabase
    .from('utenti_bloccati')
    .upsert(
      {
        bloccante_id: user.id,
        bloccato_id: collegaId,
      },
      {
        onConflict: 'bloccante_id,bloccato_id',
      }
    );

  if (error) throw error;

  return true;
}


export async function sbloccaUtente(collegaId) {
  const user = await getCurrentUser();

  const { error } = await supabase
    .from('utenti_bloccati')
    .delete()
    .eq('bloccante_id', user.id)
    .eq('bloccato_id', collegaId);

  if (error) throw error;

  return true;
}


export async function utenteBloccato(collegaId) {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('utenti_bloccati')
    .select('id')
    .eq('bloccante_id', user.id)
    .eq('bloccato_id', collegaId)
    .maybeSingle();

  if (error) throw error;

  return Boolean(data);
}


export async function caricaUtentiBloccati() {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('utenti_bloccati')
    .select('bloccato_id')
    .eq('bloccante_id', user.id);

  if (error) throw error;

  return (data || [])
    .map((riga) => riga.bloccato_id)
    .filter(Boolean);
}


export async function segnalaUtente({
  collegaId,
  motivo,
  dettaglio = '',
  messaggioId = null,
}) {
  const user = await getCurrentUser();

  if (!collegaId || collegaId === user.id) {
    throw new Error('Utente non valido.');
  }

  const motivoPulito = String(motivo || '').trim();

  if (!motivoPulito) {
    throw new Error('Indica il motivo della segnalazione.');
  }

  const { data, error } = await supabase
    .from('segnalazioni_utenti')
    .insert({
      segnalante_id: user.id,
      segnalato_id: collegaId,
      motivo: motivoPulito,
      dettaglio: String(dettaglio || '').trim() || null,
      messaggio_id: messaggioId || null,
    })
    .select()
    .single();

  if (error) throw error;

  return data;
}
