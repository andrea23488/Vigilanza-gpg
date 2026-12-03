-- Verifiche in sola lettura prima di applicare la protezione lato database.
-- Le policy esistenti devono continuare a limitare visibilità e modifiche ai ruoli autorizzati.
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profili', 'colleghi', 'utenti_bloccati');

-- Se il conteggio è maggiore di zero, sospendere l'installazione dell'indice e verificare
-- i casi storici. Questo intervento non modifica né cancella record.
select count(*) as coppie_con_duplicati
from (
  select least(user_id, collega_id), greatest(user_id, collega_id)
  from public.colleghi
  where stato in ('in_attesa', 'accettato')
  group by 1, 2
  having count(*) > 1
) as duplicati;

-- Applicare soltanto in staging dopo aver verificato le policy e l'assenza
-- di un vincolo equivalente. Eseguire come istruzione autonoma.
create unique index concurrently colleghi_coppia_attiva_unica
on public.colleghi (least(user_id, collega_id), greatest(user_id, collega_id))
where stato in ('in_attesa', 'accettato');
