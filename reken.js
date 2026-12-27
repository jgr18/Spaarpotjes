// Rekenregels van Spaarpotjes. Alle bedragen hier zijn hele centen.
export const cent = (n) => Math.round(Number(n || 0) * 100);
export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const jaarVan = (s) => Number(String(s).slice(0, 4));
export const stortdatum = (jaar, maand, dag) =>
  `${jaar}-${pad(maand)}-${pad(Math.min(dag, new Date(jaar, maand, 0).getDate()))}`;

const loopt = (p, datum) => p.inleg_vanaf <= datum && (!p.gestopt_op || datum < p.gestopt_op);
export const configVan = (data, id, jaar) => data.potje_jaar.find((c) => c.potje_id === id && c.jaar === jaar);
export const planVan = (data, id, periode) => data.inleg_plan.find((r) => r.potje_id === id && r.periode === periode);

// Welke maandinleg moet nog geboekt worden? Een maand met bedrag 0 wordt ook vastgelegd,
// zodat een later verhoogd maandbedrag nooit met terugwerkende kracht geldt.
export function teBoeken(data, vandaag) {
  const al = new Set(data.boekingen.filter((b) => b.soort === 'inleg').map((b) => b.potje_id + b.periode));
  const uit = [];
  for (const j of data.jaren) {
    if (j.afgesloten) continue;
    for (let m = 1; m <= 12; m++) {
      const datum = stortdatum(j.jaar, m, data.instellingen.stortdag);
      if (datum > vandaag) break;
      const periode = datum.slice(0, 7);
      for (const p of data.potjes) {
        const c = configVan(data, p.id, j.jaar);
        if (!c || !loopt(p, datum) || al.has(p.id + periode)) continue;
        const plan = planVan(data, p.id, periode);
        uit.push({ potje_id: p.id, soort: 'inleg', datum, periode, gepland: c.maandbedrag, bedrag: plan ? plan.bedrag : c.maandbedrag });
      }
    }
  }
  return uit;
}

// Aantal maanden waarin dit potje in dit jaar nog inleg krijgt.
export function restant(data, p, jaar) {
  if (data.jaren.find((j) => j.jaar === jaar)?.afgesloten) return 0;
  const al = new Set(data.boekingen.filter((b) => b.soort === 'inleg' && b.potje_id === p.id).map((b) => b.periode));
  let n = 0;
  for (let m = 1; m <= 12; m++) {
    const d = stortdatum(jaar, m, data.instellingen.stortdag);
    if (loopt(p, d) && !al.has(d.slice(0, 7))) n++;
  }
  return n;
}
// Jaarbedrag gewijzigd: verdeel wat dit jaar nog ontbreekt over de resterende maanden.
export const maandUitJaar = (jaarbedrag, alGepland, maanden) => maanden ? Math.max(0, Math.round((jaarbedrag - alGepland) / maanden)) : Math.round(jaarbedrag / 12);
// Het gewone maandbedrag in een vol jaar. Kleine afrondingsverschillen veranderen een bestaand bedrag niet.
export const gewoneMaand = (maand, jaarbedrag) => Math.abs(maand * 12 - jaarbedrag) <= 12 ? maand : Math.round(jaarbedrag / 12);
// Wat er dit jaar in totaal gepland is. Afronding op centen telt niet als verschil.
export const jaarplan = (alGepland, maanden, maand, jaarbedrag) => { const t = alGepland + maanden * maand; return Math.abs(t - jaarbedrag) <= 12 ? jaarbedrag : t; };

// Eerstvolgende maandinleg na vandaag binnen de gestarte jaren.
export function volgendeInleg(data, vandaag) {
  for (const j of [...data.jaren].sort((a, b) => a.jaar - b.jaar)) {
    if (j.afgesloten) continue;
    for (let m = 1; m <= 12; m++) {
      const datum = stortdatum(j.jaar, m, data.instellingen.stortdag);
      const periode = datum.slice(0, 7);
      if (datum <= vandaag || data.boekingen.some((b) => b.periode === periode)) continue;
      const regels = data.potjes.filter((p) => loopt(p, datum) && configVan(data, p.id, j.jaar)).map((p) => {
        const c = configVan(data, p.id, j.jaar), plan = planVan(data, p.id, periode);
        return { potje: p, gepland: cent(c.maandbedrag), bedrag: cent(plan ? plan.bedrag : c.maandbedrag) };
      }).sort((a, b) => a.potje.naam.localeCompare(b.potje.naam, 'nl'));
      return { datum, periode, regels, totaal: regels.reduce((s, r) => s + r.bedrag, 0) };
    }
  }
  return null;
}

export function bereken(data, jaar, vandaag) {
  const begin = `${jaar}-01-01`, eind = `${jaar}-12-31`;
  const st = new Map();
  for (const p of data.potjes) {
    if (p.startdatum > eind) continue;
    const c = configVan(data, p.id, jaar) || { methode: 'doorlopend', maandbedrag: 0, jaarbedrag: 0, streefbedrag: 0, doelbedrag: 0, datum: null, ontbreekt: true };
    const s = cent(p.startsaldo);
    st.set(p.id, {
      potje: p, config: c, maand: cent(c.maandbedrag), jaarbedrag: cent(c.jaarbedrag), basis: cent(c.streefbedrag), doel: cent(c.doelbedrag),
      saldo: s, begin: s, inleg: 0, gepland: 0, uitgaven: 0, overIn: 0, overUit: 0, krediet: 0, perMaand: Array(12).fill(0), leenIn: { keer: 0, som: 0 }, leenUit: { keer: 0, som: 0 }, boekingen: [], leent: [], leende: []
    });
  }
  const leningen = [];
  // Nieuw geld in een potje vult eerst op wat het aan andere potjes heeft uitgeleend.
  const vulAan = (id, bedrag, afzender, telt) => {
    let rest = bedrag, terug = 0;
    const open = leningen.filter((l) => l.van === id && l.open > 0);
    for (const l of [...open.filter((x) => x.naar === afzender), ...open.filter((x) => x.naar !== afzender)]) {
      const f = Math.min(rest, l.open);
      if (!f) break;
      l.open -= f; rest -= f;
      if (l.naar === afzender) { terug += f; continue; }
      if (telt) {
        // Het geleende geld geldt nu als extra inleg bij de ontvanger, alleen voor 'op schema'.
        st.get(l.naar).krediet += f;
        if (!afzender) st.get(id).krediet -= f;
      }
    }
    return terug;
  };
  const rij = data.boekingen.filter((b) => b.datum <= eind)
    .sort((a, b) => a.datum.localeCompare(b.datum) || String(a.created_at).localeCompare(String(b.created_at)));
  let inJaar = false;
  const start = () => { inJaar = true; for (const s of st.values()) s.begin = s.saldo; };
  for (const b of rij) {
    if (!inJaar && b.datum >= begin) start();
    const a = st.get(b.potje_id), n = b.naar_potje_id ? st.get(b.naar_potje_id) : null, x = cent(b.bedrag);
    if (!a || (b.naar_potje_id && !n)) continue;
    if (inJaar) { a.boekingen.push(b); if (n) n.boekingen.push(b); }
    if (b.soort === 'inleg' || b.soort === 'extra') {
      a.saldo += x;
      if (inJaar) { a.inleg += x; a.gepland += cent(b.gepland); }
      const nieuw = b.soort === 'extra' ? x : Math.max(0, x - cent(b.gepland));
      if (nieuw) vulAan(a.potje.id, nieuw, null, inJaar);
    } else if (b.soort === 'uitgave') {
      a.saldo -= x;
      if (inJaar) { a.uitgaven += x; a.perMaand[Number(b.datum.slice(5, 7)) - 1] += x; }
    } else {
      a.saldo -= x; n.saldo += x;
      if (inJaar) { a.overUit += x; n.overIn += x; }
      const over = x - vulAan(n.potje.id, x, a.potje.id, inJaar);
      // Terugboeken en leegmaken tellen niet als lenen.
      if (inJaar && b.melding && over > 0) for (const l of [a.leenUit, n.leenIn]) { l.keer++; l.som += over; }
      if (b.melding && over > 0) leningen.push({ id: b.id, datum: b.datum, van: a.potje.id, naar: n.potje.id, open: over });
    }
  }
  if (!inJaar) start();
  for (const l of leningen) {
    const van = st.get(l.van), naar = st.get(l.naar);
    if (!l.open || (van.potje.gestopt_op && van.potje.gestopt_op <= eind)) continue;
    van.leent.push(l); naar.leende.push(l);
  }
  const lijst = [];
  for (const s of st.values()) {
    const som = (r) => r.reduce((t, l) => t + l.open, 0);
    s.gestopt = !!s.potje.gestopt_op && s.potje.gestopt_op <= eind;
    s.achter = Math.max(0, s.gepland - s.inleg - s.krediet);
    s.uitgeleend = som(s.leent); s.geleend = som(s.leende);
    // Onder de basis zakken geeft geen melding: daar is de basis voor. Onder nul wel.
    s.min = Math.max(0, -s.saldo);
    // Budget voor de uitgaven: wat dit jaar gepland is, of bij een eenmalig doel het doelbedrag.
    s.jaarplan = jaarplan(s.gepland, restant(data, s.potje, jaar), s.maand, s.jaarbedrag);
    s.budget = s.potje.type === 'afschrijving' ? 0 : s.config.methode === 'eenmalig' ? s.doel : s.jaarplan;
    const ergste = Math.max(s.achter, s.uitgeleend, s.geleend);
    s.status = s.min || ergste > s.maand ? 'tekort' : ergste > 0 ? 'aandacht' : 'koers';
    s.boekingen.reverse();
    if (s.config.methode === 'eenmalig') {
      s.gehaald = s.doel > 0 && s.saldo >= s.doel;
      s.verstreken = !!s.config.datum && s.config.datum <= vandaag;
      s.prognose = prognose(data, s, jaar, vandaag);
    }
    lijst.push(s);
  }
  const orde = { tekort: 0, aandacht: 1, koers: 2 };
  lijst.sort((a, b) => orde[a.status] - orde[b.status] || a.potje.naam.localeCompare(b.potje.naam, 'nl'));
  const actief = lijst.filter((s) => !s.gestopt);
  const tel = (r, k) => r.reduce((t, s) => t + s[k], 0);
  return {
    jaar, alle: st, potjes: actief, gestopt: lijst.filter((s) => s.gestopt), leningen: leningen.filter((l) => l.open > 0),
    saldo: tel(lijst, 'saldo'), inleg: tel(lijst, 'inleg'), gepland: tel(lijst, 'gepland'), uitgaven: tel(lijst, 'uitgaven'),
    inhalen: tel(actief, 'achter') + tel(actief, 'uitgeleend'), inhalenBij: actief.filter((s) => s.achter || s.uitgeleend).length
  };
}

// Verwacht saldo op de einddatum van een eenmalig doel, bij het huidige maandbedrag.
export function prognose(data, s, jaar, vandaag, maand = s.maand, datum = s.config.datum) {
  if (!datum) return null;
  let saldo = s.saldo, keer = 0;
  for (let y = jaar; y <= jaarVan(datum) && y < jaar + 60; y++) for (let m = 1; m <= 12; m++) {
    const d = stortdatum(y, m, data.instellingen.stortdag), periode = d.slice(0, 7);
    if (d >= datum) break;
    if (d < s.potje.inleg_vanaf || data.boekingen.some((b) => b.potje_id === s.potje.id && b.periode === periode)) continue;
    const plan = planVan(data, s.potje.id, periode);
    saldo += plan ? cent(plan.bedrag) : maand; keer++;
  }
  return { saldo, keer, nodig: keer ? Math.max(0, Math.ceil((s.doel - s.saldo) / keer / 100) * 100) : 0 };
}

const dagnr = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / 864e5;

// Cijfers voor het jaaroverzicht. st is de uitkomst van bereken() voor dat jaar.
export function jaaroverzicht(data, st, vandaag) {
  const { jaar } = st, einde = `${jaar}-12-31`, voorbij = vandaag > einde || !!data.jaren.find((j) => j.jaar === jaar)?.afgesloten;
  const naam = (a, b) => a.s.potje.naam.localeCompare(b.s.potje.naam, 'nl');
  // 1. Budgettempo: hoeveel van het budget is op, tegenover hoeveel van het jaar voorbij is.
  const tempo = st.potjes.filter((s) => s.budget > 0 && s.config.methode !== 'eenmalig').map((s) => {
    const van = s.potje.startdatum > `${jaar}-01-01` ? s.potje.startdatum : `${jaar}-01-01`;
    const tijd = voorbij ? 100 : vandaag < van ? 0 : Math.min(100, Math.round((dagnr(vandaag) - dagnr(van) + 1) / (dagnr(einde) - dagnr(van) + 1) * 100));
    const op = Math.round(s.uitgaven / s.budget * 100), boven = s.uitgaven > s.budget, grote = s.config.methode === 'jaarlijks';
    // Pas een signaal bij meer dan 10 procentpunt verschil, en niet bij een potje met een grote uitgave rond een datum.
    return { s, tijd, op, boven, grote, snel: boven || (!grote && op - tijd > 10) };
  }).sort((a, b) => (b.boven - a.boven) || (b.snel - a.snel) || naam(a, b));
  // 2. Verwachte eindstand: met alle geplande inleg, zonder nieuwe uitgaven en met het hele budget besteed.
  const eind = st.potjes.map((s) => {
    let komt = 0;
    if (!voorbij) for (let m = 1; m <= 12; m++) {
      const d = stortdatum(jaar, m, data.instellingen.stortdag), per = d.slice(0, 7);
      if (!loopt(s.potje, d) || data.boekingen.some((b) => b.potje_id === s.potje.id && b.periode === per)) continue;
      const plan = planVan(data, s.potje.id, per);
      komt += plan ? cent(plan.bedrag) : s.maand;
    }
    const doelNu = s.config.methode !== 'eenmalig' || (s.config.datum && s.config.datum <= einde);
    const rest = voorbij || !doelNu ? 0 : Math.max(0, s.budget - s.uitgaven);
    return { s, zonder: s.saldo + komt, met: s.saldo + komt - rest };
  }).sort((a, b) => ((b.met < 0) - (a.met < 0)) || naam(a, b));
  // 4. Lenen tussen potjes, zonder terugbetalingen.
  const alle = [...st.alle.values()].filter((s) => !s.potje.gestopt_op || jaarVan(s.potje.gestopt_op) >= jaar);
  const lenen = (k) => alle.filter((s) => s[k].keer).map((s) => ({ s, ...s[k] })).sort((a, b) => b.keer - a.keer || b.som - a.som);
  // 5. Uitgegeven dit jaar en vorig jaar, naast het budget.
  const vorig = data.jaren.some((j) => j.jaar === jaar - 1) ? bereken(data, jaar - 1, vandaag).alle : null;
  const vergelijk = alle.filter((s) => s.budget > 0).map((s) => ({ s, budget: s.budget, nu: s.uitgaven, vorig: vorig?.get(s.potje.id)?.uitgaven ?? null })).sort(naam);
  const som = (r, k) => r.reduce((t, x) => t + x[k], 0);
  return { voorbij, tempo, eind, zonder: som(eind, 'zonder'), met: som(eind, 'met'), ontvangen: lenen('leenIn'), gegeven: lenen('leenUit'), vergelijk, heeftVorig: !!vorig };
}
