// Verbinding met Supabase, plus een oefenversie die alles alleen in het geheugen bewaart.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
export const ingesteld = /^https:\/\/\S+$/.test(SUPABASE_URL) && SUPABASE_KEY.length > 20;
const TABELLEN = ['potjes', 'potje_jaar', 'boekingen', 'inleg_plan', 'jaren', 'extras', 'ontvangsten', 'platforms', 'beleggingen', 'mutaties', 'koersen'];
const SLEUTEL = { potjes: 'id', potje_jaar: 'potje_id,jaar', boekingen: 'id', inleg_plan: 'potje_id,periode', jaren: 'user_id,jaar', instellingen: 'user_id', push: 'user_id,endpoint', extras: 'id', ontvangsten: 'id', platforms: 'id', beleggingen: 'id', mutaties: 'id', koersen: 'belegging_id,datum' };

export function echteDb() {
  // Eigen naam voor de sessie: andere apps op hetzelfde adres delen anders deze login.
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'spaarpotjes-login', detectSessionInUrl: false } });
  const goed = ({ data, error }) => { if (error) throw error; return data; };
  const alles = async (t) => {
    const uit = [], orde = SLEUTEL[t].split(',');
    for (let i = 0; ; i += 1000) {
      let q = sb.from('sp_' + t).select('*');
      for (const k of orde) q = q.order(k);
      const r = goed(await q.range(i, i + 999));
      uit.push(...r);
      if (r.length < 1000) return uit;
    }
  };
  return {
    demo: false,
    async sessie() { return goed(await sb.auth.getSession()).session; },
    async login(email, password) { return goed(await sb.auth.signInWithPassword({ email, password })); },
    async uit() { return sb.auth.signOut({ scope: 'local' }); },
    async laad() {
      const [inst, ...rest] = await Promise.all([sb.from('sp_instellingen').select('*').maybeSingle().then(goed), ...TABELLEN.map(alles)]);
      return Object.assign({ instellingen: inst || { stortdag: 26, jaar_in_beeld: null } }, Object.fromEntries(TABELLEN.map((t, i) => [t, rest[i]])));
    },
    async bewaar(t, rijen, negeerDubbel = false) {
      goed(await sb.from('sp_' + t).upsert(rijen, { onConflict: negeerDubbel ? 'user_id,potje_id,periode' : SLEUTEL[t], ignoreDuplicates: negeerDubbel }));
    },
    async wis(t, waar) { goed(await sb.from('sp_' + t).delete().match(waar)); },
    async rpc(n, a) { return goed(await sb.rpc('sp_' + n, a)); },
    async lees(t) { return goed(await sb.from('sp_' + t).select('*')); }
  };
}

export function oefenDb(vandaag) {
  const j = Number(vandaag.slice(0, 4)), id = () => crypto.randomUUID();
  const V = [['Vakantie', 400, 150, 2000, 'jaarlijks'], ['Kleding', 120, 40, 200, 'doorlopend'], ['Nieuwe fiets', 200, 75, 0, 'eenmalig'], ['Onderhoud auto', 600, 60, 500, 'jaarlijks'], ['Afschrijving wasmachine', 180, 15, 0, 'doorlopend']];
  let d = { instellingen: { stortdag: 26, jaar_in_beeld: j }, jaren: [{ jaar: j, afgesloten: false }], potjes: [], potje_jaar: [], boekingen: [], inleg_plan: [] };
  for (const [naam, start, m, streef, methode] of V) {
    const p = { id: id(), naam, type: naam.startsWith('Afschr') ? 'afschrijving' : 'reservering', notitie: '', startsaldo: start, startdatum: `${j}-01-01`, inleg_vanaf: `${j}-01-01`, gestopt_op: null };
    d.potjes.push(p);
    d.potje_jaar.push({ potje_id: p.id, jaar: j, methode, maandbedrag: m, jaarbedrag: m * 12, streefbedrag: streef, doelbedrag: methode === 'eenmalig' ? 900 : 0, datum: methode === 'doorlopend' ? null : `${j + 1}-07-01` });
  }
  d = { extras: [], ontvangsten: [], platforms: [], beleggingen: [], mutaties: [], koersen: [], ...d };
  const zelfde = (t, a, b) => SLEUTEL[t].split(',').filter((k) => k !== 'user_id').every((k) => a[k] === b[k]);
  const zet = (t, r) => { const i = d[t].findIndex((x) => zelfde(t, x, r)); if (i < 0) d[t].push({ id: id(), created_at: new Date(Date.now() + d[t].length).toISOString(), ...r }); else d[t][i] = { ...d[t][i], ...r }; };
  return {
    demo: true, async sessie() { return {}; }, async uit() {},
    async laad() { return structuredClone(d); },
    async bewaar(t, rijen, negeer) {
      for (const r of [].concat(rijen)) {
        if (t === 'instellingen') Object.assign(d.instellingen, r);
        else if (!negeer || !d[t].some((x) => x.potje_id === r.potje_id && x.periode === r.periode)) zet(t, r);
      }
    },
    async wis(t, waar) {
      d[t] = d[t].filter((r) => !Object.entries(waar).every(([k, v]) => r[k] === v));
      if (t === 'potjes') d.potje_jaar = d.potje_jaar.filter((c) => c.potje_id !== waar.id);
    },
    async rpc(n, a) {
      if (n === 'start_jaar') { d.jaren.push({ jaar: a.p_jaar, afgesloten: false }); a.p_potjes.forEach((c) => zet('potje_jaar', { ...c, jaar: a.p_jaar })); d.instellingen.jaar_in_beeld = a.p_jaar; }
      if (n === 'bewaar_potje') { zet('potjes', a.p_potje); a.p_jaren.forEach((c) => zet('potje_jaar', { ...c, potje_id: a.p_potje.id })); }
      if (n === 'terugzetten') { const { instellingen, jaren, potjes, potje_jaar, boekingen, inleg_plan, extras = [], ontvangsten = [], platforms = d.platforms, beleggingen = d.beleggingen, mutaties = d.mutaties, koersen = d.koersen } = structuredClone(a.p); d = { instellingen, jaren, potjes, potje_jaar, boekingen, inleg_plan, extras, ontvangsten, platforms, beleggingen, mutaties, koersen }; }
      if (n === 'boek_extra') { d.boekingen = d.boekingen.filter((x) => x.ontvangst_id !== a.p_ontvangst.id); zet('ontvangsten', a.p_ontvangst); a.p_boekingen.forEach((x) => zet('boekingen', x)); }
      if (n === 'wis_ontvangst') { d.boekingen = d.boekingen.filter((x) => x.ontvangst_id !== a.p_id); d.ontvangsten = d.ontvangsten.filter((x) => x.id !== a.p_id); }
    }
  };
}
