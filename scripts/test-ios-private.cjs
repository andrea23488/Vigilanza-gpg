const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.config.js', 'utf8');
const base = require('../app.json').expo;
const denied = ['3f83a3a9-df1a-4dcc-beaf-8c390f52eca2', '6cf2c4f8-45bc-488e-ba7e-49501be2f3f8', '6345fecc-90d4-42e6-98b4-d75ef559fa56'];
function configure(env = {}, config = structuredClone(base)) {
  const module = { exports: {} };
  vm.runInNewContext(source, { module, process: { env }, URL, Buffer, require, __dirname: require('node:path').resolve('.') });
  return module.exports({ config });
}
test('identità e progetto iOS dedicati, nessun fallback sulle copie esistenti', () => {
  const c = configure();
  assert.equal(c.ios.bundleIdentifier, 'com.vigilanzagpg.app.iosprivata');
  assert.ok(c.extra.eas?.projectId, 'Il progetto EAS deve essere assegnato realmente');
  assert.ok(!denied.includes(c.extra.eas.projectId));
  assert.equal(c.scheme, 'vigilanzagpg-ios-privata');
  assert.equal(c.updates.enabled, false);
  assert.equal(c.extra.remotePushEnabled, false);
  for (const id of denied) assert.throws(() => configure({ PRIVATE_IOS_EAS_PROJECT_ID: id }), /Project ID/);
  for (const id of ['com.vigilanzagpg.app', 'com.vigilanzagpg.app.beta', 'com.vigilanzagpg.app.private', 'com.vigilanzagpg.app.testprivato']) {
    const config = structuredClone(base); config.ios.bundleIdentifier = id;
    assert.throws(() => configure({}, config), /Identità/);
  }
});
test('profili e piattaforme errate, dotenv implicito, credenziali assenti o privilegiate bloccano la build', () => {
  const valid = { APP_VARIANT: 'ios-real-private', EAS_BUILD_PROFILE: 'ios-private', EAS_BUILD_PLATFORM: 'ios', EXPO_NO_DOTENV: '1',
    EXPO_PUBLIC_SUPABASE_URL: 'https://ilmhjsrxhnishnbocrnm.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only_not_a_credential' };
  assert.equal(configure(valid).ios.bundleIdentifier, base.ios.bundleIdentifier);
  for (const overrides of [{ APP_VARIANT: '' }, { APP_VARIANT: 'offline-test' }, { EAS_BUILD_PROFILE: 'production' },
    { EAS_BUILD_PROFILE: 'android-private' }, { EAS_BUILD_PLATFORM: 'android' }, { EXPO_NO_DOTENV: '' },
    { EXPO_PUBLIC_SUPABASE_URL: '' }, { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_test' }, { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'not-a-public-key' }]) {
    assert.throws(() => configure({ ...valid, ...overrides }));
  }
  const jwt = role => 'test.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.test';
  assert.throws(() => configure({ ...valid, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt('service_role') }));
  assert.throws(() => configure({ ...valid, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt('anon') }));
});
const privateBuildEnv = {
  APP_VARIANT: 'ios-real-private', EAS_BUILD_PROFILE: 'ios-private',
  EAS_BUILD_PLATFORM: 'ios', EXPO_NO_DOTENV: '1',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_guard_test',
};
test('build iOS privata: Supabase ufficiale vietato anche con URL equivalenti', () => {
  for (const url of [
    'https://wzdwmiewinsbvqgtmwei.supabase.co',
    'HTTPS://WZDWMIEWINSBVQGTMWEI.SUPABASE.CO/',
    'https://wzdwmiewinsbvqgtmwei.supabase.co///',
    'https://wzdwmiewinsbvqgtmwei.supabase.co:443/rest/v1?test=1#test',
    'https://wzdwmiewinsbvqgtmwei.supabase.co./',
    'https://%77zdwmiewinsbvqgtmwei.supabase.co/',
    '  https://wzdwmiewinsbvqgtmwei.supabase.co/  ',
  ]) {
    for (const buildFlags of [{}, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: undefined }]) {
      assert.throws(() => configure({ ...privateBuildEnv, ...buildFlags, EXPO_PUBLIC_SUPABASE_URL: url }), error => {
        assert.match(error.message, /Build iOS privata bloccata.*esclusivamente/);
        assert.ok(!error.message.includes(url));
        assert.ok(!error.message.includes(privateBuildEnv.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY));
        return true;
      });
    }
  }
});
test('build iOS privata: solo URL TEST con barra finale opzionale e chiave publishable', () => {
  const testUrl = 'https://ilmhjsrxhnishnbocrnm.supabase.co';
  for (const buildFlags of [{}, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: undefined }]) {
    for (const url of [testUrl, testUrl + '/']) {
      const config = configure({ ...privateBuildEnv, ...buildFlags, EXPO_PUBLIC_SUPABASE_URL: url });
      assert.equal(config.ios.bundleIdentifier, base.ios.bundleIdentifier);
      assert.equal(config.extra.eas.projectId, base.extra.eas.projectId);
      for (const key of [undefined, '', 'sb_publishable_', 'sb_publishable_has space', 'sb_secret_fixture',
        'test.' + Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url') + '.test',
        'test.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.test']) {
        assert.throws(() => configure({ ...privateBuildEnv, ...buildFlags, EXPO_PUBLIC_SUPABASE_URL: url,
          EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key }), error => {
          assert.match(error.message, /richiesta una chiave Supabase publishable/);
          if (key) assert.ok(!error.message.includes(key));
          return true;
        });
      }
    }
    for (const url of [undefined, '', 'https://private-project.supabase.co', 'http://ilmhjsrxhnishnbocrnm.supabase.co',
      testUrl + '//', testUrl + '/rest/v1', testUrl + '?q=1', testUrl + '#x', testUrl + ':443',
      testUrl + '.', testUrl + '.evil.example', ' ' + testUrl, testUrl + ' ', testUrl.toUpperCase(),
      'https://user:password@ilmhjsrxhnishnbocrnm.supabase.co', 'https://%69lmhjsrxhnishnbocrnm.supabase.co']) {
      assert.throws(() => configure({ ...privateBuildEnv, ...buildFlags, EXPO_PUBLIC_SUPABASE_URL: url }),
        /Build iOS privata bloccata.*esclusivamente/);
    }
  }
});
test('validazione Supabase solo in build; profili produzione e Android vietati', () => {
  assert.ok(configure({ EXPO_PUBLIC_SUPABASE_URL: 'invalid-url', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' }));
  for (const profile of ['production', 'preview', 'android-private']) {
    assert.throws(() => configure({ ...privateBuildEnv, EAS_BUILD_PROFILE: profile }), /Consentito soltanto/);
  }
});
test('build iOS privata: URL invalidi e credenziali incorporate restano bloccati senza esporre valori', () => {
  for (const url of ['invalid-url', 'http://private-project.supabase.co', 'https://fixture.invalid',
    'https://synthetic-user:synthetic-password@private-project.supabase.co',
    'https://synthetic-user:synthetic-password@wzdwmiewinsbvqgtmwei.supabase.co']) {
    assert.throws(() => configure({ ...privateBuildEnv, EXPO_PUBLIC_SUPABASE_URL: url }), error => {
      assert.match(error.message, /Build iOS privata bloccata.*esclusivamente/);
      for (const value of [url, 'synthetic-password', privateBuildEnv.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY]) {
        assert.ok(!error.message.includes(value));
      }
      return true;
    });
  }
});
test('Watch, gruppi condivisi, modalità offline e push remoti non riattivabili accidentalmente', () => {
  for (const modify of [c => c.plugins.push('@bacons/apple-targets'),
    c => c.ios.entitlements = { 'com.apple.security.application-groups': ['group.com.vigilanzagpg.app.watch'] },
    c => c.extra.offlineTest = true, c => c.extra.remotePushEnabled = true]) {
    const config = structuredClone(base); modify(config); assert.throws(() => configure({}, config));
  }
  const env = {}, module = { exports: {} };
  vm.runInNewContext(source, { module, process: { env }, URL, Buffer, require, __dirname: require('node:path').resolve('.') });
  const config = structuredClone(base); delete config.extra.eas;
  Object.assign(env, { EAS_BUILD_PROFILE: 'ios-private', APP_VARIANT: 'ios-real-private', EXPO_NO_DOTENV: '1' });
  assert.throws(() => module.exports({ config }), /Project ID/);
});
test('distribuzione interna solo iOS: nessun profilo store, submit o target Apple ereditato', () => {
  const eas = require('../eas.json');
  assert.deepEqual(Object.keys(eas.build), ['ios-private']);
  assert.equal(eas.build['ios-private'].distribution, 'internal');
  assert.equal(eas.build['ios-private'].environment, 'preview');
  assert.equal(eas.build['ios-private'].ios.simulator, false);
  assert.equal(eas.submit, undefined);
  assert.equal(fs.existsSync('targets'), false);
  const ignore = require('ignore')().add(fs.readFileSync('.easignore', 'utf8'));
  for (const name of ['.env.production', 'nested/.env.local', 'credentials.json', 'cert.p12', 'sign.p8', 'targets/watch/index.swift', 'ios/Info.plist']) assert.ok(ignore.ignores(name), name);
});
// Eccezione HTTP 400 verificata per contenuto: tutte le altre parti conservano l'hash storico.
function verificaTurniReteHttp400(actual, originalHash) {
  const patches = [
    ['causa, postgrestCode } = {}) {', 'causa } = {}) {'],
    ['    this.postgrestCode = postgrestCode || null;\n', ''],
    [`// Non propagare message/details/hint del server nel riepilogo diagnostico.
export function estraiCodicePostgrest(dettagli) {
  try {
    const code = JSON.parse(String(dettagli || ''))?.code;
    return typeof code === 'string' && /^(?:PGRST[0-9]{3}|[0-9A-Z]{5})$/.test(code) ? code : null;
  } catch { return null; }
}

`, ''],
    ['      postgrestCode: estraiCodicePostgrest(dettaglio),\n', ''],
  ];
  let original = actual;
  for (const [added, previous] of patches) {
    assert.equal(original.split(added).length - 1, 1, 'Estensione HTTP 400 assente, duplicata o modificata');
    original = original.replace(added, previous);
  }
  const { createHash } = require('node:crypto');
  assert.equal(createHash('sha256').update(original).digest('hex'), originalHash,
    'turniRete.js: parti originali diverse dalla release candidate');
}
test('integrità HTTP 400: nessuna modifica aggiuntiva o rimozione del fix viene accettata', () => {
  const actual = fs.readFileSync('turniRete.js', 'utf8');
  const hash = require('./fixtures/ios-real-original-hashes.json')['turniRete.js'];
  verificaTurniReteHttp400(actual, hash);
  for (const modified of [
    actual.replace('TIMEOUT_TURNI_MS = 15000', 'TIMEOUT_TURNI_MS = 1'),
    actual.replace('PGRST[0-9]{3}', 'PGRST.*'),
    actual.replace('      postgrestCode: estraiCodicePostgrest(dettaglio),\n', ''),
    actual + '\n// Modifica non autorizzata\n',
  ]) {
    assert.notEqual(modified, actual);
    assert.throws(() => verificaTurniReteHttp400(modified, hash));
  }
});
test('HTTP 400: codice PostgREST validato e collegato all’errore, campi originali preservati', () => {
  const code = require('@babel/core').transformSync(fs.readFileSync('turniRete.js', 'utf8'), {
    babelrc:false, configFile:false, plugins:['@babel/plugin-transform-modules-commonjs'],
  }).code;
  const context = {exports:{}};
  vm.runInNewContext(code, context);
  const api = context.exports;
  for (const value of ['PGRST100', '42703', '23505']) {
    const details = JSON.stringify({code:value, message:'synthetic private detail'});
    assert.equal(api.estraiCodicePostgrest(details), value);
    const error = api.creaErroreBackendTurni({operazione:'eliminazione', status:400, dettagli:details});
    assert.equal(error.postgrestCode, value);
    assert.equal(error.codice, 'BACKEND');
    assert.equal(error.operazione, 'eliminazione');
    assert.equal(error.status, 400);
    assert.equal(error.dettagli, details);
    assert.ok(!api.messaggioErroreTurni(error).includes('synthetic private detail'));
  }
  for (const details of ['', '{invalid', '{}', '{"code":123}', '{"code":"secret https://example.invalid"}']) {
    assert.equal(api.estraiCodicePostgrest(details), null);
    assert.equal(api.creaErroreBackendTurni({operazione:'eliminazione', status:400, dettagli:details}).postgrestCode, null);
  }
});
// Blocchi autorizzati verificati nel diff con la release candidate; hash originali invariati.
const authorizedIntegrityChanges = require('./fixtures/ios-authorized-integrity-changes.json');
function verificaModificheAutorizzate(file, actual, originalHash) {
  const change = authorizedIntegrityChanges[file];
  assert.ok(change, 'File privo di modifiche autorizzate');
  assert.equal(change.originalSha256, originalHash, 'Baseline storica incoerente');
  let original = actual;
  for (const hunk of change.hunks) {
    assert.notEqual(hunk.after, hunk.before, 'Blocco autorizzato senza differenze');
    assert.equal(original.split(hunk.after).length - 1, 1,
      `${file}:${hunk.originalStartLine}: modifica autorizzata assente, duplicata o alterata`);
    original = original.replace(hunk.after, () => hunk.before);
  }
  assert.equal(require('node:crypto').createHash('sha256').update(original).digest('hex'), originalHash,
    `${file}: parti originali diverse dalla release candidate`);
}
for (const file of ['games/GiocoColleghiScreen.js', 'temi.js']) {
  test(`integrità ${file}: parti originali e modifiche autorizzate verificate`, () => {
    const actual = fs.readFileSync(file, 'utf8');
    const hash = require('./fixtures/ios-real-original-hashes.json')[file];
    verificaModificheAutorizzate(file, actual, hash);
    // Non basta riconoscere il file: ogni blocco deve essere presente esattamente una volta.
    for (const hunk of authorizedIntegrityChanges[file].hunks) {
      for (const altered of [
        actual.replace(hunk.after, () => hunk.before),
        actual.replace(hunk.after, () => '?' + hunk.after.slice(1)),
        actual + hunk.after,
      ]) {
        assert.notEqual(altered, actual);
        assert.throws(() => verificaModificheAutorizzate(file, altered, hash));
      }
    }
    assert.throws(() => verificaModificheAutorizzate(file, actual + '\n// Modifica non autorizzata\n', hash));
  });
}
test('adapter reali, motore di calcolo e multiplayer identici alla release candidate', () => {
  const { createHash } = require('node:crypto');
  for (const [file, hash] of Object.entries(require('./fixtures/ios-real-original-hashes.json'))) {
    if (file === 'turniApi.js') {
      // La sola cancellazione è stata estesa: autenticazione, lettura e scritture restano originali.
      assert.equal(fs.readFileSync(file, 'utf8').split('export async function eliminaTurnoUtente')[0], require('./fixtures/turni-api-before-delete.json').prefix);
      continue;
    }
    if (file === 'turniRete.js') {
      verificaTurniReteHttp400(fs.readFileSync(file, 'utf8'), hash);
      continue;
    }
    if (file === 'games/GiocoColleghiScreen.js' || file === 'temi.js') {
      verificaModificheAutorizzate(file, fs.readFileSync(file, 'utf8'), hash);
      continue;
    }
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash, file);
  }
  const app = fs.readFileSync('App.js', 'utf8');
  const start = app.indexOf('function calcolaStraordinariConfigurati(');
  const expected = require('./fixtures/private-original-functions.json').economicEngine;
  assert.equal(app.slice(start, start + expected.length), expected);
});
