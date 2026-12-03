import { createClient } from 'npm:@supabase/supabase-js@2'
import { nomeCompletoProfilo } from '../_shared/identitaProfilo.js'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') return json({ error: 'Metodo non valido' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: 'Configurazione server mancante' }, 500)
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ error: 'Utente non autenticato' }, 401)
    }

    const token = authHeader.slice('Bearer '.length)
    const admin = createClient(supabaseUrl, serviceRoleKey)

    const {
      data: { user },
      error: userError,
    } = await admin.auth.getUser(token)

    if (userError || !user) {
      return json({ error: 'Sessione non valida' }, 401)
    }

    const input = await req.json().catch(() => null) as
      | { tipo?: unknown; id?: string | number; versione?: number }
      | null

    const tipo = input?.tipo
    if (tipo === 'messaggio' || tipo === 'chat' || tipo === 'messaggio_privato') {
      return json({ success: true, inviate: 0 })
    }

    const collegamento = tipo === 'richiesta_collega' || tipo === 'collega_accettato'
    if (!input || (!collegamento && tipo !== 'consegna' && tipo !== 'sfida_gioco' && tipo !== 'turno_gioco')) {
      return json({ error: 'Tipo push non valido' }, 400)
    }

    if ((typeof input.id !== 'string' && typeof input.id !== 'number') || String(input.id).trim() === '') {
      return json({ error: 'ID mancante' }, 400)
    }

    const gioco = tipo === 'sfida_gioco' || tipo === 'turno_gioco'
    if (gioco && !Number.isInteger(input.versione)) return json({ success: true, inviate: 0 })

    let destinatarioId = ''
    let data: Record<string, string> = {}
    let titolo = ''
    let corpo = ''

    const { data: profilo, error: erroreProfilo } = await admin
      .from('profili')
      .select('nome, cognome')
      .eq('user_id', user.id)
      .maybeSingle()

    const nomeMittente =
      [profilo?.nome, profilo?.cognome].filter(Boolean).join(' ') || 'Un collega'

    if (collegamento) {
      const { data: record, error } = await admin.from('colleghi')
        .select('id, user_id, collega_id, stato').eq('id', input.id).maybeSingle()
      if (error || !record) return json({ error: 'Richiesta non disponibile' }, 404)

      const richiesta = tipo === 'richiesta_collega'
      const autore = richiesta ? record.user_id : record.collega_id
      const stato = richiesta ? 'in_attesa' : 'accettato'
      if (String(autore) !== String(user.id) || record.stato !== stato) {
        return json({ error: 'Operazione non autorizzata' }, 403)
      }
      if (erroreProfilo) return json({ error: 'Profilo del mittente non disponibile' }, 503)
      const nomeCollegamento = nomeCompletoProfilo(profilo)
      if (richiesta && !nomeCollegamento) return json({ success: true, inviate: 0 })
      destinatarioId = String(richiesta ? record.collega_id : record.user_id)
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(destinatarioId) || destinatarioId === user.id) {
        return json({ error: 'Destinatario non valido' }, 400)
      }

      const { data: blocchi, error: erroreBlocchi } = await admin.from('utenti_bloccati')
        .select('id').or(`and(bloccante_id.eq.${user.id},bloccato_id.eq.${destinatarioId}),and(bloccante_id.eq.${destinatarioId},bloccato_id.eq.${user.id})`)
        .limit(1)
      if (erroreBlocchi) throw erroreBlocchi
      if (blocchi?.length) return json({ success: true, inviate: 0 })

      titolo = richiesta ? 'Nuova richiesta di collegamento' : 'Richiesta di collegamento accettata'
      corpo = richiesta ? `${nomeCollegamento} ti ha inviato una richiesta di collegamento. Apri l’app per accettare o rifiutare.`
        : `${nomeCollegamento || 'Un collega'} ha accettato la tua richiesta di collegamento.`
      data = { tipo, richiestaId: String(record.id), destinatarioId }
    } else if (tipo === 'consegna') {
      const { data: record, error } = await admin
        .from('consegne_servizio')
        .select('id, mittente_id, destinatario_id')
        .eq('id', input.id)
        .maybeSingle()

      if (error || !record) {
        return json({ error: 'Consegna non trovata' }, 404)
      }

      if (String(record.mittente_id) !== String(user.id)) {
        return json({ error: 'Operazione non autorizzata' }, 403)
      }

      destinatarioId = String(record.destinatario_id)
      titolo = 'Consegna di servizio'
      corpo = `Hai ricevuto una nuova consegna da ${nomeMittente}`
      data = {
        tipo: 'consegna',
        mittenteId: String(user.id),
        consegnaId: String(record.id),
        nomeMittente,
      }
    } else {
      const { data: record, error } = await admin
        .from('partite_gioco')
        .select('id, gioco, sfidante_id, sfidato_id, stato, turno_user_id, versione')
        .eq('id', input.id)
        .maybeSingle()

      if (error || !record) {
        return json({ error: 'Partita non trovata' }, 404)
      }

      if (record.versione !== input.versione) return json({ success: true, inviate: 0 })

      const partecipante =
        String(record.sfidante_id) === String(user.id) ||
        String(record.sfidato_id) === String(user.id)

      if (!partecipante) {
        return json({ error: 'Operazione non autorizzata' }, 403)
      }

      const nomeGioco =
        record.gioco === 'scopa' ? 'Scopa' : 'Briscola'

      if (tipo === 'sfida_gioco') {
        if (
          String(record.sfidante_id) !== String(user.id) ||
          record.stato !== 'in_attesa'
        ) {
          return json({ error: 'Sfida non valida' }, 403)
        }

        destinatarioId = String(record.sfidato_id)
        titolo = `Sfida a ${nomeGioco}`
        corpo = `${nomeMittente} ti ha sfidato a ${nomeGioco}`
        data = {
          tipo: 'sfida_gioco',
          partitaId: String(record.id),
          gioco: String(record.gioco),
          mittenteId: String(user.id),
          nomeMittente,
        }
      } else {
        if (
          record.stato !== 'in_corso' ||
          !record.turno_user_id ||
          String(record.turno_user_id) === String(user.id)
        ) {
          return json({ error: 'Turno partita non valido' }, 403)
        }

        destinatarioId = String(record.turno_user_id)
        titolo = `Tocca a te · ${nomeGioco}`
        corpo = `Apri la partita per giocare il tuo turno.`
        data = {
          tipo: 'turno_gioco',
          partitaId: String(record.id),
          gioco: String(record.gioco),
          mittenteId: String(user.id),
          nomeMittente,
        }
      }
    }

    if (!destinatarioId || destinatarioId === user.id) {
      return json({ success: true, inviate: 0 })
    }

    const { data: dispositivi, error: tokenError } = await admin
      .from('push_tokens')
      .select('id, expo_token')
      .eq('user_id', destinatarioId)
      .eq('attivo', true)

    if (tokenError) {
      throw tokenError
    }

    if (!dispositivi?.length) {
      return json({ success: true, inviate: 0 })
    }

    if (gioco) {
      const { data: prenotata, error } = await admin.rpc('prenota_push_giochi_07', {
        p_id: input.id, p_versione: input.versione, p_tipo: tipo, p_mittente: user.id,
      })
      if (error) throw error
      if (!prenotata) return json({ success: true, inviate: 0 })
      data.destinatarioId = destinatarioId
      data.versione = String(input.versione)
    }

    if (collegamento) {
      // Una sola chiamata può inoltrare questo evento, anche con invocazioni simultanee.
      const { error } = await admin.from('push_collegamenti_inoltri')
        .insert({ tipo, richiesta_id: data.richiestaId })
      if (error?.code === '23505') return json({ success: true, inviate: 0 })
      if (error) throw error
    }

    const messaggi = dispositivi.map((d) => ({
      to: d.expo_token,
      sound: 'default',
      title: titolo,
      body: corpo,
      data,
      priority: 'high',
      ...(collegamento || gioco ? { channelId: 'default' } : {}),
      ...(gioco ? { ttl: tipo === 'turno_gioco' ? 120 : 3600 } : {}),
    }))

    const expoHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
    }

    const expoAccessToken = Deno.env.get('EXPO_ACCESS_TOKEN')
    if (expoAccessToken) {
      expoHeaders.Authorization = `Bearer ${expoAccessToken}`
    }

    const expoResponse = await fetch(
      'https://exp.host/--/api/v2/push/send',
      {
        method: 'POST',
        headers: expoHeaders,
        body: JSON.stringify(messaggi),
      }
    )

    const expoBody = await expoResponse.json().catch(() => null)

    if (!expoResponse.ok) {
      console.error('Expo push error:', expoBody)
      return json({ error: 'Invio push non riuscito' }, 502)
    }

    const tickets = Array.isArray(expoBody?.data)
      ? expoBody.data
      : []

    for (let i = 0; i < tickets.length; i += 1) {
      const ticket = tickets[i]
      if (
        ticket?.status === 'error' &&
        ticket?.details?.error === 'DeviceNotRegistered' &&
        dispositivi[i]?.id
      ) {
        await admin
          .from('push_tokens')
          .update({ attivo: false, updated_at: new Date().toISOString() })
          .eq('id', dispositivi[i].id)
      }
    }

    const inviate = tickets.filter((t: any) => t?.status === 'ok').length

    return json({
      success: true,
      inviate,
      richieste: messaggi.length,
    })
  } catch (error) {
    console.error('SEND PUSH ERROR:', error)
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Errore sconosciuto',
      },
      500
    )
  }
})
