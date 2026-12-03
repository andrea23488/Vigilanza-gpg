-- Proposta da collaudare esclusivamente in ambiente isolato.
BEGIN;

CREATE OR REPLACE FUNCTION public.leggi_turni_condivisi_09()
RETURNS SETOF jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'condivisione_id', c.id,
    'livello', c.livello,
    'proprietario_id', c.proprietario_id,
    'profilo', jsonb_build_object(
      'nome', p.nome,
      'cognome', p.cognome,
      'azienda', p.azienda,
      'sede', p.sede,
      'foto_url', p.foto_url
    ),
    'turno', jsonb_build_object(
      'id', t.id,
      'giorno', t.giorno,
      'mese', t.mese,
      'anno', t.anno,
      'tipo', t.tipo,
      'inizio', t.inizio,
      'fine', t.fine
    ) || CASE
      WHEN c.livello = 'orari_luogo'
      THEN jsonb_build_object(
        'luogo', t.luogo,
        'indirizzo_servizio', t.indirizzo_servizio
      )
      ELSE '{}'::jsonb
    END
  )
  FROM public.turni_condivisioni c
  JOIN public.turni t
    ON t.id::text = c.turno_id
    AND t.user_id = c.proprietario_id
  LEFT JOIN public.profili p
    ON p.user_id = c.proprietario_id
  WHERE c.destinatario_id = auth.uid()
    AND c.livello IN ('solo_orari', 'orari_luogo')
    AND EXISTS (
      SELECT 1 FROM public.colleghi r
      WHERE r.stato = 'accettato'
        AND (
          (r.user_id = c.proprietario_id
           AND r.collega_id = auth.uid())
          OR
          (r.collega_id = c.proprietario_id
           AND r.user_id = auth.uid())
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.utenti_bloccati b
      WHERE
        (b.bloccante_id = auth.uid()
         AND b.bloccato_id = c.proprietario_id)
        OR
        (b.bloccato_id = auth.uid()
         AND b.bloccante_id = c.proprietario_id)
    );
$$;

REVOKE ALL ON FUNCTION
  public.leggi_turni_condivisi_09()
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.leggi_turni_condivisi_09()
  TO authenticated;

COMMIT;
