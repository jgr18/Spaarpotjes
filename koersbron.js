// Haalt europrijzen van crypto op bij CoinGecko. Alleen de gekozen munten gaan mee, nooit aantallen of bedragen.
const BRON = 'https://api.coingecko.com/api/v3/';
async function vraag(pad, nogEens = true) {
  let r;
  try { r = await fetch(BRON + pad, { credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new Error('CoinGecko reageert niet. Controleer je verbinding, of probeer het over een minuut opnieuw.'); }
  // Even te druk: wacht kort en probeer het nog één keer.
  if (r.status === 429 && nogEens) { await new Promise((k) => setTimeout(k, 4000)); return vraag(pad, false); }
  if (r.status === 429) throw new Error('CoinGecko is even te druk. Probeer het over een minuut opnieuw.');
  if (!r.ok) throw new Error(`CoinGecko geeft een fout (${r.status}). Probeer het later opnieuw.`);
  return r.json();
}
// Geeft per munt { koers, tijd } terug. Munten zonder europrijs ontbreken.
export async function prijzen(munten) {
  const uit = {};
  if (!munten.length) return uit;
  const d = await vraag(`simple/price?ids=${munten.map(encodeURIComponent).join(',')}&vs_currencies=eur&precision=full&include_last_updated_at=true`);
  for (const m of munten) if (d && Object.hasOwn(d, m) && Number(d[m].eur) > 0) uit[m] = { koers: Number(d[m].eur), tijd: Number(d[m].last_updated_at) || 0 };
  return uit;
}
export async function zoek(tekst) {
  const d = await vraag(`search?query=${encodeURIComponent(tekst)}`);
  return (Array.isArray(d?.coins) ? d.coins : []).slice(0, 12).map((c) => ({ id: String(c.id), naam: String(c.name), kort: String(c.symbol || ''), plek: Number(c.market_cap_rank) || 0 }));
}
