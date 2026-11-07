// Solo dati tecnici pubblici. Non accetta testo libero da errori o record.
export const IPHONE_DIAGNOSTIC_REVISION = 'iphone-diag-1';
export function privateIphoneIdentity(config, platform, nativeBuild) {
  const d = config?.extra?.privateIphoneDiagnostics;
  if (platform !== 'ios' || config?.ios?.bundleIdentifier !== 'com.vigilanzagpg.app.iosprivata' ||
      config?.extra?.privateIosRealTest !== true || d?.revision !== IPHONE_DIAGNOSTIC_REVISION) return null;
  const hash = /^[a-f0-9]{16}$/.test(d.sourceHash || '') ? d.sourceHash : 'non disponibile';
  const build = /^[a-f0-9-]{36}$/i.test(d.buildId || '') ? d.buildId : 'non disponibile';
  const native = /^\d{1,10}$/.test(String(nativeBuild || '')) ? nativeBuild : 'non disponibile';
  return `Diagnostica privata · ${IPHONE_DIAGNOSTIC_REVISION}\nImpronta codice: ${hash}\nBuild EAS: ${build}\nBuild iOS: ${native}`;
}
