// Rekenregels van Spaarpotjes. Alle bedragen hier zijn hele centen.
export const cent = (n) => Math.round(Number(n || 0) * 100);
export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const jaarVan = (s) => Number(String(s).slice(0, 4));
export const stortdatum = (jaar, maand, dag) =>
  `${jaar}-${pad(maand)}-${pad(Math.min(dag, new Date(jaar, maand, 0).getDate()))}`;

const loopt = (p, datum) => p.inleg_vanaf <= datum && (!p.gestopt_op || datum < p.gestopt_op);
// Bij een doel met einddatum wordt vanaf die datum geen inleg meer verwacht. Boeken gaat wel door tot de inleg wordt gestopt.
const voorDoel = (c, datum) => c.methode !== 'eenmalig' || !c.datum || datum < c.datum;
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

// Maandinleg die dit jaar nog geboekt wordt, als [maand, bedrag]. Een apart ingesteld bedrag voor een maand gaat voor.
export function nogInleg(data, s, jaar, vandaag) {
  if (vandaag > `${jaar}-12-31` || data.jaren.find((j) => j.jaar === jaar)?.afgesloten) return [];
  const uit = [];
  for (let m = 1; m <= 12; m++) {
    const d = stortdatum(jaar, m, data.instellingen.stortdag), per = d.slice(0, 7);
    if (!loopt(s.potje, d) || !voorDoel(s.config, d) || data.boekingen.some((b) => b.potje_id === s.potje.id && b.periode === per)) continue;
    const plan = planVan(data, s.potje.id, per);
    uit.push([m, plan ? cent(plan.bedrag) : s.maand]);
  }
  return uit;
}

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
      saldo: s, begin: s, inleg: 0, extra: 0, gepland: 0, uitgaven: 0, overIn: 0, overUit: 0, krediet: 0, perMaand: Array(12).fill(0), leenIn: { keer: 0, som: 0 }, leenUit: { keer: 0, som: 0 }, bank: { keer: 0, som: 0, terug: 0 }, boekingen: [], leent: [], leende: []
    });
  }
  const leningen = [];
  // Nieuw geld in een potje vult eerst op wat het aan andere potjes of aan de betaalrekening heeft uitgeleend.
  // Een lening zonder 'naar' ging naar de betaalrekening.
  const vulAan = (id, bedrag, afzender, telt) => {
    let rest = bedrag, terug = 0;
    const open = leningen.filter((l) => l.van === id && l.open > 0);
    for (const l of [...open.filter((x) => afzender && x.naar === afzender), ...open.filter((x) => !afzender || x.naar !== afzender)]) {
      const f = Math.min(rest, l.open);
      if (!f) break;
      l.open -= f; rest -= f;
      if (!l.naar) {
        // Geld dat terugkomt van de betaalrekening is geen nieuwe inleg.
        if (telt && !afzender) { st.get(id).inleg -= f; st.get(id).bank.terug += f; }
        continue;
      }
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
      if (inJaar) { a.inleg += x; a.gepland += cent(b.gepland); if (b.ontvangst_id) a.extra += x; }
      const nieuw = b.soort === 'extra' ? x : Math.max(0, x - cent(b.gepland));
      if (nieuw) vulAan(a.potje.id, nieuw, null, inJaar);
    } else if (b.soort === 'uitgave') {
      a.saldo -= x;
      if (inJaar) { a.uitgaven += x; a.perMaand[Number(b.datum.slice(5, 7)) - 1] += x; }
    } else if (!n) {
      // Overboeking naar de betaalrekening: geen uitgave, wel aan te vullen.
      a.saldo -= x;
      if (inJaar) { a.bank.keer++; a.bank.som += x; }
      if (b.melding) leningen.push({ id: b.id, datum: b.datum, van: a.potje.id, naar: null, open: x });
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
    van.leent.push(l); if (naar) naar.leende.push(l);
  }
  const lijst = [];
  for (const s of st.values()) {
    const som = (r) => r.reduce((t, l) => t + l.open, 0);
    s.gestopt = !!s.potje.gestopt_op && s.potje.gestopt_op <= eind;
    s.achter = Math.max(0, s.gepland - s.inleg - s.krediet);
    // Het deel van de extra's dat boven op de maandinleg komt. Wat een achterstand inhaalt, telt als inleg.
    s.apart = Math.min(s.extra, Math.max(0, s.inleg - s.gepland));
    s.uitgeleend = som(s.leent); s.geleend = som(s.leende);
    // Onder de basis zakken geeft geen melding: daar is de basis voor. Onder nul wel.
    s.min = Math.max(0, -s.saldo);
    // Budget voor de uitgaven: wat dit jaar gepland is, of bij een eenmalig doel het doelbedrag.
    s.jaarplan = jaarplan(s.gepland, restant(data, s.potje, jaar), s.maand, s.jaarbedrag);
    s.budget = s.potje.type === 'afschrijving' ? 0 : s.config.methode === 'eenmalig' ? s.doel : s.jaarplan;
    s.verwacht = s.potje.type === 'afschrijving' ? 0 : s.config.verwacht == null ? s.budget : cent(s.config.verwacht);
    s.gespaard = s.saldo + s.uitgaven;
    s.kalender = kalender(data, s, jaar, vandaag);
    const ergste = Math.max(s.achter, s.uitgeleend, s.geleend);
    s.status = s.min || ergste > s.maand ? 'tekort' : ergste > 0 ? 'aandacht' : 'koers';
    s.boekingen.reverse();
    if (s.config.methode === 'eenmalig') {
      s.gehaald = s.doel > 0 && s.gespaard >= s.doel;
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
    saldo: tel(lijst, 'saldo'), inleg: tel(lijst, 'inleg') - tel(lijst, 'apart'), apart: tel(lijst, 'apart'), gepland: tel(lijst, 'gepland'), uitgaven: tel(lijst, 'uitgaven'),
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

// Hoeveel maanden van het jaar tellen al mee? Een maand telt vanaf de inlegdag.
export function maandenVoorbij(data, jaar, vandaag) {
  if (data.jaren.find((j) => j.jaar === jaar)?.afgesloten) return 12;
  let n = 0;
  for (let m = 1; m <= 12; m++) if (stortdatum(jaar, m, data.instellingen.stortdag) <= vandaag || data.boekingen.some((b) => b.periode === `${jaar}-${pad(m)}`)) n = m;
  return n;
}
// Voor uitgaven telt een maand mee vanaf de eerste dag van die maand.
export function maandenUitgaven(data, jaar, vandaag) {
  if (vandaag > `${jaar}-12-31` || data.jaren.find((j) => j.jaar === jaar)?.afgesloten) return 12;
  return vandaag < `${jaar}-01-01` ? 0 : Number(vandaag.slice(5, 7));
}
// Tot welke maand is dit bedrag gevorderd? Elk stukje staat voor de geplande inleg van die maand,
// dus wie precies volgens plan inlegt komt altijd bij de streep uit, ook na een gewijzigd maandbedrag.
function positie(plan, bedrag, van, nu) {
  let p = van;
  for (let k = van; k < 12; k++) {
    if (!plan[k]) { if (k >= nu) break; p = k + 1; continue; }
    if (bedrag < plan[k]) return p + Math.max(0, bedrag) / plan[k];
    bedrag -= plan[k]; p = k + 1;
  }
  return p;
}
const telt = (s, einde) => s.config.methode !== 'eenmalig' || (!!s.config.datum && s.config.datum <= einde);

// De balken van een potje op een kalender van twaalf gelijke stukjes. van en tot zijn maandgrenzen (0 tot 12).
function kalender(data, s, jaar, vandaag) {
  const dag = data.instellingen.stortdag, p = s.potje, c = s.config, nu = maandenVoorbij(data, jaar, vandaag), nuUit = maandenUitgaven(data, jaar, vandaag);
  let van = 0;
  while (van < 12 && stortdatum(jaar, van + 1, dag) < p.startdatum) van++;
  if (van === 12) return null;
  const open = !data.jaren.find((j) => j.jaar === jaar)?.afgesloten, geboekt = new Map(s.boekingen.filter((b) => b.soort === 'inleg').map((b) => [Number(b.periode.slice(5)), cent(b.gepland)]));
  const plan = Array.from({ length: 12 }, (_, k) => geboekt.has(k + 1) ? geboekt.get(k + 1) : open && loopt(p, stortdatum(jaar, k + 1, dag)) && voorDoel(c, stortdatum(jaar, k + 1, dag)) ? s.maand : 0);
  const uit = { nu, nuUit, plan };
  let tot = 12;
  if (c.methode === 'eenmalig' && s.doel > 0 && c.datum && jaarVan(c.datum) >= jaar) {
    if (jaarVan(c.datum) === jaar) { tot = 0; while (tot < 12 && stortdatum(jaar, tot + 1, dag) < c.datum) tot++; }
    tot = Math.max(tot, van + 1);
    // Loopt het doel door in een later jaar, dan geldt een tussendoel voor dit jaar.
    let n = tot - van;
    if (jaarVan(c.datum) > jaar) for (let y = jaar + 1; y <= jaarVan(c.datum); y++) for (let m = 1; m <= 12; m++) if (stortdatum(y, m, dag) < c.datum) n++;
    const t = n === tot - van ? s.doel : Math.round(s.begin + (s.doel - s.begin) * (tot - van) / n), deel = Math.max(0, Math.min(1, s.gespaard / t));
    uit.gespaard = { x: s.gespaard, t, van, tot, vul: deel, tussen: t !== s.doel, oranje: deel < (Math.min(tot, Math.max(van, nu)) - van) / (tot - van) - 1e-9 };
  } else {
    // Extra's tellen mee en krijgen een eigen kleur: tot 'maand' is het maandinleg, daarna komt het deel uit extra's.
    const deel = (x) => Math.min(1, (positie(plan, x, van, nu) - van) / (tot - van));
    uit.inleg = { x: s.inleg, t: s.jaarplan, van, tot, vul: deel(s.inleg), maand: deel(s.inleg - s.apart), extra: s.apart, oranje: s.achter > 0 };
  }
  if (p.type !== 'afschrijving' && (s.verwacht || s.uitgaven)) {
    const deel = s.verwacht ? s.uitgaven / s.verwacht : 1, tijd = (Math.min(tot, Math.max(van, nuUit)) - van) / (tot - van);
    // Boven het verwachte bedrag is altijd oranje. Sneller dan de tijd alleen bij gespreide uitgaven, met 10 procentpunt marge.
    uit.uitgaven = { x: s.uitgaven, t: s.verwacht, van, tot, vul: Math.min(1, deel), oranje: s.uitgaven > s.verwacht || (c.methode === 'doorlopend' && deel - tijd > 0.1) };
  }
  return uit;
}

// ---------- verwachte uitgaven ----------
const dagnr = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / 864e5;
// Trekt de uitgaven tot en met vandaag in hetzelfde tempo door tot 31 december. Alleen bij doorlopende potjes, vanaf 1 juli
// en na minstens drie maanden. Bij een vast moment zegt het tempo niets. Afgerond op hele euro's.
export function inschatting(data, s, jaar, vandaag) {
  if (s.potje.type === 'afschrijving' || s.config.methode !== 'doorlopend' || s.gestopt || data.jaren.find((j) => j.jaar === jaar)?.afgesloten) return null;
  if (vandaag < `${jaar}-07-01` || vandaag > `${jaar}-12-31`) return null;
  const van = s.potje.startdatum > `${jaar}-01-01` ? s.potje.startdatum : `${jaar}-01-01`, dagen = dagnr(vandaag) - dagnr(van) + 1, rest = dagnr(`${jaar}-12-31`) - dagnr(vandaag);
  const gedaan = s.boekingen.reduce((t, b) => t + (b.soort === 'uitgave' && b.datum <= vandaag ? cent(b.bedrag) : 0), 0);
  if (dagen < 90 || !gedaan) return null;
  // Een uitgave die al met een latere datum is geboekt, hoort bij wat er nog komt.
  const nog = Math.max(0, Math.round((gedaan / dagen * rest - (s.uitgaven - gedaan)) / 100) * 100);
  return { nog, totaal: s.uitgaven + nog };
}
// Wat er dit jaar nog aan uitgaven verwacht wordt, en het verschil met het budget. Leeg als dat voor dit potje niet speelt.
export function verwachting(s, jaar) {
  if (s.potje.type === 'afschrijving' || s.gestopt || !telt(s, `${jaar}-12-31`)) return null;
  const totaal = Math.max(s.verwacht, s.uitgaven);
  return { nog: totaal - s.uitgaven, totaal, ruimte: s.budget - totaal };
}

// ---------- extra's: vakantiegeld, 13e maand en dergelijke ----------
// Een extra is een plan met een verdeling. Eén potje krijgt de rest. Pas een ontvangst levert boekingen op.
const bruikbaar = (data, id) => data.potjes.some((p) => p.id === id && !p.gestopt_op);
// De verdeling zonder potjes die inmiddels gestopt of verwijderd zijn. Hun deel gaat naar de rest. Is het potje voor de rest zelf gestopt, dan is rest leeg.
export function verdeling(data, extra) {
  const regels = extra.verdeling.filter((r) => bruikbaar(data, r.id)).map((r) => ({ id: r.id, bedrag: cent(r.bedrag) }));
  const rest = bruikbaar(data, extra.rest) ? extra.rest : '', totaal = cent(extra.bedrag);
  return { regels, rest, totaal, over: totaal - regels.reduce((t, r) => t + r.bedrag, 0), vervallen: extra.verdeling.length !== regels.length || rest !== extra.rest };
}
export const naarPotje = (v, id) => v.regels.filter((r) => r.id === id).reduce((t, r) => t + r.bedrag, 0) + (v.rest === id ? v.over : 0);
// Alle extra's van een jaar: verwacht, klaar om te boeken, geboekt of overgeslagen.
export function extrasIn(data, jaar, vandaag) {
  const uit = [], gehad = new Set(), dicht = !!data.jaren.find((j) => j.jaar === jaar)?.afgesloten;
  const geboekt = (o, e) => {
    return { id: o.id, extra: e, ontvangst: o, naam: o.naam, maand: Number(o.datum.slice(5, 7)), datum: o.datum, bedrag: cent(o.bedrag), status: o.overgeslagen ? 'overgeslagen' : 'geboekt' };
  };
  for (const e of data.extras) {
    const o = data.ontvangsten.find((x) => x.extra_id === e.id && x.jaar === jaar);
    if (o) { gehad.add(o.id); uit.push({ ...geboekt(o, e), maand: e.maand }); continue; }
    if (dicht || (e.jaarlijks ? jaar < e.vanaf_jaar : jaar !== e.vanaf_jaar)) continue;
    const v = verdeling(data, e);
    uit.push({ id: e.id, extra: e, naam: e.naam, maand: e.maand, bedrag: v.totaal, verdeling: v, status: `${jaar}-${pad(e.maand)}-01` <= vandaag ? 'klaar' : 'verwacht' });
  }
  for (const o of data.ontvangsten) if (o.jaar === jaar && !gehad.has(o.id)) uit.push(geboekt(o, null));
  return uit.sort((a, b) => a.maand - b.maand || a.naam.localeCompare(b.naam, 'nl'));
}

// Cijfers voor het jaaroverzicht. st is de uitkomst van bereken() voor dat jaar.
export function jaaroverzicht(data, st, vandaag) {
  const { jaar } = st, einde = `${jaar}-12-31`, voorbij = vandaag > einde || !!data.jaren.find((j) => j.jaar === jaar)?.afgesloten;
  const naam = (a, b) => a.s.potje.naam.localeCompare(b.s.potje.naam, 'nl');
  // 1. Alle potjes samen op de kalender.
  const nu = maandenVoorbij(data, jaar, vandaag), plan = Array(12).fill(0);
  for (const s of st.potjes.concat(st.gestopt)) if (s.kalender) s.kalender.plan.forEach((x, k) => { plan[k] += x; });
  const verwacht = st.potjes.reduce((a, s) => a + (telt(s, einde) ? s.verwacht : s.uitgaven), 0) + st.gestopt.reduce((a, s) => a + s.uitgaven, 0);
  const samen = {
    nu, nuUit: maandenUitgaven(data, jaar, vandaag),
    inleg: { x: st.inleg + st.apart, t: plan.reduce((a, b) => a + b, 0), van: 0, tot: 12, vul: positie(plan, st.inleg + st.apart, 0, nu) / 12, maand: positie(plan, st.inleg, 0, nu) / 12, extra: st.apart, oranje: st.inleg < st.gepland },
    uitgaven: { x: st.uitgaven, t: verwacht, van: 0, tot: 12, vul: verwacht ? Math.min(1, st.uitgaven / verwacht) : 0, oranje: st.uitgaven > verwacht }
  };
  const snel = st.potjes.filter((s) => s.kalender?.uitgaven?.oranje);
  // 2. Verwachte eindstand: alle geplande inleg komt binnen en de verwachte uitgaven worden gedaan.
  const nuMaand = vandaag < `${jaar}-01-01` ? 1 : Number(vandaag.slice(5, 7));
  // Halverwege de maand schuiven de nog verwachte uitgaven door naar de volgende maanden.
  const vanafMaand = vandaag < `${jaar}-01-01` ? 1 : Math.min(12, nuMaand + (Number(vandaag.slice(8, 10)) > 15 ? 1 : 0));
  const erbij = Array(13).fill(0), eraf = Array(13).fill(0);
  const eind = st.potjes.map((s) => {
    let komt = 0;
    for (const [m, x] of nogInleg(data, s, jaar, vandaag)) { komt += x; erbij[m] += x; }
    const doelNu = telt(s, einde);
    const rest = voorbij || !doelNu ? 0 : Math.max(0, s.verwacht - s.uitgaven);
    if (rest) {
      // Een grote uitgave valt in de maand van de datum, de rest wordt gelijk verdeeld over de maanden die nog komen.
      const dt = s.config.datum, vast = s.config.methode !== 'doorlopend' && dt && dt > vandaag && jaarVan(dt) === jaar;
      const van = Math.max(vanafMaand, jaarVan(s.potje.startdatum) === jaar ? Number(s.potje.startdatum.slice(5, 7)) : 1), n = 13 - van;
      if (vast) eraf[Number(dt.slice(5, 7))] += rest;
      else for (let k = 0; k < n; k++) eraf[van + k] += Math.floor(rest * (k + 1) / n) - Math.floor(rest * k / n);
    }
    return { s, eind: s.saldo + komt - rest };
  }).sort((a, b) => b.eind - a.eind || naam(a, b));
  // Verloop van het totale saldo: per maandeinde, plus de stand van vandaag.
  const potten = [...st.alle.values()], mutaties = potten.flatMap((s) => s.boekingen.filter((b) => b.soort !== 'overboeking' || !b.naar_potje_id).map((b) => [b.datum, ['uitgave', 'overboeking'].includes(b.soort) ? -cent(b.bedrag) : cent(b.bedrag)]));
  const op = (datum) => potten.filter((s) => s.potje.startdatum <= datum).reduce((x, s) => x + s.begin, 0) + mutaties.reduce((x, [d, c]) => x + (d <= datum ? c : 0), 0);
  let extra = 0;
  const verloop = [{ x: 0, saldo: op(`${jaar}-01-01`) - mutaties.reduce((x, [d, c]) => x + (d <= `${jaar}-01-01` ? c : 0), 0), echt: true }];
  for (let m = 1; m <= 12; m++) {
    const d = stortdatum(jaar, m, 31);
    extra += erbij[m] - eraf[m];
    verloop.push({ x: m, saldo: op(d) + extra, echt: voorbij || d <= vandaag });
  }
  const dagpunt = voorbij || vandaag < `${jaar}-01-01` ? null : { x: nuMaand - 1 + Number(vandaag.slice(8, 10)) / Number(stortdatum(jaar, nuMaand, 31).slice(8, 10)), saldo: op(vandaag) };
  // 4. Lenen tussen potjes, zonder terugbetalingen.
  const alle = [...st.alle.values()].filter((s) => !s.potje.gestopt_op || jaarVan(s.potje.gestopt_op) >= jaar);
  const lenen = (k) => alle.filter((s) => s[k].keer).map((s) => ({ s, ...s[k] })).sort((a, b) => b.keer - a.keer || b.som - a.som);
  const bank = alle.filter((s) => s.bank.keer).map((s) => ({ s, ...s.bank, open: s.leent.reduce((t, l) => t + (l.naar ? 0 : l.open), 0) })).sort((a, b) => b.som - a.som || naam(a, b));
  // 5. Uitgegeven dit jaar en vorig jaar, naast het budget.
  const vorig = data.jaren.some((j) => j.jaar === jaar - 1) ? bereken(data, jaar - 1, vandaag).alle : null;
  const vergelijk = alle.filter((s) => s.budget > 0).map((s) => ({ s, budget: s.budget, nu: s.uitgaven, vorig: vorig?.get(s.potje.id)?.uitgaven ?? null })).sort(naam);
  const som = (r, k) => r.reduce((t, x) => t + x[k], 0);
  // 6. Potjes waarvan de verwachte uitgaven afwijken van het budget.
  const afwijking = voorbij ? [] : st.potjes.map((s) => ({ s, ...verwachting(s, jaar) })).filter((x) => x.ruimte).sort(naam);
  return { afwijking, ruimte: som(afwijking, 'ruimte'), voorbij, samen, snel, eind, totaal: som(eind, 'eind'), verloop, nu: dagpunt, ontvangen: lenen('leenIn'), gegeven: lenen('leenUit'), bank, vergelijk, heeftVorig: !!vorig };
}

// ---------- beleggingen ----------
// Geld in hele centen. Aantallen op acht decimalen, zodat ook kleine delen van een munt kloppen.
const stuks = (n) => Math.round(n * 1e8) / 1e8;
const opVolgorde = (a, b) => a.datum.localeCompare(b.datum) || (a.soort === 'verkoop') - (b.soort === 'verkoop') || String(a.created_at || '').localeCompare(String(b.created_at || ''));
// Een geplande mutatie telt pas mee als zij is bevestigd.
export const teltMee = (m, dag) => !m.gepland && m.datum <= dag;
// Wat een mutatie doet met het geldsaldo op het platform.
export function geldmutatie(m) {
  const k = cent(m.kosten), w = Math.round(Number(m.aantal || 0) * Number(m.koers || 0) * 100), b = cent(m.bedrag);
  return { storting: b, opname: -b, aankoop: -w - k, verkoop: w - k, dividend: b - k, kosten: -b }[m.soort];
}
// Laatst bekende koers: een ingevoerde koers, of anders die van je laatste aankoop of verkoop.
export function koersOp(data, id, dag) {
  let uit = null;
  for (const m of data.prijsbron || data.mutaties) if (m.belegging_id === id && Number(m.koers) > 0 && teltMee(m, dag) && (!uit || m.datum >= uit.datum)) uit = { datum: m.datum, koers: Number(m.koers) };
  for (const k of data.koersen) if (k.belegging_id === id && k.datum <= dag && (!uit || k.datum >= uit.datum)) uit = { datum: k.datum, koers: Number(k.koers) };
  return uit;
}
// Een deel van de portefeuille: één categorie of één platform. De laatst bekende koers komt wel uit alle mutaties.
export function deelVan(data, { categorie, platform }) {
  const soort = new Set(data.beleggingen.filter((b) => b.categorie === categorie).map((b) => b.id));
  const mutaties = data.mutaties.filter((m) => platform ? m.platform_id === platform : soort.has(m.belegging_id)), ids = new Set(mutaties.map((m) => m.belegging_id));
  return { ...data, prijsbron: data.prijsbron || data.mutaties, mutaties, beleggingen: data.beleggingen.filter((b) => ids.has(b.id)), koersen: data.koersen.filter((k) => ids.has(k.belegging_id)), platforms: platform ? data.platforms.filter((p) => p.id === platform) : data.platforms };
}
export function portefeuille(data, dag, metGepland = false) {
  const pos = new Map(data.beleggingen.map((b) => [b.id, { belegging: b, aantal: 0, kostprijs: 0, gerealiseerd: 0, inkomsten: 0, laatste: 0 }]));
  const geld = new Map(data.platforms.map((p) => [p.id, 0]));
  let inleg = 0, inkomsten = 0, los = 0, kosten = 0, gekocht = 0;
  for (const m of data.mutaties.filter((x) => metGepland || teltMee(x, dag)).sort(opVolgorde)) {
    const g = geldmutatie(m), p = pos.get(m.belegging_id), n = Number(m.aantal || 0);
    geld.set(m.platform_id, (geld.get(m.platform_id) || 0) + g);
    kosten += m.soort === 'kosten' ? -g : cent(m.kosten);
    if (m.soort === 'storting' || m.soort === 'opname') inleg += g;
    if (m.soort === 'kosten') los += g;
    if (m.soort === 'dividend') { inkomsten += g; if (p) p.inkomsten += g; }
    if (m.soort === 'aankoop') { p.aantal = stuks(p.aantal + n); p.kostprijs -= g; gekocht -= g; p.laatste = Number(m.koers); }
    if (m.soort === 'verkoop') {
      // Gemiddelde kostprijs. Gaat alles weg, dan ook de hele kostprijs, zonder afrondingsrest.
      const deel = n >= p.aantal ? p.kostprijs : Math.round(p.kostprijs * n / p.aantal);
      p.aantal = stuks(p.aantal - n); p.kostprijs -= deel; p.gerealiseerd += g - deel; p.laatste = Number(m.koers);
    }
  }
  const alle = [...pos.values()].map((p) => {
    const k = koersOp(data, p.belegging.id, dag) || (p.laatste ? { datum: dag, koers: p.laatste } : null);
    const waarde = k ? Math.round(p.aantal * k.koers * 100) : 0;
    return { ...p, koers: k, waarde, resultaat: waarde - p.kostprijs };
  });
  const som = (f) => alle.reduce((t, p) => t + f(p), 0), belegd = som((p) => p.waarde), saldo = [...geld.values()].reduce((t, x) => t + x, 0);
  return { alle, bezit: alle.filter((p) => p.aantal > 0), geld, belegd, saldo, totaal: belegd + saldo, inleg, resultaat: belegd + saldo - inleg, koersresultaat: som((p) => p.resultaat), gerealiseerd: som((p) => p.gerealiseerd), inkomsten, los, kosten, gekocht, kostprijs: som((p) => p.kostprijs) };
}
// Controle vooraf: nooit meer verkopen dan je hebt, en hoe ver een geldsaldo aan het eind van een dag onder nul komt.
export function controle(data, metGepland) {
  const rij = data.mutaties.filter((m) => metGepland || !m.gepland).sort(opVolgorde), heb = new Map(), geld = new Map(), diep = new Map();
  let teVeel = null;
  rij.forEach((m, i) => {
    if (m.soort === 'aankoop' || m.soort === 'verkoop') {
      const n = stuks((heb.get(m.belegging_id) || 0) + (m.soort === 'aankoop' ? 1 : -1) * Number(m.aantal));
      if (n < 0) teVeel ||= m; heb.set(m.belegging_id, n);
    }
    geld.set(m.platform_id, (geld.get(m.platform_id) || 0) + geldmutatie(m));
    if (rij[i + 1]?.datum !== m.datum) for (const [p, s] of geld) diep.set(p, Math.min(s, diep.get(p) || 0));
  });
  return { teVeel, diep };
}
// Totale waarde en eigen inleg op elke dag waarop er iets veranderde.
// Bij een categorie hoort geen geldsaldo: dan de waarde van het bezit en wat daarvoor is betaald.
export function belegverloop(data, dag, alleenBezit = false) {
  const d = new Set([...data.mutaties.filter((m) => teltMee(m, dag)), ...data.koersen.filter((k) => k.datum <= dag)].map((x) => x.datum));
  if (!d.size) return [];
  const eerste = data.mutaties.filter((m) => teltMee(m, dag)).map((m) => m.datum).sort()[0];
  return [...d.add(dag)].filter((x) => x >= eerste).sort().map((x) => { const p = portefeuille(data, x); return alleenBezit ? { datum: x, waarde: p.belegd, inleg: p.kostprijs } : { datum: x, waarde: p.totaal, inleg: p.inleg }; });
}
// Vergelijkt namen zonder hoofdletters, spaties en leestekens, zodat dezelfde belegging niet twee keer ontstaat.
export const kaleNaam = (s) => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
