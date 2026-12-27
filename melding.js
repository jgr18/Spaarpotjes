// Pushmeldingen op dit apparaat aan- en uitzetten.
const VLAG = 'spaarpotjes-melding';
const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
export const kan = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const vlag = (v) => { try { if (v === undefined) return localStorage.getItem(VLAG) === 'aan'; if (v) localStorage.setItem(VLAG, 'aan'); else localStorage.removeItem(VLAG); } catch { return false; } };
const naarBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const zelfde = (a, b) => a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
const abonnement = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
const dienst = () => Promise.race([navigator.serviceWorker.ready, wacht(10000).then(() => { throw new Error('De app is nog niet helemaal geladen. Sluit hem, open hem opnieuw en probeer het nog eens.'); })]);
const GEENFUNCTIE = 'De functie in Supabase reageert niet. Controleer of hij spaarpotjes-melding heet en of Verify JWT uit staat.';

export async function staat() {
  if (!kan()) return 'kan-niet';
  if (Notification.permission === 'denied') return 'geblokkeerd';
  return Notification.permission === 'granted' && vlag() && await abonnement() ? 'aan' : 'uit';
}
async function haalSleutel(db) {
  for (let i = 0; i < 12; i++) { const k = await db.rpc('push_sleutel', {}); if (k) return k; await wacht(1500); }
  throw new Error(GEENFUNCTIE);
}
async function abonneer(db) {
  const k = naarBytes(await haalSleutel(db)), reg = await dienst();
  let s = await reg.pushManager.getSubscription();
  if (s && !zelfde(s.options.applicationServerKey, k)) { await s.unsubscribe(); s = null; }
  if (!s) {
    try { s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); } catch (e) {
      if (e.name === 'AbortError') throw new Error(navigator.brave ? 'Brave houdt pushmeldingen tegen. Zet in Brave bij Instellingen, onder privacy, de optie voor pushberichten via Google-services aan. Sluit Brave daarna helemaal af en probeer het opnieuw.' : 'De browser kan geen verbinding maken met de pushdienst. Probeer het later opnieuw.');
      throw e;
    }
  }
  const j = s.toJSON();
  await db.bewaar('push', [{ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }]);
  vlag(true);
  return j.endpoint;
}
export async function aan(db) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Je hebt geen toestemming gegeven voor meldingen. Dat kun je wijzigen bij de site-instellingen van je browser.');
  await abonneer(db);
}
export async function uit(db) {
  vlag(false);
  if (!kan()) return;
  const s = await abonnement();
  if (s) { await db.wis('push', { endpoint: s.endpoint }); await s.unsubscribe(); }
}
export async function test(db) {
  const e = await abonneer(db);
  await db.rpc('testmelding', {});
  for (let i = 0; i < 12; i++) {
    await wacht(1500);
    const r = (await db.lees('push')).find((x) => x.endpoint === e);
    if (!r) throw new Error('Dit apparaat is niet meer aangemeld. Zet de meldingen uit en weer aan.');
    if (r.fout) throw new Error(r.fout);
    if (r.verzonden_op) return;
  }
  throw new Error(GEENFUNCTIE);
}
// Bij het openen: houd de aanmelding actueel als de browser hem heeft vernieuwd.
export async function bijwerken(db) { if (kan() && vlag() && Notification.permission === 'granted') await abonneer(db); }
