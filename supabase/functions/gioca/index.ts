import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  creaStatoBriscolaOnline, creaStatoScopaOnline, giocaBriscolaOnline, giocaScopaOnline,
} from '../_shared/giochi/giochiOnlineEngine.js'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return json({ error: 'Metodo non valido' }, 405)
  const authorization = req.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return json({ error: 'Sessione necessaria' }, 401)

  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user }, error: authError } = await admin.auth.getUser(authorization.slice(7))
    if (authError || !user) return json({ error: 'Sessione non valida' }, 401)

    const input = await req.json().catch(() => null)
    if (!input || typeof input.id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input.id)
      || !Number.isInteger(input.versione) || input.versione < 0
      || (input.azione !== 'inizializza' && input.azione !== 'gioca')) {
      return json({ error: 'Azione non valida' }, 400)
    }

    const { data: partita, error } = await admin.from('partite_gioco')
      .select('gioco, sfidante_id, sfidato_id, stato, versione, turno_user_id').eq('id', input.id).maybeSingle()
    if (error) throw error
    if (!partita || ![partita.sfidante_id, partita.sfidato_id].includes(user.id)) {
      return json({ error: 'Partita non disponibile' }, 404)
    }
    if (partita.stato !== 'in_corso' || partita.versione !== input.versione) {
      return json({ error: 'Partita aggiornata' }, 409)
    }

    const scopa = partita.gioco === 'scopa'
    const inizializza = input.azione === 'inizializza'
    let risultato
    if (inizializza) {
      const crea = scopa ? creaStatoScopaOnline : creaStatoBriscolaOnline
      risultato = {
        stato: crea(partita.sfidante_id, partita.sfidato_id),
        prossimoTurnoUserId: partita.turno_user_id || partita.sfidante_id,
        finita: false,
        vincitoreId: null,
      }
    } else {
      if (partita.turno_user_id !== user.id) return json({ error: 'Turno del collega' }, 409)
      const { data: privata, error: erroreStato } = await admin.from('partite_gioco_stati_07')
        .select('stato').eq('partita_id', input.id).maybeSingle()
      if (erroreStato) throw erroreStato
      if (!privata?.stato?.inizializzato) return json({ error: 'Partita da inizializzare' }, 409)
      if (typeof input.carta !== 'string' || !Array.isArray(input.presa)
        || input.presa.length > 10 || !input.presa.every((id: unknown) => typeof id === 'string') || (!scopa && input.presa.length)) {
        return json({ error: 'Mossa non valida' }, 400)
      }
      try {
        risultato = scopa
          ? giocaScopaOnline(privata.stato, user.id, input.carta, input.presa)
          : giocaBriscolaOnline(privata.stato, user.id, input.carta)
      } catch {
        return json({ error: 'Mossa non valida' }, 400)
      }
      if (!risultato.stato) return json({ error: 'Scegli una presa' }, 400)
    }

    const { data: versione, error: erroreSalvataggio } = await admin.rpc('salva_giochi_07', {
      p_id: input.id, p_utente: user.id, p_versione: input.versione, p_stato: risultato.stato,
      p_turno: risultato.prossimoTurnoUserId, p_finita: risultato.finita,
      p_vincitore: risultato.vincitoreId, p_inizializza: inizializza,
    })
    if (erroreSalvataggio?.code === '40001') return json({ error: 'Partita aggiornata' }, 409)
    if (erroreSalvataggio) throw erroreSalvataggio
    if (!inizializza && !risultato.finita && risultato.prossimoTurnoUserId !== user.id) {
      try {
        const response = await fetch(url + '/functions/v1/send-push', {
          method: 'POST',
          headers: { Authorization: authorization, 'Content-Type': 'application/json' },
          body: JSON.stringify({ tipo: 'turno_gioco', id: input.id, versione }),
          signal: AbortSignal.timeout(3500),
        })
        if (!response.ok) console.error('Push turno', response.status)
      } catch {
        console.error('Trasporto push turno non disponibile')
      }
    }
    return json({ versione })
  } catch (error) {
    console.error('Gioco multiplayer', error instanceof Error ? error.name : 'errore backend')
    return json({ error: 'Partita temporaneamente non disponibile' }, 500)
  }
})
