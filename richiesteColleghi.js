export function prossimaRichiesta(lista, rimandate, priorita, attuale) {
  const pendenti = lista.filter(c => c.ricevuta && c.stato === 'in_attesa' && c.id != null);
  const cerca = id => pendenti.find(c => String(c.id) === id);
  if (priorita && cerca(priorita)) return cerca(priorita);
  if (attuale && !rimandate.has(attuale) && cerca(attuale)) return cerca(attuale);
  return pendenti.filter(c => !rimandate.has(String(c.id)))
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
      String(a.id).localeCompare(String(b.id)))[0] || null;
}
