const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const babel = require('@babel/core');
const run = (file, imports) => {
  const exports = {};
  vm.runInNewContext(babel.transformSync(fs.readFileSync(file, 'utf8'), { babelrc: false, configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs'] }).code,
  { exports, require: id => { assert.ok(Object.hasOwn(imports, id), id); return imports[id]; } });
  return exports;
};
test('push remoti disabilitati: nessuna richiesta permessi, token Expo o RPC di registrazione', async () => {
  let calls = 0;
  const fail = () => { calls++; throw Error('Servizio non previsto'); };
  const api = run('pushNotifications.js', { 'expo-notifications': { setNotificationHandler() {}, getPermissionsAsync: fail,
    getExpoPushTokenAsync: fail }, 'expo-constants': { expoConfig: require('../app.json').expo },
    'react-native': { Platform: { OS: 'ios' } }, './supabase': { supabase: { auth: { getSession: fail }, rpc: fail } } });
  assert.equal(await api.registraPushDispositivo(), null);
  await api.disattivaPushDispositivo(); assert.equal(calls, 0);
});
test('Watch disattivato nel runtime privato e nell’autolinking iOS/codegen', () => {
  const runtime = run('runtimeMode.js', {});
  assert.equal(runtime.OFFLINE_TEST, false);
  assert.equal(runtime.WATCH_SERVICES_AVAILABLE, false);
  assert.equal(runtime.shouldStartWatchSync({ platform: 'ios', offlineTest: false, watchServicesAvailable: true }), false);
  const native = require('../react-native.config.js');
  assert.equal(native.dependencies['react-native-watch-connectivity'].platforms.ios, null);
  const { findDisabledLibrariesByPlatform } = require('react-native/scripts/codegen/generate-artifacts-executor/utils.js');
  assert.ok(findDisabledLibrariesByPlatform(native, 'ios').includes('react-native-watch-connectivity'));
});
test('plugin privato rimuove entitlement APNs/gruppi e conserva altri background mode', () => {
  const state = {};
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync('plugins/withPrivateIos.cjs', 'utf8'), { module, require: id => {
    assert.equal(id, 'expo/config-plugins');
    return { withEntitlementsPlist: (c, fn) => { state.entitlements = fn; return c; },
      withInfoPlist: (c, fn) => { state.info = fn; return c; } };
  } });
  module.exports(require('../app.json').expo);
  const ent = state.entitlements({ modResults: { 'aps-environment': 'development', 'com.apple.security.application-groups': ['official'] } });
  assert.deepEqual(Object.keys(ent.modResults), []);
  const info = state.info({ modResults: { UIBackgroundModes: ['remote-notification', 'fetch'] } });
  assert.deepEqual(Array.from(info.modResults.UIBackgroundModes), ['fetch']);
});
