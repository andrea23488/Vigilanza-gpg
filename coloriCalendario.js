import { rapportoContrasto } from './temi';

// Palette del Calendar storico in App.js. Solo classificazione visiva:
// la soglia delle 20:00 non modifica fasce o conteggi retributivi.
export const COLORI_CALENDARIO = Object.freeze({
  mattina: Object.freeze({ testo: '#20EDF2', sfondo: '#07333D', bordo: '#0A8293' }),
  pomeriggio: Object.freeze({ testo: '#FF9D3D', sfondo: '#362318', bordo: '#915327' }),
  notte: Object.freeze({ testo: '#A77CFF', sfondo: '#1B1740', bordo: '#6847E8' }),
  altro: Object.freeze({ testo: '#B8C7DF', sfondo: '#17243A', bordo: '#30415F' }),
});
const ASSENZE = Object.freeze({ ferie: 'FER', malattia: 'MAL', permesso: 'PER', congedo80: 'C80', congedo30: 'C30', legge104: '104' });
export function coloriServizio(record) {
  if (record?.tipo !== 'turno') return COLORI_CALENDARIO.altro;
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(String(record.inizio || ''));
  if (!match || Number(match[1]) > 23) return COLORI_CALENDARIO.altro;
  const h = Number(match[1]);
  return h >= 20 || h < 5 ? COLORI_CALENDARIO.notte
    : h < 13 ? COLORI_CALENDARIO.mattina : COLORI_CALENDARIO.pomeriggio;
}
export function coloriGiornata(records, palette) {
  // Copia ordinata: non mutare l'ordine dei record o delle operazioni rapide.
  const ordered = [...records].sort((a,b) => String(a.inizio || '99:99').localeCompare(String(b.inizio || '99:99')));
  const primary = ordered.find(r => r.tipo === 'turno') || ordered[0];
  return primary ? coloriServizio(primary) : { sfondo: palette.surface, bordo: palette.border, testo: palette.text };
}
export function coloreSuSfondo(preferito, sfondo, minimo = 4.5) {
  if (rapportoContrasto(preferito, sfondo) >= minimo) return preferito;
  // Bianco/nero sono già usati dai temi: cambia solo il testo/indicatore,
  // mai il colore funzionale recuperato dello sfondo.
  return rapportoContrasto('#FFFFFF', sfondo) >= rapportoContrasto('#000000', sfondo) ? '#FFFFFF' : '#000000';
}
function sovrapponi(rgb, alpha, sfondo) {
  return '#' + rgb.map((v,i) => Math.round(v * alpha + parseInt(sfondo.slice(1+i*2,3+i*2),16)*(1-alpha)).toString(16).padStart(2,'0')).join('').toUpperCase();
}
export function indicatoreServizio(record, sfondo) {
  if (record.tipo === 'riposo') return { etichetta: 'RIP', sfondo: '#2B3B57', testo: '#D0DCF0', bordo: '#30415F' };
  if (Object.prototype.hasOwnProperty.call(ASSENZE, record.tipo)) return { etichetta: ASSENZE[record.tipo],
    // Composizione esatta dei due rgba storici sul fondo effettivo.
    sfondo: sovrapponi([90,120,255],0.18,sfondo),
    bordo: sovrapponi([130,160,255],0.45,sfondo), testo: '#DCE5FF' };
  return { ...coloriServizio(record), sfondo };
}
