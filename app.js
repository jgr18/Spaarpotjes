import * as R from './reken.js';
import { ingesteld, echteDb, oefenDb } from './db.js';
import * as M from './melding.js';

const VERSIE = 'v0.9';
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
async function doe(werk, klaar, naar, vervang = true) {
  if (bezig) return;
  bezig = true;
  const knoppen = $$('button'); knoppen.forEach((b) => { b.disabled = true; });
  const f = $('.fout'); if (f) f.textContent = '';
  try {
    if (await werk() === false) return;
    await herlaad();
    if (klaar) toast(klaar);
    if (naar === undefined) teken(); else ga(naar, vervang);
  } catch (e) {
    console.error(e);
    const el = $('.fout');
    if (el) { el.textContent = foutTekst(e); el.scrollIntoView({ block: 'center' }); } else toast(foutTekst(e));
  } finally { bezig = false; knoppen.forEach((b) => { b.disabled = false; }); }
}

// ---------- onderdelen ----------
const nav = (a) => h`<nav aria-label="Menu"><a href="#/" ${a === 'potjes' ? h`aria-current="page"` : ''}>Potjes</a><a href="#/boekingen" ${a === 'boekingen' ? h`aria-current="page"` : ''}>Boekingen</a><a href="#/inleg" ${a === 'inleg' ? h`aria-current="page"` : ''}>Inleg</a>${dicht() ? h`<span></span>` : h`<a class="plus" href="#/boeken" aria-label="Nieuwe boeking"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></a>`}</nav>`;
const kop = (terug, tekst = 'Terug', rechts = '') => h`<div class="balk"><a class="tekst" href="#${terug}">${tekst}</a>${rechts}</div>`;
const kopTitel = (t, terug) => h`<div class="balk"><h1 style="font-size:20px">${t}</h1><a class="tekst" href="#${terug}">Annuleren</a></div>`;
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
  if (s.achter) return `${eur(s.achter)} minder ingelegd dan gepland`;
  if (s.uitgeleend) return `${eur(s.uitgeleend)} aan te vullen`;
  if (s.geleend) return `${eur(s.geleend)} geleend van ${[...new Set(s.leende.map((l) => naam(l.van)))].join(', ')}`;
  if (s.config.methode === 'eenmalig' && s.doel) return s.gehaald ? `Doel ${eur(s.doel)} gehaald` : `Doel ${eur(s.doel)}${s.config.datum ? ' op ' + dag(s.config.datum, R.jaarVan(s.config.datum) !== jaar()) : ''}`;
  if (s.potje.type === 'afschrijving') return `Gepland ${eur(s.begin + s.gepland)}`;
  if (s.basis) return `Gewenste buffer ${eur(s.basis)}, ${verschil(s)}`;
  return `${eur(s.maand)} per maand`;
}
const verschil = (s) => s.saldo === s.basis ? 'precies bereikt' : `${eur(Math.abs(s.saldo - s.basis))} ${s.saldo < s.basis ? 'eronder' : 'erboven'}`;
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
  return h`<div class="kalblok"><div class="rij"><b>${titel}</b><span class="klein"><b class="${b.oranje ? 'st-aandacht' : 'inkt'}">${eur(b.x)}</b> van ${eur(b.t)}${uitleg}</span></div>
<div class="kal" role="img" aria-label="${titel}${periode}: ${eur(b.x)} van ${eur(b.t)}, ${b.oranje ? 'loopt uit de pas' : 'op schema'}"><em></em><div style="left:${b.van / 12 * 100}%;width:${n / 12 * 100}%"><i class="${b.oranje ? 'oranje' : ''}" style="width:${Math.round((b.extra ? b.maand : b.vul) * 1000) / 10}%"></i>${b.extra ? h`<i class="extra" style="left:${Math.round(b.maand * 1000) / 10}%;width:${Math.round((b.vul - b.maand) * 1000) / 10}%"></i>` : ''}${Array.from({ length: n - 1 }, (_, k) => h`<s style="left:${(k + 1) / n * 100}%"></s>`)}</div>${nu < 12 ? h`<u style="left:${nu / 12 * 100}%"></u>` : ''}</div>${b.extra ? h`<p class="legenda"><span><i style="background:#185fa5"></i>Maandinleg ${eur(b.x - b.extra)}</span><span><i style="background:#85b7eb"></i>Extra's ${eur(b.extra)}</span></p>` : ''}</div>`;
}
function kalenderVan(s) {
  const k = s.kalender;
  if (!k) return '';
  return h`<h2>Inleg en uitgaven in ${jaar()}</h2>${kalenderkop()}${k.gespaard ? kalenderbalk('Gespaard', k.gespaard, k.nu, k.gespaard.tussen ? ' dit jaar' : '') : ''}${k.inleg ? kalenderbalk('Inleg', k.inleg, k.nu) : ''}${k.uitgaven ? kalenderbalk('Uitgaven', k.uitgaven, k.nuUit) : ''}`;
}
const balk = (titel, waarde, m, links, rechts) => h`<div class="balkblok"><div class="rij vet"><span>${titel}</span><span>${waarde}</span></div>${m}<div class="rij klein"><span>${links}</span><span>${rechts}</span></div></div>`;
function boekingRegel(b, id) {
  const x = R.cent(b.bedrag);
  let titel, sub = dag(b.datum), bedrag, kleur = '';
  if (b.soort === 'inleg') {
    titel = 'Maandinleg'; bedrag = '+ ' + eur(x); kleur = 'st-koers';
    if (x !== R.cent(b.gepland)) sub += `, gepland ${eur(R.cent(b.gepland))}`;
  } else if (b.soort === 'overboeking') {
    const uit = b.potje_id === id || !b.naar_potje_id;
    titel = id ? (uit ? b.naar_potje_id ? `Naar ${naam(b.naar_potje_id)}` : 'Naar betaalrekening' : `Van ${naam(b.potje_id)}`) : `${naam(b.potje_id)} naar ${b.naar_potje_id ? naam(b.naar_potje_id) : 'betaalrekening'}`;
    bedrag = (id || !b.naar_potje_id ? (uit ? '− ' : '+ ') : '') + eur(x); sub += ', overboeking';
    const open = stand().leningen.find((l) => l.id === b.id);
    if (open) { sub += `, nog ${eur(open.open)} aan te vullen`; kleur = 'st-aandacht'; }
  } else {
    const uit = b.soort === 'uitgave';
    const o = b.ontvangst_id && data.ontvangsten.find((x) => x.id === b.ontvangst_id);
    titel = id ? (uit ? 'Uitgave' : o ? o.naam : 'Extra inleg') : naam(b.potje_id);
    if (id && o) sub += ', extra';
    if (!id) sub += uit ? ', uitgave' : ', extra inleg';
    bedrag = (uit ? '− ' : '+ ') + eur(x); kleur = uit ? 'st-tekort' : 'st-koers';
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
  return [h`<div class="balk"><h1 style="font-size:22px">Spaarpotjes</h1><div style="display:flex;gap:8px"><a class="knop licht" href="#/instellingen" aria-label="Jaar ${jaar()}, wijzigen">${jaar()}</a><a class="knop licht icoon" href="#/instellingen" aria-label="Instellingen"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg></a></div></div>
${bevroren()}
<p class="sub" style="margin-top:16px">Samen in alle potjes${jaar() < l ? `, eind ${jaar()}` : ''}</p><p class="groot">${eur(st.saldo)}</p>
<div class="drie cijfers"><div><span class="klein">Ingelegd</span><b>${eur(st.inleg)}</b><span class="klein">van ${eur(st.gepland)}</span>${st.apart ? h`<span class="klein" style="display:block">+ ${eur(st.apart)} extra's</span>` : ''}</div><div><span class="klein">Uitgegeven</span><b>${eur(st.uitgaven)}</b><span class="klein">dit jaar</span></div><div><span class="klein">In te halen</span><b>${eur(st.inhalen)}</b><span class="klein">${st.inhalenBij === 1 ? 'bij 1 potje' : `bij ${st.inhalenBij} potjes`}</span></div></div>
<a class="knop breed licht" style="margin-top:12px" href="#/jaaroverzicht">Jaaroverzicht ${jaar()}</a>
${!dicht() && (nu > l || (nu === l && vandaag().slice(5, 7) === '12')) ? h`<a class="kaart link" href="#/nieuwjaar"><span><b>${l + 1} starten</b>Controleer je jaarbedragen</span><span class="vet">Starten</span></a>` : ''}
${klaar.map((x) => h`<a class="kaart link aandacht" href="#/extra/${x.id}/boeken/${x.jaar}"><span><b>${x.naam} ontvangen?</b>Verwacht: ${eur(x.bedrag)}</span><span class="vet">Boeken</span></a>`)}
${v && !dicht() && R.jaarVan(v.datum) === jaar() ? h`<a class="kaart link" href="#/inleg"><span>Automatische inleg op ${dag(v.datum)}<b>${eur(v.totaal)} over ${v.regels.filter((r) => r.bedrag).length} potjes</b></span><span class="vet">Aanpassen</span></a>` : ''}
<div class="chips">${chip('alle', `Alle ${st.potjes.length}`)}${n('tekort') ? chip('tekort', `Tekort ${n('tekort')}`) : ''}${n('aandacht') ? chip('aandacht', `Aandacht ${n('aandacht')}`) : ''}</div>
${lijst.map((s) => h`<a class="potje" href="#/potje/${s.potje.id}"><span class="rij vet"><span>${s.potje.naam}</span><span>${eur(s.saldo)}</span></span>${meter(s)}<span class="rij klein"><span>${regelTekst(s)}</span><b class="st-${s.status}">${STATUS[s.status]}</b></span></a>`)}
${filter === 'alle' && gestopt.length ? h`<h3 class="gestopt">Gestopt in ${jaar()}</h3>${gestopt.map((s) => h`<a class="potje dof" href="#/potje/${s.potje.id}"><span class="rij vet"><span>${s.potje.naam}</span><span>${eur(s.saldo)}</span></span><span class="rij klein"><span>${eur(s.uitgaven)} uitgegeven in ${jaar()}</span><b>Gestopt op ${dag(s.potje.gestopt_op)}</b></span></a>`)}` : ''}
${dicht() ? '' : h`<a class="knop breed" style="margin-top:16px" href="#/potje/nieuw">Nieuw potje</a>`}`, 'potjes'];
}

// Uitgaven per maand van één potje. Het bedrag verschijnt bij aanwijzen met de muis, of bij tikken op de telefoon.
function maandgrafiek(s) {
  if (!s.uitgaven) return '';
  const top = Math.max(...s.perMaand) / 100, ruw = top / 4, macht = 10 ** Math.floor(Math.log10(ruw)), stap = Math.max(1, [1, 2, 2.5, 5, 10].find((k) => k * macht >= ruw) * macht), hoog = Math.ceil(top / stap - 1e-9) * stap;
  const lijnen = []; for (let v = 0; v <= hoog + stap / 2; v += stap) lijnen.push(v);
  return h`<h2>Uitgaven per maand</h2><div class="maandgrafiek"><div class="raster" aria-hidden="true">${lijnen.map((v) => h`<span style="bottom:${v / hoog * 100}%"><b>${v ? '€\u00a0' : ''}${v.toLocaleString('nl-NL', { useGrouping: 'always' })}</b></span>`)}${lijnen.slice(1).map((v) => h`<i style="bottom:${(v - stap / 2) / hoog * 100}%"></i>`)}</div>
<div class="maanden">${s.perMaand.map((x, i) => h`<button type="button" data-maand="" aria-label="${MND[i]}, ${eur(x)}" aria-pressed="false"><span class="kolom"><i style="height:${x > 0 ? Math.max(1.5, x / 100 / hoog * 100) : 0}%"><em>${eur(x)}</em></i></span><span>${MND[i][0].toUpperCase()}</span></button>`)}</div></div>`;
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
<h2>Alle potjes samen</h2>${kalenderkop()}${kalenderbalk('Inleg', o.samen.inleg, o.samen.nu)}${kalenderbalk('Uitgaven', o.samen.uitgaven, o.samen.nuUit)}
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
const tovBudget = (ruimte) => ruimte ? `${eur(Math.abs(ruimte))} ${ruimte > 0 ? 'lager' : 'hoger'}` : 'Gelijk';
const inschattingTekst = (i) => h`<b>Inschatting totale kosten: ${eur(i.totaal)}</b>Bij hetzelfde tempo komt er tot en met 31 december nog ${eur(i.nog)} bij.`;
function verwachtBlok(s) {
  const v = R.verwachting(s, jaar());
  if (!v || dicht()) return '';
  const i = R.inschatting(data, s, jaar(), vandaag());
  return h`<h2>Verwachte uitgaven in ${jaar()}</h2>${feit('Uitgegeven', eur(s.uitgaven))}${feit('Nog verwacht', eur(v.nog))}${feit('Totaal verwacht', eur(v.totaal))}${feit(`Ten opzichte van budget (${eur(s.budget)})`, tovBudget(v.ruimte), v.ruimte < 0 ? 'st-aandacht' : '')}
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
  return h`<h2>Inleg in ${j}</h2>${feit(s.potje.startdatum > `${j}-01-01` ? `Startsaldo op ${dag(s.potje.startdatum)}` : 'Saldo op 1 januari', eur(s.begin))}${feit('Maandinleg tot nu toe', s.achter ? `${eur(s.inleg - s.apart)} van ${eur(s.gepland)}` : eur(s.inleg - s.apart), s.achter ? 'st-tekort' : '')}${geboekt.map(([k, x]) => feit(k, eur(x)))}
${nog ? feit(`Nog verwacht, ${periode}`, eur(nog), 'dof') : ''}${wacht.map((x) => feit(`${x.naam}, ${x.status === 'klaar' ? 'nog niet geboekt' : `verwacht in ${MND[x.maand - 1]}`}`, eur(x.deel), 'dof'))}
${loopt ? h`${feit(`Verwacht gespaard op ${dag(c.datum, true)}`, eur(eind), eind < s.doel ? 'st-tekort' : '')}${feit('Doel', eur(s.doel))}` : feit(later ? `Totale inleg in ${j}, verwacht` : `Totale inleg in ${j}`, eur(s.inleg + nog + extra))}`;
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
    !s.kalender?.uitgaven && !metBlok && feit('Uitgegeven', eur(s.uitgaven)),
    !metBlok && s.budget && c.methode !== 'eenmalig' && s.verwacht !== s.budget && feit('Budget', eur(s.budget)),
    s.overIn && feit('Ontvangen van andere potjes', eur(s.overIn)), s.overUit && feit('Overgeboekt naar andere potjes', eur(s.overUit)),
    s.bank.som && feit('Overgeboekt naar betaalrekening', eur(s.bank.som)), s.bank.terug && feit('Aangevuld vanaf betaalrekening', eur(s.bank.terug)),
    c.datum && feit(c.methode === 'eenmalig' ? 'Klaar op' : 'Grote uitgave rond', dag(c.datum, true))
  ].map((x) => x || '');
  return [h`${kop(terug, 'Terug', open ? h`<a class="tekst" href="#/potje/${id}/bewerken">Bewerken</a>` : '')}
<h1 style="margin-top:12px">${p.naam}</h1><p class="sub">${p.type === 'afschrijving' ? 'Afschrijving' : 'Reservering'}, ${soort.toLowerCase()}, ${eur(s.maand)} per maand</p>
<p class="groot" style="margin-top:16px">${eur(s.saldo)}</p>${bevroren()}${s.gestopt ? h`<div class="kaart neutraal"><b>Gestopt op ${dag(p.gestopt_op, true)}</b>Dit potje staat in het archief.</div>` : meldingen}
${open ? h`<div class="drie" style="margin-top:20px"><a class="knop" href="#/boeken?soort=uitgave&potje=${id}">Uitgave</a><a class="knop" href="#/boeken?soort=extra&potje=${id}">Extra inleg</a><a class="knop" style="padding:0 4px" href="#/boeken?soort=overboeking&potje=${id}">Overboeken</a></div>` : ''}
${s.basis && c.methode !== 'eenmalig' ? balk('Saldo', eur(s.saldo), meter(s), `Gewenste buffer ${eur(s.basis)}`, verschil(s)) : ''}
${kalenderVan(s)}
${inlegBlok(s)}
${maandgrafiek(s)}
${verwachtBlok(s)}
${overig.some(Boolean) ? h`<h2>Overig</h2>${overig}` : ''}
${p.notitie ? h`<p class="sub" style="margin-top:14px">Notitie: ${p.notitie}</p>` : ''}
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
<form data-form="inleg" data-periode="${per}" data-geboekt="${periode ? 1 : ''}" style="margin-top:12px">${regels.map((r) => h`<label class="regel"><span>${r.potje.naam}<span class="klein af" data-normaal></span></span><input name="${r.potje.id}" data-gepland="${r.gepland}" inputmode="decimal" autocomplete="off" value="${veldgetal(r.bedrag)}" ${vast ? h`disabled` : ''}></label>`)}
<div class="rij" style="margin-top:20px;align-items:baseline"><span class="sub">Totaal</span><b style="font-size:26px" data-totaal></b></div><p class="fout" role="alert"></p>${vast ? '' : h`<button class="hoofd">Bewaren</button>`}</form>`, periode ? null : 'inleg', () => {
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
${rij.length ? rij.map(blok) : h`<p class="sub" style="margin-top:20px">Nog geen extra's in ${j}. Denk aan vakantiegeld of een 13e maand.</p>`}
${later.length ? h`<h2>Later</h2>${later.map((e) => h`<a class="boeking" href="#/extra/${e.id}/bewerken"><span><b>${e.naam}</b><span class="klein">Vanaf ${MND[e.maand - 1]} ${e.vanaf_jaar}</span></span><span>${eur(R.cent(e.bedrag))}</span></a>`)}` : ''}
${open ? h`<div class="twee" style="margin-top:20px"><a class="knop" href="#/extra/nieuw">Extra plannen</a><a class="knop" href="#/extra/los">Losse extra</a></div>` : ''}`, 'inleg'];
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
        const binnen = h`<span><b>${o.naam}</b><span class="klein">${dag(o.datum)}, ${deel.map((x) => `${naam(x.potje_id)} ${eur(R.cent(x.bedrag))}`).join(', ')}</span></span><span class="st-koers">+ ${eur(som)}</span>`;
        uit.push(dicht() ? h`<div class="boeking">${binnen}</div>` : h`<a class="boeking" href="#/ontvangst/${o.id}">${binnen}</a>`); continue;
      }
      if (b.soort !== 'inleg') { uit.push(boekingRegel(b, f.potje || undefined)); continue; }
      if (f.potje) { if (R.cent(b.bedrag) || R.cent(b.gepland)) uit.push(boekingRegel(b, f.potje)); continue; }
      if (gehad) continue; gehad = true;
      const som = inleg.reduce((t, x) => t + R.cent(x.bedrag), 0), anders = inleg.filter((x) => R.cent(x.bedrag) !== R.cent(x.gepland));
      const tekst = anders.length ? anders.map((x) => `${naam(x.potje_id)} ${eur(R.cent(x.bedrag))} van ${eur(R.cent(x.gepland))}`).join(', ') : 'volgens plan';
      uit.push(h`<a class="boeking" href="#/inleg/${b.periode}"><span><b>Maandinleg</b><span class="klein">${dag(b.datum)}, ${tekst}</span></span><span class="st-koers">+ ${eur(som)}</span></a>`);
    }
    return uit.length ? h`<h2 style="font-size:15px;color:var(--grijs)">${maandnaam(m)[0].toUpperCase() + maandnaam(m).slice(1)} ${m.slice(0, 4)}</h2>${uit}` : '';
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
${inPlan.length ? h`<p class="sub" style="margin-top:16px">Dit potje staat in het verdeelplan van ${inPlan.map((e) => e.naam).join(' en ')}. Controleer na het stoppen de verdeling bij Inleg, Extra's.</p>` : ''}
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
<input type="file" accept=".json,application/json" data-bestand hidden><p class="klein" style="margin-top:20px">Spaarpotjes ${VERSIE}</p>`, null, () => { if (!db.demo) toonMelding(); }];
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
  return [h`${kop('/instellingen')}<h1 style="margin:12px 0">Archief</h1>${p.length ? p.map((x) => h`<div class="regel" style="padding:8px 0"><button data-actie="bekijk" data-id="${x.id}" style="border:0;padding:0;text-align:left;justify-content:flex-start;flex-grow:1"><span><b>${x.naam}</b><span class="klein">Gestopt op ${dag(x.gestopt_op, true)}</span></span></button><button data-actie="hergebruik" data-id="${x.id}">Activeren</button></div>`) : h`<p class="sub">Nog geen gestopte potjes.</p>`}`];
}

function schermNieuwJaar() {
  const l = laatsteJaar(), n = l + 1, st = stand(l), rij = [...st.potjes].sort((a, b) => a.potje.naam.localeCompare(b.potje.naam, 'nl'));
  if (R.jaarVan(vandaag()) < l) return [h`${kop('/instellingen')}<p style="margin-top:20px">${n} starten kan vanaf 1 januari ${l}.</p>`];
  return [h`<div class="balk"><h1 style="font-size:20px">Naar ${n}</h1><a class="tekst" href="#/">Later</a></div><p class="sub">Je eindsaldi worden de startsaldi van ${n}. Controleer de jaarbedragen. ${l} blijft open tot je het afsluit.</p>
${st.leningen.length ? h`<div class="kaart aandacht"><b>${st.leningen.length === 1 ? '1 melding gaat' : `${st.leningen.length} meldingen gaan`} mee</b>${st.leningen.map((x) => h`${naam(x.van)}: ${eur(x.open)} aan te vullen, ${x.naar ? `geleend aan ${naam(x.naar)}` : 'overgeboekt naar je betaalrekening'}. `)}</div>` : ''}
<form data-form="nieuwjaar"><div class="rij klein" style="margin-top:20px"><span>Potje</span><span>Jaarbedrag ${n}</span></div>${rij.map((s) => h`<label class="regel"><span>${s.potje.naam}<span class="klein" data-pm></span>${s.budget ? h`<span class="klein ${s.uitgaven > s.budget ? 'af' : ''}">${l}: ${eur(s.uitgaven)} uitgegeven van ${eur(s.budget)}</span>` : ''}</span><input name="${s.potje.id}" inputmode="decimal" autocomplete="off" value="${veldgetal(s.jaarbedrag)}"></label>`)}<p class="fout" role="alert"></p><button class="hoofd">${n} starten</button></form>`, null, () => {
    const f = $('form'), t = () => $$('.regel input', f).forEach((i) => { const c = lees(i.value); $('[data-pm]', i.parentElement).textContent = c === null ? 'Ongeldig bedrag' : `${eur(Math.round(c / 12))} per maand`; });
    f.addEventListener('input', t); t();
  }];
}

const schermBegin = () => [h`<h1 style="margin-top:48px">Welkom</h1><p class="sub" style="margin-top:6px">Er staan nog geen potjes in de app.</p>
<div class="kaart"><b>Je potjes uit Excel</b>Kies het bestand startgegevens.json. Daarna staan je potjes en startsaldi klaar.<button class="hoofd" data-actie="terugzetten">Bestand kiezen</button></div><input type="file" accept=".json,application/json" data-bestand hidden>
<h2>Of begin leeg</h2><form data-form="leegbegin" style="flex-grow:0"><label class="veld" style="margin-top:4px">Jaar<input name="jaar" type="number" min="2000" max="2100" value="${R.jaarVan(vandaag())}"></label><p class="fout" role="alert"></p><button class="breed">Leeg beginnen</button></form><button class="gevaar" data-actie="uit">Uitloggen</button>`];

const schermLogin = () => [h`<h1 style="margin-top:72px">Spaarpotjes</h1><p class="sub" style="margin-top:6px">Log één keer in op dit apparaat. Daarna opent de app direct met je potjes.</p>
<form data-form="login" style="margin-top:16px"><label class="veld">E-mailadres<input name="email" type="email" required autocomplete="username"></label><label class="veld">Wachtwoord<input name="ww" type="password" required autocomplete="current-password"></label><p class="fout" role="alert"></p><button class="hoofd">Inloggen</button></form>`];
const schermNietIngesteld = () => [h`<h1 style="margin-top:72px">Bijna klaar</h1><p class="sub" style="margin-top:8px">De app is nog niet verbonden met Supabase. Vul de twee waarden in het bestand config.js in, zoals in de handleiding staat.</p><button class="hoofd" style="margin-top:24px" data-actie="oefen">Alvast rondkijken met voorbeeldpotjes</button><p class="klein" style="margin-top:10px">Wat je daar invult, wordt niet bewaard.</p>`];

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
  if (d[0] === 'nieuwjaar') return schermNieuwJaar();
  return schermOverzicht();
}
function teken() {
  const [inhoud, tab, na] = kies();
  app.className = tab ? 'metnav' : '';
  app.innerHTML = (db?.demo ? '<div class="oefen">Oefenversie: niets wordt bewaard</div>' : '') + inhoud + (tab ? nav(tab) : '');
  na?.();
}
window.addEventListener('hashchange', () => { teken(); window.scrollTo(0, 0); });

// ---------- acties ----------
const formulieren = {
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
const KLAAR = { verwacht: 'Verwachting opgeslagen', extraplan: 'Plan opgeslagen', extraboek: 'Extra geboekt', boeking: 'Boeking opgeslagen', inleg: 'Inleg bewaard', potje: 'Potje opgeslagen', leeg: 'Potje is leeg', nieuwjaar: 'Nieuw jaar gestart' };
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, n = f.dataset.form;
  const naar = { extraplan: '/extras', extraboek: '/extras', boeking: f.dataset.terug, inleg: f.dataset.geboekt ? '/boekingen' : '/', potje: f.dataset.id ? `/potje/${f.dataset.id}` : '/', verwacht: `/potje/${f.dataset.id}`, leeg: undefined, nieuwjaar: '/', login: '/', leegbegin: '/' }[n];
  doe(() => formulieren[n](f), KLAAR[n], naar);
});

const acties = {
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
    const o = { app: 'spaarpotjes', versie: 1, gemaakt: new Date().toISOString(), instellingen: inst, ...Object.fromEntries(['jaren', 'potjes', 'potje_jaar', 'boekingen', 'inleg_plan', 'extras', 'ontvangsten'].map((t) => [t, schoon(data[t])])) };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o, null, 1)], { type: 'application/json' })); a.download = `spaarpotjes-${vandaag()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  },
  terugzetten() { $('[data-bestand]').click(); }
};
document.addEventListener('click', (e) => {
  const k = e.target.closest('[data-actie]'); if (k && !bezig) return acties[k.dataset.actie](k);
  const m = e.target.closest('[data-maand]');
  if (m) { if (m.dataset.maand) $('[data-maandtekst]').textContent = m.dataset.maand[0].toUpperCase() + m.dataset.maand.slice(1); $$('[data-maand]').forEach((x) => x.setAttribute('aria-pressed', x === m && x.getAttribute('aria-pressed') !== 'true')); }
  const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; teken(); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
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
