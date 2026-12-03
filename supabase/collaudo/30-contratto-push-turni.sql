-- Contratti sintetici ricavati da pushNotifications.js, send-push e App.js.
CREATE TABLE public.push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  expo_token text NOT NULL UNIQUE,
  piattaforma text NOT NULL CHECK (piattaforma IN ('ios', 'android')),
  attivo boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE (attivo, updated_at) ON public.push_tokens TO service_role;

-- Il simulatore accetta esclusivamente token fittizi, senza inoltro Expo.
CREATE FUNCTION public.registra_push_token(p_token text, p_piattaforma text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR p_token IS NULL OR p_token !~ '^collaudo-[a-zA-Z0-9_-]{1,60}$' THEN
    RAISE EXCEPTION 'Token sintetico o sessione non validi' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.push_tokens AS t (user_id, expo_token, piattaforma)
    VALUES (auth.uid(), p_token, p_piattaforma)
  ON CONFLICT (expo_token) DO UPDATE SET attivo = true, piattaforma = excluded.piattaforma, updated_at = now()
    WHERE t.user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Token assegnato a un altro utente' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE FUNCTION public.rimuovi_push_token(p_token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.push_tokens SET attivo = false, updated_at = now()
    WHERE user_id = auth.uid() AND expo_token = p_token
$$;
REVOKE ALL ON FUNCTION public.registra_push_token(text, text), public.rimuovi_push_token(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registra_push_token(text, text), public.rimuovi_push_token(text)
  TO authenticated;

CREATE TABLE public.turni (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  anno integer NOT NULL,
  mese integer NOT NULL CHECK (mese BETWEEN 1 AND 12),
  giorno integer NOT NULL CHECK (giorno BETWEEN 1 AND 31),
  tipo text NOT NULL, inizio text, fine text, luogo text, indirizzo_servizio text,
  localita_meteo text, fascia text, riposo_lavorato boolean NOT NULL DEFAULT false,
  ore numeric NOT NULL DEFAULT 0, extra numeric NOT NULL DEFAULT 0,
  straordinario_manuale_minuti integer,
  UNIQUE (user_id, anno, mese, giorno)
);
ALTER TABLE public.turni ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turni FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.turni TO authenticated;
CREATE POLICY turni_proprietario ON public.turni FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
