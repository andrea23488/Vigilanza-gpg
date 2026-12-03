-- Proposta da verificare in staging con le policy RLS già in uso.
-- Il trigger valida le nuove richieste, senza toccare le righe storiche o le loro decisioni.
begin;

create or replace function public.verifica_identita_richiesta_collega()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  nome_salvato text;
  cognome_salvato text;
  parte text;
  segnaposto constant text[] := array[
    'anonimo','anonima','utente','collega','nome','cognome','test','unknown',
    'sconosciuto','sconosciuta','nessuno','nessuna','null','undefined','n/a'
  ];
begin
  if new.stato is distinct from 'in_attesa' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.stato is not distinct from new.stato
      and old.user_id is not distinct from new.user_id
      and old.collega_id is not distinct from new.collega_id then return new; end if;
  end if;

  select p.nome, p.cognome into nome_salvato, cognome_salvato
  from public.profili as p where p.user_id = new.user_id;

  foreach parte in array array[nome_salvato, cognome_salvato] loop
    parte := pg_catalog.btrim(pg_catalog.regexp_replace(parte, '[[:space:]]+', ' ', 'g'));
    if parte is null or pg_catalog.char_length(parte) > 80
      or pg_catalog.lower(parte) = any (segnaposto)
      or parte !~ '^[[:alpha:]]+([ ''’.-][[:alpha:]]+)*\.?$' then
      raise exception using errcode = 'P0001', message = 'PROFILO_INCOMPLETO';
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function public.verifica_identita_richiesta_collega() from public, anon, authenticated;
drop trigger if exists verifica_identita_richiesta_collega on public.colleghi;
create trigger verifica_identita_richiesta_collega
before insert or update of stato, user_id, collega_id on public.colleghi
for each row execute function public.verifica_identita_richiesta_collega();

commit;
