const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const identita = require('../supabase/functions/_shared/identitaProfilo.js');
const source = fs.readFileSync(require.resolve('../supabase/functions/send-push/index.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

const alice = '11111111-1111-4111-8111-111111111111';
const bea = '22222222-2222-4222-8222-222222222222';

function handlerFor({ gameStatus = 'in_attesa', authenticated = true, userId = 'a',
  stato = 'in_attesa', bloccato = false, profilo = { nome: 'Ada', cognome: 'Rossi' } } = {}) {
  const calls = [];
  const inoltri = new Set();
  const records = {
    profili: profilo,
    consegne_servizio: { id: 7, mittente_id: 'a', destinatario_id: 'b' },
    partite_gioco: {
      id: 7, gioco: 'scopa', sfidante_id: 'a', sfidato_id: 'b',
      stato: gameStatus, turno_user_id: 'b', versione: 3,
    },
    push_tokens: [{ expo_token: 'fixture' }],
    colleghi: { id: 7, user_id: alice, collega_id: bea, stato },
    utenti_bloccati: bloccato ? [{ id: 9 }] : [],
    push_collegamenti_inoltri: [],
  };
  const admin = {
    auth: { getUser: async () => ({ data: { user: authenticated ? { id: userId } : null } }) },
    async rpc(nome, parametri) {
      assert.equal(nome, 'prenota_push_giochi_07');
      assert.equal(parametri.p_versione, 3);
      return { data: true };
    },
    from(table) {
      assert.ok(Object.hasOwn(records, table), table);
      calls.push(['table', table]);
      const query = {
        select: () => query,
        or: () => query,
        limit: async () => ({ data: records[table] }),
        insert: async row => {
          assert.equal(table, 'push_collegamenti_inoltri');
          const chiave = row.tipo + ':' + row.richiesta_id;
          if (inoltri.has(chiave)) return { error: { code: '23505' } };
          inoltri.add(chiave);
          return {};
        },
        eq: (...args) => { calls.push(['eq', ...args]); return query; },
        maybeSingle: async () => ({ data: records[table] }),
        then: resolve => resolve({ data: records[table] }),
      };
      return query;
    },
  };
  let handle;
  vm.runInNewContext(code, {
    exports: {},
    require: name => {
      if (name === '../_shared/identitaProfilo.js') return identita;
      assert.equal(name, 'npm:@supabase/supabase-js@2');
      return { createClient: () => admin };
    },
    Deno: { env: { get: () => 'fixture' }, serve: fn => { handle = fn; } },
    Response,
    console,
    fetch: async (url, options) => {
      calls.push(['push', url, JSON.parse(options.body)]);
      return Response.json({ data: [{ status: 'ok' }] });
    },
  });
  const request = input => handle(new Request('https://fixture.invalid', {
    method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: JSON.stringify(input),
  }));
  return { request, calls };
}

test('le richieste legacy non leggono dati e non inviano push', async () => {
  const { request, calls } = handlerFor();
  for (const tipo of ['messaggio', 'chat', 'messaggio_privato']) {
    const response = await request({ tipo, id: 7 });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, inviate: 0 });
  }
  assert.equal((await request({ tipo: ['consegna'], id: 7 })).status, 400);
  assert.deepEqual(calls, []);
  const rejected = handlerFor({ authenticated: false });
  assert.equal((await rejected.request({ tipo: 'messaggio', id: 7 })).status, 401);
  assert.deepEqual(rejected.calls, []);
});

test('consegne, inviti e turni multiplayer mantengono le push operative', async () => {
  for (const tipo of ['consegna', 'sfida_gioco', 'turno_gioco']) {
    const { request, calls } = handlerFor({ gameStatus: tipo === 'turno_gioco' ? 'in_corso' : 'in_attesa' });
    const response = await request({ tipo, id: 7, versione: 3 });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, inviate: 1, richieste: 1 });
    assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'b'));
    const sends = calls.filter(call => call[0] === 'push');
    assert.equal(sends.length, 1);
    assert.equal(sends[0][2][0].data.tipo, tipo);
    assert.equal(sends[0][2][0].data[tipo === 'consegna' ? 'consegnaId' : 'partitaId'], '7');
  }
});

test('richiesta e accettazione inviano al collega giusto una volta sola', async () => {
  for (const [tipo, userId, destinatarioId, stato, titolo, body] of [
    ['richiesta_collega', alice, bea, 'in_attesa', 'Nuova richiesta di collegamento',
      'Ada Rossi ti ha inviato una richiesta di collegamento. Apri l’app per accettare o rifiutare.'],
    ['collega_accettato', bea, alice, 'accettato', 'Richiesta di collegamento accettata',
      'Ada Rossi ha accettato la tua richiesta di collegamento.'],
  ]) {
    const { request, calls } = handlerFor({ userId, stato });
    const [prima, seconda] = await Promise.all([request({ tipo, id: 7 }), request({ tipo, id: 7 })]);
    const conteggi = await Promise.all([prima.json(), seconda.json()]);
    assert.deepEqual(conteggi.map(c => c.inviate).sort(), [0, 1]);
    const push = calls.filter(c => c[0] === 'push');
    assert.equal(push.length, 1);
    assert.deepEqual(push[0][2][0], {
      to: 'fixture', sound: 'default', title: titolo, body, priority: 'high', channelId: 'default',
      data: { tipo, richiestaId: '7', destinatarioId },
    });
    assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'user_id' && c[2] === destinatarioId));
  }
});

test('la push esige attore e stato giusti, rispetta i blocchi e non prevede il rifiuto', async () => {
  for (const [tipo, userId, stato, status] of [
    ['richiesta_collega', bea, 'in_attesa', 403],
    ['richiesta_collega', alice, 'accettato', 403],
    ['collega_accettato', bea, 'in_attesa', 403],
    ['collega_accettato', alice, 'accettato', 403],
    ['collega_rifiutato', bea, 'in_attesa', 400],
  ]) {
    const { request, calls } = handlerFor({ userId, stato });
    assert.equal((await request({ tipo, id: 7 })).status, status);
    assert.ok(!calls.some(c => c[0] === 'push' || c[1] === 'push_collegamenti_inoltri'));
  }
  const bloccato = handlerFor({ userId: alice, bloccato: true });
  assert.equal((await (await bloccato.request({ tipo: 'richiesta_collega', id: 7 })).json()).inviate, 0);
  assert.ok(!bloccato.calls.some(c => c[0] === 'push'));
});

test('identità storiche incomplete non generano una nuova push né espongono identificativi', async () => {
  const profilo = { nome: 'mail@example.invalid', cognome: '' };
  const pendente = handlerFor({ userId: alice, profilo });
  const result = await pendente.request({ tipo: 'richiesta_collega', id: 7 });
  assert.deepEqual(await result.json(), { success: true, inviate: 0 });
  assert.ok(!pendente.calls.some(c => c[0] === 'push' || c[1] === 'push_collegamenti_inoltri'));

  const accettata = handlerFor({ userId: bea, stato: 'accettato', profilo });
  assert.equal((await (await accettata.request({ tipo: 'collega_accettato', id: 7 })).json()).inviate, 1);
  const push = accettata.calls.find(c => c[0] === 'push')[2][0];
  assert.equal(push.body, 'Un collega ha accettato la tua richiesta di collegamento.');
});
