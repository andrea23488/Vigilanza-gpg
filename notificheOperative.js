import { nomeCompletoProfilo } from './supabase/functions/_shared/identitaProfilo';

// Richieste collega e consegne: nessuna dipendenza dalla messaggistica privata.
export function riepilogoRichiesteColleghi(colleghi = []) {
  return Object.fromEntries((colleghi || [])
    .filter(c => c?.stato === 'in_attesa' && c?.ricevuta)
    .map(c => {
      const id = `richiesta-collega:${c.id}`;
      const nome = nomeCompletoProfilo(c.profilo) || 'Richiedente non identificato';
      return [id, { id, richiestaId: c.id, altroUserId: c.altro_user_id,
        collega: c, nomeMittente: nome, descrizione: 'Vuole aggiungerti ai suoi colleghi', nonLetti: 1,
        isRichiestaCollega: true, isConsegna: false, created_at: c.created_at }];
    }));
}

export function contaNotificheOperative(consegne = [], colleghi = []) {
  return (consegne || []).filter(c => !c.letta).length +
    (colleghi || []).filter(c => c?.stato === 'in_attesa' && c?.ricevuta === true).length;
}
