const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const babel = require('@babel/core');
const identita = require('../supabase/functions/_shared/identitaProfilo.js');
const login = fs.readFileSync('LoginScreen.js', 'utf8');
const ast = babel.parseSync(login, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
const app = ast.program.body.find(n => n.type === 'ExportDefaultDeclaration').declaration;
const functions = app.body.body.filter(n => n.type === 'FunctionDeclaration');
const dichiarazioneUrl = ast.program.body.find(n =>
  n.type === 'VariableDeclaration' && n.declarations.some(d => d.id.name === 'URL_RECUPERO'));
const controlloUrl = ast.program.body.find(n => n.declaration?.id?.name === 'linkDiRecuperoValido').declaration;
const code = [dichiarazioneUrl, controlloUrl, ...functions].map(n => login.slice(n.start, n.end)).join('\n');

function harness({ error = null, session = { user: { id: 'test-user' } } } = {}) {
  const calls = [], alerts = [], loading = [];
  const env = { email: ' TEST@EXAMPLE.INVALID ', password: 'test-password', nome: ' Ada ', cognome: ' Rossi ', matricola: '',
    mode: 'login', recuperoPassword: false, URLSearchParams, attivo: true, ...identita,
    onFineRecupero: v => calls.push(['fineRecupero', v]),
    onAuthenticated: () => calls.push(['authenticated']),
    setLoading: v => loading.push(v), setMode: v => calls.push(['mode', v]),
    setPassword: v => calls.push(['password', v]), setRecuperoPassword: v => calls.push(['recovery', v]),
    Alert: { alert: (...args) => alerts.push(args) }, console: { log() {} },
    supabase: { auth: Object.fromEntries(['signInWithPassword', 'signUp', 'resetPasswordForEmail', 'updateUser', 'signOut', 'setSession']
      .map(name => [name, async (...args) => { calls.push([name, ...args]); return { data: { session }, error }; }])) },
  };
  vm.createContext(env);
  vm.runInContext(code, env);
  return { env, calls, alerts, loading };
}

test('login originale: email normalizzata, sessione obbligatoria e callback solo dopo successo', async () => {
  const h = harness(); await h.env.continua();
  assert.equal(h.calls[0][0], 'signInWithPassword');
  assert.equal(h.calls[0][1].email, 'test@example.invalid');
  assert.equal(h.calls[1][0], 'authenticated');
  assert.deepEqual(h.loading, [true, false]);
  for (const options of [{ error: Error('Credenziali errate') }, { session: null }]) {
    const failed = harness(options); await failed.env.accedi();
    assert.ok(!failed.calls.some(c => c[0] === 'authenticated'));
    assert.equal(failed.alerts.at(-1)[0], 'Accesso non riuscito');
    assert.equal(failed.loading.at(-1), false);
  }
});

test('login: campi mancanti o password breve non invocano servizi', async () => {
  for (const override of [{ email: '' }, { password: '' }, { password: '123' }]) {
    const h = harness(); Object.assign(h.env, override); await h.env.continua();
    assert.equal(h.calls.length, 0); assert.equal(h.alerts.length, 1);
  }
});

test('registrazione personale: metadata reali e nessun accesso prima della conferma email', async () => {
  const h = harness({ session: null }); h.env.mode = 'register'; await h.env.continua();
  assert.equal(h.calls[0][0], 'signUp');
  assert.equal(h.calls[0][1].options.data.nome, 'Ada');
  assert.equal(h.calls[0][1].options.data.cognome, 'Rossi');
  assert.equal(h.calls[0][1].options.data.matricola, null);
  assert.equal(h.calls[0][1].options.data.configurazione_profilo_v1, true);
  assert.ok(!h.calls.some(c => c[0] === 'authenticated'));
  assert.match(h.alerts[0][1], /conferma/);
});

test('recupero password: redirect dedicato e salvataggio solo tramite adapter simulato', async () => {
  const h = harness(); await h.env.inviaRecuperoPassword();
  assert.equal(h.calls[0][0], 'resetPasswordForEmail');
  assert.equal(h.calls[0][2].redirectTo, 'vigilanzagpg://reset-password');
  await h.env.salvaNuovaPassword();
  assert.ok(h.calls.some(c => c[0] === 'updateUser'));
  assert.ok(h.calls.some(c => c[0] === 'signOut'));
});

test('il collegamento ufficiale mantiene visibile Login durante la sessione di recupero', async () => {
  let declaration;
  require('@babel/traverse').default(ast, { VariableDeclarator(p) {
    if (p.node.id.name === 'gestisciLinkRecupero') declaration = login.slice(p.parent.start, p.parent.end);
  } });
  assert.ok(declaration);
  const h = harness();
  vm.runInContext(declaration + '\nthis.handleRecovery = gestisciLinkRecupero; this.isRecovery = linkDiRecuperoValido;', h.env);
  for (const scheme of ['vigilanzagpg-ios-privata', 'vigilanzagpg-private', 'vigilanzagpg-beta']) {
    assert.equal(h.env.isRecovery(`${scheme}://reset-password#type=recovery`), false);
  }
  assert.equal(h.env.isRecovery('vigilanzagpg://reset-password-altro?type=recovery'), false);
  const recovery = 'vigilanzagpg://reset-password#type=recovery&access_token=fake&refresh_token=fake';
  assert.equal(h.env.isRecovery(recovery), true);
  await h.env.handleRecovery(recovery);
  assert.equal(h.calls[0][0], 'setSession');
  assert.ok(h.calls.some(c => c[0] === 'recovery' && c[1] === true));
  assert.ok(!h.calls.some(c => c[0] === 'fineRecupero'));

  await h.env.salvaNuovaPassword();
  assert.ok(h.calls.findIndex(c => c[0] === 'signOut') < h.calls.findIndex(c => c[0] === 'fineRecupero'));
  await h.env.handleRecovery('vigilanzagpg://reset-password?type=recovery');
  assert.equal(h.calls.filter(c => c[0] === 'setSession').length, 1);
  assert.equal(h.alerts.at(-1)[0], 'Link non valido');
  assert.match(fs.readFileSync('App.js', 'utf8'), /if \(!accessoTest \|\| linkRecupero\) return<LoginScreen/);
  assert.ok(recovery.startsWith(require('../app.json').expo.scheme + '://'));
});
