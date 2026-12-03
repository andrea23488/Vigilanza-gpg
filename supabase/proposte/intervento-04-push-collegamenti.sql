-- Installare in staging prima di distribuire la funzione send-push.
-- Il registro deduplica gli invii fra dispositivi e non modifica i dati dei colleghi.
create table public.push_collegamenti_inoltri (
  tipo text not null check (tipo in ('richiesta_collega', 'collega_accettato')),
  richiesta_id text not null,
  created_at timestamptz not null default now(),
  primary key (tipo, richiesta_id)
);

alter table public.push_collegamenti_inoltri enable row level security;
revoke all on table public.push_collegamenti_inoltri from public, anon, authenticated;
grant insert on table public.push_collegamenti_inoltri to service_role;
