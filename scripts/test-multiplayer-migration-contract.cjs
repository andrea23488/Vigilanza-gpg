const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const sql = fs.readFileSync(path.join(__dirname, '../supabase/proposte/intervento-07-multiplayer.sql'), 'utf8');

test('stato privato, preferenze, presenze e versioni inviate sono protetti da RLS', () => {
  for (const nome of ['stati', 'preferenze', 'presenze', 'push']) {
    assert.match(sql, new RegExp(`ALTER TABLE public.partite_gioco_${nome}_07 ENABLE ROW LEVEL SECURITY`));
  }
  assert.match(sql, /PRIMARY KEY \(partita_id, versione, tipo\)/);
  assert.match(sql, /PRIMARY KEY \(utente_id, sessione\)/);
  assert.match(sql, /WHERE excluded\.sequenza > p\.sequenza/);
  assert.match(sql, /scadenza > now\(\)/);
});

test('la transazione copia lo storico prima di svuotare lo stato pubblico', () => {
  const copia = sql.indexOf('SELECT id, stato_partita FROM public.partite_gioco');
  const oscura = sql.indexOf("UPDATE public.partite_gioco SET stato_partita = '{}'::jsonb");
  assert.ok(copia >= 0 && oscura > copia);
  assert.match(sql, /stato_completo FROM public\.partite_gioco_stati_privati_v2/);
  assert.match(sql, /s\.stato - 'mani' - 'mazzo' - 'prese' - 'hands' - 'deck'/);
  assert.match(sql, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.partite_gioco/);
});

test('scritture legacy revocate, nuove mosse riservate al server e inviti serializzati', () => {
  assert.match(sql, /'salva_stato_partita_gioco'/);
  assert.match(sql, /REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.salva_giochi_07[^;]+TO service_role;/);
  assert.match(sql, /FOR UPDATE/);
  assert.match(sql, /pg_advisory_xact_lock[\s\S]+least\(u,p_collega\)[\s\S]+greatest\(u,p_collega\)/);
  assert.doesNotMatch(sql, /https?:\/\/|EXPO_ACCESS_TOKEN|SUPABASE_SERVICE_ROLE_KEY/);
});
