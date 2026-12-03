import { nomeCompletoCarta } from './mazzoItaliano';
import { risolviAssetCarta } from './cartePiacentine';

import { chiavePresaScopa, testoPresaScopa, validaPresaScopa } from '../supabase/functions/_shared/giochi/scopaRegole';
export * from '../supabase/functions/_shared/giochi/scopaRegole';

export function diagnosticaOpzioniScopa({ cartaGiocata, tavolo, opzioni }) {
  return {
    cartaGiocata: descriviCarta(cartaGiocata),
    tavolo: tavolo.map(descriviCarta),
    opzioni: opzioni.map((presa) => ({
      chiave: chiavePresaScopa(presa),
      testo: testoPresaScopa(presa),
      carte: presa.map(descriviCarta),
      verifica: validaPresaScopa({ cartaGiocata, tavolo, presa }),
    })),
  };
}

function descriviCarta(carta) {
  return {
    id: carta?.id || null,
    seme: carta?.seme || null,
    valore: Number(carta?.valore),
    nomeVisualizzato: nomeCompletoCarta(carta),
    asset: risolviAssetCarta(carta),
  };
}
