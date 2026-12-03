-- Proposta Intervento 07 per ambiente isolato. Richiede auth.users, colleghi,
-- utenti_bloccati e ruoli Supabase. Le push usano la fondazione push_tokens esistente.
-- Coordinare il passaggio con le funzioni gioca/send-push e il client aggiornato:
-- le RPC di scrittura multiplayer legacy vengono disabilitate.
BEGIN;

CREATE TABLE IF NOT EXISTS public.partite_gioco (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gioco text NOT NULL CHECK (gioco IN ('scopa', 'briscola')),
  sfidante_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sfidato_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  stato text NOT NULL DEFAULT 'in_attesa'
    CHECK (stato IN ('in_attesa', 'in_corso', 'finita', 'rifiutata', 'annullata')),
  turno_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  stato_partita jsonb NOT NULL DEFAULT '{}'::jsonb,
  versione integer NOT NULL DEFAULT 0 CHECK (versione >= 0),
  vincitore_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  last_move_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT partite_gioco_utenti_diversi CHECK (sfidante_id <> sfidato_id)
);

ALTER TABLE public.partite_gioco ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "partite_gioco_partecipanti_select" ON public.partite_gioco;
CREATE POLICY "partite_gioco_partecipanti_select"
ON public.partite_gioco
FOR SELECT
TO authenticated
USING (
  auth.uid() = sfidante_id
  OR auth.uid() = sfidato_id
);

-- Un'eventuale policy permissiva legacy non deve allargare la visibilità.
DROP POLICY IF EXISTS partite_gioco_limite_partecipanti_07 ON public.partite_gioco;
CREATE POLICY partite_gioco_limite_partecipanti_07
  ON public.partite_gioco AS RESTRICTIVE FOR SELECT TO authenticated
  USING (auth.uid() IN (sfidante_id, sfidato_id));

REVOKE INSERT, UPDATE, DELETE ON TABLE public.partite_gioco FROM PUBLIC, anon, authenticated;
REVOKE SELECT ON TABLE public.partite_gioco FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.partite_gioco TO authenticated;
GRANT ALL ON TABLE public.partite_gioco TO service_role;

CREATE INDEX IF NOT EXISTS partite_gioco_sfidante_idx
  ON public.partite_gioco (sfidante_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS partite_gioco_sfidato_idx
  ON public.partite_gioco (sfidato_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS partite_gioco_turno_idx
  ON public.partite_gioco (turno_user_id)
  WHERE stato = 'in_corso';

-- Gli aggiornamenti Realtime contengono solo metadati. Le carte passano per una proiezione autenticata.
ALTER TABLE public.partite_gioco ADD COLUMN IF NOT EXISTS abbandonata_da uuid;
CREATE TABLE IF NOT EXISTS public.partite_gioco_stati_07 (
  partita_id uuid PRIMARY KEY REFERENCES public.partite_gioco(id) ON DELETE CASCADE,
  stato jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS public.partite_gioco_preferenze_07 (
  partita_id uuid REFERENCES public.partite_gioco(id) ON DELETE CASCADE,
  utente_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  pausa boolean NOT NULL DEFAULT false,
  nascosta boolean NOT NULL DEFAULT false,
  PRIMARY KEY (partita_id, utente_id)
);
CREATE TABLE IF NOT EXISTS public.partite_gioco_presenze_07 (
  utente_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  sessione text NOT NULL,
  sequenza bigint NOT NULL,
  partita_id uuid REFERENCES public.partite_gioco(id) ON DELETE SET NULL,
  scadenza timestamptz NOT NULL,
  PRIMARY KEY (utente_id, sessione)
);
CREATE INDEX IF NOT EXISTS partite_gioco_presenze_07_scadenza_idx
  ON public.partite_gioco_presenze_07(scadenza);
CREATE TABLE IF NOT EXISTS public.partite_gioco_push_07 (
  partita_id uuid REFERENCES public.partite_gioco(id) ON DELETE CASCADE,
  versione integer NOT NULL,
  tipo text NOT NULL,
  PRIMARY KEY (partita_id, versione, tipo)
);
ALTER TABLE public.partite_gioco_stati_07 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partite_gioco_preferenze_07 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partite_gioco_presenze_07 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partite_gioco_push_07 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partite_gioco_stati_07, public.partite_gioco_preferenze_07,
  public.partite_gioco_presenze_07, public.partite_gioco_push_07 FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.partite_gioco_stati_07 TO service_role;
-- Disattiva le scritture legacy anche se il progetto ha già le RPC della release precedente.
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    AND proname IN ('crea_sfida_gioco','annulla_sfida_gioco','rispondi_sfida_gioco','salva_stato_partita_gioco',
    'crea_sfida_gioco_v2','annulla_sfida_gioco_v2','rispondi_sfida_gioco_v2','inizializza_stato_partita_gioco_v2')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename = 'partite_gioco') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.partite_gioco;
  END IF;
  IF to_regclass('public.partite_gioco_stati_privati_v2') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.partite_gioco_stati_07
      SELECT partita_id, stato_completo FROM public.partite_gioco_stati_privati_v2
      WHERE stato_completo @> ''{"inizializzato":true}''::jsonb ON CONFLICT DO NOTHING';
  END IF;
END $$;

-- Lo stato privato v2 ha precedenza su eventuali copie pubbliche meno recenti.
INSERT INTO public.partite_gioco_stati_07
SELECT id, stato_partita FROM public.partite_gioco WHERE stato_partita <> '{}'::jsonb
ON CONFLICT DO NOTHING;
UPDATE public.partite_gioco SET stato_partita = '{}'::jsonb WHERE stato_partita <> '{}'::jsonb;

-- Il controllo legacy del prossimo turno lasciava passare NULL. Ripristina
-- soltanto i turni mancanti quando il salvataggio contiene un'indicazione univoca.
WITH turni AS (
  SELECT g.id, CASE
    WHEN g.gioco = 'scopa' AND s.stato#>>'{ultimaMossa,userId}' = g.sfidante_id::text THEN g.sfidato_id
    WHEN g.gioco = 'scopa' AND s.stato#>>'{ultimaMossa,userId}' = g.sfidato_id::text THEN g.sfidante_id
    WHEN g.gioco = 'scopa' AND s.stato->'ultimaMossa' = 'null'::jsonb THEN g.sfidante_id
    WHEN g.gioco = 'briscola' AND s.stato#>>'{tavolo,0,userId}' = g.sfidante_id::text THEN g.sfidato_id
    WHEN g.gioco = 'briscola' AND s.stato#>>'{tavolo,0,userId}' = g.sfidato_id::text THEN g.sfidante_id
    WHEN g.gioco = 'briscola' AND s.stato->'tavolo' = '[]'::jsonb THEN
      CASE s.stato->>'apreUserId' WHEN g.sfidante_id::text THEN g.sfidante_id WHEN g.sfidato_id::text THEN g.sfidato_id END
  END AS turno
  FROM public.partite_gioco g JOIN public.partite_gioco_stati_07 s ON s.partita_id = g.id
  WHERE g.stato = 'in_corso' AND g.turno_user_id IS NULL AND s.stato @> '{"inizializzato":true}'::jsonb
)
UPDATE public.partite_gioco g SET turno_user_id = t.turno, versione = g.versione + 1
FROM turni t WHERE g.id = t.id AND t.turno IS NOT NULL;

CREATE OR REPLACE FUNCTION public.leggi_giochi_07(p_id uuid DEFAULT NULL)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT to_jsonb(g) || jsonb_build_object(
    'pausa', coalesce(p.pausa,false),
    'stato_partita', CASE
      WHEN s.stato IS NULL THEN '{}'::jsonb
      WHEN p_id IS NULL THEN jsonb_build_object('punti', s.stato->'punti', 'punteggio', s.stato->'punteggio')
      ELSE (s.stato - 'mani' - 'mazzo' - 'prese' - 'hands' - 'deck') ||
      jsonb_build_object('mani', jsonb_build_object(auth.uid()::text, s.stato->'mani'->auth.uid()::text),
        'carte_collega', coalesce(jsonb_array_length(s.stato->'mani'->(
          CASE WHEN g.sfidante_id = auth.uid() THEN g.sfidato_id ELSE g.sfidante_id END
        )::text),0)) END)
  FROM public.partite_gioco g
  LEFT JOIN public.partite_gioco_stati_07 s ON s.partita_id = g.id
  LEFT JOIN public.partite_gioco_preferenze_07 p ON p.partita_id = g.id AND p.utente_id = auth.uid()
  WHERE auth.uid() IN (g.sfidante_id,g.sfidato_id) AND NOT coalesce(p.nascosta,false)
    AND (p_id IS NULL OR g.id = p_id)
  ORDER BY g.updated_at DESC, g.id;
$$;

CREATE OR REPLACE FUNCTION public.sfida_giochi_07(p_gioco text, p_collega uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u uuid := auth.uid(); g public.partite_gioco; creata boolean := false;
BEGIN
  IF u IS NULL OR p_collega IS NULL OR u = p_collega OR p_gioco IS NULL
    OR p_gioco NOT IN ('scopa','briscola') THEN
    RAISE EXCEPTION 'Sfida non valida' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_gioco || least(u,p_collega)::text || greatest(u,p_collega)::text, 7));
  IF NOT EXISTS (SELECT 1 FROM public.colleghi WHERE stato = 'accettato'
    AND ((user_id = u AND collega_id = p_collega) OR (user_id = p_collega AND collega_id = u)))
    OR EXISTS (SELECT 1 FROM public.utenti_bloccati WHERE
    (bloccante_id = u AND bloccato_id = p_collega) OR (bloccante_id = p_collega AND bloccato_id = u)) THEN
    RAISE EXCEPTION 'Collegamento non disponibile' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO g FROM public.partite_gioco
    WHERE gioco = p_gioco AND stato IN ('in_attesa','in_corso')
    AND ((sfidante_id = u AND sfidato_id = p_collega) OR (sfidante_id = p_collega AND sfidato_id = u))
    ORDER BY (stato = 'in_corso') DESC, (turno_user_id = u) DESC NULLS LAST, updated_at DESC, id LIMIT 1;
  IF NOT FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(u::text, 70));
    IF (SELECT count(*) FROM public.partite_gioco WHERE sfidante_id = u
      AND created_at > now() - interval '5 minutes') >= 5 THEN
      RAISE EXCEPTION 'Limite sfide raggiunto' USING ERRCODE = '54000';
    END IF;
    INSERT INTO public.partite_gioco(gioco,sfidante_id,sfidato_id) VALUES (p_gioco,u,p_collega) RETURNING * INTO g;
    creata := true;
  END IF;
  RETURN jsonb_build_object('creata',creata,'partita', (SELECT * FROM public.leggi_giochi_07(g.id)));
END $$;

CREATE OR REPLACE FUNCTION public.gestisci_giochi_07(p_id uuid, p_azione text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u uuid := auth.uid(); g public.partite_gioco;
BEGIN
  SELECT * INTO g FROM public.partite_gioco WHERE id = p_id AND u IN (sfidante_id,sfidato_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partita non disponibile' USING ERRCODE = '42501'; END IF;
  IF p_azione IN ('accetta','rifiuta') AND g.stato = 'in_attesa' AND u = g.sfidato_id THEN
    IF p_azione = 'accetta' AND (
      NOT EXISTS (SELECT 1 FROM public.colleghi WHERE stato = 'accettato' AND
        ((user_id = g.sfidante_id AND collega_id = u) OR (user_id = u AND collega_id = g.sfidante_id)))
      OR EXISTS (SELECT 1 FROM public.utenti_bloccati WHERE
        (bloccante_id = g.sfidante_id AND bloccato_id = u) OR (bloccante_id = u AND bloccato_id = g.sfidante_id))
    ) THEN RAISE EXCEPTION 'Collegamento non disponibile' USING ERRCODE = '42501'; END IF;
    UPDATE public.partite_gioco SET stato = CASE WHEN p_azione = 'accetta' THEN 'in_corso' ELSE 'rifiutata' END,
      turno_user_id = CASE WHEN p_azione = 'accetta' THEN sfidante_id END,
      accepted_at = CASE WHEN p_azione = 'accetta' THEN now() END,
      versione = versione + 1, updated_at = now() WHERE id = p_id;
  ELSIF p_azione = 'annulla' AND g.stato = 'in_attesa' AND u = g.sfidante_id THEN
    UPDATE public.partite_gioco SET stato = 'annullata', turno_user_id = NULL,
      versione = versione + 1, updated_at = now() WHERE id = p_id;
  ELSIF p_azione = 'abbandona' AND g.stato = 'in_corso' THEN
    UPDATE public.partite_gioco SET stato = 'finita', turno_user_id = NULL, abbandonata_da = u,
      vincitore_id = CASE WHEN u = sfidante_id THEN sfidato_id ELSE sfidante_id END,
      versione = versione + 1, updated_at = now() WHERE id = p_id;
  ELSIF p_azione IN ('pausa','riprendi') AND g.stato = 'in_corso' THEN
    INSERT INTO public.partite_gioco_preferenze_07(partita_id,utente_id,pausa)
      VALUES (p_id,u,p_azione = 'pausa') ON CONFLICT (partita_id,utente_id)
      DO UPDATE SET pausa = excluded.pausa;
  ELSIF p_azione = 'nascondi' AND g.stato IN ('finita','rifiutata','annullata') THEN
    INSERT INTO public.partite_gioco_preferenze_07(partita_id,utente_id,nascosta)
      VALUES (p_id,u,true) ON CONFLICT (partita_id,utente_id) DO UPDATE SET nascosta = true;
  ELSE
    RAISE EXCEPTION 'Azione non disponibile' USING ERRCODE = '40001';
  END IF;
  RETURN (SELECT * FROM public.leggi_giochi_07(p_id));
END $$;

CREATE OR REPLACE FUNCTION public.salva_giochi_07(p_id uuid, p_utente uuid, p_versione integer,
  p_stato jsonb, p_turno uuid, p_finita boolean, p_vincitore uuid, p_inizializza boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g public.partite_gioco;
BEGIN
  SELECT * INTO g FROM public.partite_gioco WHERE id = p_id AND p_utente IN (sfidante_id,sfidato_id) FOR UPDATE;
  IF NOT FOUND OR g.stato <> 'in_corso' OR g.versione IS DISTINCT FROM p_versione THEN
    RAISE EXCEPTION 'Partita aggiornata' USING ERRCODE = '40001';
  END IF;
  IF p_stato IS NULL OR NOT p_stato @> jsonb_build_object('tipo', g.gioco, 'inizializzato', true,
      'giocatori', jsonb_build_array(g.sfidante_id::text, g.sfidato_id::text))
    OR p_finita IS NULL OR p_inizializza IS NULL
    OR (NOT p_finita AND (p_turno IS NULL OR p_turno NOT IN (g.sfidante_id, g.sfidato_id) OR p_vincitore IS NOT NULL))
    OR (p_finita AND (p_turno IS NOT NULL OR p_vincitore NOT IN (g.sfidante_id, g.sfidato_id)))
  THEN RAISE EXCEPTION 'Stato o turno non valido' USING ERRCODE = '22023'; END IF;
  IF p_inizializza THEN
    INSERT INTO public.partite_gioco_stati_07 AS s VALUES (p_id,p_stato)
      ON CONFLICT (partita_id) DO UPDATE SET stato = excluded.stato
      WHERE NOT s.stato @> '{"inizializzato":true}'::jsonb;
    IF NOT FOUND THEN RAISE EXCEPTION 'Partita già inizializzata' USING ERRCODE = '40001'; END IF;
  ELSE
    IF g.turno_user_id IS DISTINCT FROM p_utente THEN
      RAISE EXCEPTION 'Non è il tuo turno' USING ERRCODE = '42501';
    END IF;
    UPDATE public.partite_gioco_stati_07 SET stato = p_stato WHERE partita_id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stato assente' USING ERRCODE = '40001'; END IF;
  END IF;
  UPDATE public.partite_gioco SET versione = versione + CASE WHEN p_inizializza THEN 0 ELSE 1 END, updated_at = now(),
    last_move_at = CASE WHEN p_inizializza THEN last_move_at ELSE now() END,
    turno_user_id = p_turno, stato = CASE WHEN p_finita THEN 'finita' ELSE 'in_corso' END,
    vincitore_id = p_vincitore WHERE id = p_id;
  RETURN g.versione + CASE WHEN p_inizializza THEN 0 ELSE 1 END;
END $$;

CREATE OR REPLACE FUNCTION public.presenza_giochi_07(p_sessione text, p_sequenza bigint, p_attiva boolean, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL OR p_sessione IS NULL OR length(p_sessione) NOT BETWEEN 1 AND 100
    OR p_sequenza IS NULL OR p_sequenza < 1 OR p_attiva IS NULL THEN
    RAISE EXCEPTION 'Presenza non valida';
  END IF;
  IF p_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.partite_gioco WHERE id = p_id
    AND u IN (sfidante_id,sfidato_id)) THEN p_id := NULL; END IF;
  DELETE FROM public.partite_gioco_presenze_07 WHERE scadenza < now() - interval '1 day';
  INSERT INTO public.partite_gioco_presenze_07 AS p(utente_id,sessione,sequenza,partita_id,scadenza)
    VALUES (u,p_sessione,p_sequenza,p_id,CASE WHEN p_attiva THEN now() + interval '30 seconds' ELSE now() END)
    ON CONFLICT (utente_id,sessione) DO UPDATE SET sequenza = excluded.sequenza,
      partita_id = excluded.partita_id, scadenza = excluded.scadenza WHERE excluded.sequenza > p.sequenza;
END $$;

CREATE OR REPLACE FUNCTION public.prenota_push_giochi_07(p_id uuid, p_versione integer, p_tipo text, p_mittente uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g public.partite_gioco; destinatario uuid;
BEGIN
  SELECT * INTO g FROM public.partite_gioco WHERE id = p_id AND versione = p_versione
    AND p_mittente IN (sfidante_id,sfidato_id) FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_tipo = 'sfida_gioco' AND g.stato = 'in_attesa' AND g.sfidante_id = p_mittente THEN
    destinatario := g.sfidato_id;
  ELSIF p_tipo = 'turno_gioco' AND g.stato = 'in_corso' AND g.turno_user_id <> p_mittente THEN
    destinatario := g.turno_user_id;
    IF EXISTS (SELECT 1 FROM public.partite_gioco_preferenze_07 WHERE partita_id = p_id AND utente_id = destinatario AND pausa)
      OR EXISTS (SELECT 1 FROM public.partite_gioco_presenze_07 WHERE utente_id = destinatario AND scadenza > now())
    THEN RETURN false; END IF;
  ELSE RETURN false;
  END IF;
  INSERT INTO public.partite_gioco_push_07 VALUES (p_id,p_versione,p_tipo) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.leggi_giochi_07(uuid), public.sfida_giochi_07(text,uuid),
  public.gestisci_giochi_07(uuid,text), public.presenza_giochi_07(text,bigint,boolean,uuid),
  public.salva_giochi_07(uuid,uuid,integer,jsonb,uuid,boolean,uuid,boolean),
  public.prenota_push_giochi_07(uuid,integer,text,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.leggi_giochi_07(uuid), public.sfida_giochi_07(text,uuid),
  public.gestisci_giochi_07(uuid,text), public.presenza_giochi_07(text,bigint,boolean,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.salva_giochi_07(uuid,uuid,integer,jsonb,uuid,boolean,uuid,boolean),
  public.prenota_push_giochi_07(uuid,integer,text,uuid) TO service_role;
COMMIT;
