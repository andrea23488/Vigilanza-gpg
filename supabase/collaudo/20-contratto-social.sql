-- Modello sintetico derivato da profiliApi, colleghiApi e consegneApi.
-- Tipi, FK e policy qui sono scelte di collaudo.
CREATE TABLE public.profili (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  nome text, cognome text, azienda text, ruolo text, sede text,
  punto_partenza text, in_servizio_dal integer,
  codice_gpg text UNIQUE, foto_url text, updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.utenti_bloccati (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bloccante_id uuid NOT NULL REFERENCES auth.users(id),
  bloccato_id uuid NOT NULL REFERENCES auth.users(id),
  UNIQUE (bloccante_id, bloccato_id),
  CHECK (bloccante_id <> bloccato_id)
);

CREATE TABLE public.colleghi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  collega_id uuid NOT NULL REFERENCES auth.users(id),
  stato text NOT NULL CHECK (stato IN ('in_attesa', 'accettato')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id <> collega_id)
);

CREATE TABLE public.consegne_servizio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mittente_id uuid NOT NULL REFERENCES auth.users(id),
  destinatario_id uuid NOT NULL REFERENCES auth.users(id),
  data_servizio text, ora_servizio text, postazione text, accaduto text, da_fare text,
  anomalie text, chiavi text, apparati text, note text,
  letta boolean NOT NULL DEFAULT false, letta_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (mittente_id <> destinatario_id)
);

ALTER TABLE public.profili ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.utenti_bloccati ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.colleghi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consegne_servizio ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profili, public.utenti_bloccati, public.colleghi, public.consegne_servizio
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profili TO authenticated;
GRANT SELECT, DELETE, INSERT (bloccante_id, bloccato_id), UPDATE (bloccante_id, bloccato_id)
  ON public.utenti_bloccati TO authenticated;
GRANT SELECT, DELETE, INSERT (user_id, collega_id, stato), UPDATE (stato)
  ON public.colleghi TO authenticated;
GRANT SELECT, INSERT, UPDATE (letta, letta_at) ON public.consegne_servizio TO authenticated;
GRANT SELECT ON public.profili, public.utenti_bloccati, public.colleghi, public.consegne_servizio TO service_role;

CREATE POLICY blocchi_lettura ON public.utenti_bloccati FOR SELECT TO authenticated
  USING (auth.uid() IN (bloccante_id, bloccato_id));
CREATE POLICY blocchi_scrittura ON public.utenti_bloccati FOR ALL TO authenticated
  USING (bloccante_id = auth.uid()) WITH CHECK (bloccante_id = auth.uid());

-- Fixture sintetiche. Il client usa select('*') per il proprio profilo.
CREATE POLICY profili_ricerca ON public.profili FOR SELECT TO authenticated USING (
  user_id = auth.uid() OR NOT EXISTS (
    SELECT FROM public.utenti_bloccati b
    WHERE (b.bloccante_id, b.bloccato_id) IN ((auth.uid(), user_id), (user_id, auth.uid()))
  )
);
CREATE POLICY profili_proprietario ON public.profili FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY colleghi_partecipanti ON public.colleghi FOR SELECT TO authenticated
  USING (auth.uid() IN (user_id, collega_id));
CREATE POLICY colleghi_richiesta ON public.colleghi FOR INSERT TO authenticated WITH CHECK (
  user_id = auth.uid() AND stato = 'in_attesa'
  AND NOT EXISTS (SELECT FROM public.utenti_bloccati b
    WHERE (b.bloccante_id, b.bloccato_id) IN ((user_id, collega_id), (collega_id, user_id)))
);
CREATE POLICY colleghi_accettazione ON public.colleghi FOR UPDATE TO authenticated
  USING (collega_id = auth.uid() AND stato = 'in_attesa')
  WITH CHECK (collega_id = auth.uid() AND stato = 'accettato'
    AND NOT EXISTS (SELECT FROM public.utenti_bloccati b
      WHERE (b.bloccante_id, b.bloccato_id) IN ((user_id, collega_id), (collega_id, user_id))));
CREATE POLICY colleghi_rimozione ON public.colleghi FOR DELETE TO authenticated
  USING (auth.uid() IN (user_id, collega_id));

CREATE POLICY consegne_partecipanti ON public.consegne_servizio FOR SELECT TO authenticated
  USING (auth.uid() IN (mittente_id, destinatario_id));
CREATE POLICY consegne_invio ON public.consegne_servizio FOR INSERT TO authenticated
  WITH CHECK (mittente_id = auth.uid() AND NOT letta AND letta_at IS NULL
    AND EXISTS (SELECT FROM public.colleghi c WHERE c.stato = 'accettato'
      AND (c.user_id, c.collega_id) IN ((mittente_id, destinatario_id), (destinatario_id, mittente_id)))
    AND NOT EXISTS (SELECT FROM public.utenti_bloccati b
      WHERE (b.bloccante_id, b.bloccato_id) IN ((mittente_id, destinatario_id), (destinatario_id, mittente_id))));
CREATE POLICY consegne_lettura ON public.consegne_servizio FOR UPDATE TO authenticated
  USING (destinatario_id = auth.uid()) WITH CHECK (destinatario_id = auth.uid() AND letta AND letta_at IS NOT NULL);
