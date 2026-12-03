import frasi from './frasario.json';

const opzioniCalendario = { timeZone: 'Europe/Rome', calendar: 'gregory' };
// I formati numerici a campo singolo funzionano anche su Hermes iOS senza formatToParts.
const [anno, mese, giornoDelMese] = ['year', 'month', 'day'].map((campo) =>
  new Intl.DateTimeFormat('en-US', { ...opzioniCalendario, [campo]: 'numeric' })
);
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const GIORNO_MS = 86_400_000;

function giornoItaliano(istante) {
  return Date.UTC(Number(anno.format(istante)), Number(mese.format(istante)) - 1,
    Number(giornoDelMese.format(istante)));
}

export function fraseDelGiorno(istante = Date.now()) {
  const giorno = giornoItaliano(istante);
  const data = new Date(giorno);
  // Anno di riferimento bisestile: uno slot fisso per ogni coppia mese/giorno.
  const indice = (Date.UTC(2000, data.getUTCMonth(), data.getUTCDate()) - Date.UTC(2000, 0, 1)) / GIORNO_MS;
  const dataItaliana = `${GIORNI[data.getUTCDay()]} ${data.getUTCDate()} ${MESI[data.getUTCMonth()]} ${data.getUTCFullYear()}`;
  return { giorno, data: dataItaliana, frase: frasi[indice] };
}

export function prossimaMezzanotteItaliana(istante) {
  const giorno = giornoItaliano(istante);
  let prima = istante;
  // Una giornata italiana può durare 25 ore al cambio dell'ora.
  let dopo = istante + 26 * 3_600_000;
  while (dopo - prima > 1) {
    const mezzo = Math.floor((prima + dopo) / 2);
    if (giornoItaliano(mezzo) === giorno) prima = mezzo;
    else dopo = mezzo;
  }
  return dopo;
}
