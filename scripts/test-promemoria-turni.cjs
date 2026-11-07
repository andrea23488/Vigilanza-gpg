const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const babel = require('@babel/core');

function harness({ existing = true, permission = true, scheduleError = false, storageError = false } = {}) {
  const initial = { other: { minuti: 60, notificationId: 'other-notification' },
    ...(existing ? { shift: { minuti: 30, notificationId: 'old-notification' } } : {}) };
  let raw = JSON.stringify(initial);
  const calls = [], scheduled = [];
  const Notifications = {
    SchedulableTriggerInputTypes: { DATE: 'date' },
    scheduleNotificationAsync: async payload => {
      calls.push(['schedule']);
      if (scheduleError) throw new Error('Programmazione fallita');
      scheduled.push(payload);
      return 'new-notification';
    },
    cancelScheduledNotificationAsync: async id => { calls.push(['cancel', id]); },
  };
  const imports = {
    'expo-notifications': Notifications,
    '@react-native-async-storage/async-storage': {
      getItem: async () => raw,
      setItem: async (key, value) => {
        calls.push(['write']);
        if (storageError) throw new Error('Archivio non disponibile');
        raw = value;
      },
    },
    'react-native': { Platform: { OS: 'ios' } },
    './promemoriaPersonali': { preparaNotifichePersonali: async () => permission },
  };
  const exports = {};
  vm.runInNewContext(babel.transformSync(fs.readFileSync('promemoriaTurni.js', 'utf8'), {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs'],
  }).code, { exports, require: id => { assert.ok(Object.hasOwn(imports, id), id); return imports[id]; } });
  return { api: exports, calls, scheduled, archive: () => JSON.parse(raw), initial };
}
const now = new Date(2027, 0, 9, 12);
const shift = inizio => Object.freeze({ id: 'shift', tipo: 'turno', anno: 2027, mese: 1,
  giorno: 10, inizio, fine: '14:00:00', luogo: 'Test', straordinario_manuale_minuti: 285 });

for (const time of ['06:00', '06:00:00']) {
  test(`${time}: avviso alle 05:30, preferenza conservata e nessuna modifica al turno`, async () => {
    const h = harness({ existing: false });
    const record = shift(time), before = JSON.stringify(record);
    assert.equal(await h.api.programmaPromemoriaTurno(record, 30, now), 'new-notification');
    assert.equal(h.scheduled[0].trigger.date.getTime(), new Date(2027, 0, 10, 5, 30).getTime());
    assert.equal(await h.api.leggiPromemoriaTurno('shift'), 30);
    assert.equal(JSON.stringify(record), before);
    assert.ok(!h.calls.some(c => c[0] === 'cancel'));
    assert.deepEqual(h.archive().other, h.initial.other);
  });
}
test('rilettura con secondi: sostituzione programmata e persistita prima della cancellazione precedente', async () => {
  const h = harness();
  await h.api.programmaPromemoriaTurno(shift('06:00:00'), 30, now);
  assert.deepEqual(h.calls, [['schedule'], ['write'], ['cancel', 'old-notification']]);
  assert.deepEqual(h.archive().shift, { minuti: 30, notificationId: 'new-notification' });
  assert.deepEqual(h.archive().other, h.initial.other);
});
test('secondi non zero e spazi: precisione rispettata senza riscrivere gli orari salvati', async () => {
  const h = harness(); const record = shift(' 06:00:30 ');
  await h.api.programmaPromemoriaTurno(record, 30, now);
  assert.equal(h.scheduled[0].trigger.date.getTime(), new Date(2027, 0, 10, 5, 30, 30).getTime());
  assert.equal(record.inizio, ' 06:00:30 ');
});
test('orari, date o minuti non validi non cancellano il promemoria né la preferenza', async () => {
  for (const [record, minutes] of [
    ...['06:00:60', '24:00', '06:60', '06:00:0', '06:00:00Z', 'invalid', ''].map(t => [shift(t), 30]),
    [{ ...shift('06:00'), mese: 2, giorno: 30 }, 30],
    [shift('06:00'), Number.MAX_VALUE], [shift('06:00'), NaN], [shift('06:00'), Infinity], [shift('06:00'), 'invalid'],
  ]) {
    const h = harness();
    assert.equal(await h.api.programmaPromemoriaTurno(record, minutes, now), null);
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.archive(), h.initial);
  }
});
test('permessi negati conservano il promemoria precedente', async () => {
  const h = harness({ permission: false });
  assert.equal(await h.api.programmaPromemoriaTurno(shift('06:00:00'), 30, now), null);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.archive(), h.initial);
});
test('errore nativo di programmazione: nessuna cancellazione e nessun aggiornamento archivio', async () => {
  const h = harness({ scheduleError: true });
  await assert.rejects(h.api.programmaPromemoriaTurno(shift('06:00:00'), 30, now), /Programmazione fallita/);
  assert.deepEqual(h.calls, [['schedule']]);
  assert.deepEqual(h.archive(), h.initial);
});
test('errore di persistenza: annulla soltanto la nuova notifica, preservando la precedente', async () => {
  const h = harness({ storageError: true });
  await assert.rejects(h.api.programmaPromemoriaTurno(shift('06:00'), 30, now), /Archivio non disponibile/);
  assert.deepEqual(h.calls, [['schedule'], ['write'], ['cancel', 'new-notification']]);
  assert.deepEqual(h.archive(), h.initial);
});
test('zero minuti disabilita esplicitamente soltanto il promemoria selezionato', async () => {
  const h = harness();
  assert.equal(await h.api.programmaPromemoriaTurno(shift('06:00:00'), 0, now), null);
  assert.equal(h.archive().shift, undefined);
  assert.deepEqual(h.archive().other, h.initial.other);
  assert.deepEqual(h.calls, [['cancel', 'old-notification'], ['write']]);
});
test('avviso già trascorso: rimuove il precedente avviso obsoleto senza riprogrammarlo', async () => {
  const h = harness();
  assert.equal(await h.api.programmaPromemoriaTurno(shift('06:00:00'), 30, new Date(2027, 0, 10, 6)), null);
  assert.equal(h.archive().shift, undefined);
  assert.deepEqual(h.calls, [['cancel', 'old-notification'], ['write']]);
});
