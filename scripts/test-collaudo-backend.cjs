const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require(process.env.GPG07_PGLITE || '@electric-sql/pglite');

const sql = file => readFileSync(join(__dirname, '../supabase', file), 'utf8').trim();
const phase = file => sql('collaudo/' + file);
const proposal = name => sql('proposte/intervento-' + name + '.sql');

function unwrapTransaction(source) {
  const match = source.match(/^((?:--[^\n]*\n)*)begin;\s*([\s\S]+)\s+commit;$/i);
  assert.ok(match, 'Verificare il perimetro transazionale della proposta aggiornata');
  return match[1] + match[2];
}

const a = '10000000-0000-4000-8000-000000000001';
const b = '10000000-0000-4000-8000-000000000002';
const c = '10000000-0000-4000-8000-000000000003';

test('La guardia rifiuta lo schema Importa anche con il marcatore impostato', async () => {
  const db = new PGlite();
  try {
    await db.exec('CREATE SCHEMA gpg_test');
    await db.exec("BEGIN; SET LOCAL gpg.collaudo = 'sintetico-01-08'");
    await assert.rejects(db.exec(phase('10-perimetro-locale.sql')), /database locale sintetico vuoto/);
    await db.exec(phase('90-rollback.sql'));
    assert.deepEqual((await db.query("SELECT to_regnamespace('gpg_test')::text AS schema")).rows,
      [{ schema: 'gpg_test' }]);
  } finally {
    await db.close();
  }
});

test('Contratto SQL sintetico 01–08, RLS e rollback completo', async () => {
  const db = new PGlite();
  const values = async (statement, args) => (await db.query(statement, args)).rows;
  async function asRole(role, uid, run) {
    await db.exec('SAVEPOINT chiamata');
    try {
      await db.exec('SET LOCAL ROLE ' + role);
      await values("SELECT set_config('request.jwt.claim.sub', $1, true)", [uid || '']);
      const result = await run();
      await db.exec('RESET ROLE; RELEASE SAVEPOINT chiamata');
      return result;
    } catch (error) {
      await db.exec('ROLLBACK TO SAVEPOINT chiamata; RELEASE SAVEPOINT chiamata');
      throw error;
    }
  }
  const asUser = (uid, run) => asRole('authenticated', uid, run);
  const fails = (uid, statement, params, code) =>
    assert.rejects(asUser(uid, () => values(statement, params)), { code });

  try {
    // Conserva una singola transazione. L'indice 02 può essere non concorrente
    // perché nessun altro client accede a questa istanza vuota.
    await db.exec("BEGIN; SET LOCAL gpg.collaudo = 'sintetico-01-08'");
    await db.exec(phase('10-perimetro-locale.sql'));
    await db.exec(phase('20-contratto-social.sql'));
    await db.exec(phase('30-contratto-push-turni.sql'));
    await db.exec(sql('migrations/202609180001_multi_turni.sql'));
    const index = proposal('02-colleghi');
    assert.match(index, /create unique index concurrently colleghi_coppia_attiva_unica/i);
    await db.exec(index.replace('index concurrently', 'index'));
    await db.exec(proposal('04-push-collegamenti'));
    await db.exec(unwrapTransaction(proposal('06-identita-collegamenti')));
    await db.exec(unwrapTransaction(proposal('07-multiplayer')));

    await values('INSERT INTO auth.users VALUES ($1), ($2), ($3)', [a, b, c]);
    await asUser(a, () => values('INSERT INTO profili(user_id, nome) VALUES ($1, $2)', [a, 'Utente']));
    await asUser(b, () => values(
      'INSERT INTO profili(user_id, nome, cognome, codice_gpg) VALUES ($1, $2, $3, $4)',
      [b, 'Bianca', 'Verdi', 'GPG-SINTETICO']));
    assert.deepEqual(await asUser(a, () => values(
      "SELECT user_id FROM profili WHERE nome ILIKE '%ianc%' AND codice_gpg = 'GPG-SINTETICO'")), [{ user_id: b }]);
    await assert.rejects(asRole('anon', null, () => values('SELECT * FROM profili')), { code: '42501' });
    const request = "INSERT INTO colleghi(user_id, collega_id, stato) VALUES ($1,$2,'in_attesa') RETURNING id";
    await fails(a, request, [a, b], 'P0001');
    await asUser(a, () => values(`
      INSERT INTO profili(user_id, nome, cognome) VALUES ($1,'Arturo','Rossi')
      ON CONFLICT (user_id) DO UPDATE SET nome=excluded.nome, cognome=excluded.cognome`, [a]));
    assert.deepEqual(await asUser(b, () => values("UPDATE profili SET nome='Alterato' WHERE user_id=$1 RETURNING user_id", [a])), []);
    const [{ id }] = await asUser(a, () => values(request, [a, b]));
    await fails(b, request, [b, a], '23505');
    const accept = "UPDATE colleghi SET stato='accettato' WHERE id=$1 RETURNING stato";
    assert.deepEqual(await asUser(a, () => values(accept, [id])), []);
    assert.deepEqual(await asUser(c, () => values(accept, [id])), []);
    assert.deepEqual(await asUser(b, () => values(accept, [id])), [{ stato: 'accettato' }]);
    assert.deepEqual(await asUser(c, () => values('SELECT id FROM colleghi')), []);

    await asUser(b, () => values("SELECT registra_push_token('collaudo-bianca','android')"));
    await fails(a, "SELECT registra_push_token('collaudo-bianca','ios')", [], '42501');
    await fails(a, "SELECT registra_push_token('ExponentPushToken[reale]','ios')", [], '22023');
    await asUser(a, () => values("SELECT rimuovi_push_token('collaudo-bianca')"));
    await fails(a, 'SELECT * FROM push_tokens', [], '42501');
    const reserve = tipo => asRole('service_role', null, () =>
      values('INSERT INTO push_collegamenti_inoltri(tipo, richiesta_id) VALUES ($1,$2)', [tipo, id]));
    assert.deepEqual(await asRole('service_role', null, () => values('SELECT user_id, attivo FROM push_tokens')),
      [{ user_id: b, attivo: true }]);
    for (const tipo of ['richiesta_collega', 'collega_accettato']) {
      await reserve(tipo);
      await assert.rejects(reserve(tipo), { code: '23505' });
    }
    await asUser(b, () => values("SELECT rimuovi_push_token('collaudo-bianca')"));
    assert.deepEqual(await values('SELECT attivo FROM push_tokens'), [{ attivo: false }]);

    await asUser(a, () => values(`
      INSERT INTO consegne_servizio(mittente_id,destinatario_id,postazione,da_fare)
      VALUES ($1,$2,'Postazione sintetica','Verificare registro')`, [a, b]));
    assert.deepEqual(await asUser(c, () => values('SELECT id FROM consegne_servizio')), []);
    assert.deepEqual(await asUser(b, () => values(
      "UPDATE consegne_servizio SET letta=true, letta_at=now() RETURNING letta")), [{ letta: true }]);
    await asUser(a, () => values(`
      INSERT INTO turni(user_id,anno,mese,giorno,tipo,inizio,fine,minuti_aggiuntivi_retribuiti)
      VALUES ($1,2026,12,3,'turno','08:00','12:00',15),($1,2026,12,3,'turno','16:00','20:00',0)`, [a]));
    assert.equal((await asUser(a, () => values('SELECT id FROM turni'))).length, 2);
    assert.deepEqual(await asUser(b, () => values('SELECT id FROM turni')), []);

    for (const gioco of ['scopa', 'briscola']) {
      const [{ sfida }] = await asUser(a, () => values('SELECT sfida_giochi_07($1, $2) AS sfida', [gioco, b]));
      const partitaId = sfida.partita.id;
      assert.equal(sfida.creata, true);
      await fails(c, "SELECT gestisci_giochi_07($1, 'accetta')", [partitaId], '42501');
      const [{ partita }] = await asUser(b, () => values(
        "SELECT gestisci_giochi_07($1, 'accetta') AS partita", [partitaId]));
      assert.equal(partita.stato, 'in_corso');
      assert.deepEqual(await asUser(c, () => values('SELECT * FROM leggi_giochi_07($1)', [partitaId])), []);
      await fails(a, 'SELECT * FROM partite_gioco_stati_07', [], '42501');
    }
    await asUser(b, () => values('INSERT INTO utenti_bloccati(bloccante_id, bloccato_id) VALUES ($1,$2)', [b, a]));
    assert.deepEqual(await asUser(a, () => values('SELECT user_id FROM profili WHERE user_id=$1', [b])), []);
    await fails(a, "SELECT sfida_giochi_07('scopa',$1)", [b], '42501');
    assert.deepEqual(await values("SELECT tablename FROM pg_publication_tables WHERE pubname='supabase_realtime'"),
      [{ tablename: 'partite_gioco' }]);
    assert.equal((await values("SELECT to_regclass('public.messaggi') AS chat"))[0].chat, null);
  } finally {
    try {
      await db.exec(phase('90-rollback.sql'));
      assert.deepEqual(await db.query(`
        SELECT to_regnamespace('auth') AS auth, to_regclass('public.turni') AS turni,
               to_regclass('public.partite_gioco') AS partite
      `).then(result => result.rows), [{ auth: null, turni: null, partite: null }]);
    } finally {
      await db.close();
    }
  }
});
