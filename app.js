import * as R from './reken.js';
import { ingesteld, echteDb, oefenDb } from './db.js';
import * as M from './melding.js';
import * as K from './koersbron.js';

const VERSIE = 'v1.06';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
let db, data, bezig = false, filter = 'alle', bfilter = { potje: '', soort: '' }, geladenOp = 0;

// ---------- hulpjes ----------
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const veilig = (v) => v instanceof Html ? v.s : Array.isArray(v) ? v.map(veilig).join('') : v === false || v == null ? '' : esc(v);
const h = (d, ...w) => new Html(d.reduce((s, x, i) => s + veilig(w[i - 1]) + x));
const vandaag = () => R.iso(new Date());
const getal = (c) => (c / 100).toLocaleString('nl-NL', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2, useGrouping: 'always' });
const eur = (c) => (c < 0 ? '− ' : '') + '€\u00a0' + getal(Math.abs(c));
// Altijd twee decimalen: saldo van een potje, boekingen en alles bij Beleggingen.
const euro = (c) => (c < 0 ? '− ' : '') + '€\u00a0' + (Math.abs(c) / 100).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
// Hele euro's: overzicht, inleg en uitgaven. Onder 50 cent het precieze bedrag, zodat er geen € 0 staat.
const heel = (c) => eur(Math.abs(c) < 50 ? c : Math.sign(c) * Math.round(Math.abs(c) / 100) * 100);
const veldgetal = (c) => (c / 100).toLocaleString('nl-NL', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2, useGrouping: false });
// Leest 1.250,50 en 1250.50 en 12,5. Geeft centen, of null bij onzin.
function lees(t) {
  let s = String(t).replace(/[€\s\u00a0]/g, '');
  if (s === '') return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d{1,8}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}
const eis = (t, wat) => { const c = lees(t); if (c === null) throw new Error(`${wat}: vul een geldig bedrag in, bijvoorbeeld 12,50.`); return c; };
const MND = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const dag = (s, jaar) => `${Number(s.slice(8, 10))} ${MND[Number(s.slice(5, 7)) - 1]}${jaar ? ' ' + s.slice(0, 4) : ''}`;
const maandnaam = (p) => MND[Number(p.slice(5, 7)) - 1];
const STATUS = { tekort: 'Tekort', aandacht: 'Aandacht', koers: 'Op koers' };
const nieuwId = () => crypto.randomUUID();
const ga = (r, vervang) => { if (vervang) { history.replaceState(null, '', '#' + r); teken(); } else if (location.hash === '#' + r) teken(); else location.hash = r; };
let toastTijd;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('aan'); clearTimeout(toastTijd); toastTijd = setTimeout(() => { el.classList.remove('aan'); el.textContent = ''; }, 4500); }
function foutTekst(e) {
  const m = e?.message || String(e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Geen verbinding. Er is niets gewijzigd; probeer het straks opnieuw.';
  if (/Invalid login/i.test(m)) return 'E-mailadres of wachtwoord klopt niet.';
  if (e?.code === 'PGRST205' || e?.code === '42P01' || e?.code === 'PGRST202' || (e?.code === '23514' && /sp_boekingen/.test(m)) || /schema cache/i.test(m)) return 'In Supabase ontbreekt iets. Voer het laatste databasescript uit de zip uit in de SQL Editor.';
  if (e?.code === 'PGRST301' || /JWT expired|invalid JWT/i.test(m)) return 'Je login is verlopen. Log uit en opnieuw in.';
  return m;
}

// ---------- gegevens ----------
const jarenOp = () => [...data.jaren].sort((a, b) => a.jaar - b.jaar);
const laatsteJaar = () => Math.max(...data.jaren.map((j) => j.jaar));
const jaar = () => data.jaren.some((j) => j.jaar === data.instellingen.jaar_in_beeld) ? data.instellingen.jaar_in_beeld : laatsteJaar();
const dicht = (j = jaar()) => !!data.jaren.find((x) => x.jaar === j)?.afgesloten;
let bewaard = { data: null, dag: '', st: {} };
const stand = (j = jaar()) => {
  if (bewaard.data !== data || bewaard.dag !== vandaag()) bewaard = { data, dag: vandaag(), st: {} };
  return bewaard.st[j] ||= R.bereken(data, j, vandaag());
};
const klem = (d, j = jaar()) => d < `${j}-01-01` ? `${j}-01-01` : d > `${j}-12-31` ? `${j}-12-31` : d;

async function herlaad() {
  data = await db.laad();
  const nieuw = R.teBoeken(data, vandaag());
  if (nieuw.length) {
    await db.bewaar('boekingen', nieuw, true);
    data = await db.laad();
    const p = [...new Set(nieuw.map((n) => n.periode))].sort();
    if (nieuw.some((n) => Number(n.bedrag) > 0)) toast(p.length > 1 ? `Maandinleg geboekt voor ${p.length} maanden` : `Maandinleg ${maandnaam(p[0])} geboekt`);
  }
  geladenOp = Date.now();
}
// Een foutmelding komt bij het formulier waar de actie begon.
let actiedeel = null;
const foutplek = () => (actiedeel?.isConnected && $('.fout', actiedeel)) || $('.fout');
async function doe(werk, klaar, naar, vervang = true) {
  if (bezig) return;
  bezig = true;
  const knoppen = $$('button'); knoppen.forEach((b) => { b.disabled = true; });
  $$('.fout').forEach((f) => { f.textContent = ''; });
  try {
    if (await werk() === false) return;
    await herlaad();
    if (klaar) toast(klaar);
    if (naar === undefined) teken(); else ga(naar, vervang);
  } catch (e) {
    console.error(e);
    const el = foutplek();
    if (el) { el.textContent = foutTekst(e); el.scrollIntoView({ block: 'center' }); } else toast(foutTekst(e));
  } finally { bezig = false; knoppen.forEach((b) => { b.disabled = false; }); }
}

// ---------- onderdelen ----------
const nav = (a) => h`<nav aria-label="Menu"><a href="#/" ${a === 'potjes' ? h`aria-current="page"` : ''}>Potjes</a><a href="#/boekingen" ${a === 'boekingen' ? h`aria-current="page"` : ''}>Boekingen</a><a href="#/inleg" ${a === 'inleg' ? h`aria-current="page"` : ''}>Inleg</a>${dicht() ? h`<span></span>` : PLUS('/boeken')}</nav>`;
const PLUS = (h_) => h`<a class="plus" href="#${h_}" aria-label="${h_ === '/mutatie' ? 'Nieuwe mutatie' : 'Nieuwe boeking'}"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></a>`;
const belegnav = (a) => h`<nav aria-label="Menu">${[['beleggen', 'Overzicht'], ['mutaties', 'Mutaties'], ['koersen', 'Koersen']].map(([k, t]) => h`<a href="#/${k}" ${a === k ? h`aria-current="page"` : ''}>${t}</a>`)}${PLUS('/mutatie')}</nav>`;
const TANDWIEL = h`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>`;
const kop = (terug, tekst = 'Terug', rechts = '') => h`<div class="balk"><a class="tekst" href="#${terug}" ${tekst === 'Annuleren' ? h`data-annuleer` : ''}>${tekst}</a>${rechts}</div>`;
const kopTitel = (t, terug) => h`<div class="balk"><h1 style="font-size:20px">${t}</h1><a class="tekst" data-annuleer href="#${terug}">Annuleren</a></div>`;
const feit = (k, v, c = '') => h`<div class="rij feit"><span>${k}</span><b class="${c}">${v}</b></div>`;
const bevroren = () => dicht() ? h`<div class="kaart neutraal"><b>${jaar()} is afgesloten</b>Je kunt alles bekijken, maar niets wijzigen. Heropenen kan bij <a href="#/instellingen">Instellingen</a>.</div>` : '';
const naam = (id) => !id ? 'Nog te kiezen' : data.potjes.find((p) => p.id === id)?.naam || 'onbekend';
// Een overboeking zonder ontvangend potje ging naar de betaalrekening.
const naarNaam = (id) => id ? naam(id) : 'je betaalrekening';
const Maand = (m) => MND[m - 1][0].toUpperCase() + MND[m - 1].slice(1);
const potOpties = (st, gekozen, zonder) => st.potjes.map((s) => s).sort((a, b) => a.potje.naam.localeCompare(b.potje.naam, 'nl')).filter((s) => s.potje.id !== zonder)
  .map((s) => h`<option value="${s.potje.id}" ${s.potje.id === gekozen ? h`selected` : ''}>${s.potje.naam} (${eur(s.saldo)})</option>`);

function regelTekst(s) {
  if (s.min) return 'Negatief saldo';
  if (s.achter) return `${heel(s.achter)} minder ingelegd dan gepland`;
  if (s.uitgeleend) return `${heel(s.uitgeleend)} aan te vullen`;
  if (s.geleend) return `${heel(s.geleend)} geleend van ${[...new Set(s.leende.map((l) => naam(l.van)))].join(', ')}`;
  if (s.config.methode === 'eenmalig' && s.doel) return s.gehaald ? `Doel ${heel(s.doel)} gehaald` : `Doel ${heel(s.doel)}${s.config.datum ? ' op ' + dag(s.config.datum, R.jaarVan(s.config.datum) !== jaar()) : ''}`;
  if (s.potje.type === 'afschrijving') return `Gepland ${heel(s.begin + s.gepland)}`;
  if (s.basis) return `Gewenste buffer ${heel(s.basis)}, ${verschil(s, heel)}`;
  return `${heel(s.maand)} per maand`;
}
const verschil = (s, toon = eur) => s.saldo === s.basis ? 'precies bereikt' : `${toon(Math.abs(s.saldo - s.basis))} ${s.saldo < s.basis ? 'eronder' : 'erboven'}`;
// De streep staat altijd op 60% van de breedte, zodat je potjes onderling kunt vergelijken.
const STREEP = 60;
const breedte = (deel, geheel) => Math.max(0, Math.min(100, Math.round(deel / geheel * STREEP * 10) / 10));
function meter(s) {
  if (s.config.methode === 'eenmalig') return s.doel ? h`<span class="meter"><i style="width:${Math.max(0, Math.min(100, Math.round(s.saldo / s.doel * 100)))}%"></i></span>` : '';
  return s.basis ? h`<span class="meter streep"><i class="${s.saldo < s.basis ? 'oranje' : ''}" style="width:${breedte(s.saldo, s.basis)}%"></i></span>` : '';
}
// Kalenderbalk: twaalf gelijke stukjes, de streep staat bij alle potjes op dezelfde plek.
const kalenderkop = () => h`<div class="kalkop" aria-hidden="true">${MND.map((m) => h`<span>${m[0].toUpperCase()}</span>`)}</div>`;
function kalenderbalk(titel, b, nu, uitleg = '') {
  const n = b.tot - b.van, periode = n === 12 ? '' : `, ${MND[b.van]} tot en met ${MND[b.tot - 1]}`;
  return h`<div class="kalblok"><div class="rij"><b>${titel}</b><span class="klein"><b class="${b.oranje ? 'st-aandacht' : 'inkt'}">${heel(b.x)}</b> van ${heel(b.t)}${uitleg}</span></div>
<div class="kal" role="img" aria-label="${titel}${periode}: ${heel(b.x)} van ${heel(b.t)}, ${b.oranje ? 'loopt uit de pas' : 'op schema'}"><em></em><div style="left:${b.van / 12 * 100}%;width:${n / 12 * 100}%"><i class="${b.oranje ? 'oranje' : ''}" style="width:${Math.round((b.extra ? b.maand : b.vul) * 1000) / 10}%"></i>${b.extra ? h`<i class="extra" style="left:${Math.round(b.maand * 1000) / 10}%;width:${Math.round((b.vul - b.maand) * 1000) / 10}%"></i>` : ''}${Array.from({ length: n - 1 }, (_, k) => h`<s style="left:${(k + 1) / n * 100}%"></s>`)}</div>${nu < 12 ? h`<u style="left:${nu / 12 * 100}%"></u>` : ''}</div>${b.extra ? h`<p class="legenda"><span><i style="background:#185fa5"></i>Maandinleg ${heel(b.x - b.extra)}</span><span><i style="background:#85b7eb"></i>Extra's ${heel(b.extra)}</span></p>` : ''}</div>`;
}
function kalenderVan(s) {
  const k = s.kalender;
  if (!k) return '';
  return h`<h2 data-voor>Inleg en uitgaven in ${jaar()}</h2>${kalenderkop()}${k.gespaard ? kalenderbalk('Gespaard', k.gespaard, k.nu, k.gespaard.tussen ? ' dit jaar' : '') : ''}${k.inleg ? kalenderbalk('Inleg', k.inleg, k.nu) : ''}${k.uitgaven ? kalenderbalk('Uitgaven', k.uitgaven, k.nuUit) : ''}`;
}
const balk = (titel, waarde, m, links, rechts) => h`<div class="balkblok"><div class="rij vet"><span>${titel}</span><span>${waarde}</span></div>${m}<div class="rij klein"><span>${links}</span><span>${rechts}</span></div></div>`;
function boekingRegel(b, id) {
  const x = R.cent(b.bedrag);
  let titel, sub = dag(b.datum), bedrag, kleur = '';
  if (b.soort === 'inleg') {
    titel = 'Maandinleg'; bedrag = '+ ' + euro(x); kleur = 'st-koers';
    if (x !== R.cent(b.gepland)) sub += `, gepland ${euro(R.cent(b.gepland))}`;
  } else if (b.soort === 'overboeking') {
    const uit = b.potje_id === id || !b.naar_potje_id;
    titel = id ? (uit ? b.naar_potje_id ? `Naar ${naam(b.naar_potje_id)}` : 'Naar betaalrekening' : `Van ${naam(b.potje_id)}`) : `${naam(b.potje_id)} naar ${b.naar_potje_id ? naam(b.naar_potje_id) : 'betaalrekening'}`;
    bedrag = (id || !b.naar_potje_id ? (uit ? '− ' : '+ ') : '') + euro(x); sub += ', overboeking';
    const open = stand().leningen.find((l) => l.id === b.id);
    if (open) { sub += `, nog ${euro(open.open)} aan te vullen`; kleur = 'st-aandacht'; }
  } else {
    const uit = b.soort === 'uitgave';
    const o = b.ontvangst_id && data.ontvangsten.find((x) => x.id === b.ontvangst_id);
    titel = id ? (uit ? 'Uitgave' : o ? o.naam : 'Extra inleg') : naam(b.potje_id);
    if (id && o) sub += ', extra';
    if (!id) sub += uit ? ', uitgave' : ', extra inleg';
    bedrag = (uit ? '− ' : '+ ') + euro(x); kleur = uit ? 'st-tekort' : 'st-koers';
  }
  if (b.notitie) sub += `, ${b.notitie}`;
  const link = b.soort === 'inleg' ? `/inleg/${b.periode}` : b.ontvangst_id ? `/ontvangst/${b.ontvangst_id}` : `/boeking/${b.id}`;
  const binnen = h`<span><b>${titel}</b><span class="klein">${sub}</span></span><span class="${kleur}">${bedrag}</span>`;
  return dicht() ? h`<div class="boeking">${binnen}</div>` : h`<a class="boeking" href="#${link}">${binnen}</a>`;
}

// ---------- schermen ----------
function schermOverzicht() {
  const st = stand(), n = (k) => st.potjes.filter((s) => s.status === k).length, v = R.volgendeInleg(data, vandaag());
  const nu = R.jaarVan(vandaag()), l = laatsteJaar();
  if (filter !== 'alle' && !n(filter)) filter = 'alle';
  const gestopt = st.gestopt.filter((s) => R.jaarVan(s.potje.gestopt_op) === jaar()).sort((a, b) => a.potje.naam.localeCompare(b.potje.naam, 'nl'));
  const lijst = st.potjes.filter((s) => filter === 'alle' || s.status === filter);
  const klaar = klaarstaand();
  const chip = (id, t) => h`<button data-filter="${id}" aria-pressed="${filter === id}">${t}</button>`;
  return [h`${bevroren()}
<p class="sub" style="margin-top:16px">Samen in alle potjes${jaar() < l ? `, eind ${jaar()}` : ''}</p><p class="groot">${heel(st.saldo)}</p>
<div class="drie cijfers"><div><span class="klein">Ingelegd</span><b>${heel(st.inleg)}</b><span class="klein">van ${heel(st.gepland)}</span>${st.apart ? h`<span class="klein" style="display:block">+ ${heel(st.apart)} extra's</span>` : ''}</div><div><span class="klein">Uitgegeven</span><b>${heel(st.uitgaven)}</b><span class="klein">dit jaar</span></div><div><span class="klein">In te halen</span><b>${heel(st.inhalen)}</b><span class="klein">${st.inhalenBij === 1 ? 'bij 1 potje' : `bij ${st.inhalenBij} potjes`}</span></div></div>
<a class="knop breed licht" style="margin-top:12px" href="#/jaaroverzicht">Jaaroverzicht ${jaar()}</a>
${!dicht() && (nu > l || (nu === l && vandaag().slice(5, 7) === '12')) ? h`<a class="kaart link" href="#/nieuwjaar"><span><b>${l + 1} starten</b>Controleer je jaarbedragen</span><span class="vet">Starten</span></a>` : ''}
${klaar.map((x) => h`<a class="kaart link aandacht" href="#/extra/${x.id}/boeken/${x.jaar}"><span><b>${x.naam} ontvangen?</b>Verwacht: ${heel(x.bedrag)}</span><span class="vet">Boeken</span></a>`)}
${v && !dicht() && R.jaarVan(v.datum) === jaar() ? h`<a class="kaart link" href="#/inleg"><span>Automatische inleg op ${dag(v.datum)}<b>${heel(v.totaal)} over ${v.regels.filter((r) => r.bedrag).length} potjes</b></span><span class="vet">Aanpassen</span></a>` : ''}
<div class="chips">${chip('alle', `Alle ${st.potjes.length}`)}${n('tekort') ? chip('tekort', `Tekort ${n('tekort')}`) : ''}${n('aandacht') ? chip('aandacht', `Aandacht ${n('aandacht')}`) : ''}</div>
<h2>Potjes</h2>${lijst.map((s) => h`<a class="potje" href="#/potje/${s.potje.id}"><span class="rij vet"><span>${s.potje.naam}</span><span>${heel(s.saldo)}</span></span>${meter(s)}<span class="rij klein"><span>${regelTekst(s)}</span><b class="st-${s.status}">${STATUS[s.status]}</b></span></a>`)}
${filter === 'alle' && gestopt.length ? h`<h2>Gestopt in ${jaar()}</h2>${gestopt.map((s) => h`<a class="potje dof" href="#/potje/${s.potje.id}"><span class="rij vet"><span>${s.potje.naam}</span><span>${heel(s.saldo)}</span></span><span class="rij klein"><span>${heel(s.uitgaven)} uitgegeven in ${jaar()}</span><b>Gestopt op ${dag(s.potje.gestopt_op)}</b></span></a>`)}` : ''}
${dicht() ? '' : h`<a class="knop breed" data-los data-links style="margin-top:20px" href="#/potje/nieuw">Nieuw potje</a>`}`, 'potjes'];
}

// Uitgaven per maand van één potje. Het bedrag verschijnt bij aanwijzen met de muis, of bij tikken op de telefoon.
function maandgrafiek(s) {
  if (!s.uitgaven) return '';
  const top = Math.max(...s.perMaand) / 100, ruw = top / 4, macht = 10 ** Math.floor(Math.log10(ruw)), stap = Math.max(1, [1, 2, 2.5, 5, 10].find((k) => k * macht >= ruw) * macht), hoog = Math.ceil(top / stap - 1e-9) * stap;
  const lijnen = []; for (let v = 0; v <= hoog + stap / 2; v += stap) lijnen.push(v);
  return h`<h2>Uitgaven per maand</h2><div class="maandgrafiek"><div class="raster" aria-hidden="true">${lijnen.map((v) => h`<span style="bottom:${v / hoog * 100}%"><b>${v ? '€\u00a0' : ''}${v.toLocaleString('nl-NL', { useGrouping: 'always' })}</b></span>`)}${lijnen.slice(1).map((v) => h`<i style="bottom:${(v - stap / 2) / hoog * 100}%"></i>`)}</div>
<div class="maanden">${s.perMaand.map((x, i) => h`<button type="button" data-maand="" aria-label="${MND[i]}, ${heel(x)}" aria-pressed="false"><span class="kolom"><i style="height:${x > 0 ? Math.max(1.5, x / 100 / hoog * 100) : 0}%"><em>${heel(x)}</em></i></span><span>${MND[i][0].toUpperCase()}</span></button>`)}</div></div>`;
}

// Lijn van het totale saldo: doorgetrokken tot vandaag, gestippeld voor de verwachting.
function verloopgrafiek(o) {
  const B = 336, H = 150, w = o.verloop.map((p) => p.saldo).concat(o.nu ? o.nu.saldo : []);
  const ruw = Math.max(100, Math.max(...w) - Math.min(0, ...w)) / 300, macht = 10 ** Math.floor(Math.log10(ruw)), stap = [1, 2, 2.5, 5, 10].find((k) => k * macht >= ruw) * macht;
  const laag = Math.floor(Math.min(0, ...w) / 100 / stap) * stap, hoog = Math.max(stap, Math.ceil(Math.max(...w) / 100 / stap) * stap);
  const X = (x) => (x / 12 * B).toFixed(1), Y = (c) => (H - (c / 100 - laag) / (hoog - laag) * H).toFixed(1);
  const lijn = (r) => r.map((p, i) => `${i ? 'L' : 'M'}${X(p.x)} ${Y(p.saldo)}`).join('');
  const echt = o.verloop.filter((p) => p.echt).concat(o.nu || []), later = [echt[echt.length - 1], ...o.verloop.filter((p) => !p.echt)];
  const streep = []; for (let v = laag; v <= hoog + stap / 2; v += stap) streep.push(v);
  const punt = o.nu || (o.voorbij ? o.verloop[12] : null), laatste = o.verloop[12];
  return h`<p class="sub" data-maandtekst aria-live="polite" style="margin-top:10px">Tik op een maand voor het bedrag.</p>
<div class="verloop"><svg viewBox="0 -8 ${B} ${H + 16}" role="img" aria-label="Verloop van het totale saldo, van ${eur(o.verloop[0].saldo)} op 1 januari naar ${eur(laatste.saldo)} op 31 december">
${streep.map((v) => h`<line x1="0" x2="${B}" y1="${Y(v * 100)}" y2="${Y(v * 100)}" stroke="${v ? '#e6eaeb' : '#9aa6a9'}"/><text x="0" y="${Number(Y(v * 100)) - 4}">${v.toLocaleString('nl-NL')}</text>`)}
<path d="${lijn(later)}" fill="none" stroke="#185fa5" stroke-width="2" stroke-dasharray="5 5" stroke-linejoin="round"/><path d="${lijn(echt)}" fill="none" stroke="#185fa5" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
${punt ? h`<circle cx="${X(punt.x)}" cy="${Y(punt.saldo)}" r="5" fill="#185fa5" stroke="#fff" stroke-width="2"/>` : ''}</svg>
<div class="vakken">${o.verloop.slice(1).map((p, i) => { const t = `eind ${MND[i]}: ${eur(p.saldo)}${p.echt ? '' : ' verwacht'}`; return h`<button type="button" data-maand="${t}" aria-label="${t}" aria-pressed="false"><span>${MND[i][0].toUpperCase()}</span></button>`; })}</div></div>
${o.voorbij ? '' : h`<p class="legenda"><span><i class="lijn"></i>Werkelijk</span><span><i class="lijn stip"></i>Verwacht</span></p>`}`;
}

function schermJaaroverzicht() {
  const j = jaar(), st = stand(), o = R.jaaroverzicht(data, st, vandaag()), keer = (n) => n === 1 ? '1 keer' : `${n} keer`;
  const link = (s, rest) => h`<a class="potje" href="#/potje/${s.potje.id}">${rest}</a>`;
  const deel = (x, top) => x > 0 ? Math.max(1, Math.round(x / top * 1000) / 10) : 0;
  const topEind = Math.max(1, ...o.eind.flatMap((x) => [x.eind, o.voorbij ? x.s.begin : x.s.saldo]));
  const min = o.eind.filter((x) => x.eind < 0), extras = R.extrasIn(data, j, vandaag()), nog = extras.filter((x) => ['verwacht', 'klaar'].includes(x.status)).reduce((t, x) => t + x.bedrag, 0);
  const leen = [...new Set([...o.ontvangen, ...o.gegeven].map((x) => x.s))].map((s) => ({ s, inn: s.leenIn, uit: s.leenUit })).sort((a, b) => b.inn.keer - a.inn.keer || b.uit.som - a.uit.som);
  const topLeen = Math.max(1, ...leen.flatMap((x) => [x.inn.som, x.uit.som]));
  const verg = o.vergelijk.filter((v) => v.nu || v.vorig);
  const topV = Math.max(1, ...verg.flatMap((v) => [v.nu, v.vorig || 0, v.budget]));
  return [h`${kop('/')}<h1 style="margin-top:12px">Jaaroverzicht ${j}</h1>${bevroren()}
<h2 data-voor>Alle potjes samen</h2>${kalenderkop()}${kalenderbalk('Inleg', o.samen.inleg, o.samen.nu)}${kalenderbalk('Uitgaven', o.samen.uitgaven, o.samen.nuUit)}
${o.voorbij ? '' : h`<p class="klein" style="margin-top:12px">De streep geeft aan hoever het jaar gevorderd is. Inleg telt mee vanaf de inlegdag, uitgaven vanaf de eerste dag van de maand.</p>`}
${extrasGrafiek(extras)}
${o.snel.length ? h`<p class="klein" style="margin-top:8px">Meer uitgegeven dan verwacht: ${o.snel.map((s, i) => h`${i ? ', ' : ''}<a href="#/potje/${s.potje.id}">${s.potje.naam}</a>`)}.</p>` : ''}
<h2>${o.voorbij ? 'Verloop van je saldo' : 'Verwachte eindstand'}</h2><p class="groot">${eur(o.totaal)}</p><p class="sub">${o.voorbij ? 'op 31 december' : 'op 31 december, op basis van je geplande inleg en verwachte uitgaven'}</p>
${verloopgrafiek(o)}
${st.inhalen && !o.voorbij ? h`<p class="sub" style="margin-top:10px">Nog in te halen: ${eur(st.inhalen)}. Dit bedrag is niet meegerekend.</p>` : ''}
${nog && !o.voorbij ? h`<p class="sub" style="margin-top:10px">Nog verwacht uit extra's: ${eur(nog)}. Dit bedrag is niet meegerekend.</p>` : ''}
${min.length && !o.voorbij ? h`<div class="kaart tekort"><b>Verwacht negatief saldo</b>${min.map((x) => `${x.s.potje.naam} (${eur(x.eind)})`).join(', ')}. Pas zo nodig de inleg of de verwachte uitgaven aan.</div>` : ''}
${afwijkingLijst(o)}
<h2>Saldo per potje</h2><p class="legenda"><span><i style="background:#85b7eb"></i>${o.voorbij ? '1 januari' : 'Nu'}</span><span><i style="background:#185fa5"></i>31 december${o.voorbij ? '' : ', verwacht'}</span></p>
${o.eind.map(({ s, eind }) => { const a = o.voorbij ? s.begin : s.saldo; return link(s, h`<span class="rij"><b>${s.potje.naam}</b><span class="klein">${eur(a)} → <b class="${eind < 0 ? 'st-tekort' : 'inkt'}">${eur(eind)}</b></span></span><span class="staven"><i style="width:${deel(a, topEind)}%;background:#85b7eb"></i><i style="width:${deel(eind, topEind)}%"></i></span>`); })}
<h2>Overboekingen tussen potjes</h2>${leen.length ? h`<p class="legenda"><span><i style="background:#185fa5"></i>Afgegeven</span><span><i style="background:#ef9f27"></i>Ontvangen</span></p>
${leen.map(({ s, inn, uit }) => link(s, h`<b>${s.potje.naam}</b><span class="tweezijdig"><span><i style="width:${deel(uit.som, topLeen)}%"></i></span><span><i style="width:${deel(inn.som, topLeen)}%"></i></span></span><span class="rij klein"><span>${uit.keer ? `${eur(uit.som)}, ${keer(uit.keer)}` : ''}</span><span>${inn.keer ? `${eur(inn.som)}, ${keer(inn.keer)}` : ''}</span></span>${inn.keer >= 3 ? h`<b class="klein st-aandacht">Jaarbedrag mogelijk te laag</b>` : ''}`))}
<p class="klein" style="margin-top:12px">Terugboekingen tellen niet mee.</p>` : h`<p class="sub">Er is in ${j} geen geld tussen potjes verschoven.</p>`}
${o.bank.length ? h`<h2>Overgeboekt naar betaalrekening</h2>${o.bank.map((x) => link(x.s, h`<span class="rij"><b>${x.s.potje.naam}</b><b>${eur(x.som)}</b></span><span class="rij klein"><span>${keer(x.keer)}</span><span class="${x.open ? 'st-aandacht' : ''}">${x.open ? `Nog ${eur(x.open)} aan te vullen` : 'Aangevuld'}</span></span>`))}` : ''}
<h2>Jaarvergelijking</h2>${verg.length ? h`<p class="legenda">${o.heeftVorig ? h`<span><i style="background:#85b7eb"></i>Uitgegeven ${j - 1}</span>` : ''}<span><i style="background:#185fa5"></i>Uitgegeven ${j}</span><span><i class="tik"></i>Budget ${j}</span></p>
${verg.map((v) => link(v.s, h`<span class="rij"><b>${v.s.potje.naam}</b><span class="klein">${v.vorig === null ? '' : `${eur(v.vorig)} → `}<b class="${v.nu > v.budget ? 'st-aandacht' : 'inkt'}">${eur(v.nu)}</b> van ${eur(v.budget)}</span></span><span class="staven">${v.vorig === null ? '' : h`<i style="width:${deel(v.vorig, topV)}%;background:#85b7eb"></i>`}<i style="width:${deel(v.nu, topV)}%"></i><u style="left:${deel(v.budget, topV)}%"></u></span>`))}` : h`<p class="sub">Zichtbaar zodra er uitgaven zijn geboekt.</p>`}`];
}

// ---------- verwachte uitgaven ----------
const tovBudget = (ruimte) => ruimte ? `${heel(Math.abs(ruimte))} ${ruimte > 0 ? 'lager' : 'hoger'}` : 'Gelijk';
const inschattingTekst = (i) => h`<b>Inschatting totale kosten: ${heel(i.totaal)}</b>Bij hetzelfde tempo komt er tot en met 31 december nog ${heel(i.nog)} bij.`;
function verwachtBlok(s) {
  const v = R.verwachting(s, jaar());
  if (!v || dicht()) return '';
  const i = R.inschatting(data, s, jaar(), vandaag());
  return h`<h2>Verwachte uitgaven in ${jaar()}</h2>${feit('Uitgegeven', heel(s.uitgaven))}${feit('Nog verwacht', heel(v.nog))}${feit('Totaal verwacht', heel(v.totaal))}${feit(`Ten opzichte van budget (${heel(s.budget)})`, tovBudget(v.ruimte), v.ruimte < 0 ? 'st-aandacht' : '')}
${i ? h`<div class="kaart">${inschattingTekst(i)}</div>` : ''}${heeftVerwacht() ? h`<a class="knop breed" style="margin-top:12px" href="#/potje/${s.potje.id}/verwacht">Verwachting aanpassen</a>` : ''}`;
}
function schermVerwacht(id) {
  const s = stand().alle.get(id), v = s && R.verwachting(s, jaar());
  if (!v || dicht() || !heeftVerwacht()) return [h`${kop(s ? `/potje/${id}` : '/')}${bevroren() || h`<p style="margin-top:20px">De verwachte uitgaven van dit potje kun je nu niet aanpassen.</p>`}`];
  const i = R.inschatting(data, s, jaar(), vandaag());
  return [h`${kopTitel('Verwachte uitgaven', `/potje/${id}`)}<p class="sub">${s.potje.naam}, ${jaar()}</p>
<form data-form="verwacht" data-id="${id}">
<label class="veld" style="margin-top:20px">${s.config.methode === 'eenmalig' ? 'Nog te verwachten' : 'Nog te verwachten tot en met 31 december'}<span class="bedrag">€ <input name="nog" inputmode="decimal" autocomplete="off" value="${s.config.verwacht == null ? '' : veldgetal(v.nog)}" placeholder="${veldgetal(Math.max(0, s.budget - s.uitgaven))}"></span></label>
<p class="klein" style="margin-top:8px">Laat leeg als je je hele budget verwacht te besteden.</p>
${i ? h`<div class="kaart">${inschattingTekst(i)}<br><button type="button" data-neem="${i.nog}">${eur(i.nog)} invullen</button></div>` : ''}
<div style="margin-top:16px" aria-live="polite">${feit('Uitgegeven', eur(s.uitgaven))}${feit('Totaal verwacht', h`<span data-totaal></span>`)}${feit(`Ten opzichte van budget (${eur(s.budget)})`, h`<span data-ruimte></span>`)}</div>
<div class="duw"></div><p class="fout" role="alert"></p><button class="hoofd">Opslaan</button></form>`, null, () => {
    const f = $('form'), tel = () => {
      const c = lees(f.nog.value), leeg = !f.nog.value.trim(), t = leeg ? Math.max(s.budget, s.uitgaven) : s.uitgaven + c;
      $('[data-totaal]').textContent = c === null ? '' : eur(t);
      $('[data-ruimte]').textContent = c === null ? '' : tovBudget(s.budget - t);
      $('[data-ruimte]').className = t > s.budget ? 'st-aandacht' : '';
    };
    $('[data-neem]')?.addEventListener('click', (e) => { f.nog.value = veldgetal(Number(e.target.dataset.neem)); tel(); });
    f.addEventListener('input', tel); tel();
  }];
}
// Verschil met het budget in het jaaroverzicht, alleen voor potjes waar de verwachting afwijkt.
function afwijkingLijst(o) {
  if (!o.afwijking.length) return '';
  return h`<h2>Verwachte uitgaven en budget</h2>${o.afwijking.map(({ s, totaal, ruimte }) => h`<a class="potje" href="#/potje/${s.potje.id}"><span class="rij"><b>${s.potje.naam}</b><b class="${ruimte < 0 ? 'st-aandacht' : 'st-koers'}">${tovBudget(ruimte)}</b></span><span class="klein">${eur(totaal)} verwacht, budget ${eur(s.budget)}</span></a>`)}
<div class="rij vet" style="padding:11px 0"><span>Samen</span><span class="${o.ruimte < 0 ? 'st-aandacht' : ''}">${tovBudget(o.ruimte)}</span></div>`;
}

// Alle inleg van dit jaar: wat er al in zit en wat er nog komt, met de extra's apart.
function inlegBlok(s) {
  const j = jaar(), id = s.potje.id, extras = R.extrasIn(data, j, vandaag());
  // Een doel met einddatum: de verwachting geldt op die datum, ook als die in een later jaar valt.
  const c = s.config, doel = c.methode === 'eenmalig' && !!c.datum, loopt = doel && !s.gestopt && !dicht() && vandaag() < c.datum && vandaag() <= `${j}-12-31`;
  const wacht = extraVoor(id).filter((x) => !doel || x.status === 'klaar' || `${j}-${R.pad(x.maand)}-01` < c.datum), extra = wacht.reduce((t, x) => t + x.deel, 0);
  const komt = s.gestopt ? [] : R.nogInleg(data, s, j, vandaag()).filter((x) => x[1]), nog = loopt ? s.prognose.saldo - s.saldo : komt.reduce((t, x) => t + x[1], 0);
  const deel = (o) => data.boekingen.filter((b) => b.ontvangst_id === o.id && b.potje_id === id).reduce((t, b) => t + R.cent(b.bedrag), 0);
  // Haalt een extra een achterstand in, dan telt dat deel als inleg. Dan staat hier alleen wat er boven op de maandinleg kwam.
  const geboekt = s.apart !== s.extra ? (s.apart ? [["Extra's", s.apart]] : []) : extras.filter((x) => x.status === 'geboekt').map((x) => [`${x.naam}, ${dag(x.datum)}`, deel(x.ontvangst)]).filter((x) => x[1]);
  const van = komt.length && komt[0][0], tot = komt.length && komt[komt.length - 1][0], later = nog || wacht.length, eind = s.gespaard + nog + extra;
  const periode = loopt ? `tot ${dag(c.datum, R.jaarVan(c.datum) !== j)}` : van === tot ? MND[van - 1] : `${MND[van - 1]} tot en met ${MND[tot - 1]}`;
  return h`<h2>Inleg in ${j}</h2>${feit(s.potje.startdatum > `${j}-01-01` ? `Startsaldo op ${dag(s.potje.startdatum)}` : 'Saldo op 1 januari', heel(s.begin))}${feit('Maandinleg tot nu toe', s.achter ? `${heel(s.inleg - s.apart)} van ${heel(s.gepland)}` : heel(s.inleg - s.apart), s.achter ? 'st-tekort' : '')}${geboekt.map(([k, x]) => feit(k, heel(x)))}
${nog ? feit(`Nog verwacht, ${periode}`, heel(nog), 'dof') : ''}${wacht.map((x) => feit(`${x.naam}, ${x.status === 'klaar' ? 'nog niet geboekt' : `verwacht in ${MND[x.maand - 1]}`}`, heel(x.deel), 'dof'))}
${loopt ? h`${feit(`Verwacht gespaard op ${dag(c.datum, true)}`, heel(eind), eind < s.doel ? 'st-tekort' : '')}${feit('Doel', heel(s.doel))}` : feit(later ? `Totale inleg in ${j}, verwacht` : `Totale inleg in ${j}`, heel(s.inleg + nog + extra))}`;
}

function schermPotje(id) {
  const st = stand(), s = st.alle.get(id);
  if (!s) return [h`${kop('/')}<p style="margin-top:20px">Dit potje bestaat niet in ${jaar()}.</p>`];
  const { config: c, potje: p } = s, open = !dicht() && !s.gestopt, metBlok = open && R.verwachting(s, jaar());
  const meldingen = [];
  if (s.achter) meldingen.push(h`<div class="kaart ${s.achter > s.maand ? 'tekort' : 'aandacht'}"><b>${s.achter > s.maand ? 'Tekort' : 'Aandacht'}: ${eur(s.achter)} in te halen</b>Met extra inleg haal je dit in en verdwijnt de melding.</div>`);
  if (s.uitgeleend) meldingen.push(h`<div class="kaart ${s.uitgeleend > s.maand ? 'tekort' : 'aandacht'}"><b>${s.uitgeleend > s.maand ? 'Tekort' : 'Aandacht'}: ${eur(s.uitgeleend)} aan te vullen</b>${s.leent.map((l) => h`${eur(l.open)} ging op ${dag(l.datum, R.jaarVan(l.datum) !== jaar())} naar ${naarNaam(l.naar)}. `)}Vul je dit aan, dan vervalt de melding${s.leent.some((l) => l.naar) ? ' bij beide potjes' : ''}.${open ? h`<a class="knop hoofd" href="#/boeken?soort=extra&potje=${id}&bedrag=${s.uitgeleend}">${eur(s.uitgeleend)} aanvullen</a>` : ''}</div>`);
  if (s.geleend) meldingen.push(h`<div class="kaart ${s.geleend > s.maand ? 'tekort' : 'aandacht'}"><b>${s.geleend > s.maand ? 'Tekort' : 'Aandacht'}: ${eur(s.geleend)} geleend</b>${s.leende.map((l) => h`${eur(l.open)} kwam op ${dag(l.datum, R.jaarVan(l.datum) !== jaar())} van ${naam(l.van)}. `)}De melding vervalt als dat potje is aangevuld, of als je het terugboekt.</div>`);
  if (s.min) meldingen.unshift(h`<div class="kaart tekort"><b>Negatief saldo van ${eur(s.min)}</b>Vul het aan met extra inleg of boek over vanuit een ander potje.</div>`);
  if (c.methode === 'eenmalig' && !s.gestopt && (s.gehaald || s.verstreken)) meldingen.push(h`<div class="kaart"><b>${s.gehaald ? `Je doel van ${eur(s.doel)} is gehaald` : 'De einddatum is bereikt'}</b>${s.maand ? `De maandinleg van ${eur(s.maand)} loopt door totdat je deze wijzigt.` : 'Er gaat geen maandinleg meer naar dit potje.'}${open ? h`<div class="twee"><a class="knop" href="#/potje/${id}/bewerken">Doel aanpassen</a>${s.maand ? h`<button data-actie="inlegstop" data-id="${id}">Inleg stoppen</button>` : h`<a class="knop" href="#/potje/${id}/stoppen">Potje stoppen</a>`}</div>` : ''}</div>`);
  const soort = { doorlopend: 'Doorlopend', eenmalig: 'Doel met einddatum', jaarlijks: 'Jaarlijks terugkerend' }[c.methode];
  const terug = s.gestopt && R.jaarVan(p.gestopt_op) !== jaar() ? '/archief' : '/';
  const overig = [
    !s.kalender?.uitgaven && !metBlok && feit('Uitgegeven', heel(s.uitgaven)),
    !metBlok && s.budget && c.methode !== 'eenmalig' && s.verwacht !== s.budget && feit('Budget', heel(s.budget)),
    s.overIn && feit('Ontvangen van andere potjes', heel(s.overIn)), s.overUit && feit('Overgeboekt naar andere potjes', heel(s.overUit)),
    s.bank.som && feit('Overgeboekt naar betaalrekening', heel(s.bank.som)), s.bank.terug && feit('Aangevuld vanaf betaalrekening', heel(s.bank.terug)),
    c.datum && feit(c.methode === 'eenmalig' ? 'Klaar op' : 'Grote uitgave rond', dag(c.datum, true))
  ].map((x) => x || '');
  return [h`${kop(terug, 'Terug', open ? h`<a class="tekst" href="#/potje/${id}/bewerken">Bewerken</a>` : '')}
<h1 style="margin-top:12px">${p.naam}</h1><p class="sub">${p.type === 'afschrijving' ? 'Afschrijving' : 'Reservering'}, ${soort.toLowerCase()}, ${heel(s.maand)} per maand</p>
<p class="groot" style="margin-top:16px">${euro(s.saldo)}</p>${bevroren()}${s.gestopt ? h`<div class="kaart neutraal"><b>Gestopt op ${dag(p.gestopt_op, true)}</b>Dit potje staat in het archief.</div>` : meldingen}
${open ? h`<div class="drie" style="margin-top:20px"><a class="knop" href="#/boeken?soort=uitgave&potje=${id}">Uitgave</a><a class="knop" href="#/boeken?soort=extra&potje=${id}">Extra inleg</a><a class="knop" style="padding:0 4px" href="#/boeken?soort=overboeking&potje=${id}">Overboeken</a></div>` : ''}
${s.basis && c.methode !== 'eenmalig' ? balk('Saldo', euro(s.saldo), meter(s), `Gewenste buffer ${heel(s.basis)}`, verschil(s, euro)) : ''}
${kalenderVan(s)}
${inlegBlok(s)}
${maandgrafiek(s)}
${verwachtBlok(s)}
${overig.some(Boolean) ? h`<h2>Overig</h2>${overig}` : ''}
${p.notitie ? h`<p class="sub" data-los style="margin-top:14px">Notitie: ${p.notitie}</p>` : ''}
<h2>Boekingen</h2>${(() => { const b = s.boekingen.filter((x) => R.cent(x.bedrag) || R.cent(x.gepland)); return b.length ? b.map((x) => boekingRegel(x, id)) : h`<p class="sub">Nog geen boekingen in ${jaar()}.</p>`; })()}`];
}

function schermBoeken(q, boekingId) {
  const st = stand(), b = boekingId && data.boekingen.find((x) => x.id === boekingId);
  if (boekingId && (!b || b.soort === 'inleg')) return [h`${kop('/boekingen')}<p>Deze boeking bestaat niet meer.</p>`];
  if (dicht()) return [h`${kop('/')}${bevroren()}`];
  if (st.potjes.length === 0) return [h`${kop('/')}<p style="margin-top:20px">Maak eerst een potje aan.</p>`];
  const w = b ? { soort: b.soort, potje: b.potje_id, naar: b.soort === 'overboeking' ? b.naar_potje_id || 'bank' : null, bedrag: R.cent(b.bedrag), datum: b.datum, notitie: b.notitie } : { soort: q.get('soort') || 'uitgave', potje: q.get('potje'), naar: null, bedrag: Number(q.get('bedrag')) || 0, datum: klem(vandaag()), notitie: '' };
  const terug = b ? '/boekingen' : w.potje ? `/potje/${w.potje}` : '/';
  if (b?.ontvangst_id) return schermExtraBoeken(null, null, b.ontvangst_id);
  const vast = b && [b.potje_id, b.naar_potje_id].some((x) => x && st.alle.get(x)?.gestopt);
  if (vast) return [h`${kop(terug)}<h1 style="margin-top:12px">Boeking</h1><p class="sub" style="margin-top:12px">Deze boeking hoort bij een gestopt potje. Neem dat potje eerst weer in gebruik via het archief.</p>`];
  // Vanuit de details van een potje gaat de boeking altijd over dat potje.
  const eigen = !b && st.potjes.find((s) => s.potje.id === w.potje);
  return [h`${kopTitel(b ? 'Boeking wijzigen' : 'Nieuwe boeking', terug)}
<form data-form="boeking" data-id="${b ? b.id : ''}" data-terug="${terug}"><input type="hidden" name="soort" value="${w.soort}">
<div class="segment">${[['uitgave', 'Uitgave'], ['extra', 'Extra inleg'], ['overboeking', 'Overboeken']].map(([k, t]) => h`<button type="button" data-soort="${k}" aria-pressed="${w.soort === k}">${t}</button>`)}</div>
<label class="veld" style="margin-top:24px">Bedrag<span class="bedrag">€ <input name="bedrag" inputmode="decimal" autocomplete="off" value="${w.bedrag ? veldgetal(w.bedrag) : ''}" placeholder="0"></span></label>
${eigen ? h`<div class="veld"><span data-potlabel>Potje</span><b class="vastpotje">${eigen.potje.naam} (${eur(eigen.saldo)})</b><input type="hidden" name="potje" value="${eigen.potje.id}"></div>` : h`<label class="veld"><span data-potlabel>Potje</span><select name="potje" required><option value="">Kies een potje</option>${potOpties(st, w.potje)}</select></label>`}
<label class="veld" data-naar>Naar<select name="naar"><option value="">Kies een bestemming</option><option value="bank" ${w.naar === 'bank' ? h`selected` : ''}>Mijn betaalrekening</option>${potOpties(st, w.naar, eigen ? eigen.potje.id : undefined)}</select></label>
<div class="twee"><label class="veld">Datum<input type="date" name="datum" required min="${jaarOpenMin()}" max="${jaarOpenMax()}" value="${w.datum}"></label><label class="veld">Notitie<input name="notitie" maxlength="200" placeholder="Optioneel" value="${w.notitie}"></label></div>
<div class="kaart" data-uitleg aria-live="polite"></div>${b || eigen ? '' : h`<a class="knop breed" style="margin-top:12px" data-meer href="#/extra/los">Verdelen over meerdere potjes</a>`}<div class="duw"></div><p class="fout" role="alert"></p>
<button class="hoofd">Opslaan</button>${b ? h`<button type="button" class="gevaar" data-actie="wisboeking" data-id="${b.id}">Boeking verwijderen</button>` : ''}</form>`, null, () => {
    const f = $('form'), ververs = () => {
      const s = f.soort.value, x = st.alle.get(f.potje.value);
      $$('[data-soort]').forEach((k) => k.setAttribute('aria-pressed', k.dataset.soort === s));
      $('[data-naar]').hidden = s !== 'overboeking'; $('[data-naar]').style.display = s === 'overboeking' ? '' : 'none';
      if ($('[data-meer]')) $('[data-meer]').style.display = s === 'extra' ? '' : 'none';
      $('[data-potlabel]').textContent = s === 'overboeking' ? 'Van potje' : 'Potje';
      $('[data-uitleg]').textContent = s === 'uitgave' ? 'Dit bedrag gaat van het potje af. Boek het bedrag ook bij je bank over naar je betaalrekening.'
        : s === 'overboeking' && f.naar.value === 'bank' ? 'Telt niet mee als uitgave. Het potje krijgt een melding tot het bedrag is aangevuld. Boek het bedrag ook bij je bank over.'
        : s === 'overboeking' ? 'Telt niet mee als inleg of uitgave. Beide potjes krijgen een melding tot het bedrag is aangevuld.'
          : x?.uitgeleend ? `Hiermee vul je eerst de ${eur(x.uitgeleend)} aan die naar ${[...new Set(x.leent.map((l) => naarNaam(l.naar)))].join(', ')} ging. Daarna is het extra inleg.`
            : x?.achter ? `Dit potje loopt ${eur(x.achter)} achter. Extra inleg haalt dat in.` : 'Dit bedrag komt boven op je maandinleg.';
    };
    $$('[data-soort]').forEach((k) => k.addEventListener('click', () => { f.soort.value = k.dataset.soort; ververs(); }));
    f.potje.addEventListener('change', ververs); f.naar.addEventListener('change', ververs); ververs();
  }];
}
const jaarOpenMin = () => `${Math.min(...data.jaren.filter((j) => !j.afgesloten).map((j) => j.jaar))}-01-01`;
const jaarOpenMax = () => `${Math.max(...data.jaren.filter((j) => !j.afgesloten).map((j) => j.jaar))}-12-31`;

function schermInleg(periode) {
  const v = periode ? null : R.volgendeInleg(data, vandaag());
  if (!periode && !v) return [h`<h1 style="font-size:22px">Inleg</h1>${inlegkeuze('inleg')}<p class="sub" style="margin-top:12px">Er staat geen nieuwe inleg klaar. Alle maanden van ${laatsteJaar()} zijn geboekt of het jaar is afgesloten.</p>`, 'inleg'];
  const per = periode || v.periode, j = R.jaarVan(per);
  const regels = periode ? data.boekingen.filter((b) => b.soort === 'inleg' && b.periode === per).map((b) => ({ potje: data.potjes.find((p) => p.id === b.potje_id), gepland: R.cent(b.gepland), bedrag: R.cent(b.bedrag) })).sort((a, b) => a.potje.naam.localeCompare(b.potje.naam, 'nl')) : v.regels;
  const vast = dicht(j);
  if (!regels.length) return [h`${kop('/boekingen')}<p style="margin-top:20px">Voor ${maandnaam(per)} ${j} is nog geen inleg geboekt.</p>`];
  return [h`${periode ? kop('/boekingen') : ''}<h1 style="font-size:22px">Inleg ${maandnaam(per)} ${j}</h1>${periode ? '' : inlegkeuze('inleg')}
<p class="sub" style="margin-top:${periode ? 4 : 16}px">${vast ? `${j} is afgesloten.` : periode ? 'Deze inleg is geboekt. Heb je een ander bedrag ingelegd, pas het dan hier aan. Vul 0 in als er niets is ingelegd.' : `Bedragen worden automatisch geboekt op ${dag(v.datum)}. Wijkt een bedrag deze maand af, pas het dan hier aan. Wijzig zo nodig ook je bankopdracht.`}</p>
<form data-form="inleg" data-periode="${per}" data-geboekt="${periode ? 1 : ''}" style="margin-top:0"><h2>Bedrag per potje</h2>${regels.map((r) => h`<label class="regel"><span>${r.potje.naam}<span class="klein af" data-normaal></span></span><input name="${r.potje.id}" data-gepland="${r.gepland}" inputmode="decimal" autocomplete="off" value="${veldgetal(r.bedrag)}" ${vast ? h`disabled` : ''}></label>`)}
<div class="rij" style="margin-top:20px;align-items:baseline"><span class="sub">Totaal</span><b style="font-size:26px" data-totaal></b></div><p class="fout" data-los role="alert"></p>${vast ? '' : h`<button class="hoofd">Bewaren</button>`}</form>`, periode ? null : 'inleg', () => {
    const f = $('form'), tel = () => {
      let t = 0;
      for (const i of $$('input[data-gepland]', f)) { const c = lees(i.value), g = Number(i.dataset.gepland); t += c || 0; $('[data-normaal]', i.parentElement).textContent = c !== g ? `Gepland ${eur(g)}` : ''; }
      $('[data-totaal]').textContent = eur(t);
    };
    f.addEventListener('input', tel); tel();
  }];
}

// ---------- extra's ----------
const inlegkeuze = (a) => h`<div class="segment twee-keus" role="group" aria-label="Soort inleg"><a href="#/inleg" ${a === 'inleg' ? h`aria-current="page"` : ''}>Maandinleg</a><a href="#/extras" ${a === 'extras' ? h`aria-current="page"` : ''}>Extra's</a></div>`;
// Extra's waarvan de maand is aangebroken, in alle open jaren.
const klaarstaand = () => jarenOp().filter((j) => !j.afgesloten).flatMap((j) => R.extrasIn(data, j.jaar, vandaag()).filter((x) => x.status === 'klaar').map((x) => ({ ...x, jaar: j.jaar })));
const extraVoor = (id) => R.extrasIn(data, jaar(), vandaag()).filter((x) => x.verdeling).map((x) => ({ ...x, deel: R.naarPotje(x.verdeling, id) })).filter((x) => x.deel > 0);
const verdeeltekst = (v) => [...v.regels.map((r) => [r.id, r.bedrag]), [v.rest, v.over]].filter((r) => r[1] > 0).map(([id, c]) => `${naam(id)} ${eur(c)}`).join(', ');
const ontvangstVerdeling = (o) => ({ regels: data.boekingen.filter((b) => b.ontvangst_id === o.id).map((b) => ({ id: b.potje_id, bedrag: R.cent(b.bedrag) })), rest: '', over: 0 });

function schermExtras() {
  const j = jaar(), rij = R.extrasIn(data, j, vandaag()), som = (s) => rij.filter((x) => s.includes(x.status)).reduce((t, x) => t + x.bedrag, 0), open = !dicht();
  const STAND = { verwacht: 'Verwacht', klaar: 'Klaar om te boeken', geboekt: 'Geboekt', overgeslagen: 'Overgeslagen' };
  const later = data.extras.filter((e) => e.vanaf_jaar > j && !rij.some((x) => x.extra?.id === e.id));
  const blok = (x) => h`<div class="extra ${x.status}"><div class="rij vet"><span>${x.naam}</span><span>${x.status === 'overgeslagen' ? '' : eur(x.bedrag)}</span></div>
<div class="rij klein"><span>${x.datum && x.status === 'geboekt' ? dag(x.datum) : Maand(x.maand)}${x.extra?.jaarlijks ? ', elk jaar' : ''}</span><b class="${x.status === 'klaar' ? 'st-aandacht' : x.status === 'geboekt' ? 'st-koers' : ''}">${STAND[x.status]}</b></div>
${x.status === 'overgeslagen' ? '' : h`<p class="klein">${verdeeltekst(x.verdeling || ontvangstVerdeling(x.ontvangst))}</p>`}
${open ? h`<div class="twee">${x.extra ? h`<a class="knop licht" href="#/extra/${x.extra.id}/bewerken">Plan wijzigen</a>` : ''}${x.verdeling ? h`<a class="knop ${x.status === 'klaar' ? 'vol' : ''}" href="#/extra/${x.id}/boeken/${j}">Boeken</a>` : h`<a class="knop licht" href="#/ontvangst/${x.ontvangst.id}">${x.status === 'overgeslagen' ? 'Alsnog boeken' : 'Boeking wijzigen'}</a>`}</div>` : ''}</div>`;
  return [h`<h1 style="font-size:22px">Extra's ${j}</h1>${inlegkeuze('extras')}${bevroren()}
<div class="twee cijfers"><div><span class="klein">Nog verwacht</span><b>${eur(som(['verwacht', 'klaar']))}</b></div><div><span class="klein">Geboekt</span><b>${eur(som(['geboekt']))}</b></div></div>
${rij.length ? h`<h2>Gepland en geboekt</h2>${rij.map(blok)}` : h`<p class="sub" style="margin-top:20px">Nog geen extra's in ${j}. Denk aan vakantiegeld of een 13e maand.</p>`}
${later.length ? h`<h2>Later</h2>${later.map((e) => h`<a class="boeking" href="#/extra/${e.id}/bewerken"><span><b>${e.naam}</b><span class="klein">Vanaf ${MND[e.maand - 1]} ${e.vanaf_jaar}</span></span><span>${eur(R.cent(e.bedrag))}</span></a>`)}` : ''}
${open ? h`<div class="twee" data-los data-links style="margin-top:20px"><a class="knop" href="#/extra/nieuw">Extra plannen</a><a class="knop" href="#/extra/los">Losse extra</a></div>` : ''}`, 'inleg'];
}

// De verdeling: vaste bedragen per potje en één potje dat de rest krijgt. Gelijk bij plannen en boeken.
const bestemmingen = (gekozen) => h`<option value="">Kies een potje</option>${potOpties(stand(laatsteJaar()), gekozen)}`;
const verdeelregel = (r = {}) => h`<div class="verdeel" data-regel><select data-pot aria-label="Potje">${bestemmingen(r.id)}</select><input data-deel aria-label="Bedrag" inputmode="decimal" autocomplete="off" placeholder="0" value="${r.bedrag ? veldgetal(r.bedrag) : ''}"><button type="button" class="licht icoon" data-weg aria-label="Regel verwijderen"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>`;
const verdeelblok = (v) => h`<fieldset><legend>Verdeling (€)</legend><div data-regels>${v.regels.map(verdeelregel)}</div><button type="button" class="breed licht" style="margin-top:10px" data-erbij>Potje toevoegen</button>
<div class="verdeel rest"><label>Rest naar<select data-rest>${bestemmingen(v.rest)}</select></label><b data-over aria-live="polite"></b></div></fieldset>`;
const leesVerdeling = (f) => $$('[data-regel]', f).map((r) => ({ id: $('[data-pot]', r).value, tekst: $('[data-deel]', r).value }));
function volgVerdeling(f) {
  const tel = () => {
    const t = lees(f.bedrag.value), over = leesVerdeling(f).reduce((s, r) => s - (lees(r.tekst) || 0), t || 0), el = $('[data-over]', f);
    el.textContent = eur(over); el.classList.toggle('st-tekort', over < 0);
    if (over >= 0 && $('.fout', f).dataset.som) { $('.fout', f).textContent = ''; $('.fout', f).dataset.som = ''; }
  };
  $('[data-erbij]', f).addEventListener('click', () => { $('[data-regels]', f).insertAdjacentHTML('beforeend', verdeelregel().s); $('[data-regel]:last-child [data-pot]', f).focus(); });
  f.addEventListener('click', (e) => { const k = e.target.closest('[data-weg]'); if (k) { k.parentElement.remove(); tel(); } });
  f.addEventListener('input', tel); tel();
}
// Controleert de verdeling en geeft vaste regels, rest en het bedrag voor de rest, in centen.
function eisVerdeling(f, totaal) {
  const regels = leesVerdeling(f).filter((r) => r.id || r.tekst.trim()).map((r) => { if (!r.id) throw new Error('Kies bij elk bedrag een potje.'); return { id: r.id, bedrag: eis(r.tekst, naam(r.id)) }; }).filter((r) => r.bedrag);
  const rest = $('[data-rest]', f).value, ids = [...regels.map((r) => r.id), rest];
  if (!rest) throw new Error('Kies het potje dat de rest krijgt.');
  const dubbel = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dubbel) throw new Error(`${naam(dubbel)} staat twee keer in de verdeling.`);
  const over = totaal - regels.reduce((t, r) => t + r.bedrag, 0);
  if (over < 0) { $('.fout', f).dataset.som = 1; throw new Error(`De verdeling is ${eur(-over)} hoger dan het bedrag.`); }
  return { regels, rest, over };
}

function schermExtraPlan(id) {
  const e = id && data.extras.find((x) => x.id === id), j = laatsteJaar();
  if (id && !e) return [h`${kop('/extras')}<p style="margin-top:20px">Deze extra bestaat niet meer.</p>`];
  if (dicht()) return [h`${kop('/extras')}${bevroren()}`];
  const w = e || { naam: '', maand: 5, bedrag: 0, jaarlijks: true }, v = e ? R.verdeling(data, e) : { regels: [{}], rest: '' };
  return [h`${kopTitel(e ? 'Plan wijzigen' : 'Extra plannen', '/extras')}
<form data-form="extraplan" data-id="${e ? e.id : ''}">
<label class="veld">Naam<input name="naam" required maxlength="60" autocomplete="off" placeholder="Bijvoorbeeld vakantiegeld" value="${w.naam}"></label>
<div class="twee"><label class="veld">Maand<select name="maand">${MND.map((m, i) => h`<option value="${i + 1}" ${i + 1 === w.maand ? h`selected` : ''}>${Maand(i + 1)}</option>`)}</select></label><label class="veld">Herhaling<select name="herhaling"><option value="jaar">Elk jaar</option><option value="keer" ${w.jaarlijks ? '' : h`selected`}>Eenmalig</option></select></label></div>
<label class="veld">Te verdelen bedrag (€)<input name="bedrag" inputmode="decimal" autocomplete="off" placeholder="0" value="${w.bedrag ? veldgetal(R.cent(w.bedrag)) : ''}"></label>
${e && v.vervallen ? h`<div class="kaart aandacht">Een potje uit dit plan is gestopt. Controleer de verdeling.</div>` : ''}
${verdeelblok(v)}
<p class="klein" style="margin-top:12px" data-vanaf></p>
<div class="duw"></div><p class="fout" role="alert"></p><button class="hoofd">Opslaan</button>${e ? h`<button type="button" class="gevaar" data-actie="wisextra" data-id="${e.id}">Plan verwijderen</button>` : ''}</form>`, null, () => {
    const f = $('form'); volgVerdeling(f);
    const t = () => { $('[data-vanaf]').textContent = e ? 'De wijziging geldt voor ontvangsten die nog niet geboekt zijn.' : `${f.herhaling.value === 'jaar' ? 'Voor het eerst in' : 'Verwacht in'} ${MND[f.maand.value - 1]} ${vanafJaar(Number(f.maand.value))}.`; };
    f.addEventListener('input', t); t();
  }];
}
// Is de maand dit jaar al voorbij, dan begint het plan volgend jaar.
const vanafJaar = (maand) => { const nu = R.jaarVan(vandaag()), j = Math.max(nu, Math.min(...data.jaren.filter((x) => !x.afgesloten).map((x) => x.jaar))); return j === nu && maand < Number(vandaag().slice(5, 7)) ? j + 1 : j; };

function schermExtraBoeken(id, j, ontvangstId) {
  const o = ontvangstId ? data.ontvangsten.find((x) => x.id === ontvangstId) : null, e = o ? data.extras.find((x) => x.id === o.extra_id) : id && data.extras.find((x) => x.id === id);
  if ((ontvangstId && !o) || (id && !e)) return [h`${kop('/extras')}<p style="margin-top:20px">Deze extra bestaat niet meer.</p>`];
  if (dicht(o ? o.jaar : j || jaar())) return [h`${kop('/extras')}<p style="margin-top:20px">${o ? o.jaar : j || jaar()} is afgesloten.</p>`];
  const eerder = id && data.ontvangsten.find((x) => x.extra_id === id && x.jaar === j);
  if (eerder) return schermExtraBoeken(null, null, eerder.id);
  const geboekt = o && !o.overgeslagen;
  if (geboekt && data.boekingen.some((b) => b.ontvangst_id === o.id && data.potjes.find((p) => p.id === b.potje_id)?.gestopt_op)) return [h`${kop('/extras')}<h1 style="margin-top:12px">${o.naam}</h1><p class="sub" style="margin-top:12px">Een van de potjes in deze boeking is gestopt. Neem dat potje eerst weer in gebruik via het archief.</p>`];
  const v = geboekt ? herleid(o, e) : e ? R.verdeling(data, e) : { regels: [{}], rest: '', totaal: 0 };
  const jr = o ? o.jaar : j || null, datum = geboekt ? o.datum : vandaag() < jaarOpenMin() ? jaarOpenMin() : vandaag() > jaarOpenMax() ? jaarOpenMax() : vandaag();
  return [h`${kopTitel(geboekt ? 'Boeking wijzigen' : e ? `${e.naam} ontvangen?` : 'Losse extra', '/extras')}
<form data-form="extraboek" data-id="${o ? o.id : ''}" data-extra="${e ? e.id : ''}" data-jaar="${jr || ''}">
${e && !geboekt ? h`<input type="hidden" name="naam" value="${e.naam}">` : h`<label class="veld">Naam<input name="naam" required maxlength="60" autocomplete="off" placeholder="Bijvoorbeeld cao-uitkering" value="${o ? o.naam : ''}"></label>`}
<label class="veld" style="margin-top:20px">Te verdelen<span class="bedrag">€ <input name="bedrag" inputmode="decimal" autocomplete="off" placeholder="0" value="${v.totaal ? veldgetal(v.totaal) : ''}"></span></label>
<label class="veld">Datum<input type="date" name="datum" required min="${jaarOpenMin()}" max="${jaarOpenMax()}" value="${datum}"></label>
${v.vervallen ? h`<div class="kaart aandacht">Een potje uit dit plan is gestopt. Controleer de verdeling.</div>` : ''}
${verdeelblok(v)}
<div class="duw"></div><p class="fout" role="alert"></p><button class="hoofd">${geboekt ? 'Opslaan' : 'Alles boeken'}</button>
${geboekt ? h`<button type="button" class="gevaar" data-actie="wisontvangst" data-id="${o.id}">Boeking verwijderen</button>` : e && !o ? h`<button type="button" class="gevaar" data-actie="slaover" data-id="${e.id}" data-jaar="${j}">In ${j} overslaan</button>` : ''}</form>`, null, () => volgVerdeling($('form'))];
}
// Zet een geboekte ontvangst terug in het formulier, met dezelfde bestemming voor de rest.
function herleid(o, e) {
  return { regels: ontvangstVerdeling(o).regels.filter((r) => r.id !== o.rest), rest: o.rest, totaal: R.cent(o.bedrag) };
}

// Extra's in het jaaroverzicht, los van de maandinleg. Wat nog verwacht wordt, is lichter.
function extrasGrafiek(rij) {
  const r = rij.filter((x) => x.status !== 'overgeslagen');
  if (!r.length) return '';
  const top = Math.max(1, ...r.map((x) => x.bedrag)), b = (c) => Math.round(c / top * 1000) / 10;
  return h`<h2>Extra's</h2><p class="legenda"><span><i style="background:#185fa5"></i>Geboekt</span>${r.some((x) => x.verdeling) ? h`<span><i class="licht-vak"></i>Nog verwacht</span>` : ''}</p>
${r.map((x) => h`<a class="potje" href="#/extras"><span class="rij"><b>${x.naam}</b><span class="klein">${x.verdeling ? `verwacht in ${MND[x.maand - 1]} ` : `${dag(x.datum)} `}<b class="${x.verdeling ? '' : 'inkt'}">${eur(x.bedrag)}</b></span></span><span class="extrabalk ${x.verdeling ? 'verwacht' : ''}"><i style="width:${b(x.bedrag)}%"></i></span></a>`)}`;
}

function schermBoekingen() {
  const j = jaar(), per = `${j}-`, f = bfilter;
  let rij = data.boekingen.filter((b) => b.datum.startsWith(per) && (!f.potje || b.potje_id === f.potje || b.naar_potje_id === f.potje) && (!f.soort || b.soort === f.soort));
  const maanden = new Map();
  for (const b of rij.sort((a, b) => b.datum.localeCompare(a.datum) || String(b.created_at).localeCompare(String(a.created_at)))) {
    const m = b.datum.slice(0, 7); if (!maanden.has(m)) maanden.set(m, []);
    maanden.get(m).push(b);
  }
  const maand = ([m, bs]) => {
    const inleg = bs.filter((b) => b.soort === 'inleg'), uit = [], ontv = new Set(); let gehad = false;
    for (const b of bs) {
      const o = !f.potje && b.ontvangst_id && data.ontvangsten.find((x) => x.id === b.ontvangst_id);
      if (o) {
        if (ontv.has(o.id)) continue; ontv.add(o.id);
        const deel = data.boekingen.filter((x) => x.ontvangst_id === o.id), som = deel.reduce((t, x) => t + R.cent(x.bedrag), 0);
        const binnen = h`<span><b>${o.naam}</b><span class="klein">${dag(o.datum)}, ${deel.map((x) => `${naam(x.potje_id)} ${euro(R.cent(x.bedrag))}`).join(', ')}</span></span><span class="st-koers">+ ${euro(som)}</span>`;
        uit.push(dicht() ? h`<div class="boeking">${binnen}</div>` : h`<a class="boeking" href="#/ontvangst/${o.id}">${binnen}</a>`); continue;
      }
      if (b.soort !== 'inleg') { uit.push(boekingRegel(b, f.potje || undefined)); continue; }
      if (f.potje) { if (R.cent(b.bedrag) || R.cent(b.gepland)) uit.push(boekingRegel(b, f.potje)); continue; }
      if (gehad) continue; gehad = true;
      const som = inleg.reduce((t, x) => t + R.cent(x.bedrag), 0), anders = inleg.filter((x) => R.cent(x.bedrag) !== R.cent(x.gepland));
      const tekst = anders.length ? anders.map((x) => `${naam(x.potje_id)} ${euro(R.cent(x.bedrag))} van ${euro(R.cent(x.gepland))}`).join(', ') : 'volgens plan';
      uit.push(h`<a class="boeking" href="#/inleg/${b.periode}"><span><b>Maandinleg</b><span class="klein">${dag(b.datum)}, ${tekst}</span></span><span class="st-koers">+ ${euro(som)}</span></a>`);
    }
    return uit.length ? h`<h2>${maandnaam(m)[0].toUpperCase() + maandnaam(m).slice(1)} ${m.slice(0, 4)}</h2>${uit}` : '';
  };
  const potjes = [...stand().alle.values()].map((s) => s.potje).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  const opt = (w, t, g) => h`<option value="${w}" ${w === g ? h`selected` : ''}>${t}</option>`;
  return [h`<h1 style="font-size:22px">Boekingen ${j}</h1>${bevroren()}<div class="twee"><select data-bf="potje" aria-label="Filter op potje">${opt('', 'Alle potjes', f.potje)}${potjes.map((p) => opt(p.id, p.naam, f.potje))}</select><select data-bf="soort" aria-label="Filter op soort">${[['', 'Alle soorten'], ['inleg', 'Maandinleg'], ['extra', 'Extra inleg'], ['uitgave', 'Uitgave'], ['overboeking', 'Overboeking']].map(([w, t]) => opt(w, t, f.soort))}</select></div>
${maanden.size ? [...maanden].map(maand) : h`<p class="sub" style="margin-top:24px">Geen boekingen gevonden.</p>`}${maanden.size && !dicht() ? h`<p class="sub" style="margin-top:16px">Tik op een boeking om hem te wijzigen of te verwijderen.</p>` : ''}`, 'boekingen'];
}

const heeftVerwacht = () => db.demo || !data.potje_jaar.length || 'verwacht' in data.potje_jaar[0];
function schermBewerken(id) {
  const nieuw = !id, st = stand(), s = nieuw ? null : st.alle.get(id);
  if (dicht() || (!nieuw && (!s || s.gestopt))) return [h`${kop('/')}${bevroren() || h`<p>Dit potje kun je nu niet bewerken.</p>`}`];
  const p = s?.potje || { naam: '', type: 'reservering', notitie: '', startsaldo: 0, startdatum: klem(vandaag()) };
  const c = s?.config || { methode: 'doorlopend', maandbedrag: 0, jaarbedrag: 0, streefbedrag: 0, doelbedrag: 0, datum: null };
  const startVast = !nieuw && dicht(R.jaarVan(p.startdatum));
  const v = (n) => n ? veldgetal(R.cent(n)) : '';
  return [h`${kopTitel(nieuw ? 'Nieuw potje' : 'Potje bewerken', nieuw ? '/' : `/potje/${id}`)}
<form data-form="potje" data-id="${id || ''}">
<label class="veld">Naam<input name="naam" required maxlength="80" autocomplete="off" value="${p.naam}"></label>
<label class="veld">Type<select name="type"><option value="reservering">Reservering</option><option value="afschrijving" ${p.type === 'afschrijving' ? h`selected` : ''}>Afschrijving</option></select></label>
<fieldset><legend>Hoe spaar je?</legend><div class="keuzes">${[['doorlopend', 'Doorlopend', 'Het hele jaar, zonder vaste datum'], ['eenmalig', 'Doel met einddatum', 'Sparen tot een datum, bijvoorbeeld van maart tot en met september'], ['jaarlijks', 'Jaarlijks terugkerend', 'Het hele jaar, met een grote uitgave rond een datum']].map(([w, t, u]) => h`<label><input type="radio" name="methode" value="${w}" ${c.methode === w ? h`checked` : ''}><span><b>${t}</b><span class="klein" style="display:block">${u}</span></span></label>`)}</div></fieldset>
<div class="twee"><label class="veld" data-doel>Doelbedrag (€)<input name="doel" inputmode="decimal" autocomplete="off" value="${v(c.doelbedrag)}" placeholder="0"></label><label class="veld" data-datum><span data-datumlabel>Klaar op</span><input type="date" name="datum" value="${c.datum || ''}"></label></div>
<fieldset><legend>Inleg in ${jaar()}</legend><div class="twee" style="margin-top:0"><label class="veld">Per maand (€)<input name="maand" inputmode="decimal" autocomplete="off" value="${v(c.maandbedrag)}" placeholder="0"></label><label class="veld">Per jaar (€)<input name="jaar" inputmode="decimal" autocomplete="off" value="${v(c.jaarbedrag)}" placeholder="0"></label></div></fieldset>
<p class="sub" style="margin-top:8px" data-som aria-live="polite"></p>
<div class="kaart" data-prognose></div>
<div class="twee"><label class="veld" data-streef>Gewenste buffer (€)<input name="streef" inputmode="decimal" autocomplete="off" value="${v(c.streefbedrag)}" placeholder="Geen"></label><label class="veld">Startsaldo (€)<input name="start" inputmode="decimal" autocomplete="off" value="${v(p.startsaldo)}" placeholder="0" ${startVast ? h`disabled` : ''}></label></div>
<div data-verwacht>${heeftVerwacht() ? h`<label class="veld">Verwachte uitgaven in ${jaar()} (€)<input name="verwacht" inputmode="decimal" autocomplete="off" value="${c.verwacht == null ? '' : veldgetal(R.cent(c.verwacht))}" placeholder="Gelijk aan je budget"></label><p class="klein" style="margin-top:8px">Laat leeg als je je hele budget verwacht te besteden.</p>` : h`<p class="klein" style="margin-top:12px">Verwachte uitgaven instellen kan zodra database-v0.4.sql is uitgevoerd in Supabase.</p>`}</div>
${nieuw ? h`<label class="veld">Startdatum<input type="date" name="startdatum" required min="${jaar()}-01-01" max="${jaar()}-12-31" value="${p.startdatum}"></label>` : h`<p class="klein" style="margin-top:8px">Startsaldo geldt op ${dag(p.startdatum, true)}. De gewenste buffer is het bedrag dat je beschikbaar wilt houden voor uitgaven die eerder komen dan de inleg.</p>`}
<label class="veld">Notitie<textarea name="notitie" maxlength="500">${p.notitie}</textarea></label>
${nieuw ? '' : h`<p class="klein" style="margin-top:12px">Wijzig je het maandbedrag, dan geldt dat vanaf de volgende inleg. Wijzig je het jaarbedrag, dan wordt het resterende bedrag verdeeld over de maanden die nog komen. Geboekte inleg verandert niet.</p>`}
<div class="duw"></div><p class="fout" role="alert"></p><button class="hoofd">Opslaan</button>${nieuw ? '' : h`<a class="knop gevaar" href="#/potje/${id}/stoppen">Stoppen met dit potje</a>`}</form>`, null, () => {
    const f = $('form');
    const al = s ? s.gepland : 0;
    const over = () => R.restant(data, nieuw ? { id: '', inleg_vanaf: f.startdatum.value || '9999', gestopt_op: null } : p, jaar());
    const plannen = nieuw ? [] : data.inleg_plan.filter((x) => x.potje_id === id && x.periode.startsWith(`${jaar()}-`) && !data.boekingen.some((b) => b.potje_id === id && b.periode === x.periode));
    const uitleg = (mc, jc) => {
      const n = over(), j = jaar(), volgend = data.jaren.some((x) => x.jaar === j + 1) ? '' : ` Vanaf ${j + 1}: ${eur(jc)} per jaar, ${eur(R.gewoneMaand(mc, jc))} per maand.`;
      if (f.dataset.bron === 'jaar' && jc < al) return `Voor ${j} is al ${eur(al)} gepland. Een lager jaarbedrag is daardoor niet mogelijk. Verlaag in plaats daarvan het maandbedrag.`;
      const los = plannen.map((x) => ` De inleg van ${maandnaam(x.periode)} is apart ingesteld op ${eur(R.cent(x.bedrag))}.`).join('');
      if (!al && n === 12) return `${eur(mc)} per maand is ${eur(jc)} per jaar.${los}`;
      if (!n) return `Alle inleg voor ${j} is geboekt.${volgend}`;
      return `Totaal in ${j}: ${eur(R.jaarplan(al, n, mc, jc))}. ${al ? `Tot nu toe ${eur(al)} en nog` : 'Dat is'} ${n} keer ${eur(mc)}.${volgend}${los}`;
    };
    const toon = (sel, aan) => { $(sel).style.display = aan ? '' : 'none'; };
    const ververs = () => {
      const m = f.methode.value, mc = lees(f.maand.value), jc = lees(f.jaar.value), doel = lees(f.doel.value) || 0;
      toon('[data-verwacht]', f.type.value !== 'afschrijving'); toon('[data-doel]', m === 'eenmalig'); toon('[data-datum]', m !== 'doorlopend');
      $('[data-doel]').parentElement.style.display = m === 'doorlopend' ? 'none' : '';
      $('[data-datumlabel]').textContent = m === 'eenmalig' ? 'Klaar op' : 'Grote uitgave rond';
      $('[data-som]').textContent = mc === null || jc === null ? 'Vul een geldig bedrag in, bijvoorbeeld 12,50.' : uitleg(mc, jc);
      let t = '';
      if (m === 'eenmalig' && f.datum.value && doel && mc !== null) {
        const b = s || { potje: { id: '', inleg_vanaf: f.startdatum?.value || '' }, saldo: 0 }, start = lees(f.start.value) || 0;
        const saldo = b.saldo - (s ? R.cent(p.startsaldo) : 0) + start;
        const pr = R.prognose(data, { ...b, saldo, doel }, jaar(), vandaag(), mc, f.datum.value);
        t = `Op ${dag(f.datum.value, true)} staat er naar verwachting ${eur(pr.saldo)}. ` + (pr.saldo >= doel ? 'Daarmee haal je je doel.' : pr.keer ? `Dat is ${eur(doel - pr.saldo)} te weinig. Vanaf ${eur(pr.nodig)} per maand haal je het.` : 'Er komt geen maandinleg meer voor die datum.');
      }
      $('[data-prognose]').textContent = t; toon('[data-prognose]', t);
    };
    // Maandbedrag wijzigen: geldt vanaf nu. Jaarbedrag wijzigen: dit jaar op dat bedrag uitkomen.
    const uitJaar = () => { const x = lees(f.jaar.value); if (x !== null) { const y = R.maandUitJaar(x, al, over()); f.maand.value = y ? veldgetal(y) : ''; } };
    f.maand.addEventListener('input', () => { f.dataset.bron = 'maand'; const x = lees(f.maand.value); if (x !== null) f.jaar.value = x ? veldgetal(x * 12) : ''; });
    f.jaar.addEventListener('input', () => { f.dataset.bron = 'jaar'; uitJaar(); });
    f.startdatum?.addEventListener('input', () => { if (f.dataset.bron === 'jaar') uitJaar(); });
    f.addEventListener('input', ververs); ververs();
  }];
}

function schermStoppen(id) {
  const st = stand(laatsteJaar()), s = st.alle.get(id), l = laatsteJaar();
  const terug = `/potje/${id}`;
  if (!s || s.gestopt || dicht(l)) return [h`${kop('/')}<p style="margin-top:20px">Dit potje kun je nu niet stoppen.</p>`];
  const inPlan = data.extras.filter((e) => e.rest === id || e.verdeling.some((r) => r.id === id));
  const leeg = s.saldo === 0, geen = !data.boekingen.some((b) => b.potje_id === id || b.naar_potje_id === id);
  return [h`${kop(terug, 'Annuleren')}<h1 style="margin-top:12px">Stoppen met ${s.potje.naam}</h1><p class="groot" style="margin-top:16px">${eur(s.saldo)}</p>
${leeg ? h`<div class="kaart"><b>Het potje is leeg</b>Na het stoppen krijgt het geen maandinleg meer. Dit jaar blijft het onderaan je overzicht staan. Daarna vind je het terug in het archief.</div><p class="fout" role="alert"></p><button class="hoofd" data-actie="stop" data-id="${id}">Stoppen met dit potje</button>`
    : s.saldo < 0 ? h`<div class="kaart tekort"><b>Dit potje heeft een negatief saldo</b>Vul het eerst aan tot € 0. Daarna kun je stoppen.</div><a class="knop hoofd" style="margin-top:20px" href="#/boeken?soort=extra&potje=${id}&bedrag=${-s.saldo}">${eur(-s.saldo)} aanvullen</a>`
      : h`<h2>Maak het potje eerst leeg</h2><form data-form="leeg" data-id="${id}"><label class="veld">Resterende ${eur(s.saldo)} naar<select name="naar"><option value="">Mijn betaalrekening</option>${st.potjes.filter((x) => x.potje.id !== id).sort((a, b) => a.potje.naam.localeCompare(b.potje.naam, 'nl')).map((x) => h`<option value="${x.potje.id}">${x.potje.naam}</option>`)}</select></label><p class="sub" style="margin-top:10px">Naar een ander potje is dit een overboeking zonder melding: er hoeft niets te worden aangevuld. Naar je betaalrekening telt het als uitgave.</p><p class="fout" role="alert"></p><button class="hoofd">${eur(s.saldo)} overboeken</button></form>`}
${inPlan.length ? h`<p class="sub" data-los style="margin-top:16px">Dit potje staat in het verdeelplan van ${inPlan.map((e) => e.naam).join(' en ')}. Controleer na het stoppen de verdeling bij Inleg, Extra's.</p>` : ''}
${geen ? h`<button class="gevaar" data-actie="wispotje" data-id="${id}">Potje verwijderen</button>` : ''}`];
}

function schermInstellingen() {
  const s = data.instellingen, j = jarenOp().reverse(), nu = R.jaarVan(vandaag()), l = laatsteJaar();
  return [h`${kop('/')}<h1 style="margin-top:12px">Instellingen</h1>
<label class="veld" style="margin-top:24px">Jaar in beeld<select data-inst="jaar">${j.map((x) => h`<option ${x.jaar === jaar() ? h`selected` : ''}>${x.jaar}</option>`)}</select></label>
<label class="veld">Vaste dag voor de maandinleg<select data-inst="dag">${Array.from({ length: 28 }, (_, i) => i + 1).concat(31).map((d) => h`<option value="${d}" ${d === s.stortdag ? h`selected` : ''}>${d === 31 ? 'Laatste dag van de maand' : `${d}e van de maand`}</option>`)}</select></label>
<p class="sub" style="margin-top:8px">Geldt vanaf de volgende inleg. Wat al geboekt is, verandert niet.</p>
${db.demo ? '' : h`<h2>Melding</h2><div data-melding><p class="sub">Laden…</p></div>`}
<h2>Jaren</h2>${j.map((x) => h`<div class="regel" style="padding:8px 0"><span><b style="font-size:17px">${x.jaar}</b><span class="klein">${x.afgesloten ? 'Afgesloten, alleen bekijken' : 'Open'}</span></span><button data-actie="jaar" data-jaar="${x.jaar}">${x.afgesloten ? 'Heropenen' : 'Afsluiten'}</button></div>`)}
${nu >= l ? h`<a class="knop breed" style="margin-top:12px" href="#/nieuwjaar">${l + 1} starten</a>` : ''}
<p class="sub" style="margin-top:12px">Een afgesloten jaar kun je bekijken, maar niet wijzigen. Pas je een heropend jaar aan, dan schuiven de startsaldi van het volgende jaar mee.</p>
<h2>Overig</h2><a class="boeking" href="#/archief"><b>Archief met gestopte potjes</b></a><button class="boeking" data-actie="kopie"><b>Reservekopie downloaden</b></button><button class="boeking" data-actie="terugzetten"><b>Reservekopie terugzetten</b></button><button class="boeking" data-actie="uit"><b>${db.demo ? 'Stoppen met oefenen' : 'Uitloggen'}</b></button>
<input type="file" accept=".json,application/json" data-bestand data-los hidden><p class="klein" data-los style="margin-top:20px">Spaarpotjes ${VERSIE}</p>`, null, () => { if (!db.demo) toonMelding(); }];
}
async function toonMelding(fout = '') {
  const s = await M.staat().catch(() => 'kan-niet'), el = $('[data-melding]');
  if (!el) return;
  const uitleg = 'Om 8.00 uur op de vaste inlegdag krijg je bericht dat de inleg is geboekt.';
  el.innerHTML = h`${s === 'kan-niet' ? h`<p class="sub">Deze browser ondersteunt geen meldingen.</p>`
    : s === 'geblokkeerd' ? h`<p class="sub">Meldingen zijn geblokkeerd voor deze site. Sta ze toe bij de site-instellingen van je browser en open de app opnieuw.</p>`
      : s === 'aan' ? h`<p class="sub">Aan op dit apparaat. ${uitleg}</p><div class="twee" style="grid-template-columns:1.7fr 1fr"><button data-actie="meldtest">Testmelding sturen</button><button data-actie="melduit">Uitzetten</button></div>`
        : h`<p class="sub">${uitleg}</p><button class="breed" style="margin-top:12px" data-actie="meldaan">Meldingen aanzetten</button>`}<p class="fout" role="alert">${fout}</p>`.s;
}
async function meld(werk, klaar) {
  if (bezig) return;
  bezig = true;
  const f = $('[data-melding] .fout'); if (f) f.textContent = 'Een moment…';
  $$('[data-melding] button').forEach((b) => { b.disabled = true; });
  let fout = '';
  try { await werk(db); toast(klaar); } catch (e) { console.error(e); fout = foutTekst(e); } finally { bezig = false; }
  await toonMelding(fout);
}

function schermArchief() {
  const p = data.potjes.filter((x) => x.gestopt_op).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  return [h`${kop('/instellingen')}<h1 style="margin:12px 0">Archief</h1>${p.length ? h`<h2>Gestopte potjes</h2>${p.map((x) => h`<div class="regel" style="padding:8px 0"><button data-actie="bekijk" data-id="${x.id}" style="border:0;padding:0;text-align:left;justify-content:flex-start;flex-grow:1"><span><b>${x.naam}</b><span class="klein">Gestopt op ${dag(x.gestopt_op, true)}</span></span></button><button data-actie="hergebruik" data-id="${x.id}">Activeren</button></div>`)}` : h`<p class="sub">Nog geen gestopte potjes.</p>`}`];
}

function schermNieuwJaar() {
  const l = laatsteJaar(), n = l + 1, st = stand(l), rij = [...st.potjes].sort((a, b) => a.potje.naam.localeCompare(b.potje.naam, 'nl'));
  if (R.jaarVan(vandaag()) < l) return [h`${kop('/instellingen')}<p style="margin-top:20px">${n} starten kan vanaf 1 januari ${l}.</p>`];
  return [h`<div class="balk"><h1 style="font-size:20px">Naar ${n}</h1><a class="tekst" data-annuleer href="#/">Later</a></div><p class="sub">Je eindsaldi worden de startsaldi van ${n}. Controleer de jaarbedragen. ${l} blijft open tot je het afsluit.</p>
${st.leningen.length ? h`<div class="kaart aandacht"><b>${st.leningen.length === 1 ? '1 melding gaat' : `${st.leningen.length} meldingen gaan`} mee</b>${st.leningen.map((x) => h`${naam(x.van)}: ${eur(x.open)} aan te vullen, ${x.naar ? `geleend aan ${naam(x.naar)}` : 'overgeboekt naar je betaalrekening'}. `)}</div>` : ''}
<form data-form="nieuwjaar"><div class="rij klein" style="margin-top:20px"><span>Potje</span><span>Jaarbedrag ${n}</span></div>${rij.map((s) => h`<label class="regel"><span>${s.potje.naam}<span class="klein" data-pm></span>${s.budget ? h`<span class="klein ${s.uitgaven > s.budget ? 'af' : ''}">${l}: ${eur(s.uitgaven)} uitgegeven van ${eur(s.budget)}</span>` : ''}</span><input name="${s.potje.id}" inputmode="decimal" autocomplete="off" value="${veldgetal(s.jaarbedrag)}"></label>`)}<p class="fout" role="alert"></p><button class="hoofd">${n} starten</button></form>`, null, () => {
    const f = $('form'), t = () => $$('.regel input', f).forEach((i) => { const c = lees(i.value); $('[data-pm]', i.parentElement).textContent = c === null ? 'Ongeldig bedrag' : `${eur(Math.round(c / 12))} per maand`; });
    f.addEventListener('input', t); t();
  }];
}

const schermBegin = () => [h`<h1 style="margin-top:48px">Welkom</h1><p class="sub" style="margin-top:6px">Er staan nog geen potjes in de app.</p>
<div class="kaart"><b>Je potjes uit Excel</b>Kies het bestand startgegevens.json. Daarna staan je potjes en startsaldi klaar.<button class="hoofd" data-actie="terugzetten">Bestand kiezen</button></div><input type="file" accept=".json,application/json" data-bestand data-los hidden>
<h2>Of begin leeg</h2><form data-form="leegbegin" style="flex-grow:0"><label class="veld" style="margin-top:4px">Jaar<input name="jaar" type="number" min="2000" max="2100" value="${R.jaarVan(vandaag())}"></label><p class="fout" role="alert"></p><button class="breed">Leeg beginnen</button></form><button class="gevaar" data-actie="uit">Uitloggen</button>`];

const schermLogin = () => [h`<h1 style="margin-top:72px">Spaarpotjes</h1><p class="sub" style="margin-top:6px">Log één keer in op dit apparaat. Daarna opent de app direct met je potjes.</p>
<form data-form="login" style="margin-top:16px"><label class="veld">E-mailadres<input name="email" type="email" required autocomplete="username"></label><label class="veld">Wachtwoord<input name="ww" type="password" required autocomplete="current-password"></label><p class="fout" role="alert"></p><button class="hoofd">Inloggen</button></form>`];
const schermNietIngesteld = () => [h`<h1 style="margin-top:72px">Bijna klaar</h1><p class="sub" style="margin-top:8px">De app is nog niet verbonden met Supabase. Vul de twee waarden in het bestand config.js in, zoals in de handleiding staat.</p><button class="hoofd" style="margin-top:24px" data-actie="oefen">Alvast rondkijken met voorbeeldpotjes</button><p class="klein" style="margin-top:10px">Wat je daar invult, wordt niet bewaard.</p>`];

// ---------- beleggingen ----------
const CATEGORIE = ['Indexfondsen', 'Aandelen', 'Crypto'];
const SOORT = { storting: 'Storting', opname: 'Opname', aankoop: 'Aankoop', verkoop: 'Verkoop', dividend: 'Dividend of rente', kosten: 'Kosten' };
const metStuks = (s) => s === 'aankoop' || s === 'verkoop';
// Koersen kunnen heel klein zijn, aantallen heel groot. Een los getal als 0.002 is altijd een decimaal.
function leesFijn(t) {
  let s = String(t).replace(/[€\s\u00a0]/g, '');
  if (s === '') return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d{1,15}(\.\d{1,18})?$/.test(s) ? Number(s) : null;
}
const eisFijn = (t, wat, vb) => { const n = leesFijn(t); if (!n) throw new Error(`${wat}: vul een geldig getal in, bijvoorbeeld ${vb}.`); return n; };
const fijn = (n, min = 0) => Number(n).toLocaleString('nl-NL', { minimumFractionDigits: min, maximumFractionDigits: 8, useGrouping: 'always' });
// Bedragen en koersen bij beleggingen staan er altijd met minstens twee decimalen.
const veldgeld = (c) => (c / 100).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const veldkoers = (n) => Number(n) ? Number(n).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 18, useGrouping: 'always' }) : '';
const veldfijn = (n) => Number(n) ? Number(n).toLocaleString('nl-NL', { maximumFractionDigits: 18, useGrouping: 'always' }) : '';
// Onder een euro tellen de eerste zes cijfers, zodat ook 0,000002404 goed te lezen is.
const eurKoers = (n) => '€\u00a0' + (Number(n) >= 1 || !Number(n) ? fijn(Math.round(n * 100) / 100, 2) : Number(n).toLocaleString('nl-NL', { maximumSignificantDigits: 6 }).replace(/^0,(\d)$/, '0,$10'));
// Zet tijdens het typen punten tussen de duizendtallen. Een punt is nooit een decimaal, behalve na een losse nul.
function duizendtallen(i, geplakt) {
  let t = i.value, rechts = t.slice(i.selectionStart).replace(/[^\d,]/g, '').length;
  if (geplakt) { const n = leesFijn(t); if (n === null) return; t = n ? veldfijn(n) : t; rechts = 0; }
  if (/^0\.\d*$/.test(t)) t = t.replace('.', ',');
  const [heel, ...deel] = t.replace(/[^\d,]/g, '').split(','), kop_ = heel.replace(/^0+(?=\d)/, '');
  const nieuw = kop_.replace(/\B(?=(\d{3})+$)/g, '.') + (deel.length ? ',' + deel.join('') : '');
  if (nieuw === i.value) return;
  i.value = nieuw;
  let p = nieuw.length;
  for (let n = 0; p > 0 && n < rechts; p--) if (/[\d,]/.test(nieuw[p - 1])) n++;
  if (p > 0 && nieuw[p - 1] === '.') p--;
  i.setSelectionRange(p, p);
}
document.addEventListener('input', (e) => { if ('fijn' in e.target.dataset) duizendtallen(e.target, /^insertFrom(Paste|Drop|Yank)|^insertReplacement/.test(e.inputType || '') || !e.inputType || (e.inputType === 'insertText' && e.data?.length > 1)); }, true);
const plusmin = (c) => (c > 0 ? '+ ' : '') + euro(c);
const kleurVan = (c) => c < 0 ? 'st-tekort' : c > 0 ? 'st-koers' : '';
const procent = (deel, geheel) => geheel > 0 ? `${deel > 0 ? '+ ' : deel < 0 ? '− ' : ''}${(Math.abs(deel) / geheel * 100).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : '';
const effect = (id) => data.beleggingen.find((b) => b.id === id)?.naam || 'onbekend';
const platform = (id) => data.platforms.find((p) => p.id === id)?.naam || 'onbekend';
const gepland = () => data.mutaties.filter((m) => m.gepland).sort((a, b) => a.datum.localeCompare(b.datum));

function mutatieRegel(m) {
  const g = R.geldmutatie(m), klaar = m.gepland && m.datum <= vandaag();
  const sub = [dag(m.datum, true), platform(m.platform_id), metStuks(m.soort) && `${fijn(m.aantal)}\u00a0×\u00a0${eurKoers(m.koers)}`, R.cent(m.kosten) > 0 && `${euro(R.cent(m.kosten))} ${m.soort === 'dividend' ? 'ingehouden div. belasting' : 'kosten'}`, m.notitie].filter(Boolean).join(', ');
  return h`<a class="boeking" href="#/mutatie/${m.id}"><span><b>${SOORT[m.soort]}${m.belegging_id ? ' ' + effect(m.belegging_id) : ''}</b><span class="klein">${sub}</span>${m.gepland ? h`<b class="klein st-aandacht">${klaar ? 'Nog te bevestigen' : 'Gepland'}</b>` : ''}</span><span class="${m.gepland ? 'dof' : ''}">${plusmin(g)}</span></a>`;
}

// Lijn over echte datums. Per punt: datum, waarde en eventueel de eigen inleg, in centen.
function tijdgrafiek(punten, titel, namen) {
  if (punten.length < 2 || punten[0].datum === punten[punten.length - 1].datum) return '';
  const B = 336, H = 150, t = (s) => Date.UTC(...s.split('-').map((x, i) => i === 1 ? x - 1 : Number(x))), van = t(punten[0].datum), tot = t(punten[punten.length - 1].datum);
  const w = punten.flatMap((p) => namen[1] ? [p.waarde, p.inleg] : [p.waarde]).map((c) => c / 100), nul = !!namen[1];
  const onder = nul ? Math.min(0, ...w) : Math.min(...w), ruw = Math.max(Math.max(...w) - onder, Math.max(...w) * 0.01, nul ? 0.0001 : 1e-18) / 3, macht = 10 ** Math.floor(Math.log10(ruw)), stap = [1, 2, 2.5, 5, 10].find((k) => k * macht >= ruw * 0.999) * macht;
  const laag = Math.floor(onder / stap) * stap, hoog = Math.max(laag + stap, Math.ceil(Math.max(...w) / stap) * stap);
  const X = (d) => ((t(d) - van) / (tot - van) * B).toFixed(1), Y = (v) => (H - (v - laag) / (hoog - laag) * H).toFixed(1);
  const lijn = punten.map((p, i) => `${i ? 'L' : 'M'}${X(p.datum)} ${Y(p.waarde / 100)}`).join('');
  const trap = nul ? punten.map((p, i) => i ? `H${X(p.datum)}V${Y(p.inleg / 100)}` : `M0 ${Y(p.inleg / 100)}`).join('') : '';
  const streep = []; for (let v = laag; v <= hoog + stap / 2; v += stap) streep.push(v);
  const eind = punten[punten.length - 1];
  return h`<h2>${titel}</h2><div class="verloop" style="margin-bottom:0"><svg viewBox="0 -14 ${B} ${H + 22}" role="img" aria-label="${titel}, van ${dag(punten[0].datum, true)} tot ${dag(eind.datum, true)}">
${streep.map((v) => h`<line x1="0" x2="${B}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v ? '#e6eaeb' : '#9aa6a9'}"/><text x="0" y="${Number(Y(v)) - 4}">${v.toLocaleString('nl-NL', stap < 0.001 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: stap < 1 ? 4 : stap % 1 ? 1 : 0 })}</text>`)}
${trap ? h`<path d="${trap}" fill="none" stroke="#ef9f27" stroke-width="2" stroke-linejoin="round"/>` : ''}<path d="${lijn}" fill="none" stroke="#185fa5" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${B}" cy="${Y(eind.waarde / 100)}" r="5" fill="#185fa5" stroke="#fff" stroke-width="2"/></svg></div>
<div class="rij klein"><span>${dag(punten[0].datum, true)}</span><span>${dag(eind.datum, true)}</span></div>
${trap ? h`<p class="legenda"><span><i class="lijn"></i>${namen[0]}</span><span><i class="lijn" style="border-color:#ef9f27"></i>${namen[1]}</span></p>` : ''}`;
}

// Wat het overzicht toont: alles, 'c:' met een categorie of 'p:' met een platform.
let bkeuze = '';
function beleggingkeuze() {
  const soorten = CATEGORIE.filter((c) => data.mutaties.some((m) => data.beleggingen.some((b) => b.id === m.belegging_id && b.categorie === c)));
  const plekken = data.platforms.filter((x) => data.mutaties.some((m) => m.platform_id === x.id)).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  if (![...soorten.map((c) => 'c:' + c), ...plekken.map((x) => 'p:' + x.id)].includes(bkeuze)) bkeuze = '';
  const opt = (w, t) => h`<option value="${w}" ${w === bkeuze ? h`selected` : ''}>${t}</option>`;
  return h`<select data-bkeuze aria-label="Welk deel van je beleggingen" style="margin-top:16px">${opt('', 'Alle beleggingen')}<optgroup label="Categorie">${soorten.map((c) => opt('c:' + c, c))}</optgroup><optgroup label="Platform">${plekken.map((x) => opt('p:' + x.id, x.naam))}</optgroup></select>`;
}
function schermBeleggen() {
  const kiezer = data.mutaties.length ? beleggingkeuze() : '', cat = bkeuze.startsWith('c:') && bkeuze.slice(2), plek_ = bkeuze.startsWith('p:') && bkeuze.slice(2);
  const deel = bkeuze ? R.deelVan(data, { categorie: cat, platform: plek_ }) : data;
  const p = R.portefeuille(deel, vandaag()), alles = gepland(), klaar = alles.filter((m) => m.datum <= vandaag()), plan = alles.filter((m) => deel.mutaties.includes(m));
  const opbrengst = p.gerealiseerd + p.inkomsten, uitslag = (x) => cat ? x.koersresultaat + x.gerealiseerd + x.inkomsten : x.resultaat, res = uitslag(p);
  const elders = p.alle.filter((x) => x.aantal < 0);
  const kopregel = '';
  if (!data.mutaties.length) return [h`${kopregel}<div class="kaart"><b>Nog geen mutaties</b>Boek eerst een storting naar je platform. Daarna boek je je aankopen.<a class="knop hoofd" href="#/mutatie?soort=storting">Storting boeken</a></div>`, 'beleggen'];
  const oudste = p.bezit.filter((x) => x.koers).map((x) => x.koers.datum).sort()[0], oud = oudste && (new Date(vandaag()) - new Date(oudste)) / 864e5 > 31;
  const groepen = CATEGORIE.map((c) => [c, p.bezit.filter((x) => x.belegging.categorie === c).sort((a, b) => b.waarde - a.waarde)]).filter((g) => g[1].length);
  const weg = p.alle.filter((x) => !x.aantal && deel.mutaties.some((m) => m.belegging_id === x.belegging.id && !m.gepland));
  const straks = plan.length ? R.portefeuille(deel, vandaag(), true) : null;
  return [h`${kopregel}
${kiezer}
<p class="sub" style="margin-top:16px">${cat ? `Waarde ${cat.toLowerCase()}` : plek_ ? `Waarde bij ${platform(plek_)}` : 'Totale waarde'}</p><p class="groot">${euro(cat ? p.belegd : p.totaal)}</p>
<div class="drie cijfers"><div><span class="klein">${cat ? 'Betaald' : 'Eigen inleg'}</span><b>${euro(cat ? p.kostprijs : p.inleg)}</b><span class="klein">${cat ? 'voor je bezit' : 'min opnames'}</span></div><div><span class="klein">Resultaat</span><b class="${kleurVan(res)}">${plusmin(res)}</b><span class="klein">${procent(res, cat ? p.gekocht : p.inleg)}</span></div>${cat ? h`<div><span class="klein">Waarvan</span><b class="${kleurVan(opbrengst)}">${plusmin(opbrengst)}</b><span class="klein">verkoop, dividend</span></div>` : h`<div><span class="klein">Geldsaldo</span><b class="${p.saldo < 0 ? 'st-tekort' : ''}">${euro(p.saldo)}</b><span class="klein">niet belegd</span></div>`}</div>
${elders.length ? h`<p class="sub">Van ${elders.map((x) => x.belegging.naam).join(', ')} is hier meer verkocht dan gekocht. Daardoor klopt het resultaat van dit platform niet.</p>` : ''}
${klaar.map((m) => h`<a class="kaart link aandacht" href="#/mutatie/${m.id}"><span><b>${SOORT[m.soort]}${m.belegging_id ? ' ' + effect(m.belegging_id) : ''} uitgevoerd?</b>Gepland op ${dag(m.datum)}. Telt mee na bevestiging.</span><span class="vet">Controleren</span></a>`)}
${oud ? h`<a class="kaart link" href="#/koersen"><span><b>Koersen bijwerken</b>Oudste koers is van ${dag(oudste, true)}</span><span class="vet">Bijwerken</span></a>` : ''}
${tijdgrafiek(R.belegverloop(deel, vandaag(), !!cat), 'Verloop', cat ? ['Waarde', 'Betaald voor je bezit'] : [plek_ ? 'Waarde' : 'Totale waarde', 'Eigen inleg'])}
${groepen.map(([c, r]) => { const som = r.reduce((t, x) => t + x.waarde, 0); return h`<h2 class="rij"><span>${c}</span>${groepen.length > 1 && p.belegd ? h`<span class="klein">${Math.round(som / p.belegd * 100)}% van je beleggingen</span>` : ''}</h2>${r.map((x) => h`<a class="potje" href="#/belegging/${x.belegging.id}"><span class="rij vet"><span>${x.belegging.naam}</span><span>${euro(x.waarde)}</span></span><span class="rij klein"><span>${fijn(x.aantal)} × ${x.koers ? eurKoers(x.koers.koers) : 'geen koers'}</span><b class="${kleurVan(x.resultaat)}">${plusmin(x.resultaat)}</b></span></a>`)}`; })}
${cat ? '' : h`<h2>${plek_ ? 'Geldsaldo' : 'Geldsaldo per platform'}</h2>${deel.platforms.map((x) => h`<a class="boeking" href="#/platform/${x.id}"><b>${x.naam}</b><span class="${p.geld.get(x.id) < 0 ? 'st-tekort' : ''}">${euro(p.geld.get(x.id))}</span></a>`)}`}
${plan.length ? h`<h2>Gepland</h2>${plan.map(mutatieRegel)}<div class="kaart"><b>Met alles wat gepland is</b>Waarde ${euro(cat ? straks.belegd : straks.totaal)}, ${cat ? 'betaald' : 'eigen inleg'} ${euro(cat ? straks.kostprijs : straks.inleg)}, resultaat ${plusmin(uitslag(straks))}, bij de huidige koersen.</div>` : ''}
<h2>Opbouw van het resultaat</h2>${feit('Koersresultaat op je bezit', plusmin(p.koersresultaat), kleurVan(p.koersresultaat))}${feit('Resultaat uit verkopen', plusmin(p.gerealiseerd), kleurVan(p.gerealiseerd))}${feit(cat ? 'Dividend' : 'Dividend en rente', plusmin(p.inkomsten), kleurVan(p.inkomsten))}${cat ? '' : feit('Losse kosten', plusmin(p.los), kleurVan(p.los))}${feit('Totaal', plusmin(res), kleurVan(res))}
<p class="klein" style="margin-top:8px">Transactiekosten zijn verwerkt in het resultaat. In totaal betaalde je ${euro(p.kosten)} aan kosten en ingehouden div. belasting.${cat ? ' Het percentage is berekend over al je aankopen in deze categorie. Geldsaldo, rente en losse kosten horen bij een platform en tellen hier niet mee.' : ''}</p>
${weg.length ? h`<h2>Niet meer in bezit</h2>${weg.map((x) => h`<a class="boeking" href="#/belegging/${x.belegging.id}"><b>${x.belegging.naam}</b><span class="${kleurVan(x.gerealiseerd)}">${plusmin(x.gerealiseerd)}</span></a>`)}` : ''}`, 'beleggen'];
}

let mfilter = { platform: '', soort: '' };
function schermMutaties() {
  const f = mfilter, rij = data.mutaties.filter((m) => (!f.platform || m.platform_id === f.platform) && (!f.soort || m.soort === f.soort)).sort((a, b) => b.datum.localeCompare(a.datum) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const plan = rij.filter((m) => m.gepland), maanden = new Map();
  for (const m of rij.filter((x) => R.teltMee(x, vandaag()))) { const k = m.datum.slice(0, 7); maanden.set(k, [...(maanden.get(k) || []), m]); }
  const opt = (w, t, g) => h`<option value="${w}" ${w === g ? h`selected` : ''}>${t}</option>`;
  return [h`<h1 style="font-size:22px">Mutaties</h1><div class="twee"><select data-mf="platform" aria-label="Filter op platform">${opt('', 'Alle platforms', f.platform)}${data.platforms.map((p) => opt(p.id, p.naam, f.platform))}</select><select data-mf="soort" aria-label="Filter op soort">${opt('', 'Alle soorten', f.soort)}${Object.entries(SOORT).map(([w, t]) => opt(w, t, f.soort))}</select></div>
${plan.length ? h`<h2>Gepland</h2>${[...plan].reverse().map(mutatieRegel)}` : ''}
${[...maanden].map(([k, r]) => h`<h2>${Maand(Number(k.slice(5)))} ${k.slice(0, 4)}</h2>${r.map(mutatieRegel)}`)}
${plan.length || maanden.size ? '' : h`<p class="sub" style="margin-top:24px">Geen mutaties gevonden.</p>`}`, 'mutaties'];
}

function schermMutatie(q, id) {
  const m = id && data.mutaties.find((x) => x.id === id);
  if (id && !m) return [h`${kop('/mutaties')}<p style="margin-top:20px">Deze mutatie bestaat niet meer.</p>`];
  const vorige = [...data.mutaties].sort((a, b) => a.datum.localeCompare(b.datum)).pop();
  const w = m || { soort: SOORT[q.get('soort')] ? q.get('soort') : 'aankoop', belegging_id: q.get('belegging') || '', platform_id: q.get('platform') || [...data.mutaties].reverse().find((x) => x.belegging_id === q.get('belegging'))?.platform_id || vorige?.platform_id || '', datum: vandaag(), notitie: '' };
  const bevestig_ = m?.gepland && m.datum <= vandaag(), terug = q?.get('belegging') ? `/belegging/${q.get('belegging')}` : m ? '/mutaties' : '/beleggen';
  const bezit = R.portefeuille(data, vandaag(), !!m?.gepland);
  const keus = (r, g) => [...r].sort((a, b) => a.naam.localeCompare(b.naam, 'nl')).map((x) => h`<option value="${x.id}" ${x.id === g ? h`selected` : ''}>${x.naam}</option>`);
  return [h`${kopTitel(bevestig_ ? 'Mutatie bevestigen' : m ? 'Mutatie wijzigen' : 'Nieuwe mutatie', terug)}
${bevestig_ ? h`<div class="kaart aandacht"><b>Gepland op ${dag(m.datum, true)}</b>Controleer de werkelijke datum en bedragen en sla op. Ging de mutatie niet door, verwijder haar dan.</div>` : ''}
<form data-form="mutatie" data-id="${m ? m.id : ''}" data-terug="${terug}">
<label class="veld">Soort<select name="soort">${Object.entries(SOORT).map(([k, t]) => h`<option value="${k}" ${k === w.soort ? h`selected` : ''}>${t}</option>`)}</select></label>
<label class="veld" data-v="belegging"><span data-beleglabel>Belegging</span><select name="belegging"><option value="">Kies een belegging</option>${keus(data.beleggingen, w.belegging_id)}<option value="nieuw">Nieuwe belegging toevoegen</option></select></label>
<div class="kaart" data-v="nieuwbel" style="margin-top:12px"><label class="veld" style="margin-top:0">Naam van de belegging<input name="belnaam" maxlength="100" autocomplete="off"></label><label class="veld">Categorie<select name="categorie">${CATEGORIE.map((c) => h`<option>${c}</option>`)}</select></label></div>
<label class="veld">Platform<select name="platform"><option value="">Kies een platform</option>${keus(data.platforms, w.platform_id)}<option value="nieuw">Nieuw platform toevoegen</option></select></label>
<div class="kaart" data-v="nieuwplat" style="margin-top:12px"><label class="veld" style="margin-top:0">Naam van het platform<input name="platnaam" maxlength="60" autocomplete="off"></label></div>
<div class="twee" data-v="stuks"><label class="veld">Aantal<input name="aantal" data-fijn inputmode="decimal" autocomplete="off" placeholder="0" value="${veldfijn(w.aantal)}"></label><label class="veld">Koers per stuk (€)<input name="koers" data-fijn inputmode="decimal" autocomplete="off" placeholder="0" value="${veldkoers(w.koers)}"></label></div>
<div class="twee" style="align-items:end"><label class="veld" data-v="bedrag"><span data-bedraglabel>Bedrag (€)</span><input name="bedrag" inputmode="decimal" autocomplete="off" placeholder="0" value="${w.bedrag ? veldgeld(R.cent(w.bedrag)) : ''}"></label><label class="veld" data-v="kosten"><span data-kostenlabel>Transactiekosten (€)</span><input name="kosten" inputmode="decimal" autocomplete="off" placeholder="0" value="${w.kosten ? veldgeld(R.cent(w.kosten)) : ''}"></label><label class="veld">Datum<input type="date" name="datum" required min="2000-01-01" value="${w.datum}"></label></div>
<label class="veld">Notitie<input name="notitie" maxlength="200" placeholder="Optioneel" value="${w.notitie || ''}"></label>
<div class="kaart" data-uitleg aria-live="polite"></div><div class="duw"></div><p class="fout" role="alert"></p>
<button class="hoofd">${bevestig_ ? 'Bevestigen' : 'Opslaan'}</button>${m ? h`<button type="button" class="gevaar" data-actie="wismutatie" data-id="${m.id}">Mutatie verwijderen</button>` : ''}</form>`, null, () => {
    const f = $('form'), toon = (k, aan) => { $(`[data-v="${k}"]`).style.display = aan ? '' : 'none'; };
    const ververs = () => {
      const s = f.soort.value, st = metStuks(s), geldt = st || s === 'dividend';
      toon('belegging', geldt); toon('nieuwbel', geldt && f.belegging.value === 'nieuw'); toon('nieuwplat', f.platform.value === 'nieuw');
      toon('stuks', st); toon('bedrag', !st); toon('kosten', geldt);
      $('[data-beleglabel]').textContent = s === 'dividend' ? 'Belegging (leeg bij rente)' : 'Belegging';
      $('[data-bedraglabel]').textContent = s === 'dividend' ? 'Bruto bedrag (€)' : 'Bedrag (€)';
      $('[data-kostenlabel]').textContent = s === 'dividend' ? 'Ingehouden div. belasting (€)' : 'Transactiekosten (€)';
      const r = [], n = leesFijn(f.aantal.value), k = leesFijn(f.koers.value), c = lees(f.kosten.value), b = lees(f.bedrag.value);
      if ((st && (n === null || k === null)) || (geldt && c === null) || (!st && b === null)) r.push('Vul geldige getallen in, bijvoorbeeld 12,50.');
      else {
        const g = R.geldmutatie({ soort: s, aantal: n, koers: k, kosten: geldt ? c / 100 : 0, bedrag: b / 100 });
        if (st && n && k) r.push(`${fijn(n)} × ${eurKoers(k)}${c ? ` ${s === 'aankoop' ? 'plus' : 'min'} ${euro(c)} kosten` : ''} is ${euro(Math.abs(g))}.`);
        const saldo = bezit.geld.get(f.platform.value);
        if (saldo !== undefined && !m && g) r.push(`Geldsaldo bij ${platform(f.platform.value)}: van ${euro(saldo)} naar ${euro(saldo + g)}.`);
        const h_ = bezit.alle.find((x) => x.belegging.id === f.belegging.value);
        if (s === 'verkoop' && h_ && !m) r.push(`In bezit: ${fijn(h_.aantal)}.`);
        if (f.datum.value > vandaag()) r.push('De datum ligt in de toekomst. De mutatie wordt gepland en telt pas mee als je haar op of na die datum bevestigt.');
      }
      const u = $('[data-uitleg]'); u.textContent = r.join(' '); u.style.display = r.length ? '' : 'none';
    };
    f.addEventListener('input', ververs); f.addEventListener('change', ververs); ververs();
  }];
}

let gevonden = { id: '', tekst: '', munten: null };
function schermMunt(id) {
  const b = data.beleggingen.find((x) => x.id === id), terug = `/belegging/${id}`;
  if (!b) return [h`${kop('/beleggen')}<p style="margin-top:20px">Deze belegging bestaat niet meer.</p>`];
  if (gevonden.id !== id) gevonden = { id, tekst: b.naam, munten: null };
  const g = gevonden.munten;
  return [h`${kopTitel('Munt kiezen', terug)}<p class="sub">Welke munt hoort bij ${b.naam}? Controleer de prijs: verschillende munten kunnen dezelfde naam hebben.</p>
<form data-form="zoekmunt" data-id="${id}" style="flex-grow:0"><label class="veld">Naam of afkorting<input name="tekst" required maxlength="100" autocomplete="off" value="${gevonden.tekst}"></label><p class="fout" role="alert"></p><button class="breed">Zoeken</button></form>
${g ? g.length ? h`<div style="margin-top:12px">${g.map((m) => h`<button type="button" class="boeking" data-actie="kiesmunt" data-id="${id}" data-munt="${m.id}"><span><b>${m.naam}</b><span class="klein">${m.kort.toUpperCase()}${m.plek ? `, nummer ${m.plek} op marktwaarde` : ''}</span></span><span>${m.koers ? eurKoers(m.koers) : 'geen prijs'}</span></button>`)}</div>` : h`<p class="sub" style="margin-top:12px">Niets gevonden. Probeer de volledige naam. Staat de munt er niet bij, vul de koers dan zelf in.</p>` : ''}
${b.munt ? h`<button class="gevaar" data-actie="loskoppelen" data-id="${id}">Niet meer ophalen</button>` : ''}`];
}

// Eén datum en één formulier voor alles. Elke belegging en munt staat er één keer in, met een invulveld.
let koersdag = '';
function koersregels(titel, rij, d) {
  const c = titel === 'Crypto';
  return h`<h2>${titel}</h2>${c && rij.some((x) => x.belegging.munt) ? h`<button type="button" class="breed" style="margin-top:8px" data-knop data-actie="haalkoersen">Cryptokoersen ophalen</button>` : ''}
${rij.map(({ belegging: b }) => { const nu = data.koersen.find((k) => k.belegging_id === b.id && k.datum === d), l = R.koersOp(data, b.id, d); return h`<div class="regel ${c ? '' : 'smal'}"><span><label for="koers-${b.id}">${b.naam}</label><span class="klein">${l ? `${eurKoers(l.koers)} op ${dag(l.datum, true)}` : 'Nog geen koers'}</span>${c && !b.munt ? h`<a class="klein st-koers" href="#/belegging/${b.id}/munt">Munt kiezen</a>` : ''}<span class="klein af" data-nieuw></span></span><span class="euro">€<input id="koers-${b.id}" name="${b.id}" data-koers data-fijn inputmode="decimal" autocomplete="off" placeholder="0,00" value="${nu ? veldkoers(nu.koers) : ''}"></span></div>`; })}
<p class="klein" style="margin-top:10px">${c ? h`Koers in euro per hele munt. Ophalen gaat via <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a>${rij.some((x) => !x.belegging.munt) ? '. Kies per munt één keer om welke munt het gaat' : ''}.` : 'Koers in euro per stuk.'}</p>`;
}
function schermKoersen() {
  const p = R.portefeuille(data, vandaag()), d = koersdag && koersdag <= vandaag() ? koersdag : vandaag();
  const rij = (p.bezit.length ? p.bezit : p.alle).slice().sort((a, b) => a.belegging.naam.localeCompare(b.belegging.naam, 'nl'));
  if (!rij.length) return [h`<h1 style="font-size:22px">Koersen</h1><p class="sub" style="margin-top:12px">Boek eerst een aankoop. Daarna werk je hier de koersen bij.</p>`, 'koersen'];
  const munten = rij.filter((x) => x.belegging.categorie === 'Crypto'), rest = rij.filter((x) => x.belegging.categorie !== 'Crypto');
  return [h`<div class="balk"><h1 style="font-size:22px">Koersen</h1><a class="tekst" data-annuleer data-actie="koersenterug" href="#/koersen">Annuleren</a></div>
<form data-form="koersen" style="flex-grow:0"><label class="veld" style="margin-top:0">Koersen van<input type="date" name="datum" data-koersdag required max="${vandaag()}" value="${d}"></label>
${rest.length ? koersregels('Beleggingen', rest, d) : ''}${munten.length ? koersregels('Crypto', munten, d) : ''}
<p class="fout" data-los role="alert"></p><button class="hoofd">Koersen opslaan</button></form>`, 'koersen'];
}
// Een andere datum kiezen. Wat je al hebt getypt of opgehaald, blijft staan.
function naarKoersdag(d) {
  const eigen = $$('[data-koers]', app).filter((i) => i.value !== i.defaultValue).map((i) => [i.name, i.value, $('[data-nieuw]', i.closest('.regel')).textContent]);
  koersdag = d; teken();
  for (const [n, w, t] of eigen) { const i = $$('[data-koers]', app).find((x) => x.name === n); if (i) { i.value = w; $('[data-nieuw]', i.closest('.regel')).textContent = t; } }
}

// Eén eerder ingevoerde koers wijzigen of verwijderen, vanaf de pagina van de belegging.
function schermKoers(id, d) {
  const k = data.koersen.find((x) => x.belegging_id === id && x.datum === d), terug = `/belegging/${id}`;
  if (!k) return [h`${kop(terug)}<p style="margin-top:20px">Deze koers bestaat niet meer.</p>`];
  return [h`${kopTitel('Koers wijzigen', terug)}<p class="sub">${effect(id)}, ${dag(d, true)}</p>
<form data-form="koers" data-id="${id}" data-datum="${d}"><label class="veld">Koers per stuk (€)<input name="koers" data-fijn inputmode="decimal" autocomplete="off" value="${veldkoers(k.koers)}"></label><div class="duw"></div><p class="fout" role="alert"></p><button class="hoofd">Opslaan</button><button type="button" class="gevaar" data-actie="wiskoers" data-id="${id}" data-datum="${d}">Koers verwijderen</button></form>`];
}

function schermBelegging(id) {
  const x = R.portefeuille(data, vandaag()).alle.find((p) => p.belegging.id === id);
  if (!x) return [h`${kop('/beleggen')}<p style="margin-top:20px">Deze belegging bestaat niet meer.</p>`];
  const ms = data.mutaties.filter((m) => m.belegging_id === id).sort((a, b) => b.datum.localeCompare(a.datum));
  const kl = data.koersen.filter((k) => k.belegging_id === id && k.datum <= vandaag()).sort((a, b) => b.datum.localeCompare(a.datum));
  const koersregel = (k) => h`<a class="boeking" href="#/belegging/${id}/koers/${k.datum}"><span>${dag(k.datum, true)}</span><span>${eurKoers(k.koers)}</span></a>`;
  const dagen = [...new Set([...data.koersen.filter((k) => k.belegging_id === id), ...ms.filter((m) => Number(m.koers) && !m.gepland)].map((k) => k.datum))].filter((d) => d <= vandaag()).sort();
  return [h`${kop('/beleggen', 'Terug', h`<a class="tekst" href="#/belegging/${id}/bewerken">Bewerken</a>`)}
<h1 style="margin-top:12px">${x.belegging.naam}</h1><p class="sub">${x.belegging.categorie}</p><p class="groot" style="margin-top:16px">${euro(x.waarde)}</p>
${x.aantal ? h`<p class="${kleurVan(x.resultaat)} vet" style="margin-top:4px">${plusmin(x.resultaat)}${x.kostprijs ? ` (${procent(x.resultaat, x.kostprijs)})` : ''}</p>` : h`<p class="sub">Niet in bezit</p>`}
<div class="${x.aantal ? 'drie' : 'twee'}" style="margin-top:20px"><a class="knop" href="#/mutatie?soort=aankoop&belegging=${id}">Aankoop</a>${x.aantal ? h`<a class="knop" href="#/mutatie?soort=verkoop&belegging=${id}">Verkoop</a>` : ''}<a class="knop" href="#/mutatie?soort=dividend&belegging=${id}">Dividend</a></div>
<h2>Bezit</h2>${feit('Aantal', fijn(x.aantal))}${x.koers ? feit(`Koers op ${dag(x.koers.datum, true)}`, eurKoers(x.koers.koers)) : ''}${x.aantal ? h`${feit('Gemiddelde aankoopprijs, met kosten', eurKoers(x.kostprijs / 100 / x.aantal))}${feit('Betaald voor je bezit', euro(x.kostprijs))}` : ''}${x.gerealiseerd ? feit('Resultaat uit verkopen', plusmin(x.gerealiseerd), kleurVan(x.gerealiseerd)) : ''}${x.inkomsten ? feit('Ontvangen dividend', plusmin(x.inkomsten), kleurVan(x.inkomsten)) : ''}
${tijdgrafiek(dagen.map((d) => ({ datum: d, waarde: R.koersOp(data, id, d).koers * 100 })), 'Koersverloop', ['Koers'])}
${kl.length ? h`<h2>Ingevoerde koersen</h2><p class="sub">Tik op een koers om hem te wijzigen of te verwijderen.</p>${kl.slice(0, 6).map(koersregel)}${kl.length > 6 ? h`<details><summary>Oudere koersen (${kl.length - 6})</summary>${kl.slice(6).map(koersregel)}</details>` : ''}` : ''}
${x.belegging.categorie === 'Crypto' ? h`<h2>Koers ophalen</h2><a class="boeking" href="#/belegging/${id}/munt"><span>Munt bij CoinGecko</span><span class="st-koers">${x.belegging.munt || 'Kiezen'}</span></a>` : ''}
<h2>Mutaties</h2>${ms.length ? ms.map(mutatieRegel) : h`<p class="sub">Nog geen mutaties.</p>`}`];
}

function schermNaam(tabel, id) {
  const bel = tabel === 'beleggingen', x = data[tabel].find((r) => r.id === id), terug = bel ? `/belegging/${id}` : '/beleggen';
  if (!x) return [h`${kop('/beleggen')}<p style="margin-top:20px">Dit onderdeel bestaat niet meer.</p>`];
  const ms = data.mutaties.filter((m) => m[bel ? 'belegging_id' : 'platform_id'] === id).sort((a, b) => b.datum.localeCompare(a.datum));
  const saldo = bel ? 0 : R.portefeuille(data, vandaag()).geld.get(id);
  return [h`${kop(terug)}<h1 style="margin-top:12px">${x.naam}</h1>${bel ? '' : h`<p class="sub">Geldsaldo</p><p class="groot">${euro(saldo)}</p><div class="twee" style="margin-top:20px"><a class="knop" href="#/mutatie?soort=storting&platform=${id}">Storting</a><a class="knop" href="#/mutatie?soort=opname&platform=${id}">Opname</a></div>`}
<form data-form="naam" data-tabel="${tabel}" data-id="${id}" style="flex-grow:0"><label class="veld">Naam<input name="naam" required maxlength="100" autocomplete="off" value="${x.naam}"></label>${bel ? h`<label class="veld">Categorie<select name="categorie">${CATEGORIE.map((c) => h`<option ${c === x.categorie ? h`selected` : ''}>${c}</option>`)}</select></label>` : ''}<p class="fout" role="alert"></p><button class="${bel ? 'hoofd' : 'breed'}">Naam opslaan</button></form>
${ms.length ? '' : h`<button class="gevaar" data-actie="wisnaam" data-tabel="${tabel}" data-id="${id}">${bel ? 'Belegging' : 'Platform'} verwijderen</button>`}${bel ? '' : h`<h2>Mutaties</h2>${ms.map(mutatieRegel)}`}`];
}

// Eén naam per belegging of platform, ook als hoofdletters of leestekens verschillen.
function eisNaam(tabel, tekst, id) {
  const n = tekst.trim(), bel = tabel === 'beleggingen';
  if (!n) throw new Error(`Geef ${bel ? 'de belegging' : 'het platform'} een naam.`);
  const al = data[tabel].find((x) => x.id !== id && (R.kaleNaam(x.naam) || x.naam) === (R.kaleNaam(n) || n));
  if (al) throw new Error(`${al.naam} staat al in de lijst. Kies ${bel ? 'die belegging' : 'dat platform'}.`);
  return n;
}
function naCheck(nieuwe, m) {
  const na = { ...data, mutaties: nieuwe }, plan = !!m?.gepland, c = R.controle(na, plan);
  if (c.teVeel) throw new Error(`Dit kan niet: op ${dag(c.teVeel.datum, true)} verkoop je dan meer ${effect(c.teVeel.belegging_id)} dan je hebt.`);
  const voor = R.controle(data, plan).diep;
  for (const [p, s] of c.diep) if (s < 0 && s < (voor.get(p) || 0)) return `Het geldsaldo bij ${platform(p)} komt hiermee op ${euro(s)}. Mogelijk ontbreekt er een storting. Toch opslaan?`;
  return '';
}
const belegformulieren = {
  async mutatie(f) {
    const oud = data.mutaties.find((x) => x.id === f.dataset.id), soort = f.soort.value, st = metStuks(soort), geldt = st || soort === 'dividend';
    const b = geldt ? f.belegging.value : '', p = f.platform.value;
    if (st && !b) throw new Error('Kies een belegging.');
    if (!p) throw new Error('Kies een platform.');
    const nb = b === 'nieuw' ? { id: nieuwId(), naam: eisNaam('beleggingen', f.belnaam.value), categorie: f.categorie.value } : null;
    const np = p === 'nieuw' ? { id: nieuwId(), naam: eisNaam('platforms', f.platnaam.value) } : null;
    const m = { id: oud?.id || nieuwId(), created_at: oud?.created_at || new Date().toISOString(), datum: f.datum.value, soort, platform_id: np ? np.id : p, belegging_id: nb ? nb.id : b || null,
      aantal: st ? eisFijn(f.aantal.value, 'Aantal', '5 of 0,002') : null, koers: st ? eisFijn(f.koers.value, 'Koers', '98,50') : null,
      kosten: geldt ? eis(f.kosten.value, soort === 'dividend' ? 'Ingehouden div. belasting' : 'Transactiekosten') / 100 : 0, bedrag: st ? null : eis(f.bedrag.value, 'Bedrag') / 100, notitie: f.notitie.value.trim(), gepland: f.datum.value > vandaag() };
    if (!st && !m.bedrag) throw new Error('Vul een bedrag in.');
    if (soort === 'verkoop' && nb) throw new Error('Een nieuwe belegging kun je nog niet verkopen.');
    const vraag = naCheck([...data.mutaties.filter((x) => x.id !== m.id), m], m);
    if (vraag && !np && !confirm(vraag)) return false;
    if (nb) await db.bewaar('beleggingen', [nb]);
    if (np) await db.bewaar('platforms', [np]);
    await db.bewaar('mutaties', [m]);
  },
  async zoekmunt(f) {
    const tekst = f.tekst.value.trim(), munten = await K.zoek(tekst), p = await K.prijzen(munten.map((m) => m.id)).catch(() => null);
    // De munt kiezen kan ook als alleen de prijzen even niet te krijgen zijn.
    if (!p) toast('De prijzen zijn even niet beschikbaar. Zoek over een minuut opnieuw om ze te zien.');
    gevonden = { id: f.dataset.id, tekst, munten: munten.map((m) => ({ ...m, koers: p?.[m.id]?.koers })) };
  },
  async koersen(f) {
    const d = f.datum.value, uit = [], weg = [];
    if (d > vandaag()) throw new Error('De datum van een koers kan niet in de toekomst liggen.');
    for (const i of $$('[data-koers]', f)) {
      const al = data.koersen.some((k) => k.belegging_id === i.name && k.datum === d);
      if (i.value.trim()) uit.push({ belegging_id: i.name, datum: d, koers: eisFijn(i.value, effect(i.name), '98,50') });
      else if (al) weg.push(i.name);
    }
    if (!uit.length && !weg.length) throw new Error('Vul minstens één koers in.');
    if (uit.length) await db.bewaar('koersen', uit);
    for (const id of weg) await db.wis('koersen', { belegging_id: id, datum: d });
    koersdag = '';
  },
  async koers(f) { await db.bewaar('koersen', [{ belegging_id: f.dataset.id, datum: f.dataset.datum, koers: eisFijn(f.koers.value, 'Koers', '98,50') }]); },
  async naam(f) {
    const { tabel, id } = f.dataset, oud = data[tabel].find((x) => x.id === id);
    await db.bewaar(tabel, [{ ...oud, naam: eisNaam(tabel, f.naam.value, id), ...(f.categorie ? { categorie: f.categorie.value } : {}) }]);
  }
};
const belegacties = {
  // Zet de prijzen van nu in de velden. Ze worden pas bewaard met Koersen opslaan.
  haalkoersen() {
    return doe(async () => {
      const lijst = $$('[data-koers]', app).map((i) => data.beleggingen.find((b) => b.id === i.name)).filter((b) => b?.categorie === 'Crypto' && b.munt);
      const p = await K.prijzen([...new Set(lijst.map((b) => b.munt))]);
      const goed = lijst.filter((b) => p[b.munt] && (!p[b.munt].tijd || Date.now() / 1000 - p[b.munt].tijd < 7 * 86400)), mis = lijst.filter((b) => !goed.includes(b)).map((b) => b.naam);
      if (!goed.length) throw new Error(`Geen recente prijs gevonden voor ${mis.join(', ')}. Vul de koers zelf in.`);
      if (location.hash !== '#/koersen') return false;
      if ($('[data-koersdag]').value !== vandaag()) naarKoersdag(vandaag());
      for (const b of goed) { const i = $$('[data-koers]', app).find((x) => x.name === b.id); i.value = veldkoers(p[b.munt].koers); $('[data-nieuw]', i.closest('.regel')).textContent = 'Opgehaald, nog niet opgeslagen'; }
      toast(mis.length ? `Ingevuld, behalve ${mis.join(', ')}. Vul die koers zelf in.` : 'Koersen ingevuld. Sla ze nog op.');
      return false;
    });
  },
  koersenterug() { koersdag = ''; teken(); },
  kiesmunt(k) {
    const b = data.beleggingen.find((x) => x.id === k.dataset.id);
    doe(async () => { const n = { ...b, munt: k.dataset.munt }; await db.bewaar('beleggingen', [n]); gevonden = { id: '', tekst: '', munten: null }; }, 'Munt gekozen', '/koersen');
  },
  loskoppelen(k) { const b = data.beleggingen.find((x) => x.id === k.dataset.id); doe(() => db.bewaar('beleggingen', [{ ...b, munt: null }]), 'Koers wordt niet meer opgehaald', `/belegging/${b.id}`); },
  wiskoers(k) { const { id, datum } = k.dataset; if (confirm('Deze koers verwijderen? Dit kan niet ongedaan worden gemaakt.')) doe(() => db.wis('koersen', { belegging_id: id, datum }), 'Koers verwijderd', `/belegging/${id}`); },
  wismutatie(k) {
    const m = data.mutaties.find((x) => x.id === k.dataset.id);
    let vraag; try { vraag = naCheck(data.mutaties.filter((x) => x.id !== m.id), m); } catch (e) { $('.fout').textContent = e.message; return; }
    if (confirm(vraag ? vraag.replace('Mogelijk ontbreekt er een storting. Toch opslaan?', 'Toch verwijderen?') : 'Deze mutatie verwijderen? Dit kan niet ongedaan worden gemaakt.')) doe(() => db.wis('mutaties', { id: m.id }), 'Mutatie verwijderd', '/mutaties');
  },
  wisnaam(k) { const { tabel, id } = k.dataset; if (confirm('Verwijderen? Dit kan niet ongedaan worden gemaakt.')) doe(async () => { if (tabel === 'beleggingen') for (const x of data.koersen.filter((r) => r.belegging_id === id)) await db.wis('koersen', { belegging_id: id, datum: x.datum }); await db.wis(tabel, { id }); }, 'Verwijderd', '/beleggen'); }
};

// ---------- tekenen ----------
function kies() {
  if (!db) return schermNietIngesteld();
  if (!data) return schermLogin();
  if (!data.jaren.length) return schermBegin();
  const [pad, vraag = ''] = (location.hash.slice(1) || '/').split('?'), d = pad.split('/').slice(1), q = new URLSearchParams(vraag);
  if (d[0] === 'potje') return d[1] === 'nieuw' ? schermBewerken() : d[2] === 'bewerken' ? schermBewerken(d[1]) : d[2] === 'stoppen' ? schermStoppen(d[1]) : d[2] === 'verwacht' ? schermVerwacht(d[1]) : schermPotje(d[1]);
  if (d[0] === 'boeken') return schermBoeken(q);
  if (d[0] === 'boeking') return schermBoeken(q, d[1]);
  if (d[0] === 'inleg') return schermInleg(/^\d{4}-\d{2}$/.test(d[1]) ? d[1] : null);
  if (d[0] === 'extras') return schermExtras();
  if (d[0] === 'extra') return d[1] === 'nieuw' ? schermExtraPlan() : d[1] === 'los' ? schermExtraBoeken() : d[2] === 'boeken' ? schermExtraBoeken(d[1], Number(d[3]) || jaar()) : schermExtraPlan(d[1]);
  if (d[0] === 'ontvangst') return schermExtraBoeken(null, null, d[1]);
  if (d[0] === 'boekingen') return schermBoekingen();
  if (d[0] === 'instellingen') return schermInstellingen();
  if (d[0] === 'archief') return schermArchief();
  if (d[0] === 'jaaroverzicht') return schermJaaroverzicht();
  if (d[0] === 'beleggen') return schermBeleggen();
  if (d[0] === 'mutaties') return schermMutaties();
  if (d[0] === 'mutatie') return schermMutatie(q, d[1]);
  if (d[0] === 'koersen') return schermKoersen();
  if (d[0] === 'belegging') return d[2] === 'bewerken' ? schermNaam('beleggingen', d[1]) : d[2] === 'koers' ? schermKoers(d[1], d[3]) : d[2] === 'munt' ? schermMunt(d[1]) : schermBelegging(d[1]);
  if (d[0] === 'platform') return schermNaam('platforms', d[1]);
  if (d[0] === 'nieuwjaar') return schermNieuwJaar();
  return schermOverzicht();
}
// Zet elke kop met alles wat erbij hoort in een eigen vak. Knoppen voor het hele scherm blijven erbuiten.
function vakken() {
  for (const kop_ of $$('h2', app)) {
    const vak = document.createElement('section'); vak.className = 'blok'; if ('voor' in kop_.dataset) vak.dataset.voor = '';
    kop_.before(vak); vak.append(kop_);
    while (vak.nextElementSibling && !vak.nextElementSibling.matches('h2,nav,.niveau,section,.hoofd,.gevaar,.duw,[data-los]')) vak.append(vak.nextElementSibling);
  }
}
// Op een breed scherm staan menu, totalen en knoppen links vast en scrolt de rest rechts. Op een telefoon staan niveau en menu bovenaan en volgt de rest eronder.
function indelen(tab) {
  const delen = [...app.children], vakjes = delen.some((x) => x.matches('.blok:not([data-voor])') || (x.matches('form') && $('.blok', x)));
  const begin = delen.find((x) => vakjes ? x.matches('.blok:not([data-voor])') || (x.matches('form') && $('.blok', x)) : !tab && x.matches('form'));
  const vast = document.createElement('div'), rol = document.createElement('div');
  vast.className = 'vast'; rol.className = 'rol';
  let rechts = false;
  if (!vakjes) rol.classList.add('invul');
  for (const x of delen) { if (x === begin) rechts = true; (x.matches('nav,.niveau,[data-links]') || !rechts ? vast : rol).append(x); }
  app.append(vast, rol);
}
// Het bovenste niveau op elk scherm: waar je naar kijkt, het jaar en de instellingen.
const niveau = (beleg) => h`<div class="niveau"><div class="segment twee-keus" role="group" aria-label="Onderdeel"><a href="#/" ${beleg ? '' : h`aria-current="true"`}>Spaarpotjes</a><a href="#/beleggen" ${beleg ? h`aria-current="true"` : ''}>Beleggingen</a></div><a class="knop licht" href="#/instellingen" aria-label="Jaar ${jaar()}, wijzigen">${jaar()}</a><a class="knop licht icoon" href="#/instellingen" aria-label="Instellingen">${TANDWIEL}</a></div>`;
// Op de laptop staan de knoppen van een scherm links bij elkaar. Wordt het venster smal, dan gaan ze terug naar hun plek.
const laptop = window.matchMedia('(min-width:900px)');
let verhuisd = [];
function knoppenplek() {
  for (const x of verhuisd) { x.merk.replaceWith(x.el); x.el.className = x.klasse; }
  verhuisd = [];
  $('.acties', app)?.remove();
  const vast = $('.vast', app);
  if (!vast || !laptop.matches) return;
  const rang = (el) => el.matches('.hoofd') ? 0 : el.matches('[data-knop]') ? 1 : el.matches('.gevaar') ? 2 : 3;
  const lijst = $$('.hoofd,.gevaar,[data-knop],[data-annuleer]', app).filter((el) => !el.closest('.kaart')).sort((a, b) => rang(a) - rang(b));
  if (!lijst.length) return;
  const plek_ = document.createElement('div'); plek_.className = 'acties';
  for (const el of lijst) {
    const f = el.closest('form'), merk = document.createComment('');
    if (f && el.matches('button')) { if (!f.hasAttribute('id')) f.setAttribute('id', `invul-${verhuisd.length}`); el.setAttribute('form', f.getAttribute('id')); }
    el.thuis = el.closest('form');
    verhuisd.push({ el, merk, klasse: el.className });
    el.replaceWith(merk);
    if (el.matches('[data-annuleer]')) el.className = 'knop licht';
    plek_.append(el);
  }
  vast.append(plek_);
}
laptop.addEventListener('change', knoppenplek);
const BELEGPAD = /^#\/(beleg|mutatie|koersen|platform)/;
function teken() {
  const [inhoud, tab, na] = kies(), klaar = !!data?.jaren.length, beleg = BELEGPAD.test(location.hash);
  verhuisd = [];
  app.className = [tab && 'metnav', klaar && 'indeling'].filter(Boolean).join(' ');
  app.innerHTML = (db?.demo ? '<div class="oefen">Oefenversie: niets wordt bewaard</div>' : '') + inhoud + (klaar ? niveau(beleg) : '') + (klaar ? (beleg ? belegnav : nav)(tab) : '');
  vakken();
  if (klaar) indelen(tab);
  na?.();
  knoppenplek();
}
window.addEventListener('hashchange', () => { teken(); window.scrollTo(0, 0); });

// ---------- acties ----------
const formulieren = {
  ...belegformulieren,
  async login(f) { await db.login(f.email.value.trim(), f.ww.value); navigator.storage?.persist?.(); },
  async leegbegin(f) { const j = Number(f.jaar.value); if (!(j >= 2000 && j <= 2100)) throw new Error('Vul een geldig jaar in.'); await db.rpc('start_jaar', { p_jaar: j, p_potjes: [] }); },
  async boeking(f) {
    const c = eis(f.bedrag.value, 'Bedrag'), soort = f.soort.value, oud = data.boekingen.find((b) => b.id === f.dataset.id);
    if (!c) throw new Error('Vul een bedrag in.');
    if (soort === 'overboeking' && !f.naar.value) throw new Error('Kies waar het geld naartoe gaat.');
    if (soort === 'overboeking' && f.naar.value === f.potje.value) throw new Error('Kies twee verschillende potjes.');
    const naar = soort === 'overboeking' && f.naar.value !== 'bank' ? f.naar.value : null, j = R.jaarVan(f.datum.value);
    if (!data.jaren.some((x) => x.jaar === j)) throw new Error(`${j} is nog niet gestart in de app.`);
    if (dicht(j)) throw new Error(`${j} is afgesloten. Heropen het eerst bij Instellingen.`);
    for (const id of [f.potje.value, naar]) if (id) { const p = data.potjes.find((x) => x.id === id); if (f.datum.value < p.startdatum) throw new Error(`${p.naam} begint pas op ${dag(p.startdatum, true)}.`); }
    if (!oud && soort !== 'extra' && c > stand(laatsteJaar()).alle.get(f.potje.value).saldo && !confirm('Dit bedrag is hoger dan het saldo. Het saldo wordt dan negatief. Toch opslaan?')) return false;
    await db.bewaar('boekingen', [{ id: oud?.id || nieuwId(), datum: f.datum.value, soort, potje_id: f.potje.value, naar_potje_id: naar, bedrag: c / 100, notitie: f.notitie.value.trim(), melding: oud?.soort === soort ? oud.melding : true }]);
  },
  async inleg(f) {
    const per = f.dataset.periode, regels = $$('input[data-gepland]', f).map((i) => ({ id: i.name, c: eis(i.value, naam(i.name)), g: Number(i.dataset.gepland) }));
    if (f.dataset.geboekt) {
      const rijen = data.boekingen.filter((b) => b.periode === per).map((b) => ({ b, c: regels.find((r) => r.id === b.potje_id).c })).filter((x) => x.c !== R.cent(x.b.bedrag)).map((x) => ({ ...x.b, bedrag: x.c / 100 }));
      if (rijen.length) await db.bewaar('boekingen', rijen);
      return;
    }
    const plan = regels.filter((r) => r.c !== r.g).map((r) => ({ potje_id: r.id, periode: per, bedrag: r.c / 100 }));
    if (plan.length) await db.bewaar('inleg_plan', plan);
    for (const r of regels) if (r.c === r.g && R.planVan(data, r.id, per)) await db.wis('inleg_plan', { potje_id: r.id, periode: per });
  },
  async potje(f) {
    const id = f.dataset.id, oud = data.potjes.find((p) => p.id === id), m = f.methode.value;
    if (!f.naam.value.trim()) throw new Error('Geef het potje een naam.');
    if (data.potjes.some((p) => p.id !== id && !p.gestopt_op && p.naam.toLowerCase() === f.naam.value.trim().toLowerCase())) throw new Error('Er is al een potje met deze naam.');
    const c = { methode: m, maandbedrag: eis(f.maand.value, 'Maandbedrag') / 100, jaarbedrag: eis(f.jaar.value, 'Jaarbedrag') / 100, streefbedrag: eis(f.streef.value, 'Gewenste buffer') / 100, doelbedrag: m === 'eenmalig' ? eis(f.doel.value, 'Doelbedrag') / 100 : 0, datum: m === 'doorlopend' ? null : f.datum.value || null, verwacht: !f.verwacht || f.type.value === 'afschrijving' || !f.verwacht.value.trim() ? null : eis(f.verwacht.value, 'Verwachte uitgaven') / 100 };
    if (m === 'eenmalig' && (!c.doelbedrag || !c.datum)) throw new Error('Vul bij een doel met einddatum het bedrag en de datum in.');
    const start = oud ? oud.startdatum : f.startdatum.value;
    if (m === 'eenmalig' && c.datum <= start) throw new Error('De einddatum moet na de startdatum liggen.');
    if (oud && f.dataset.bron === 'jaar' && R.cent(c.jaarbedrag) < stand().alle.get(id).gepland) throw new Error(`Het jaarbedrag is lager dan wat voor ${jaar()} al gepland is. Verlaag in plaats daarvan het maandbedrag.`);
    const potje = { id: id || nieuwId(), naam: f.naam.value.trim(), type: f.type.value, notitie: f.notitie.value.trim(), startsaldo: eis(f.start.value, 'Startsaldo') / 100, startdatum: start, inleg_vanaf: oud ? oud.inleg_vanaf : start, gestopt_op: oud ? oud.gestopt_op : null };
    const jaren = oud ? [jaar()] : data.jaren.filter((j) => !j.afgesloten && j.jaar >= R.jaarVan(start)).map((j) => j.jaar);
    await db.rpc('bewaar_potje', { p_potje: potje, p_jaren: jaren.map((j) => ({ ...c, jaar: j, maandbedrag: j === (oud ? jaar() : R.jaarVan(start)) ? c.maandbedrag : R.gewoneMaand(R.cent(c.maandbedrag), R.cent(c.jaarbedrag)) / 100 })) });
  },
  async verwacht(f) {
    const s = stand().alle.get(f.dataset.id), { ontbreekt, ...c } = s.config, nog = eis(f.nog.value, 'Nog te verwachten');
    await db.bewaar('potje_jaar', [{ ...c, potje_id: f.dataset.id, jaar: jaar(), verwacht: f.nog.value.trim() ? (s.uitgaven + nog) / 100 : null }]);
  },
  async extraplan(f) {
    const oud = data.extras.find((x) => x.id === f.dataset.id), titel = f.naam.value.trim(), c = eis(f.bedrag.value, 'Te verdelen bedrag'), maand = Number(f.maand.value);
    if (!titel) throw new Error('Geef de extra een naam.');
    if (!c) throw new Error('Vul het bedrag in dat je verwacht te verdelen.');
    const v = eisVerdeling(f, c);
    await db.bewaar('extras', [{ id: oud?.id || nieuwId(), naam: titel, maand, bedrag: c / 100, jaarlijks: f.herhaling.value === 'jaar', vanaf_jaar: oud ? oud.vanaf_jaar : vanafJaar(maand), verdeling: v.regels.map((r) => ({ id: r.id, bedrag: r.bedrag / 100 })), rest: v.rest }]);
  },
  async extraboek(f) {
    const id = f.dataset.id || nieuwId(), titel = f.naam.value.trim(), c = eis(f.bedrag.value, 'Te verdelen'), datum = f.datum.value, j = R.jaarVan(datum);
    if (!titel) throw new Error('Geef de extra een naam.');
    if (!c) throw new Error('Vul het bedrag in dat je wilt verdelen.');
    const v = eisVerdeling(f, c), delen = [...v.regels, { id: v.rest, bedrag: v.over }].filter((r) => r.bedrag);
    if (!data.jaren.some((x) => x.jaar === j)) throw new Error(`${j} is nog niet gestart in de app.`);
    if (dicht(j)) throw new Error(`${j} is afgesloten. Heropen het eerst bij Instellingen.`);
    for (const r of delen) { const p = data.potjes.find((x) => x.id === r.id); if (datum < p.startdatum) throw new Error(`${p.naam} begint pas op ${dag(p.startdatum, true)}.`); }
    await db.rpc('boek_extra', {
      p_ontvangst: { id, extra_id: f.dataset.extra || null, jaar: f.dataset.extra ? Number(f.dataset.jaar) : j, naam: titel, datum, bedrag: c / 100, rest: v.rest, overgeslagen: false },
      p_boekingen: delen.map((r) => ({ id: nieuwId(), datum, soort: 'extra', potje_id: r.id, naar_potje_id: null, bedrag: r.bedrag / 100, notitie: '', melding: true, ontvangst_id: id }))
    });
  },
  async leeg(f) {
    const s = stand(laatsteJaar()).alle.get(f.dataset.id), naar = f.naar.value || null;
    await db.bewaar('boekingen', [{ id: nieuwId(), datum: klem(vandaag(), laatsteJaar()), soort: naar ? 'overboeking' : 'uitgave', potje_id: f.dataset.id, naar_potje_id: naar, bedrag: s.saldo / 100, melding: false, notitie: 'Potje leeggemaakt' }]);
  },
  async nieuwjaar(f) {
    const l = laatsteJaar(), st = stand(l);
    const rijen = st.potjes.map((s) => {
      const c = eis(f.elements[s.potje.id].value, s.potje.naam), k = s.config;
      return { potje_id: s.potje.id, methode: k.methode, maandbedrag: R.gewoneMaand(s.maand, c) / 100, jaarbedrag: c / 100, streefbedrag: k.streefbedrag, doelbedrag: k.doelbedrag, verwacht: k.verwacht ?? null, datum: k.methode === 'jaarlijks' && k.datum ? R.stortdatum(R.jaarVan(k.datum) + 1, Number(k.datum.slice(5, 7)), Number(k.datum.slice(8, 10))) : k.datum };
    });
    await db.rpc('start_jaar', { p_jaar: l + 1, p_potjes: rijen });
  }
};
const KLAAR = { mutatie: 'Mutatie opgeslagen', koersen: 'Koersen opgeslagen', koers: 'Koers opgeslagen', naam: 'Naam opgeslagen', verwacht: 'Verwachting opgeslagen', extraplan: 'Plan opgeslagen', extraboek: 'Extra geboekt', boeking: 'Boeking opgeslagen', inleg: 'Inleg bewaard', potje: 'Potje opgeslagen', leeg: 'Potje is leeg', nieuwjaar: 'Nieuw jaar gestart' };
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, n = f.dataset.form;
  const naar = { zoekmunt: undefined, mutatie: f.dataset.terug, koersen: '/beleggen', koers: `/belegging/${f.dataset.id}`, naam: f.dataset.tabel === 'beleggingen' ? `/belegging/${f.dataset.id}` : '/beleggen', extraplan: '/extras', extraboek: '/extras', boeking: f.dataset.terug, inleg: f.dataset.geboekt ? '/boekingen' : '/', potje: f.dataset.id ? `/potje/${f.dataset.id}` : '/', verwacht: `/potje/${f.dataset.id}`, leeg: undefined, nieuwjaar: '/', login: '/', leegbegin: '/' }[n];
  actiedeel = f;
  doe(() => formulieren[n](f), KLAAR[n], naar);
});

const acties = {
  ...belegacties,
  meldaan() { meld(M.aan, 'Meldingen staan aan'); },
  melduit() { meld(M.uit, 'Meldingen staan uit'); },
  meldtest() { meld(M.test, 'Testmelding verstuurd'); },
  async oefen() { db = oefenDb(vandaag()); await herlaad(); ga('/', true); },
  uit() { if (!db.demo && !confirm('Uitloggen op dit apparaat?')) return; (db.demo ? Promise.resolve() : M.uit(db).catch(() => {})).then(() => db.uit()).finally(() => { data = null; db = ingesteld ? echteDb() : null; ga('/', true); }); },
  wisboeking(k) { if (confirm('Deze boeking verwijderen? Dit kan niet ongedaan worden gemaakt.')) doe(() => db.wis('boekingen', { id: k.dataset.id }), 'Boeking verwijderd', '/boekingen'); },
  wisextra(k) { if (confirm('Dit plan verwijderen? Wat al geboekt is, blijft staan.')) doe(async () => { for (const o of data.ontvangsten) if (o.extra_id === k.dataset.id && o.overgeslagen && !dicht(o.jaar)) await db.wis('ontvangsten', { id: o.id }); await db.wis('extras', { id: k.dataset.id }); }, 'Plan verwijderd', '/extras'); },
  wisontvangst(k) { if (confirm('Deze boeking bij alle potjes verwijderen? Dit kan niet ongedaan worden gemaakt.')) doe(() => db.rpc('wis_ontvangst', { p_id: k.dataset.id }), 'Boeking verwijderd', '/extras'); },
  slaover(k) {
    const e = data.extras.find((x) => x.id === k.dataset.id), j = Number(k.dataset.jaar);
    doe(() => db.rpc('boek_extra', { p_ontvangst: { id: nieuwId(), extra_id: e.id, jaar: j, naam: e.naam, datum: R.stortdatum(j, e.maand, 1), bedrag: 0, rest: e.rest, overgeslagen: true }, p_boekingen: [] }), `${e.naam} overgeslagen in ${j}`, '/extras');
  },
  wispotje(k) { if (confirm('Dit potje helemaal verwijderen? Dit kan niet ongedaan worden gemaakt.')) doe(() => db.wis('potjes', { id: k.dataset.id }), 'Potje verwijderd', '/'); },
  inlegstop(k) {
    const s = stand().alle.get(k.dataset.id), { ontbreekt, ...c } = s.config;
    doe(() => db.bewaar('potje_jaar', [{ ...c, maandbedrag: 0, jaarbedrag: 0 }]), 'De maandinleg voor dit potje is gestopt');
  },
  stop(k) {
    const p = data.potjes.find((x) => x.id === k.dataset.id);
    doe(() => db.rpc('bewaar_potje', { p_potje: { ...p, gestopt_op: klem(vandaag(), laatsteJaar()) }, p_jaren: [] }), `${p.naam} staat in het archief`, '/');
  },
  hergebruik(k) {
    const p = data.potjes.find((x) => x.id === k.dataset.id), l = laatsteJaar(), v = klem(vandaag(), l);
    if (dicht(l)) return toast(`${l} is afgesloten. Heropen het eerst.`);
    const oud = data.potje_jaar.filter((c) => c.potje_id === p.id).sort((a, b) => b.jaar - a.jaar)[0];
    doe(() => db.rpc('bewaar_potje', { p_potje: { ...p, gestopt_op: null, inleg_vanaf: v > p.startdatum ? v : p.startdatum }, p_jaren: oud && oud.jaar !== l ? [{ ...oud, jaar: l }] : [] }), `${p.naam} is weer actief`, '/');
  },
  bekijk(k) { const p = data.potjes.find((x) => x.id === k.dataset.id); doe(() => db.bewaar('instellingen', [{ stortdag: data.instellingen.stortdag, jaar_in_beeld: R.jaarVan(p.gestopt_op) }]), '', `/potje/${p.id}`, false); },
  jaar(k) {
    const j = Number(k.dataset.jaar), nu = dicht(j);
    if (nu) {
      const later = data.jaren.find((x) => x.jaar > j && x.afgesloten);
      if (later) return toast(`Heropen eerst ${later.jaar}: de startsaldi daarvan hangen af van ${j}.`);
    } else {
      const eerder = data.jaren.find((x) => x.jaar < j && !x.afgesloten);
      if (eerder) return toast(`Sluit eerst ${eerder.jaar} af.`);
      const open = R.stortdatum(j, 12, data.instellingen.stortdag) > vandaag();
      if (!confirm(`${j} afsluiten?${open ? ` Let op: de maandinleg die in ${j} nog moet komen, wordt dan niet geboekt.` : ''} Je kunt het jaar later weer openen.`)) return;
    }
    doe(() => db.bewaar('jaren', [{ jaar: j, afgesloten: !nu }]), nu ? `${j} is weer open` : `${j} is afgesloten`);
  },
  kopie() {
    const schoon = (r) => r.map(({ user_id, ...x }) => x), { user_id, ...inst } = data.instellingen;
    const o = { app: 'spaarpotjes', versie: 1, gemaakt: new Date().toISOString(), instellingen: inst, ...Object.fromEntries(['jaren', 'potjes', 'potje_jaar', 'boekingen', 'inleg_plan', 'extras', 'ontvangsten', 'platforms', 'beleggingen', 'mutaties', 'koersen'].map((t) => [t, schoon(data[t])])) };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o, null, 1)], { type: 'application/json' })); a.download = `spaarpotjes-${vandaag()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  },
  terugzetten() { $('[data-bestand]').click(); }
};
document.addEventListener('click', (e) => {
  const k = e.target.closest('[data-actie]'); if (k && !bezig) { actiedeel = k.thuis || k.closest('form'); return acties[k.dataset.actie](k); }
  const m = e.target.closest('[data-maand]');
  if (m) { if (m.dataset.maand) $('[data-maandtekst]').textContent = m.dataset.maand[0].toUpperCase() + m.dataset.maand.slice(1); $$('[data-maand]').forEach((x) => x.setAttribute('aria-pressed', x === m && x.getAttribute('aria-pressed') !== 'true')); }
  const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; teken(); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if ('bkeuze' in t.dataset) { bkeuze = t.value; teken(); }
  if (t.dataset.mf) { mfilter[t.dataset.mf] = t.value; teken(); }
  if ('koersdag' in t.dataset && t.value) naarKoersdag(t.value);
  if (t.dataset.bf) { bfilter[t.dataset.bf] = t.value; teken(); }
  if (t.dataset.inst === 'jaar') doe(() => db.bewaar('instellingen', [{ stortdag: data.instellingen.stortdag, jaar_in_beeld: Number(t.value) }]), `${t.value} wordt getoond`);
  if (t.dataset.inst === 'dag') {
    const d = Number(t.value), extra = R.teBoeken({ ...data, instellingen: { ...data.instellingen, stortdag: d } }, vandaag());
    if (extra.length && !confirm(`Op deze dag had de inleg van ${maandnaam(extra[0].periode)} al moeten gebeuren. Die inleg wordt dan direct geboekt. Doorgaan?`)) return teken();
    doe(() => db.bewaar('instellingen', [{ stortdag: d, jaar_in_beeld: jaar() }]), 'Inlegdag gewijzigd');
  }
  if ('bestand' in t.dataset && t.files[0]) {
    let o; try { o = JSON.parse(await t.files[0].text()); } catch { o = null; }
    t.value = '';
    if (o?.app !== 'spaarpotjes' || !Array.isArray(o.potjes)) return toast('Dit is geen bestand van Spaarpotjes.');
    if (data.potjes.length && !confirm(`Alles wat nu in de app staat, wordt vervangen door dit bestand (${o.potjes.length} potjes, ${o.boekingen.length} boekingen). Doorgaan?`)) return;
    doe(() => db.rpc('terugzetten', { p: o }), `${o.potjes.length} potjes ingelezen`, '/');
  }
});
// Na een tijdje terug in de app: ververs, maar nooit terwijl er een formulier open staat.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && data && !db.demo && !bezig && Date.now() - geladenOp > 60000 && !$('form')) herlaad().then(teken).catch(() => {});
});

// ---------- start ----------
async function begin() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!ingesteld) return teken();
  db = echteDb();
  try { if (await db.sessie()) await herlaad(); teken(); if (data) M.bijwerken(db).catch(() => {}); } catch (e) {
    console.error(e);
    app.innerHTML = h`<div style="margin:auto;text-align:center"><p>${foutTekst(e)}</p><button style="margin-top:16px" id="opnieuw">Opnieuw proberen</button> <button style="margin-top:16px" data-actie="uit">Uitloggen</button></div>`.s;
    $('#opnieuw').addEventListener('click', () => location.reload());
  }
}
begin();
