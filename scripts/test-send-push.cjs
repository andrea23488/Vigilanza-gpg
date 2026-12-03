const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(require.resolve('../supabase/functions/send-push/index.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function handlerFor({ gameStatus = 'in_attesa', authenticated = true } = {}) {
  const calls = [];
  const records = {
    profili: { nome: 'Test' },
    consegne_servizio: { id: 7, mittente_id: 'a', destinatario_id: 'b' },
    partite_gioco: {
      id: 7, gioco: 'scopa', sfidante_id: 'a', sfidato_id: 'b',
      stato: gameStatus, turno_user_id: 'b',
    },
    push_tokens: [{ expo_token: 'fixture' }],
  };
  const admin = {
    auth: { getUser: async () => ({ data: { user: authenticated ? { id: 'a' } : null } }) },
    from(table) {
      assert.ok(Object.hasOwn(records, table), table);
      calls.push(['table', table]);
      const query = {
        select: () => query,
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
    const response = await request({ tipo, id: 7 });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, inviate: 1, richieste: 1 });
    assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'b'));
    const sends = calls.filter(call => call[0] === 'push');
    assert.equal(sends.length, 1);
    assert.equal(sends[0][2][0].data.tipo, tipo);
    assert.equal(sends[0][2][0].data[tipo === 'consegna' ? 'consegnaId' : 'partitaId'], '7');
  }
});
