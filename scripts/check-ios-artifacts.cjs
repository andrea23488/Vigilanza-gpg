const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const configFile = process.argv[2];
const linkingFile = process.argv[3];
assert.ok(configFile && linkingFile, 'Uso: node scripts/check-ios-artifacts.cjs <expo-introspect.json> <autolinking-ios.json>');
const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const linking = JSON.parse(fs.readFileSync(linkingFile, 'utf8'));
const expected = require('../app.json').expo;
const ios = config._internal.modResults.ios;
assert.equal(config.ios.bundleIdentifier, expected.ios.bundleIdentifier);
assert.equal(config.extra.eas.projectId, expected.extra.eas.projectId);
assert.deepEqual(config.platforms, ['ios']);
assert.equal(config.updates.enabled, false);
assert.equal(config.extra.remotePushEnabled, false);
assert.ok(!ios.entitlements['aps-environment']);
assert.ok(!ios.entitlements['com.apple.developer.aps-environment']);
assert.ok(!ios.entitlements['com.apple.security.application-groups']);
assert.ok(!ios.infoPlist.UIBackgroundModes?.includes('remote-notification'));
for (const permission of ['NSFaceIDUsageDescription', 'NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription']) {
  assert.ok(ios.infoPlist[permission], permission);
}
const schemes = ios.infoPlist.CFBundleURLTypes.flatMap(t => t.CFBundleURLSchemes);
assert.ok(schemes.includes('vigilanzagpg-ios-privata'));
for (const official of ['vigilanzagpg', 'vigilanzagpg-beta', 'vigilanzagpg-private', 'com.vigilanzagpg.app']) assert.ok(!schemes.includes(official));
assert.ok(!linking.dependencies['react-native-watch-connectivity']);
for (const module of ['@bacons/apple-targets', 'expo-dev-client', 'expo-dev-launcher']) {
  assert.ok(!config._internal.autolinkedModules.includes(module), module);
}
for (const module of ['expo-notifications', 'expo-local-authentication', 'expo-image-picker', 'expo-file-system']) {
  assert.ok(config._internal.autolinkedModules.includes(module), module);
}
assert.ok(linking.dependencies['@react-native-async-storage/async-storage']);
console.log('PASS identità iOS/EAS, permessi, notifiche locali, assenza APNs/App Groups/Watch e autolinking.');
