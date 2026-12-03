const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runInNewContext } = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
// Il runtime di React Native è simulato. La prova verifica il contratto di esportazione.
const code = ts.transpileModule(fs.readFileSync(require.resolve('../passatempo/FraseDelGiorno.js'), 'utf8') +
  '\nexport { EsportaFrase };', { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;

async function verifica({ os, versione, lato, salva, permesso, pngErrato }) {
  const chiamate = [];
  const nativo = {
    Alert: { alert: (...args) => chiamate.push(['alert', ...args]) },
    Image: { getSize: async () => ({ width: pngErrato ? 1079 : 1080, height: lato }) },
    PixelRatio: { get: () => 3 },
    Platform: { OS: os, Version: versione, select: (valori) => valori[os] },
    StyleSheet: { create: (x) => x, absoluteFill: {} },
    useWindowDimensions: () => ({ width: 390, height: 844 }),
  };
  let stato = 0;
  let ref = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (initial) => [[{ nome: 'Formato', larghezza: 1080, altezza: lato }, true, true, initial][stato++], () => {}],
    useRef: () => ({ current: ref++ === 0 ? false : 'poster-native' }),
  };
  const moduli = {
    'react': react, 'react-native': nativo, 'react-native-svg': {},
    '../temi': { PALETTE_ORIGINALE: { homeAccent: '#5EEBFF' } },
    './calendarioFrasi': {},
    '../assets/icon.png': 1,
    'expo-file-system/legacy': {
      cacheDirectory: 'file:///cache/',
      copyAsync: async (opzioni) => chiamate.push(['copy', opzioni]),
    },
    'react-native-view-shot': {
      captureRef: async (view, opzioni) => {
        chiamate.push(['capture', view, opzioni]);
        return '/tmp/locandina.png';
      },
      releaseCapture: () => chiamate.push(['release']),
    },
    'expo-media-library': {
      requestPermissionsAsync: async (writeOnly) => {
        chiamate.push(['permission', writeOnly]);
        return { granted: permesso, canAskAgain: false };
      },
      saveToLibraryAsync: async (file) => chiamate.push(['save', file]),
    },
    'react-native-share': { default: { open: async (opzioni) => chiamate.push(['share', opzioni]) } },
  };
  const exports = {};
  runInNewContext(code, { exports, require: (nome) => moduli[nome], console: { warn() {} } });
  const vista = exports.EsportaFrase({ contenuto: { giorno: Date.UTC(2027, 0, 1), frase: 'Una frase di prova.' } });
  function trova(nodo, testo) {
    if (!nodo?.children) return undefined;
    if (nodo.children.includes(testo)) return nodo;
    return nodo.children.map((figlio) => trova(figlio, testo)).find(Boolean);
  }
  await trova(vista, salva ? 'Salva immagine' : 'Condividi immagine').props.onPress();
  const passo = (nome) => chiamate.find((chiamata) => chiamata[0] === nome);
  if (salva && (os === 'ios' || versione < 30)) {
    assert.equal(passo('permission')[1], true);
    if (!permesso) {
      assert.equal(passo('capture'), undefined);
      assert.ok(passo('alert'));
      return;
    }
  } else assert.equal(passo('permission'), undefined);
  const acquisizione = passo('capture')[2];
  const densita = os === 'ios' ? 3 : 1;
  assert.equal(acquisizione.width, 1080 / densita);
  assert.equal(acquisizione.height, lato / densita);
  assert.equal(acquisizione.format, 'png');
  assert.ok(passo('release'));
  if (pngErrato) {
    assert.ok(passo('alert'));
    assert.equal(passo('share'), undefined);
  } else if (salva) {
    assert.equal(passo('save')[1], 'file:///tmp/locandina.png');
  } else {
    assert.equal(passo('share')[1].url, os === 'android' ? passo('copy')[1].to : 'file:///tmp/locandina.png');
    assert.equal(passo('share')[1].type, 'image/png');
    assert.match(passo('share')[1].message, /apps\.apple\.com\/it\/app\/vigilanza-gpg\/id6803138686/);
  }
}
const casi = [
  ['iOS condivide la storia PNG con il link ufficiale', { os: 'ios', lato: 1920 }],
  ['Android condivide il post PNG dalla cache interna', { os: 'android', versione: 35, lato: 1080 }],
  ['iOS salva il PNG dopo autorizzazione', { os: 'ios', lato: 1080, salva: true, permesso: true }],
  ['iOS non acquisisce il PNG se il permesso è negato', { os: 'ios', lato: 1920, salva: true, permesso: false }],
  ['Android 10 rispetta il rifiuto del permesso di scrittura', { os: 'android', versione: 29, lato: 1080, salva: true, permesso: false }],
  ['Android 11 salva con MediaStore senza chiedere accesso alla libreria', { os: 'android', versione: 30, lato: 1920, salva: true }],
  ['il PNG con dimensioni errate non viene condiviso', { os: 'android', versione: 35, lato: 1920, pngErrato: true }],
];

for (const [nome, scenario] of casi) test(nome, () => verifica(scenario));
