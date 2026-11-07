import { chiaveData, intervalloTurno } from './turniCondivisiModel';

// Usa lo stesso intervallo della selezione giornaliera: nessuna data dipende
// dal giorno selezionato, dall'orologio o da una durata arbitraria in millisecondi.
export function dateNotturno(turno) {
  const intervallo = intervalloTurno(turno);
  if (!intervallo) return '';
  const [inizio, fine] = intervallo.map(value => new Date(value));
  if (chiaveData(inizio) === chiaveData(fine)) return '';
  const formato = { day: 'numeric', month: 'long', year: 'numeric' };
  return `${inizio.toLocaleDateString('it-IT', formato)} → ${fine.toLocaleDateString('it-IT', formato)}`;
}

// Conta soltanto le righe già selezionate, senza modificarle o raggrupparle.
export function riepilogoTurni(righe) {
  let servizi = 0, riposi = 0;
  const altri = new Map();
  for (const { turno } of righe) {
    if (!turno.tipo || turno.tipo === 'turno') servizi++;
    else if (turno.tipo === 'riposo') riposi++;
    else altri.set(String(turno.tipo), (altri.get(String(turno.tipo)) || 0) + 1);
  }
  return [
    `${servizi} ${servizi === 1 ? 'servizio' : 'servizi'}`,
    `${riposi} ${riposi === 1 ? 'riposo' : 'riposi'}`,
    ...Array.from(altri, ([tipo, numero]) => `${numero} ${tipo.toUpperCase()}`),
  ].join(' · ');
}
