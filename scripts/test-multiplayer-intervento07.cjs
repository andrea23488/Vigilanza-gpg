const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Passare il percorso di PGlite, installato fuori dal progetto. Il DB è in memoria.
const { PGlite } = require(process.env.GPG07_PGLITE || '@electric-sql/pglite');
const a = '10000000-0000-4000-8000-000000000001';
const b = '10000000-0000-4000-8000-000000000002';
const estraneo = '10000000-0000-4000-8000-000000000003';
const storico = '20000000-0000-4000-8000-000000000001';
const bloccata = '20000000-0000-4000-8000-000000000002';
const duplicata = '20000000-0000-4000-8000-000000000003';
const sql = readFileSync(join(__dirname, '../supabase/proposte/intervento-07-multiplayer.sql'), 'utf8');

test('Due account sintetici: inviti, partite complete, mosse concorrenti, presenza e storico', async t => {
  const motore = await import('../supabase/functions/_shared/giochi/giochiOnlineEngine.js');
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    CREATE TABLE public.colleghi(user_id uuid, collega_id uuid, stato text);
    CREATE TABLE public.utenti_bloccati(bloccante_id uuid, bloccato_id uuid);
    CREATE PUBLICATION supabase_realtime;
    INSERT INTO auth.users VALUES ('${a}'), ('${b}'), ('${estraneo}');
    INSERT INTO public.colleghi VALUES ('${a}', '${b}', 'accettato');
  `);
  // Costruisce lo schema legacy, inserisce una partita già esistente, poi applica tutto.
  await db.exec(sql.slice(0, sql.indexOf('-- Gli aggiornamenti Realtime')) + 'COMMIT;');
  await db.exec(`
    CREATE POLICY partite_legacy_lettura ON public.partite_gioco FOR SELECT TO authenticated USING (true);
    CREATE TABLE public.partite_gioco_stati_privati_v2 (partita_id uuid PRIMARY KEY, stato_completo jsonb NOT NULL);
  `);
  const vecchioStato = motore.creaStatoScopaOnline(a, b);
  await db.query(`INSERT INTO public.partite_gioco(id, gioco, sfidante_id, sfidato_id, stato, stato_partita, created_at)
    VALUES ($1,'scopa',$2,$3,'finita',$4,now() - interval '1 day')`, [storico, a, b, vecchioStato]);
  await db.query(`INSERT INTO public.partite_gioco(id, gioco, sfidante_id, sfidato_id, stato, stato_partita, created_at)
    VALUES ($1,'scopa',$2,$3,'in_corso',$4,now() - interval '1 day'),
           ($5,'scopa',$2,$3,'in_corso',$4,now() - interval '1 day')`,
  [bloccata, a, estraneo, motore.creaStatoScopaOnline(a, estraneo), duplicata]);
  const statoPrivato = { ...vecchioStato, mani: {
    ...vecchioStato.mani, [b]: [...vecchioStato.mani[b]].reverse(),
  } };
  await db.query('INSERT INTO public.partite_gioco_stati_privati_v2 VALUES ($1, $2)', [storico, statoPrivato]);
  await db.exec(sql);

  async function come(utente, istruzione, valori = []) {
    return db.transaction(async tx => {
      await tx.exec(utente ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE service_role');
      if (utente) await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [utente]);
      const { rows } = await tx.query(istruzione, valori);
      return rows.map(({ v }) => v);
    });
  }
  const valore = async (...args) => (await come(...args))[0];
  const leggi = (utente, id) => valore(utente, 'SELECT leggi_giochi_07($1) AS v', [id]);
  const sfida = (utente, gioco, collega) => valore(utente, 'SELECT sfida_giochi_07($1,$2) AS v', [gioco, collega]);
  const gestisci = (utente, id, azione) => valore(utente, 'SELECT gestisci_giochi_07($1,$2) AS v', [id, azione]);
  const presenza = (sessione, sequenza, attiva, id = null, utente = b) =>
    valore(utente, 'SELECT presenza_giochi_07($1,$2,$3,$4) AS v', [sessione, sequenza, attiva, id]);
  const claim = (id, versione, tipo, mittente) =>
    valore(null, 'SELECT prenota_push_giochi_07($1,$2,$3,$4) AS v', [id, versione, tipo, mittente]);

  const tokens = new Map([[a, a], [b, b]]);
  const push = [];
  const invii = [];
  const iDB = {
    from(tabella) {
      const tabelle = {
        partite_gioco: 'id', partite_gioco_stati_07: 'partita_id',
        profili: 'user_id', push_tokens: 'user_id',
      };
      assert.ok(tabelle[tabella]);
      let id;
      const esegui = async () => {
        if (tabella === 'profili') return { data: { nome: 'Collega', cognome: 'Sintetico' }, error: null };
        if (tabella === 'push_tokens') return { data: tokens.has(id) ? [{ id, expo_token: tokens.get(id) }] : [] };
        return { data: await valore(null, `SELECT to_jsonb(g) AS v FROM ${tabella} g WHERE ${tabelle[tabella]} = $1`, [id]) };
      };
      return {
        select() { return this; },
        eq(campo, valore) { if (campo === tabelle[tabella]) id = valore; return this; },
        maybeSingle: esegui,
        then(resolve, reject) { return esegui().then(resolve, reject); },
      };
    },
    auth: { getUser: async id => ({ data: { user: [a, b, estraneo].includes(id) ? { id } : null } }) },
    async rpc(nome, parametri) {
      try {
        if (nome === 'prenota_push_giochi_07') {
          return { data: await claim(parametri.p_id, parametri.p_versione, parametri.p_tipo, parametri.p_mittente) };
        }
        assert.equal(nome, 'salva_giochi_07');
        const p = parametri;
        return { data: await valore(null, 'SELECT salva_giochi_07($1,$2,$3,$4,$5,$6,$7,$8) AS v',
          [p.p_id, p.p_utente, p.p_versione, p.p_stato, p.p_turno, p.p_finita, p.p_vincitore, p.p_inizializza]) };
      } catch (error) {
        return { error };
      }
    },
  };
  function handler(nome, trasporto) {
    let serve;
    const source = readFileSync(join(__dirname, '../supabase/functions', nome, 'index.ts'), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    vm.runInNewContext(outputText, {
      exports: {}, Response, Request, AbortSignal,
      console: { error(...args) { assert.fail(args.join(' ')); } },
      Deno: { serve: fn => { serve = fn; }, env: { get: key => key === 'SUPABASE_URL' ? 'https://test.invalid' : 'synthetic' } },
      require(modulo) {
        if (modulo.startsWith('npm:')) return { createClient: () => iDB };
        if (modulo.includes('identitaProfilo')) return { nomeCompletoProfilo: () => 'Collega Sintetico' };
        return motore;
      },
      fetch: trasporto,
    });
    return serve;
  }
  const sendPush = handler('send-push', async (url, init) => {
    assert.equal(url, 'https://exp.host/--/api/v2/push/send');
    const messaggi = JSON.parse(init.body);
    push.push(...messaggi);
    return Response.json({ data: messaggi.map(() => ({ status: 'ok' })) });
  });
  const edge = handler('gioca', (url, init) => {
    assert.equal(url, 'https://test.invalid/functions/v1/send-push');
    invii.push(JSON.parse(init.body));
    return sendPush(new Request(url, init));
  });
  const richiesta = (handler, utente, dati) => handler(new Request('https://test.invalid', {
    method: 'POST', headers: { Authorization: 'Bearer ' + utente }, body: JSON.stringify(dati),
  }));

  const legacy = await leggi(b, storico);
  assert.deepEqual(legacy.stato_partita.mani[b], statoPrivato.mani[b]);
  assert.equal(legacy.stato_partita.mani[a], undefined);
  assert.equal(legacy.stato_partita.mazzo, undefined);
  assert.equal(await leggi(estraneo, storico), undefined);
  assert.deepEqual(await come(estraneo, 'SELECT id FROM partite_gioco WHERE id = $1', [storico]), []);
  await assert.rejects(come(b, 'SELECT * FROM partite_gioco_stati_07'), { code: '42501' });
  assert.equal(await valore(a, 'SELECT stato_partita AS v FROM partite_gioco WHERE id = $1', [storico]).then(JSON.stringify), '{}');

  assert.equal((await leggi(a, bloccata)).turno_user_id, a);
  assert.equal((await leggi(a, duplicata)).stato, 'in_corso');
  await assert.rejects(sfida(a, 'scopa', estraneo), { code: '42501' });

  const invito = (await sfida(a, 'scopa', b)).partita;
  assert.equal(invito.stato, 'in_attesa');
  assert.equal((await sfida(b, 'scopa', a)).partita.id, invito.id);
  assert.equal((await richiesta(edge, b, { id: invito.id, versione: 0, azione: 'inizializza' })).status, 409);
  await assert.rejects(gestisci(a, invito.id, 'accetta'), { code: '40001' });
  const pushSfida = { tipo: 'sfida_gioco', id: invito.id, versione: 0 };
  assert.equal((await richiesta(sendPush, a, pushSfida)).status, 200);
  assert.equal((await richiesta(sendPush, a, pushSfida)).status, 200);
  assert.equal(push.filter(p => p.data.tipo === 'sfida_gioco').length, 1);
  assert.equal((await gestisci(b, invito.id, 'rifiuta')).stato, 'rifiutata');

  for (const [gioco, mosseAttese] of [['scopa', 36], ['briscola', 40]]) {
    const inviti = await Promise.all([sfida(a, gioco, b), sfida(b, gioco, a)]);
    assert.equal(inviti.filter(i => i.creata).length, 1);
    const { id } = inviti[0].partita;
    const partita = await gestisci(b, id, 'accetta');
    assert.equal(partita.turno_user_id, a);
    await assert.rejects(gestisci(a, id, 'annulla'), { code: '40001' });
    const prepara = { id, versione: partita.versione, azione: 'inizializza' };
    const init = await Promise.all([richiesta(edge, b, prepara), richiesta(edge, a, prepara)]);
    assert.deepEqual(init.map(r => r.status).sort(), [200, 409]);
    await presenza(gioco + '-telefono', 1, true, id);
    await presenza(gioco + '-tablet', 1, true, null);
    await presenza(gioco + '-telefono', 3, false);
    await presenza(gioco + '-telefono', 2, true, id); // richiesta in ritardo
    const basePush = push.length;
    await presenza('secondo-account-a', gioco === 'scopa' ? 1 : 3, true, id, a);
    let turno = a;
    let mosse = 0;
    while (turno) {
      const p = await leggi(turno, id);
      const stato = p.stato_partita;
      const mano = stato.mani[turno];
      assert.ok(mano.length);
      assert.equal(Object.keys(stato.mani).length, 1);
      const carta = mano[0];
      const prese = gioco === 'scopa' ? motore.opzioniScopaOnline(stato, turno, carta.id) : [];
      const dati = { id, versione: p.versione, azione: 'gioca', carta: carta.id, presa: (prese[0] || []).map(c => c.id) };
      if (mosse === 0) {
        assert.equal((await richiesta(edge, estraneo, dati)).status, 404);
        assert.equal((await richiesta(edge, b, dati)).status, 409);
        const risposte = await Promise.all([richiesta(edge, turno, dati), richiesta(edge, turno, dati)]);
        assert.deepEqual(risposte.map(r => r.status).sort(), [200, 409]);
        assert.equal(push.length, basePush, 'il secondo dispositivo in foreground sopprime la push');
        const avanzata = await leggi(b, id);
        // Disconnessione improvvisa: il server smette di considerare vivo il lease scaduto.
        await db.query("UPDATE partite_gioco_presenze_07 SET scadenza = now() - interval '1 second' WHERE sessione = $1", [gioco + '-tablet']);
        assert.equal(await claim(id, avanzata.versione, 'turno_gioco', a), true);
        assert.equal(await claim(id, avanzata.versione, 'turno_gioco', a), false);
        assert.equal(await claim(id, p.versione, 'turno_gioco', a), false);
        await presenza(gioco + '-telefono', 4, true, id);
      } else {
        const risposta = await richiesta(edge, turno, dati);
        assert.equal(risposta.status, 200, await risposta.text());
      }
      const corrente = await leggi(turno, id);
      assert.equal(corrente.versione, p.versione + 1);
      turno = corrente.turno_user_id;
      mosse += 1;
      assert.ok(mosse <= mosseAttese);
    }
    assert.equal(mosse, mosseAttese);
    const finita = await leggi(b, id);
    assert.equal(finita.stato, 'finita');
    const punteggio = finita.stato_partita.punti || finita.stato_partita.punteggio;
    if (gioco === 'briscola') assert.equal(punteggio[a] + punteggio[b], 120);
    assert.equal(finita.vincitore_id, punteggio[a] > punteggio[b] ? a : punteggio[b] > punteggio[a] ? b : null);
    assert.equal(await gestisci(b, id, 'nascondi'), null);
    assert.equal(await leggi(b, id), undefined);
    assert.equal((await leggi(a, id)).stato, 'finita');
    await presenza(gioco + '-telefono', 5, false);
    await presenza('secondo-account-a', gioco === 'scopa' ? 2 : 4, false, null, a);
  }

  const nuova = (await sfida(a, 'briscola', b)).partita;
  await gestisci(b, nuova.id, 'accetta');
  const versione = (await leggi(a, nuova.id)).versione;
  await gestisci(a, nuova.id, 'pausa');
  assert.equal((await leggi(a, nuova.id)).pausa, true);
  assert.equal((await leggi(b, nuova.id)).pausa, false);
  assert.equal(await claim(nuova.id, versione, 'turno_gioco', b), false);
  await gestisci(a, nuova.id, 'riprendi');
  assert.equal((await leggi(a, nuova.id)).versione, versione);
  tokens.delete(a);
  const prima = push.length;
  assert.equal((await richiesta(sendPush, b, { tipo: 'turno_gioco', id: nuova.id, versione })).status, 200);
  assert.equal(push.length, prima, 'nessun token push quando il permesso è negato');
  tokens.set(a, a);
  assert.equal((await richiesta(sendPush, b, { tipo: 'turno_gioco', id: nuova.id, versione })).status, 200);
  assert.equal(push.at(-1).data.partitaId, nuova.id);
  assert.equal((await gestisci(b, nuova.id, 'abbandona')).vincitore_id, a);
  assert.equal((await leggi(a, nuova.id)).abbandonata_da, b);
  const daAnnullare = (await sfida(a, 'scopa', b)).partita;
  assert.equal((await gestisci(a, daAnnullare.id, 'annulla')).stato, 'annullata');
  assert.ok(invii.length >= 36);
});


test('Proposte collegamenti 02, 04 e 06 su schema sintetico', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE public.profili (user_id uuid PRIMARY KEY, nome text, cognome text);
    CREATE TABLE public.colleghi (user_id uuid, collega_id uuid, stato text);
    CREATE TABLE public.utenti_bloccati (bloccante_id uuid, bloccato_id uuid);
  `);
  const proposta = (nome) => readFileSync(join(__dirname, '../supabase/proposte', nome), 'utf8');
  const indice = proposta('intervento-02-colleghi.sql');
  const definizione = indice.indexOf('create unique index concurrently');
  await db.exec(indice.slice(0, definizione));
  await db.exec(indice.slice(definizione));
  await db.exec(proposta('intervento-04-push-collegamenti.sql'));
  const crea = (u, altro, stato) => db.query('INSERT INTO public.colleghi VALUES ($1, $2, $3)', [u, altro, stato]);
  await crea(estraneo, a, 'in_attesa');
  await db.exec(proposta('intervento-06-identita-collegamenti.sql'));
  await db.query('INSERT INTO public.profili VALUES ($1, $2, $3), ($4, $5, $6)',
    [a, 'Ada', 'Rossi', b, 'Mario', 'Neri']);
  await crea(a, b, 'in_attesa');
  await assert.rejects(crea(b, a, 'in_attesa'), { code: '23505' });
  await assert.rejects(crea(estraneo, b, 'in_attesa'), { message: 'PROFILO_INCOMPLETO' });
  await db.query("UPDATE public.colleghi SET stato = 'accettato' WHERE user_id = $1", [estraneo]);
  const prenota = () => db.transaction(async tx => {
    await tx.exec('SET LOCAL ROLE service_role');
    await tx.exec("INSERT INTO public.push_collegamenti_inoltri(tipo, richiesta_id) VALUES ('richiesta_collega', '1')");
  });
  await prenota();
  await assert.rejects(prenota(), { code: '23505' });
  await assert.rejects(db.transaction(async tx => {
    await tx.exec('SET LOCAL ROLE authenticated');
    await tx.exec('SELECT * FROM public.push_collegamenti_inoltri');
  }), { code: '42501' });
});
