/* =====================================================================
   DECLIC : application de révision (enfants) + espace parents
   - Connexion par compte (e-mail + mot de passe), via Supabase.
   - Chaque enfant ne voit que sa progression (règles côté serveur).
   - Un parent voit la synthèse de chaque enfant, sans classement.
   ===================================================================== */
(function () {
'use strict';

const CFG = window.DECLIC_CONFIG || {};
const DEMO = !CFG.supabaseUrl || /VOTRE/.test(CFG.supabaseUrl) || !CFG.supabaseKey || /VOTRE/.test(CFG.supabaseKey);
const DUE = [0, 1, 2, 4, 8, 16];       // jours avant de revoir une question, selon sa « boîte »
const SESSION = 10;                    // questions par séance
const $ = s => document.querySelector(s), app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => ymd(new Date());
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };
const daysBetween = (a, b) => { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5); };
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const plain = q => String(q.q || '').replace(/\{\{([^}|]*)[^}]*\}\}/g, '$1');
const blank = () => ({ q: {}, jours: [], serieMax: 0, suiteMax: 0, total: 0, bons: 0, badges: [], hist: [], seances: [], cartes: [], plan: null, uesFinies: [] });
const PL = window.DECLIC_PLAN;
const cacheSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const cacheGet = k => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } };
const uid8 = () => Math.random().toString(36).slice(2, 10);
const fmtH = m => { m = Math.round((m || 0) / 5) * 5; const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`) : `${r} min`; };
const dObj = d => { const [y, m, j] = d.split('-').map(Number); return new Date(y, m - 1, j); };
const fmtD = (d, long) => dObj(d).toLocaleDateString('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
const normUe = s => norm(s || '').replace(/ /g, '');

/* =====================================================================
   Accès aux données : Supabase (réel) ou démonstration (sur l'appareil)
   ===================================================================== */
function supabaseStore() {
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const chk = r => { if (r.error) throw r.error; return r.data; };
  return {
    async userId() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user.id : null; },
    async login(email, password) { const r = await sb.auth.signInWithPassword({ email: email.trim(), password }); if (r.error) throw r.error; return r.data.user.id; },
    async logout() { await sb.auth.signOut(); },
    async changePassword(pw) { const r = await sb.auth.updateUser({ password: pw }); if (r.error) throw r.error; },
    async me(uid) { return chk(await sb.from('membres').select('*').eq('user_id', uid).maybeSingle()); },
    async membres() { return chk(await sb.from('membres').select('*').order('ordre')); },
    async banque() { return chk(await sb.from('banque').select('profil,contenu')); },
    async loadProg(uid) { const d = chk(await sb.from('progression').select('data,updated_at').eq('user_id', uid).maybeSingle()); return d ? d.data : null; },
    async saveProg(uid, data) { chk(await sb.from('progression').upsert({ user_id: uid, data, updated_at: new Date().toISOString() })); },
    async allProg() { return chk(await sb.from('progression').select('user_id,data,updated_at')); }
  };
}
function demoStore() {
  const M = [
    { user_id: 'demo-parent', prenom: 'Parent', role: 'parent', profil: null, niveau: null, ordre: 0 },
    { user_id: 'demo-adrien', prenom: 'Adrien', role: 'enfant', profil: 'adrien', niveau: 'K3 · kinésithérapie, 3e année', ordre: 1 },
    { user_id: 'demo-gabriel', prenom: 'Gabriel', role: 'enfant', profil: 'gabriel', niveau: 'P2 · médecine, 2e année', ordre: 2 },
    { user_id: 'demo-anae', prenom: 'Anaé', role: 'enfant', profil: 'anae', niveau: 'Première scientifique', ordre: 3 }
  ];
  const k = u => 'declic-demo-prog-' + u;
  const get = u => { try { const s = localStorage.getItem(k(u)); return s ? JSON.parse(s) : null; } catch (e) { return null; } };
  return {
    demo: true, M,
    async userId() { try { return sessionStorage.getItem('declic-demo-user'); } catch (e) { return null; } },
    async login(uid) { try { sessionStorage.setItem('declic-demo-user', uid); } catch (e) {} return uid; },
    async logout() { try { sessionStorage.removeItem('declic-demo-user'); } catch (e) {} },
    async changePassword() { throw new Error('Pas de mot de passe en mode démonstration.'); },
    async me(uid) { return M.find(m => m.user_id === uid) || null; },
    async membres() { return M; },
    async banque() { return window.DECLIC_DEMO_BANQUE || []; },
    async loadProg(uid) { return get(uid); },
    async saveProg(uid, data) { try { localStorage.setItem(k(uid), JSON.stringify(data)); } catch (e) {} },
    async allProg() { return M.map(m => ({ user_id: m.user_id, data: get(m.user_id) })).filter(x => x.data); }
  };
}
const store = DEMO ? demoStore() : supabaseStore();

/* =====================================================================
   Banque de questions : lots { chapitres, questions } par profil
   ===================================================================== */
/* Flashcards écrites par l'enfant : un lot de plus, rangé par épreuve */
function persoLot(profil, cartes) {
  const ues = [...new Set((cartes || []).map(c => c.ue || 'Divers'))];
  return { profil, contenu: {
    chapitres: ues.map(u => ({ id: 'perso-' + normUe(u), prof: 'Mes flashcards', nom: u, format: 'Flashcards' })),
    questions: (cartes || []).map(c => ({ id: c.id, ch: 'perso-' + normUe(c.ue || 'Divers'), ue: c.ue || 'Divers', t: 'flash', q: c.q, r: c.r, perso: 1 }))
  } };
}
/* Maîtrise d'une épreuve d'après les quiz DECLIC (null si trop peu de questions) */
function maitriseDe(s, Qs) {
  return E => {
    const u = normUe(E.ue || E.nom), l = Qs.filter(q => q.ue && normUe(q.ue) === u);
    if (l.length < 10) return null;
    return l.reduce((a, q) => a + (s.q[q.id] ? Math.min(s.q[q.id].box, 3) / 3 : 0), 0) / l.length;
  };
}
function buildBank(lots) {
  const chap = [], bank = [];
  for (const l of lots || []) {
    const c = l.contenu || {};
    for (const ch of c.chapitres || []) if (ch && ch.id && !chap.find(x => x.id === ch.id)) chap.push(ch);
    for (const q of c.questions || []) {
      if (!q || !q.id) continue;
      const n = Object.assign({ profil: l.profil }, q);
      const i = bank.findIndex(x => x.id === n.id);
      if (i >= 0) bank[i] = n; else bank.push(n);
    }
  }
  return { chap, bank };
}

/* =====================================================================
   Calculs de maîtrise (servent à l'enfant ET à l'espace parents)
   ===================================================================== */
/* Note sur 20 : dernière réponse à chaque question répondue (juste = 1, à moitié = 0,5, raté = 0) */
const pointsQ = s => s.dern != null ? s.dern : s.last === false ? 0 : 1;
function noteSur20(qsList, stq) {
  let n = 0, pts = 0;
  for (const q of qsList) { const s = stq[q.id]; if (s && s.n) { n++; pts += pointsQ(s); } }
  return { n, total: qsList.length, note: n ? 20 * pts / n : null };
}
const fmtNote = v => (Math.round(v * 10) / 10).toLocaleString('fr-FR');
const noteCls = v => v == null ? '' : v >= 14 ? 'm' : v < 10 ? 'k' : '';
const noteTag = (r, court) => r.note == null ? '' : `<span class="tag note20 ${noteCls(r.note)}">${court ? '' : 'Note '}${fmtNote(r.note)}/20</span>`;
/* Barre « Mémorisation » : bonnes réponses par question (3 = acquise), à ne pas confondre avec la note */
const memoBarre = pct => `<div class="mem"><div class="mem-t"><span>Mémorisation</span><b>${pct} %</b></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
const MEMO_AIDE = `<div class="memo-aide"><p><b>La note</b> : ta dernière réponse à chaque question déjà vue.</p><p><b>La barre Mémorisation</b> : il faut 3 bonnes réponses à une question pour qu'elle soit acquise. Une erreur la remet à zéro.</p><p>Bonne note mais barre basse ? C'est compris, il reste à revoir ces questions pour les ancrer.</p></div>`;
function analyse(st, Qs, CHs) {
  const qs = id => st.q[id];
  const chStat = c => {
    const list = Qs.filter(q => q.ch === c.id); if (!list.length) return null;
    let sum = 0, seen = 0, ko = 0;
    for (const q of list) { const s = qs(q.id); if (s) { seen++; sum += Math.min(s.box, 3) / 3; if (s.last === false) ko++; } }
    const pct = Math.round(100 * sum / list.length);
    let lab = 'Pas commencé', cls = '';
    if (seen) { lab = 'En cours'; if (ko) { lab = 'À retravailler (' + ko + ')'; cls = 'k'; } else if (pct >= 80) { lab = 'Maîtrisé'; cls = 'm'; } }
    return { n: list.length, seen, pct, lab, cls, ko, note: noteSur20(list, st.q).note };
  };
  const serie = () => { const j = new Set(st.jours); let n = 0, d = today(); if (!j.has(d)) d = addDays(d, -1); while (j.has(d)) { n++; d = addDays(d, -1); } return n; };
  const pctTot = () => Qs.length ? Math.round(100 * Qs.reduce((a, q) => a + (qs(q.id) ? Math.min(qs(q.id).box, 3) / 3 : 0), 0) / Qs.length) : 0;
  const dueErrors = () => { const t = today(); return Qs.filter(q => { const s = qs(q.id); return s && s.last === false && s.due <= t; }); };
  const errors = () => Qs.filter(q => { const s = qs(q.id); return s && s.last === false; });
  const joursActifs = n => { const j = new Set(st.jours); let c = 0; for (let i = 0; i < n; i++) if (j.has(addDays(today(), -i))) c++; return c; };
  const prio = () => { const p = Qs.filter(q => q.p); return { n: p.length, ok: p.filter(q => qs(q.id) && qs(q.id).box >= 2).length }; };
  const vues = () => Qs.filter(q => qs(q.id)).length;
  return { qs, chStat, serie, pctTot, dueErrors, errors, joursActifs, prio, vues };
}

/* =====================================================================
   État courant
   ===================================================================== */
let me = null, chap = [], bank = [], st = null, A = null, sess = null, saving = Promise.resolve(), LOTS = [];
let BLANC = null;        // test à blanc d'un parent : { enfant } ; rien n'est enregistré
const back = () => (BLANC ? blancMenu() : CUR());

function localKey() { return 'declic-prog-' + me.user_id; }
async function loadMine() {
  let remote = null, local = null;
  try { remote = await store.loadProg(me.user_id); } catch (e) { console.warn(e); }
  try { const s = localStorage.getItem(localKey()); if (s) local = JSON.parse(s); } catch (e) {}
  // Si une séance a été faite hors connexion, la copie locale est plus avancée : on la garde.
  let data = remote;
  const plusRecent = local && (!remote || (local.maj && (!remote.maj || local.maj > remote.maj)) || (!local.maj && !remote.maj && (local.total || 0) > (remote.total || 0)));
  if (plusRecent) { data = local; }
  st = Object.assign(blank(), data || {});
  if (data && data !== remote) save();
}
function save() {
  if (BLANC) return;     // test à blanc : aucune écriture
  memoriserProgramme();
  st.maj = Date.now();
  const data = JSON.parse(JSON.stringify(st));
  data.hist = data.hist.slice(-300); data.seances = (data.seances || []).slice(-120);
  try { localStorage.setItem(localKey(), JSON.stringify(data)); } catch (e) {}
  saving = saving.then(() => store.saveProg(me.user_id, data)).then(() => setOffline(false)).catch(e => { console.warn(e); setOffline(true); });
  window.addEventListener('online', retrySave, { once: true });
}
/* Garde le programme prévu de chaque jour, pour la frise « Prévu / réalisé » */
function memoriserProgramme() {
  try { return !!(st && st.plan) && PL.archiver(st.plan, today(), maitriseDe(st, bank.filter(q => q.profil === me.profil))); } catch (e) { console.warn(e); return false; }
}
function retrySave() { if (st && me && me.role === 'enfant' && !BLANC) save(); }
function setOffline(on) {
  const w = $('#warn');
  if (on) w.innerHTML = '<div class="warn"><div class="wrap">Hors connexion : tout est gardé sur ce téléphone et sera envoyé dès le retour du réseau.</div></div>';
  else if (w.dataset.kind !== 'demo') w.innerHTML = '';
}
function toast(msg) { const d = document.createElement('div'); d.className = 'warn'; d.innerHTML = `<div class="wrap">${esc(msg)}</div>`; $('#toast').replaceChildren(d); setTimeout(() => d.remove(), 4000); }
const ico = on => `<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15" fill="${on ? '#ffc94a' : 'none'}" stroke="${on ? '#e0a400' : 'currentColor'}" stroke-width="2"/><path d="M11 17.5l4 4 8-9" fill="none" stroke="${on ? '#16204a' : 'currentColor'}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/* =====================================================================
   Connexion
   ===================================================================== */
function loginScreen(msg) {
  fermerQuiz();
  app.innerHTML = `<div class="login"><div class="logo">DECL<b>I</b>C</div><p class="lead">Tes cours, dix minutes par jour.</p>
  ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
  ${DEMO ? `<div class="okmsg">Mode démonstration : la base n'est pas encore branchée. Choisissez un profil pour essayer.</div>
    <div class="demo" style="border:0;padding:0;margin:0"><div class="go">${store.M.map(m => `<button class="${m.role === 'parent' ? 'b1' : 'bg'}" data-u="${esc(m.user_id)}">${m.role === 'parent' ? 'Espace parents' : esc(m.prenom)}</button>`).join('')}</div></div>`
  : `<form id="lf" autocomplete="on">
    <label class="field"><span>E-mail</span><input id="em" type="email" autocomplete="username" required inputmode="email"></label>
    <label class="field"><span>Mot de passe</span><input id="pw" type="password" autocomplete="current-password" required></label>
    <button class="b1 wide" id="lb">Me connecter</button></form>
    <p class="note" style="text-align:center;margin-top:18px">Mot de passe oublié ? Demande à tes parents de le réinitialiser.</p>`}
  </div>`;
  if (DEMO) { app.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => { await store.login(b.dataset.u); enter(b.dataset.u); }); return; }
  $('#lf').onsubmit = async ev => {
    ev.preventDefault(); const b = $('#lb'); b.disabled = true; b.textContent = 'Connexion…';
    try { const uid = await store.login($('#em').value, $('#pw').value); try { localStorage.setItem('declic-last-uid', uid); } catch (e) {} await enter(uid); }
    catch (e) { console.warn(e); loginScreen(/invalid/i.test(e.message || '') ? 'E-mail ou mot de passe incorrect.' : 'Connexion impossible pour le moment. Vérifie ta connexion internet.'); }
  };
  $('#em').focus();
}
async function enter(uid) {
  app.innerHTML = '<div class="wrap" style="padding:40px 18px">Chargement…</div>';
  let horsLigne = false;
  try { me = await store.me(uid); if (me) cacheSet('declic-me-' + uid, me); } catch (e) { console.warn(e); me = cacheGet('declic-me-' + uid); horsLigne = true; }
  if (!me) { if (!horsLigne) await store.logout(); loginScreen(horsLigne ? 'Pas de connexion internet pour la première ouverture. Réessaie avec du réseau : ensuite DECLIC marchera aussi hors connexion.' : 'Ce compte n\'est pas encore rattaché à la famille. Demande à tes parents de finir l\'installation.'); return; }
  try { localStorage.setItem('declic-last-uid', uid); } catch (e) {}
  let lots = [];
  try { lots = await store.banque(); cacheSet('declic-banque-' + uid, lots); } catch (e) { console.warn(e); lots = cacheGet('declic-banque-' + uid) || []; horsLigne = true; }
  LOTS = lots;
  if (me.role === 'parent') { ({ chap, bank } = buildBank(lots)); return parentHome(); }
  await loadMine();
  const renomme = nommerCours();
  rebuild();
  if (memoriserProgramme() || renomme) save();
  if (horsLigne) setOffline(true);
  home();
}
async function logout() { await store.logout(); try { localStorage.removeItem('declic-last-uid'); } catch (e) {} me = null; st = null; loginScreen(); }
/* Banque de l'enfant = lots de ses cours + ses propres flashcards */
function rebuild() {
  ({ chap, bank } = buildBank([...LOTS, persoLot(me.profil, st.cartes)]));
  bank = bank.filter(q => q.profil === me.profil);
  A = analyse(st, bank, chap);
}
/* Épreuves terminées : passées dans le planning, marquées terminées, ou UE marquée « terminée » dans Mes cours */
function uesTerminees() {
  const f = new Set((st.uesFinies || []).map(normUe));
  if (st.plan) for (const E of st.plan.examens || []) if (E.termine || E.date < today()) f.add(normUe(E.ue || E.nom));
  return f;
}
/* Questions proposées par le plan du jour : sans les épreuves terminées ; d'abord celles des épreuves à venir */
function banqueActive() {
  const f = uesTerminees(), act = bank.filter(q => !q.ue || !f.has(normUe(q.ue)));
  if (st.plan) {
    const av = new Set((st.plan.examens || []).filter(E => !E.termine && E.date >= today()).map(E => normUe(E.ue || E.nom)));
    const l = act.filter(q => q.ue && av.has(normUe(q.ue)));
    if (l.length >= SESSION) return l;
  }
  return act;
}
/* Noms des cours : un lot de la banque peut fournir { "cours": { "UE15": ["titre du cours 1", …] } } dans l'ordre du programme.
   On remplit seulement les cours encore sans nom (ou « Cours N ») : ce qu'a déjà coché l'enfant ne bouge pas,
   et un nom qu'il a tapé lui-même (Planning > Épreuves > Modifier) n'est jamais écrasé. */
function nommerCours() {
  if (!st || !st.plan) return false;
  const noms = {};
  for (const l of LOTS) if (l.profil === me.profil && l.contenu && l.contenu.cours) for (const [u, t] of Object.entries(l.contenu.cours)) if (Array.isArray(t)) noms[normUe(u)] = t;
  let maj = false;
  for (const E of st.plan.examens || []) {
    const t = noms[normUe(E.ue || E.nom)], n = +E.nbCours || 0; if (!t || !n) continue;
    const c = Array.isArray(E.cours) ? E.cours.slice() : [];
    for (let k = 0; k < n && k < t.length; k++) if (t[k] && !c.includes(String(t[k])) && (!c[k] || /^cours \d+$/i.test(String(c[k]).trim()))) { c[k] = String(t[k]); maj = true; }
    for (let k = 0; k < c.length; k++) if (!c[k]) c[k] = `Cours ${k + 1}`;   // pas de trou dans la liste (édition une ligne par cours)
    E.cours = c;
  }
  return maj;
}
const modelePlanning = () => { const l = LOTS.find(l => l.profil === me.profil && l.contenu && l.contenu.planning); return l ? l.contenu.planning : null; };

function accountScreen(back) {
  fermerQuiz();
  app.innerHTML = `<header class="top"><div class="wrap"><div class="brand"><div class="logo">DECL<b>I</b>C</div><button class="who" id="bk">Retour</button></div></div></header>
  <div class="login"><h2>Mon compte</h2><p class="sub">${esc(me.prenom)}</p>
  <form id="pf"><label class="field"><span>Nouveau mot de passe (8 caractères minimum)</span><input id="np" type="password" autocomplete="new-password" minlength="8" required></label>
  <button class="b1 wide" id="pb">Changer mon mot de passe</button></form><div id="pm" style="margin-top:14px"></div>
  <button class="bg wide" id="lo" style="margin-top:26px">Me déconnecter</button></div>`;
  $('#bk').onclick = back; $('#lo').onclick = logout;
  $('#pf').onsubmit = async ev => {
    ev.preventDefault();
    try { await store.changePassword($('#np').value); $('#pm').innerHTML = '<div class="okmsg">Mot de passe changé. Garde-le pour toi !</div>'; $('#np').value = ''; }
    catch (e) { $('#pm').innerHTML = `<div class="err">${esc(e.message || 'Impossible de changer le mot de passe.')}</div>`; }
  };
}

/* =====================================================================
   Espace enfant : tableau de bord
   ===================================================================== */
const myQ = () => bank;
function greet() {
  const s = A.serie(), h = new Date().getHours(), n = me.prenom;
  if (!st.total) return `Bienvenue ${n} ! On commence par une première séance de 10 minutes ?`;
  if (s >= 2) return `${s} jours d'affilée, ${n}. On garde le rythme !`;
  return (h < 12 ? 'Bonjour ' : h < 18 ? 'Re-bonjour ' : 'Bonsoir ') + n + '. Une petite séance pour entretenir tout ça ?';
}
const BADGES = [
  { id: 'premier', nom: 'Premier déclic', txt: 'Finir une première séance', ok: () => st.total > 0 },
  { id: 'serie3', nom: 'Trois jours de suite', txt: 'Réviser 3 jours d\'affilée', ok: () => st.serieMax >= 3 },
  { id: 'serie7', nom: 'Une semaine entière', txt: 'Réviser 7 jours d\'affilée', ok: () => st.serieMax >= 7 },
  { id: 'dix', nom: 'Dix d\'affilée', txt: '10 bonnes réponses de suite', ok: () => (st.suiteMax || 0) >= 10 },
  { id: 'tour', nom: 'Tour complet', txt: 'Avoir vu tous les chapitres', ok: () => chap.filter(c => A.chStat(c)).every(c => A.chStat(c).seen > 0) },
  { id: 'chap', nom: 'Chapitre maîtrisé', txt: 'Un chapitre à 80 % sans erreur en cours', ok: () => chap.some(c => { const s = A.chStat(c); return s && s.cls === 'm'; }) },
  { id: 'partiel', nom: 'Prêt pour le partiel', txt: 'Toutes les questions prioritaires réussies au moins une fois', ok: () => { const p = A.prio(); return p.n && p.ok === p.n; } },
  { id: 'cent', nom: 'Cent questions', txt: 'Répondre à 100 questions', ok: () => st.total >= 100 }
];
function topBar(label, here) {
  const nav = me && me.role === 'enfant' && !BLANC ? [['dash', 'Accueil'], ['plan', 'Planning'], ['lib', 'Mes cours'], ['flash', 'Flashcards']].filter(([k]) => k !== (here || 'dash')).map(([k, l]) => `<button class="who" data-nav="${k}">${l}</button>`).join('') : '';
  return `<div class="brand"><div class="logo">DECL<b>I</b>C</div><div class="menu">${nav}<button class="who" id="acc">${esc(label)}</button></div></div>`;
}
let CUR = () => dash();
const rerender = () => CUR();
function bindTop(backTo) {
  fermerQuiz();
  $('#acc').onclick = () => accountScreen(backTo);
  app.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => ({ dash, plan: () => planningScreen('jours'), flash: flashScreen, lib: libScreen })[b.dataset.nav]());
}
const home = () => dash();
function dash() {
  CUR = dash;
  const mine = myQ(), cours = mine.filter(q => !q.perso);
  const note = `<p class="note" style="margin-top:22px">Ta progression est enregistrée en ligne, sur ton compte, et gardée sur ce téléphone quand il n'y a pas de réseau. Tes frères et sœur n'y ont pas accès. Tes parents voient ta régularité, tes chapitres et ton planning jour par jour : ce qui était prévu et ce que tu as coché (pas ce que tu écris). Pas de classement entre vous.</p>`;
  if (!cours.length) {
    app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · mon compte')}
    <div class="hero" style="grid-template-columns:1fr"><div><h1>Salut ${esc(me.prenom)} !</h1><p>${esc(me.niveau || '')}</p>
    ${mine.length ? `<div class="go"><button class="b1" id="gp">Réviser mes flashcards (${mine.length})</button></div>` : ''}</div></div></div></header>
    ${blocPlanning()}
    <section><div class="wrap"><div class="empty"><h2>Tes cours arrivent bientôt</h2><p class="sub">Dès que tes cours sont déposés dans le Drive, DECLIC prépare tes questions et tes flashcards, chapitre par chapitre, au format de tes examens. En attendant, tu peux écrire tes propres flashcards.</p></div>${note}</div></section>`;
    bindTop(dash); bindPlanning(); const g = $('#gp'); if (g) g.onclick = () => start('perso'); return;
  }
  const actif = banqueActive().filter(q => !q.perso);
  const errs = A.dueErrors().filter(q => actif.includes(q)).length, prio = actif.filter(q => q.p).length;
  const ues = [...new Set(actif.map(q => q.ue).filter(Boolean))];
  app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · mon compte')}
  <div class="hero"><div><h1>${esc(greet())}</h1><p>${actif.length ? `Plan du jour : ${esc(ues.join(', '))} · ${actif.length} questions, dont ${prio} signalées pour le partiel.` : 'Tes épreuves avec questions sont terminées : toutes tes questions restent dans « Mes cours ».'}</p>
  <div class="go">${actif.length ? `<button class="b1" id="g1">Séance du jour · 10 min</button>${prio ? '<button class="b2" id="g2">Révision express partiel</button>' : ''}${errs ? `<button class="b3" id="g3">Mes erreurs à revoir (${errs})</button>` : ''}` : ''}<button class="${actif.length ? 'b3' : 'b1'}" data-nav="lib">Mes cours, au choix</button></div></div>
  <div class="stats"><div class="stat"><b>${A.pctTot()}%</b><span>mémorisation globale</span></div><div class="stat"><b>${A.serie()}</b><span>jour${A.serie() > 1 ? 's' : ''} de suite</span></div><div class="stat"><b>${st.total ? Math.round(100 * st.bons / st.total) : 0}%</b><span>de bonnes réponses</span></div></div></div></div></header>
  ${blocPlanning()}
  <section style="padding-top:0"><div class="wrap"><h2>Badges</h2><p class="sub">À débloquer en route.</p><div class="badges">${BADGES.map(b => { const on = st.badges.includes(b.id); return `<div class="badge ${on ? 'on' : ''}">${ico(on)}<div><b>${esc(b.nom)}</b><span>${esc(b.txt)}</span></div></div>`; }).join('')}</div>
  ${note}</div></section>`;
  bindTop(dash); bindPlanning();
  const on = (id, f) => { const x = $(id); if (x) x.onclick = f; };
  on('#g1', () => start('jour')); on('#g2', () => start('partiel')); on('#g3', () => start('erreurs'));
}
/* Mes cours : tous les cours, par épreuve, pour s'entraîner librement (même sur une épreuve terminée) */
function libScreen() {
  CUR = libScreen;
  const fin = uesTerminees();
  const par = new Map();
  for (const c of chap) { const s = A.chStat(c); if (!s) continue; const q = bank.find(q => q.ch === c.id); const u = (q && q.ue) || 'Autres'; if (!par.has(u)) par.set(u, []); par.get(u).push(c); }
  const ues = [...par.keys()].sort((a, b) => (fin.has(normUe(a)) - fin.has(normUe(b))) || a.localeCompare(b));
  app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · mon compte', 'lib')}
  <div class="hero" style="grid-template-columns:1fr"><div><h1>Mes cours</h1><p>Tous tes cours, rangés par épreuve, avec ta note et ta mémorisation de chaque chapitre. Entraîne-toi sur celui que tu veux, quand tu veux, même après l'examen. Le plan du jour, lui, ne propose plus les épreuves terminées.</p></div></div></div></header>
  <section><div class="wrap">${ues.length ? MEMO_AIDE + ues.map(u => { const cs = par.get(u), f = fin.has(normUe(u)), manuel = (st.uesFinies || []).map(normUe).includes(normUe(u)), groups = [...new Set(cs.map(c => c.prof || ''))]; const nq = bank.filter(q => (q.ue || 'Autres') === u).length;
    return `<article class="kid lib ${f ? 'fini' : ''}"><div class="kid-h"><h3>${esc(u)}</h3><small>${nq} questions${(() => { const r = noteSur20(bank.filter(q => (q.ue || 'Autres') === u), st.q); return r.n ? ` · ${noteTag(r)} <span class="note">sur ${r.n} répondue${r.n > 1 ? 's' : ''}</span>` : ''; })()}${f ? ' · <span class="tag">épreuve terminée</span>' : ''}</small></div>
    <div class="act"><button class="b1 sm" data-quiz="${esc(u)}">10 questions de ${esc(u)}</button>${u === 'Autres' ? '' : `<button class="bg sm" data-fin="${esc(u)}">${f ? (manuel ? 'Remettre dans le plan du jour' : 'Épreuve passée') : 'Épreuve terminée : ne plus la proposer'}</button>`}</div>
    ${groups.map(pr => { const l = cs.filter(c => (c.prof || '') === pr); return `<div class="prof"><h3>${esc(pr || 'Chapitres')} ${l[0].format ? `<small>format d'examen : ${esc(l[0].format)}</small>` : ''}</h3><div class="chs">${l.map(c => { const s = A.chStat(c); return `<div class="ch"><div><div class="n">${esc(c.nom)}</div><div class="st">${s.seen}/${s.n} questions vues · <span class="tag ${s.cls}">${esc(s.lab)}</span>${s.note != null ? ` · ${noteTag(s)}` : ''}</div></div>${memoBarre(s.pct)}<button class="bg" data-c="${esc(c.id)}">S'entraîner</button></div>`; }).join('')}</div></div>`; }).join('')}</article>`; }).join('')
    : '<div class="empty"><h2>Tes cours arrivent bientôt</h2><p class="sub">Dès que tes cours sont dans le Drive, leurs questions apparaissent ici, chapitre par chapitre.</p></div>'}</div></section>`;
  bindTop(libScreen);
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => start('chap', b.dataset.c));
  app.querySelectorAll('[data-quiz]').forEach(b => b.onclick = () => start('ue', b.dataset.quiz));
  app.querySelectorAll('[data-fin]').forEach(b => b.onclick = () => {
    const u = b.dataset.fin, n = normUe(u); st.uesFinies = st.uesFinies || [];
    const manuel = st.uesFinies.map(normUe).includes(n);
    if (manuel) st.uesFinies = st.uesFinies.filter(x => normUe(x) !== n);
    else if (!uesTerminees().has(n)) st.uesFinies.push(u);
    else return toast('Cette épreuve est passée dans ton planning : elle reste hors du plan du jour.');
    save(); toast(manuel ? `${u} revient dans le plan du jour.` : `${u} n'est plus proposée dans le plan du jour. Elle reste ici, dans Mes cours.`); libScreen();
  });
}

/* =====================================================================
   Séance de questions
   ===================================================================== */
function start(mode, cid) {
  fermerQuiz();
  const t = today(), qs = A.qs, mine = BLANC || mode === 'chap' || mode === 'ue' || mode === 'perso' || mode === 'tout' ? myQ() : banqueActive();
  let pool = [];
  const unseen = q => !qs(q.id), due = q => qs(q.id) && qs(q.id).due <= t;
  if (mode === 'chap' && BLANC) pool = shuffle(mine.filter(q => q.ch === cid));
  else if (mode === 'tout') pool = shuffle(mine.slice());
  else if (mode === 'chap') { const l = mine.filter(q => q.ch === cid); pool = [...shuffle(l.filter(q => due(q) && qs(q.id).last === false)), ...shuffle(l.filter(unseen)), ...shuffle(l.filter(q => due(q) && qs(q.id).last !== false)), ...shuffle(l.filter(q => !unseen(q) && !due(q)))]; }
  else if (mode === 'ue' || mode === 'perso') {
    const us = mode === 'ue' ? String(cid).split(',').map(normUe) : null;
    const l = mine.filter(q => mode === 'perso' ? q.perso : q.ue && us.includes(normUe(q.ue)));
    pool = [...shuffle(l.filter(q => due(q) && qs(q.id).last === false)), ...shuffle(l.filter(unseen)), ...shuffle(l.filter(q => due(q) && qs(q.id).last !== false)), ...shuffle(l.filter(q => !unseen(q) && !due(q)))];
  }
  else if (mode === 'erreurs') pool = shuffle(A.dueErrors().filter(q => mine.includes(q)));
  else if (mode === 'partiel') { const l = mine.filter(q => q.p); pool = [...shuffle(l.filter(q => !qs(q.id) || qs(q.id).box < 3)), ...shuffle(l.filter(q => qs(q.id) && qs(q.id).box >= 3))]; }
  else {
    // séance du jour : erreurs à revoir, nouveautés réparties sur les chapitres les moins vus, révisions dues
    const errs = shuffle(A.dueErrors().filter(q => mine.includes(q))).slice(0, 4);
    const byCh = {}; for (const q of shuffle(mine.filter(unseen))) (byCh[q.ch] = byCh[q.ch] || []).push(q);
    const ratio = id => { const s = A.chStat(chap.find(c => c.id === id) || { id }); return s ? s.seen / s.n : 0; };
    const order = Object.keys(byCh).sort((a, b) => ratio(a) - ratio(b));
    const fresh = []; let k = 0; while (fresh.length < SESSION && order.some(c => byCh[c].length)) { const c = order[k++ % order.length]; if (byCh[c].length) fresh.push(byCh[c].shift()); }
    const rev = shuffle(mine.filter(q => due(q) && qs(q.id).last !== false));
    pool = [...errs, ...fresh.slice(0, SESSION - errs.length - Math.min(3, rev.length)), ...rev];
    if (pool.length < SESSION) pool = [...pool, ...shuffle(mine.filter(q => !pool.includes(q)))];
  }
  pool = [...new Set(pool)].slice(0, BLANC && mode === 'chap' ? 999 : SESSION);
  if (!pool.length) { toast('Rien à revoir pour l\'instant. Bravo !'); return; }
  sess = { mode, cid, list: pool, i: 0, ok: 0, res: [], suite: 0, retry: new Set(), newBadges: [] };
  ask();
}
const TL = { qcm: 'QCM', trou: 'Texte à trous', courte: 'Question courte', cas: 'Cas clinique', flash: 'Flashcard' };
function ask() {
  const q = sess.list[sess.i], c = chap.find(x => x.id === q.ch) || { nom: q.ch, prof: '' };
  const n = sess.list.length;
  let body = '';
  if (q.t === 'qcm') {
    sess.ord = shuffle(q.o.map((_, i) => i));
    body = `<div class="hint">Plusieurs réponses possibles : coche toutes les bonnes.</div><div class="opts">${sess.ord.map(i => `<button class="opt" data-i="${i}" aria-pressed="false"><span class="bx"></span><span>${esc(q.o[i])}</span></button>`).join('')}</div>`;
  } else if (q.t === 'trou') { let k = 0; body = `<div class="qq" style="font-weight:500;margin-top:10px;line-height:2.1">${esc(q.q).replace(/\{\{([^}]*)\}\}/g, () => `<input class="trou" data-k="${k++}" autocomplete="off" aria-label="trou ${k}">`)}</div>`; }
  else if (q.t === 'flash') body = `<div class="hint">Réponds dans ta tête (ou à voix haute), puis retourne la carte.</div>`;
  else body = `<textarea id="rep" placeholder="Écris ta réponse comme à l'examen, puis compare avec la correction."></textarea>`;
  app.innerHTML = `<div class="qtop"><div class="wrap"><div class="row"><button class="who" id="quit">Arrêter</button><span>Question ${sess.i + 1} sur ${n}${sess.res.length ? ` · note ${fmtNote(noteSeance())}/20` : ''}</span></div><div class="prog"><i style="width:${100 * sess.i / n}%"></i></div></div></div>
  <div class="qbox"><div class="qcard"><div class="qmeta"><span class="tag">${esc(c.prof ? c.prof + ' · ' : '')}${esc(c.nom)}</span><span class="tag">${TL[q.t] || ''}${q.perso ? ' perso' : ''}</span>${q.p ? '<span class="tag p">Priorité partiel</span>' : ''}${sess.retry.has(q.id) ? '<span class="tag k">Deuxième chance</span>' : ''}</div>
  ${q.t === 'trou' ? '<div class="hint">Complète les trous.</div>' : `<div class="qq">${esc(q.q)}</div>`}${body}
  <div class="act"><button class="b1" id="val">${q.t === 'flash' ? 'Retourner la carte' : q.t === 'courte' || q.t === 'cas' ? 'Voir la correction' : 'Valider'}</button>${BLANC ? `<button class="bg" id="sig">${remarques()[q.id] ? 'Remarque notée ✓' : 'Signaler cette question'}</button>` : ''}</div><div id="fb"></div></div></div>
  ${BLANC ? `<p class="note" style="text-align:center;padding:0 18px">Test à blanc : vos réponses ne sont pas enregistrées et n'apparaissent pas dans la progression ${esc(de(BLANC.enfant.prenom))}.</p>` : ''}`;
  $('#quit').onclick = () => { sess.res.length ? finish() : back(); };
  if (BLANC) $('#sig').onclick = () => signaler(q);
  if (q.t === 'qcm') app.querySelectorAll('.opt').forEach(b => b.onclick = () => { if (sess.done) return; b.classList.toggle('sel'); b.setAttribute('aria-pressed', b.classList.contains('sel')); });
  sess.done = false;
  $('#val').onclick = () => check(q);
  const f = app.querySelector('.trou,#rep'); if (f) f.focus();
}
function matchTrou(ans, spec) {
  const a = norm(ans); if (!a) return false;
  return spec.split('|').some(v => { const n = norm(v); if (!n) return false; if (a === n) return true; if (/^\d+$/.test(n)) return a.split(' ').includes(n); return n.length >= 4 && (a.includes(n) || (a.length >= 4 && n.includes(a))); });
}
function check(q) {
  if (sess.done) return;
  if (q.t === 'qcm') {
    const sel = [...app.querySelectorAll('.opt.sel')].map(b => +b.dataset.i);
    if (!sel.length) { toast('Coche au moins une réponse.'); return; }
    const ok = sel.length === q.a.length && sel.every(i => q.a.includes(i));
    app.querySelectorAll('.opt').forEach(b => { const i = +b.dataset.i, g = q.a.includes(i), s = b.classList.contains('sel'); if (g && s) b.classList.add('good'); else if (s) b.classList.add('bad'); else if (g) b.classList.add('miss'); });
    feedback(q, ok);
  } else if (q.t === 'trou') {
    const specs = [...q.q.matchAll(/\{\{([^}]*)\}\}/g)].map(m => m[1]);
    let all = true; app.querySelectorAll('.trou').forEach(inp => { const sp = specs[+inp.dataset.k]; const g = matchTrou(inp.value, sp); all = all && g; inp.classList.add(g ? 'good' : 'bad'); inp.readOnly = true; if (!g) inp.insertAdjacentHTML('afterend', ` <span class="tag m">${esc(sp.split('|')[0])}</span>`); });
    feedback(q, all, true);
  } else if (q.t === 'courte') {
    sess.done = true; $('#val').remove(); $('#rep').readOnly = true;
    $('#fb').innerHTML = `<div class="fb neu"><h3>Correction</h3><div>${esc(q.r)}</div>${q.e ? `<p>${esc(q.e)}</p>` : ''}${cite(q)}<p style="margin-bottom:0"><b>Compare honnêtement avec ta réponse :</b></p><div class="act"><button class="b1" data-v="2">J'avais bon</button><button class="bg" data-v="1">À moitié</button><button class="bg" data-v="0">Raté</button></div></div>`;
    $('#fb').querySelectorAll('[data-v]').forEach(b => b.onclick = () => { const v = +b.dataset.v; record(q, v === 2, v === 1); next(); });
  } else if (q.t === 'flash') {
    sess.done = true; $('#val').remove();
    $('#fb').innerHTML = `<div class="fb neu"><h3>Verso</h3><div style="white-space:pre-line">${esc(q.r)}</div>${q.e ? `<p>${esc(q.e)}</p>` : ''}${cite(q)}<div class="act"><button class="b1" data-v="2">Je savais</button><button class="bg" data-v="1">À moitié</button><button class="bg" data-v="0">Pas su</button></div></div>`;
    $('#fb').querySelectorAll('[data-v]').forEach(b => b.onclick = () => { const v = +b.dataset.v; record(q, v === 2, v === 1); next(); });
  } else if (q.t === 'cas') {
    sess.done = true; $('#val').remove(); $('#rep').readOnly = true;
    let k = 0; const items = (q.g || []).map(o => `<div class="gobj"><label><input type="checkbox" data-k="${k++}"> Objectif : ${esc(o.o)}</label></div>${(o.m || []).map(m => `<label><input type="checkbox" data-k="${k++}"> ${esc(m)}</label>`).join('')}`).join('');
    $('#fb').innerHTML = `<div class="fb neu"><h3>Grille de correction</h3><div>${esc(q.r || '')}</div><div class="grid">${items}</div>${q.e ? `<p>${esc(q.e)}</p>` : ''}${cite(q)}<div class="act"><button class="b1" id="gv">Valider ma grille</button></div></div>`;
    $('#gv').onclick = () => { const bx = [...app.querySelectorAll('.grid input')]; const sc = bx.filter(b => b.checked).length / bx.length; record(q, sc >= .6, sc >= .4 && sc < .6); toast(`Grille : ${Math.round(sc * 100)} % des éléments attendus.`); next(); };
  }
}
function cite(q) { return q.s && q.s.c ? `<div class="cite">« ${esc(q.s.c)} »<small>${esc(q.s.d || '')}</small></div>` : ''; }
const BRAVO = ['Exactement !', 'Bien vu !', 'Parfait, c\'est acquis.', 'Oui ! Tu as l\'œil.', 'Impeccable.', 'Tout juste.'];
const COURAGE = ['Pas grave, c\'est en se trompant qu\'on retient.', 'Presque ! Lis bien le passage du cours.', 'Ce piège-là, tu ne le referas plus.', 'Normal de bloquer ici, c\'est un point classique de partiel.'];
function feedback(q, ok, trou) {
  sess.done = true;
  if (q.t === 'qcm') app.querySelectorAll('.opt').forEach(b => b.disabled = true);
  const v = $('#val'); v.textContent = sess.i + 1 < sess.list.length ? 'Question suivante' : 'Voir mon bilan';
  $('#fb').innerHTML = `<div class="fb ${ok ? 'ok' : 'ko'}"><h3>${esc(ok ? pick(BRAVO) : pick(COURAGE))}</h3>${q.e ? `<div>${esc(q.e)}</div>` : ''}${cite(q)}${!ok && trou ? '<div class="act"><button class="bg" id="ovr">Ma réponse veut dire la même chose : la compter juste</button></div>' : ''}</div>`;
  record(q, ok);
  const o = $('#ovr'); if (o) o.onclick = () => { undoLast(); record(q, true); o.parentNode.innerHTML = '<span class="tag m">Comptée juste</span>'; };
  v.onclick = () => next(); v.focus();
}
let lastSnap = null;
function undoLast() {
  if (!lastSnap) return; const [id, prev, ok, retried] = lastSnap;
  if (prev) st.q[id] = prev; else delete st.q[id];
  st.total--; if (ok) st.bons--; st.hist.pop(); sess.res.pop(); if (ok) sess.ok--;
  if (retried) { sess.list.pop(); sess.retry.delete(id); }
}
function record(q, ok, half) {
  const t = today(); const prev = st.q[q.id] ? { ...st.q[q.id] } : null; let retried = false;
  const s = st.q[q.id] || { box: 0, n: 0, ok: 0 };
  s.n++; s.d = t;
  s.dern = ok ? 1 : half ? 0.5 : 0;
  if (ok) { s.ok++; s.box = Math.min(5, s.box + 1); s.last = true; s.due = addDays(t, DUE[s.box]); }
  else if (half) { s.last = true; s.due = addDays(t, 1); }
  else { s.box = 0; s.last = false; s.due = addDays(t, 1); if (!sess.retry.has(q.id) && sess.list.length < SESSION + 4) { sess.retry.add(q.id); sess.list.push(q); retried = true; } }
  lastSnap = [q.id, prev, ok, retried];
  st.q[q.id] = s; st.total++; if (ok) st.bons++;
  sess.suite = ok ? sess.suite + 1 : 0; st.suiteMax = Math.max(st.suiteMax || 0, sess.suite);
  if (!st.jours.includes(t)) st.jours.push(t); st.jours = st.jours.slice(-120); st.serieMax = Math.max(st.serieMax, A.serie());
  st.hist.push({ d: t, id: q.id, ok: !!ok });
  sess.res.push({ q, ok, half: !ok && !!half }); if (ok) sess.ok++;
  save();
}
function noteSeance() { const r = sess.res; return r.length ? 20 * r.reduce((a, x) => a + (x.ok ? 1 : x.half ? 0.5 : 0), 0) / r.length : 0; }
function next() { sess.i++; if (sess.i < sess.list.length) ask(); else finish(); }
function finish() {
  if (!BLANC) for (const b of BADGES) if (!st.badges.includes(b.id) && b.ok()) { st.badges.push(b.id); sess.newBadges.push(b); }
  const n = sess.res.length, ok = sess.ok, pct = n ? Math.round(100 * ok / n) : 0;
  st.seances = st.seances || []; st.seances.push({ d: today(), n, ok, mode: sess.mode });
  save();
  const msg = pct >= 90 ? 'Séance remarquable. Ces notions sont en train de s\'ancrer.' : pct >= 70 ? 'Très bonne séance ! Les erreurs reviendront dans quelques jours pour être sûres d\'être acquises.' : pct >= 50 ? 'Bonne base. Les points ratés sont notés : on les reverra demain.' : 'Séance utile : tu sais maintenant exactement quoi revoir. Les erreurs reviennent demain, et ça ira mieux.';
  const msgB = BLANC ? `Test à blanc terminé : ${ok} bonne${ok > 1 ? 's' : ''} réponse${ok > 1 ? 's' : ''} sur ${n}. Rien n'a été enregistré.` : null;
  const ko = sess.res.filter(r => !r.ok).map(r => r.q).filter((q, i, a) => a.indexOf(q) === i);
  app.innerHTML = `<header class="top"><div class="wrap end"><p style="color:#c9d1f0;margin:0 0 8px">Séance terminée</p><div class="big">${n ? fmtNote(noteSeance()) : 0}<small style="font-size:.45em">/20</small></div><p style="color:#c9d1f0;margin:6px 0 0">${ok} bonne${ok > 1 ? 's' : ''} réponse${ok > 1 ? 's' : ''} sur ${n}</p><h1 style="margin-top:12px;font-size:clamp(24px,4vw,34px)">${esc(msgB || msg)}</h1>
  ${sess.newBadges.length ? `<div class="badges" style="justify-content:center;margin-top:18px">${sess.newBadges.map(b => `<div class="badge on" style="color:var(--ink)">${ico(true)}<div><b>Nouveau badge : ${esc(b.nom)}</b><span>${esc(b.txt)}</span></div></div>`).join('')}</div>` : ''}
  <div class="go" style="justify-content:center"><button class="b1" id="again">Encore 10 questions</button><button class="b2" id="back">Retour</button></div></div></header>
  ${ko.length ? `<section><div class="wrap"><h2>À revoir</h2><p class="sub">${BLANC ? 'Les questions manquées, avec la correction.' : 'Ces notions reviendront dans ta prochaine séance.'}</p><div class="chs">${ko.map(q => `<div class="ch" style="grid-template-columns:1fr"><div><div class="n">${esc(plain(q))}</div><div class="st">${esc(q.e || '')}</div>${cite(q)}</div></div>`).join('')}</div></div></section>` : ''}`;
  const m0 = sess.mode, c0 = sess.cid;
  $('#again').onclick = () => start(BLANC ? 'tout' : m0 === 'ue' || m0 === 'perso' ? m0 : 'jour', c0); $('#back').onclick = back;
  if (BLANC) $('#back').textContent = 'Retour au test à blanc';
}

/* =====================================================================
   Planning de révisions (enfant) : vue du jour, programme, épreuves,
   contraintes, réglages. Le calcul est dans js/planning.js.
   ===================================================================== */
const KIND = { a: '1er passage : fiche + flashcards', r: 'Rappels (méthode des J)', p: '2e passage : annales, QCM, cas cliniques', b: 'Examen blanc en conditions réelles', v: 'Veille : points faibles et questions pièges', e: 'Préparation', l: 'Trajet : audio ou DECLIC, toutes épreuves mélangées' };
const TYPES_C = { indispo: 'Indisponible', deplacement: 'Déplacement', dispo: 'Disponibilité modifiée' };
let TMAP = {}, SWAP = null, CHIPMODE = 'auj';
/* Cours encore à apprendre (pour « Échanger ») : épreuves à venir, cours disponibles, pas déjà prévus aujourd'hui */
function coursRestants(exclus) {
  const P = st.plan, out = [];
  for (const E of (P.examens || []).filter(E => !E.termine && E.date > today()).sort((a, b) => a.date < b.date ? -1 : 1)) {
    let n = 0;
    for (let k = 0; k < (+E.nbCours || 0) && n < 3; k++) { const id = `${E.id}:${k}`; if ((P.fait || {})[id + ':a'] || (P.attente || {})[id] || exclus.has(id)) continue; out.push({ id, E, k }); n++; }
  }
  return out;
}
function computePlan(s, Qs) { s = s || st; return PL.compute(s.plan, { today: today(), maitrise: maitriseDe(s, Qs || bank) }); }
const exOf = id => (st.plan && st.plan.examens || []).find(E => E.id === id);
const coursNom = (E, k) => (E && E.cours && E.cours[k]) || `Cours ${k + 1}`;
function plage(ks) {
  ks = [...new Set(ks)].sort((a, b) => a - b); const out = []; let i = 0;
  while (i < ks.length) { let j = i; while (j + 1 < ks.length && ks[j + 1] === ks[j] + 1) j++; out.push(j > i ? `${ks[i] + 1} à ${ks[j] + 1}` : `${ks[i] + 1}`); i = j + 1; }
  return out.join(', ');
}
function groupes(taches) {
  const g = new Map();
  for (const t of taches) { const k = `${t.ex}|${t.kind}|${t.mode}`; if (!g.has(k)) g.set(k, { ex: t.ex, kind: t.kind, mode: t.mode, items: [] }); g.get(k).items.push(t); }
  return [...g.values()];
}
function typeJour(j) {
  const ex = (j.examens || []).map(E => E.nom).join(', ');
  if (j.type === 'examen') return { cls: 'p', txt: `Examen : ${ex}` };
  if (j.type === 'indispo') return { cls: '', txt: 'Indisponible' };
  if (j.type === 'deplacement') return { cls: 'mob', txt: `Trajet ${fmtH(j.cap.mobile)}${j.cap.bureau ? ` + bureau ${fmtH(j.cap.bureau)}` : ''}` };
  return { cls: 'm', txt: `Bureau ${fmtH(j.cap.bureau)}` };
}
const quizUes = ues => { const us = ues.map(normUe); return bank.filter(q => q.ue && us.includes(normUe(q.ue))).length; };
function titreGroupe(g) {
  if (g.kind === 'l') return KIND.l;
  const E = exOf(g.ex); return `${esc(E ? E.nom : '')} · ${KIND[g.kind]}`;
}
function itemTexte(t) {
  const E = exOf(t.ex);
  if (t.kind === 'a' || t.kind === 'p') return `${esc(coursNom(E, t.k))} · ${fmtH(t.min)}`;
  if (t.kind === 'r') return `${esc(coursNom(E, t.k))}${t.j ? ` · J+${t.j}` : ''} · ${fmtH(t.min)}${t.bis ? ' <span class="tag">rattrapage</span>' : ''}${t.late ? ' <span class="tag k">en retard</span>' : ''}`;
  if (t.kind === 'l') return `${fmtH(t.min)} : réécoute tes audios ou fais des séries DECLIC de 25 min, en mélangeant les épreuves.`;
  return `${fmtH(t.min)}${t.serre ? ' <span class="tag k">version courte</span>' : ''}`;
}
function groupeHtml(g, interactif) {
  const tot = g.items.reduce((a, t) => a + t.min, 0);
  const ues = g.kind === 'l' ? g.items[0].exs.map(id => (exOf(id) || {}).ue || '') : [(exOf(g.ex) || {}).ue || ''];
  const nq = (g.kind === 'r' || g.kind === 'l' || g.kind === 'v') ? quizUes(ues) : 0;
  const resume = (g.kind === 'a' || g.kind === 'p') ? `cours ${plage(g.items.map(t => t.k))}` : g.kind === 'r' ? `${g.items.length} cours` : '';
  const head = `<div class="tgh"><b>${titreGroupe(g)}</b><span>${resume ? resume + ' · ' : ''}${fmtH(tot)}</span></div>`;
  const mob = g.mode === 'mobile' ? `<p class="note">${g.kind === 'l' ? '' : 'En trajet : '}audio ou quiz, pas de lecture (mal des transports).</p>` : '';
  if (!interactif) return `<div class="tg ${g.mode}">${head}${mob}</div>`;
  const rows = g.items.map(t => `<div class="ti"><span>${itemTexte(t)}</span>${t.kind === 'l' ? '' : t.kind === 'r' ? `<span class="tb"><button class="bg sm" data-ok="${esc(t.id)}">Su</button><button class="bg sm" data-ko="${esc(t.id)}">Difficile</button></span>` : t.kind === 'a' ? `<span class="tb"><button class="bg sm" data-swap="${esc(t.id)}">Échanger</button><button class="bg sm" data-ok="${esc(t.id)}">Fait</button></span>` : `<button class="bg sm" data-ok="${esc(t.id)}">Fait</button>`}</div>${SWAP === t.id ? panneauEchange(t) : ''}`).join('');
  return `<div class="tg ${g.mode}">${head}${mob}<div class="tis">${rows}</div>${nq ? `<div class="act" style="margin-top:8px"><button class="b1 sm" data-quiz="${esc(ues.join(','))}">Réviser sur DECLIC (${nq})</button></div>` : g.kind === 'r' ? `<p class="note">Rappel actif : récite le cours sans regarder, puis vérifie avec ta fiche ou tes flashcards. « Difficile » le fait revenir dès demain.</p>` : ''}</div>`;
}
function panneauEchange(t) {
  const prevus = new Set(Object.values(TMAP).filter(x => x.kind === 'a').map(x => x.id.replace(/:a$/, '')));
  const alts = coursRestants(prevus), cid = t.id.replace(/:a$/, '');
  return `<div class="swap"><p class="note">Pas envie de celui-ci, ou pas encore le cours sous la main ? Choisis celui que tu veux apprendre à la place. Ses rappels suivront la méthode des J à partir du jour où tu l'apprends ; celui-ci est reporté à demain ou plus tard.</p>
  ${alts.length ? `<div class="chips">${alts.map(a => `<button class="cc" data-pick="${esc(a.id)}" data-pour="${esc(cid)}">${esc(a.E.nom)} · ${esc(coursNom(a.E, a.k))}</button>`).join('')}</div>` : '<p class="note">Aucun autre cours à apprendre pour l\'instant.</p>'}
  <div class="act" style="margin-top:8px"><button class="bg sm" data-wait="${esc(cid)}">Ce cours n'est pas encore disponible</button><button class="bg sm" data-swapx="1">Annuler</button></div></div>`;
}
function libelleFait(id) {
  const [ex, a, b] = id.split(':'), E = exOf(ex), nom = E ? E.nom : ex;
  if (b) return `${nom} · ${coursNom(E, +a)} · ${b[0] === 'a' ? '1er passage' : b[0] === 'p' ? '2e passage' : 'rappel'}`;
  return `${nom} · ${a[0] === 'b' ? 'examen blanc' : a[0] === 'v' ? 'veille' : 'préparation'}`;
}
const planVide = () => !st.plan || !(st.plan.examens || []).length;
/* Importer le planning préparé : remplace épreuves, contraintes et réglages, garde les tâches déjà cochées */
function importerPlanning() {
  const tpl = JSON.parse(JSON.stringify(modelePlanning()));
  const { fait = {}, prog = {} } = st.plan || {};
  st.plan = Object.assign(PL.blankPlan(today()), tpl, { fait, prog });
  nommerCours(); save(); toast('Planning importé. Tu peux tout modifier dans « Planning ».');
}
function blocPlanning() {
  if (planVide() && (!st.plan || modelePlanning())) {
    const tpl = modelePlanning();
    return `<section class="planz"><div class="wrap"><div class="empty" style="margin-top:0"><h2>Mon planning de révisions</h2>
    ${tpl ? `<p class="sub">Ton planning est prêt : ${tpl.examens.length} épreuves, avec tes déplacements. DECLIC calcule le temps de révision de chaque épreuve, répartit les cours selon la méthode des J et réajuste tout quand quelque chose change.</p><div class="go"><button class="b1" id="pImp">Importer mon planning</button><button class="bg" id="pNew">Partir d'un planning vide</button></div>`
    : `<p class="sub">Indique tes dates d'examens et tes contraintes (indisponibilités, déplacements) : DECLIC calcule le temps de révision de chaque épreuve et te dit chaque jour quoi faire.</p><div class="go"><button class="b1" id="pNew">Créer mon planning</button></div>`}</div></div></section>`;
  }
  const R = computePlan(); TMAP = {};
  const j = R.jours[0] && R.jours[0].d === today() ? R.jours[0] : null;
  if (j) for (const t of j.taches) TMAP[t.id] = t;
  const fut = R.examens.filter(x => !x.passe);
  const faits = Object.entries(st.plan.fait || {}).filter(([, v]) => v.d === today() && !v.avant);
  const ty = j ? typeJour(j) : null;
  return `<section class="planz"><div class="wrap">
  <div class="th"><h2>Aujourd'hui <small>${esc(fmtD(today(), true))}</small></h2>${ty ? `<span class="tag ${ty.cls}">${esc(ty.txt)}</span>` : ''}</div>
  ${j && j.notes.length ? `<p class="sub">${esc(j.notes.join(' · '))}</p>` : ''}
  ${fut.length ? `<div class="exns">${fut.slice(0, 5).map(x => `<div class="exn${x.alertes.length ? ' warnx' : ''}"><div><b>${esc(x.E.nom)}</b><small>${x.jour ? 'aujourd\'hui' : `${esc(fmtD(x.E.date))} · J-${x.jours}`}</small></div><div class="bar"><i style="width:${x.pret}%"></i></div><small>prêt à ${x.pret} %</small>${(() => { const r = noteSur20(bank.filter(q => q.ue && normUe(q.ue) === normUe(x.E.ue || x.E.nom)), st.q); return r.n ? `<small>${noteTag(r)} sur ${r.n} question${r.n > 1 ? 's' : ''}</small>` : ''; })()}</div>`).join('')}</div>${fut.length ? '<p class="note" style="margin-top:-4px">« Prêt » mesure l\'avancement du planning ; la note sur 20 reprend ta dernière réponse à chaque question déjà répondue.</p>' : ''}` : '<p class="sub">Aucune épreuve à venir dans ton planning.</p>'}
  ${R.alertes.length ? `<div class="alerte">${R.alertes.slice(0, 2).map(a => `<p>${esc(a)}</p>`).join('')}${R.alertes.length > 2 ? `<p>et ${R.alertes.length - 2} autre(s) point(s) dans le planning.</p>` : ''}</div>` : ''}
  ${j && j.taches.length ? `<div class="tgs">${groupes(j.taches).map(g => groupeHtml(g, true)).join('')}</div><p class="note">${j.cap.utile ? `Travail de bureau par cycles de 50 min + 10 min de pause.` : ''} Une tâche non faite est replanifiée automatiquement.</p>`
    : `<p class="sub">${faits.length ? 'Tout est fait pour aujourd\'hui. Bravo, repose-toi !' : j && j.type === 'indispo' ? 'Journée sans révision prévue. Profite !' : 'Rien de prévu aujourd\'hui.'}</p>`}
  ${faits.length ? `<details><summary>Fait aujourd'hui (${faits.length})</summary><div class="pts">${faits.map(([id, v]) => `<div class="pt ti"><span>${esc(libelleFait(id))}${v.ok === false ? ' · difficile' : ''}</span><button class="bg sm" data-undo="${esc(id)}">Annuler</button></div>`).join('')}</div></details>` : ''}
  <div class="act"><button class="bg" id="pAll">Voir tout le planning</button></div>
  </div></section>`;
}
/* Chapitre de quiz d'un cours du planning : dans chaque lot, « cours » (titres du planning) et les chapitres
   de la matière sont rangés dans le même ordre. Sans correspondance sûre (cours renommé, listes de tailles différentes) : null. */
function chapitreDuCours(E, k) {
  const u = normUe(E && (E.ue || E.nom)), titre = E && E.cours && E.cours[k]; if (!titre) return null;
  for (const l of LOTS) {
    const c = l.contenu || {}; if (l.profil !== me.profil || !c.cours) continue;
    const t = (Object.entries(c.cours).find(([x]) => normUe(x) === u) || [])[1]; if (!Array.isArray(t)) continue;
    const i = t.indexOf(titre), chs = (c.chapitres || []).filter(ch => (c.questions || []).some(q => q.ch === ch.id && normUe(q.ue) === u));
    if (i >= 0 && chs.length === t.length) return chs[i];
  }
  return null;
}
function fermerQuiz() { const x = $('#propose'); if (x) x.remove(); }
/* Bandeau en bas d'écran, après avoir coché un cours : son quiz, sans obligation */
function proposerQuiz(id) {
  fermerQuiz();
  const [e, k, etape] = id.split(':'); if (!etape) return;      // examen blanc, veille, préparation : pas un cours
  const c = chapitreDuCours(exOf(e), +k), s = c && A.chStat(c); if (!s) return;
  const d = document.createElement('div'); d.id = 'propose'; d.setAttribute('role', 'status');
  d.innerHTML = `<div class="wrap"><p><b>C'est coché ! Et si tu testais ce cours ?</b><small>${esc(c.nom)} · ${s.seen ? `${s.seen}/${s.n} questions vues` : `${s.n} questions, pas encore commencé`}</small></p><div class="act"><button class="b1" data-go="1">Faire le quiz</button><button class="bg" data-non="1">Plus tard</button></div></div>`;
  document.body.append(d);
  d.querySelector('[data-go]').onclick = () => start('chap', c.id);
  d.querySelector('[data-non]').onclick = fermerQuiz;
}
const BRAVO_PLAN = ['Bien joué !', 'Une de plus, continue !', 'C\'est noté, bravo.', 'Super, ça avance.'];
function marquer(id, ok) {
  const t = TMAP[id];
  st.plan.fait = st.plan.fait || {};
  st.plan.fait[id] = { d: today(), ok, min: Math.round(t ? t.min : 0), mode: t ? t.mode : 'bureau' };
  save(); toast(ok ? pick(BRAVO_PLAN) : 'Noté : ce cours revient dès demain dans tes rappels.'); rerender(); proposerQuiz(id);
}
function bindPlanning() {
  const on = (sel, f) => { const b = $(sel); if (b) b.onclick = f; };
  on('#pImp', () => { importerPlanning(); rerender(); });
  on('#pNew', () => { if (!st.plan) { st.plan = PL.blankPlan(today()); save(); } planningScreen('examens'); });
  on('#pAll', () => planningScreen('jours'));
  app.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => marquer(b.dataset.ok, true));
  app.querySelectorAll('[data-ko]').forEach(b => b.onclick = () => marquer(b.dataset.ko, false));
  app.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { delete st.plan.fait[b.dataset.undo]; save(); rerender(); });
  app.querySelectorAll('[data-quiz]').forEach(b => b.onclick = () => start('ue', b.dataset.quiz));
  app.querySelectorAll('[data-swap]').forEach(b => b.onclick = () => { SWAP = SWAP === b.dataset.swap ? null : b.dataset.swap; rerender(); });
  app.querySelectorAll('[data-swapx]').forEach(b => b.onclick = () => { SWAP = null; rerender(); });
  app.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
    const P = st.plan, id = b.dataset.pick, pour = b.dataset.pour;
    P.prio = [id, ...(P.prio || []).filter(x => x !== id && x !== pour)];
    P.reporte = P.reporte || {}; P.reporte[pour] = today();
    SWAP = null; save(); toast('C\'est échangé. Le planning s\'adapte.'); rerender();
  });
  app.querySelectorAll('[data-wait]').forEach(b => b.onclick = () => {
    const P = st.plan; P.attente = P.attente || {}; P.attente[b.dataset.wait] = true;
    SWAP = null; save(); toast('Cours mis en attente : il reviendra dans le planning quand tu le rendras disponible (Planning > Épreuves).'); rerender();
  });
}
/* Bouton « Supprimer » en deux temps, sans fenêtre de confirmation */
function armer(b, f, txt) { b.onclick = () => { if (b.dataset.arm) return f(); b.dataset.arm = '1'; b.textContent = txt || 'Confirmer la suppression'; b.classList.add('danger'); }; }
const num = v => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));

function formExam(E) {
  E = E || {};
  return `<form class="fx" data-exam="${esc(E.id || '')}">
  <label class="field"><span>Nom de l'épreuve</span><input name="nom" required value="${esc(E.nom || '')}" placeholder="ex. UE18"></label>
  <label class="field"><span>Date de l'examen</span><input name="date" type="date" required value="${esc(E.date || '')}"></label>
  <label class="field"><span>Nombre de cours à réviser (0 si rien à apprendre)</span><input name="nbCours" type="number" min="0" max="80" value="${esc(E.nbCours ?? '')}"></label>
  <label class="field"><span>Importance</span><select name="importance">${[[1, 'Normale'], [2, 'Haute'], [3, 'Très haute']].map(([v, l]) => `<option value="${v}" ${(+E.importance || 2) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <details><summary>Plus d'options</summary>
  <label class="field"><span>Code pour relier les questions DECLIC (ex. UE18)</span><input name="ue" value="${esc(E.ue || '')}"></label>
  <label class="field"><span>Ordre d'apprentissage (1 = en premier)</span><input name="ordre" type="number" min="1" max="20" value="${esc(E.ordre ?? '')}"></label>
  <label class="field"><span>Préparation en heures (épreuve sans cours)</span><input name="prepa" type="number" step="0.5" min="0" value="${esc(E.prepa ?? '')}"></label>
  <label class="field"><span>Noms des cours, un par ligne, dans l'ordre (DECLIC met les titres des cours reçus ; si l'ordre est faux, déplace les lignes : une coche « appris » reste sur sa ligne)</span><textarea name="cours" rows="4">${esc((E.cours || []).join('\n'))}</textarea></label>
  </details>
  <div class="act"><button class="b1">${E.id ? 'Enregistrer' : 'Ajouter l\'épreuve'}</button>${E.id ? `<button type="button" class="bg" data-delex="${esc(E.id)}">Supprimer</button>` : ''}</div></form>`;
}
function formContrainte(C) {
  C = C || { type: 'deplacement' };
  return `<form class="fx" data-ctr="${esc(C.id || '')}">
  <label class="field"><span>Type</span><select name="type">${Object.entries(TYPES_C).map(([v, l]) => `<option value="${v}" ${C.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  <div class="row2"><label class="field"><span>Du</span><input name="du" type="date" required value="${esc(C.du || '')}"></label><label class="field"><span>Au (inclus, facultatif)</span><input name="au" type="date" value="${esc(C.au || '')}"></label></div>
  <div class="row2"><label class="field"><span>Heures de bureau possibles</span><input name="bureau" type="number" step="0.5" min="0" max="16" value="${esc(C.bureau ?? '')}" placeholder="0"></label><label class="field"><span>Heures de trajet</span><input name="route" type="number" step="0.5" min="0" max="16" value="${esc(C.route ?? '')}" placeholder="0"></label></div>
  <label class="chk"><input type="checkbox" name="rappelsSeuls" ${C.rappelsSeuls ? 'checked' : ''}> Rappels seulement : pas de nouveau cours ces jours-là</label>
  <label class="field"><span>Note (lieu, raison)</span><input name="note" value="${esc(C.note || '')}" placeholder="ex. route vers chez les grands-parents"></label>
  <p class="note">Indisponible : aucune révision. Déplacement : le trajet sert aux audios et à DECLIC, jamais à la lecture. Disponibilité modifiée : nombre d'heures de bureau ce jour-là (journée courte, fête…).</p>
  <div class="act"><button class="b1">${C.id ? 'Enregistrer' : 'Ajouter'}</button>${C.id ? `<button type="button" class="bg" data-delc="${esc(C.id)}">Supprimer</button>` : ''}</div></form>`;
}
function planningScreen(tab) {
  if (!st.plan) { st.plan = PL.blankPlan(today()); save(); tab = modelePlanning() ? 'reglages' : 'examens'; }
  CUR = () => planningScreen(tab);
  const P = st.plan, R = computePlan(); TMAP = {};
  const fut = R.examens.filter(x => !x.passe);
  const tabs = [['jours', 'Jour par jour'], ['frise', 'Prévu / réalisé'], ['examens', 'Épreuves'], ['contraintes', 'Contraintes'], ['reglages', 'Réglages et méthode']];
  let body = '';
  if (tab === 'jours') {
    body = R.jours.length ? `<div class="act" style="margin:0 0 14px"><button class="b1" id="pPrint">Imprimer le planning (A4)</button></div><div class="djs">${R.jours.map(j => { const ty = typeJour(j); return `<article class="dj ${j.d === today() ? 'auj' : ''}"><div class="th"><h3>${esc(fmtD(j.d, true))}</h3><span class="tag ${ty.cls}">${esc(ty.txt)}</span></div>${j.notes.length ? `<p class="note">${esc(j.notes.join(' · '))}</p>` : ''}${j.sansNouveau ? '<p class="note">Rappels seulement, pas de nouveau cours.</p>' : ''}
      ${j.taches.length ? groupes(j.taches).map(g => groupeHtml(g, false)).join('') : `<p class="note">${j.type === 'indispo' ? 'Pas de révision.' : j.type === 'examen' ? 'Bonne chance !' : 'Rien de prévu : temps libre.'}</p>`}
      ${j.libreBureau >= 45 && j.taches.length ? `<p class="note">Marge libre : ${fmtH(j.libreBureau)}${P.marge ? ` (+ ${P.marge} % gardés pour les imprévus)` : ''}.</p>` : ''}${j.d === today() && j.taches.length ? '<div class="act"><button class="bg sm" data-nav="dash">Cocher mes tâches du jour</button></div>' : ''}</article>`; }).join('')}</div>`
      : '<div class="empty"><p class="sub">Ajoute au moins une épreuve à venir pour obtenir ton programme.</p></div>';
  } else if (tab === 'frise') {
    body = planVide() ? '<div class="empty"><p class="sub">Ajoute au moins une épreuve : tu verras ici, jour après jour, ce qui était prévu et ce que tu as fait.</p></div>' : friseHtml(friseJours(st, bank), true);
  } else if (tab === 'examens') {
    body = `${R.examens.map(x => { const E = x.E, n = x.p.n, nq = quizUes([E.ue || E.nom]); return `<article class="kid exc"><div class="kid-h"><h3>${esc(E.nom)}</h3><small>${esc(fmtD(E.date, true))} · ${x.passe ? 'passé' : x.jour ? 'aujourd\'hui' : `dans ${x.jours} jour${x.jours > 1 ? 's' : ''}`}</small></div>
      <div class="pret"><div class="bar"><i style="width:${x.pret}%"></i></div><b>Prêt à ${x.pret} %</b></div>
      <p class="sub" style="margin:8px 0">${n ? `${n} cours` : 'Pas de cours à apprendre'} · durée idéale ${fmtH(x.ideal)} · proposée par DECLIC ${fmtH(x.propose)}${x.choisi ? ` · <b>ton choix ${fmtH(x.choisi)}</b>` : ''}${x.passe ? '' : ` · reste ${fmtH(x.restant)}`}</p>
      ${x.alertes.map(a => `<div class="alerte"><p>${esc(a)}</p></div>`).join('')}
      ${x.passe ? '' : `<form class="fx inl" data-dur="${esc(E.id)}"><label class="field"><span>Mon temps de révision pour cette épreuve (heures)</span><input name="h" type="number" step="0.5" min="0.5" value="${esc(E.heures || '')}" placeholder="${(x.propose / 60).toFixed(1).replace('.', ',')} proposé"></label><div class="act"><button class="bg">Appliquer</button>${E.heures ? `<button type="button" class="bg" data-auto="${esc(E.id)}">Revenir au calcul DECLIC</button>` : ''}</div></form>`}
      ${n && !x.passe ? `<h4 style="margin:14px 0 6px">Mes cours</h4><div class="seg" role="group" aria-label="Ce que fait un appui sur un cours">${[['auj', 'Appris aujourd\'hui'], ['avant', 'Appris avant'], ['attente', 'Pas encore disponible']].map(([k, l]) => `<button class="${CHIPMODE === k ? 'on' : ''}" data-cm="${k}">${l}</button>`).join('')}</div>
      <div class="chips">${Array.from({ length: n }, (_, k) => { const id = `${E.id}:${k}`, on = !!(P.fait || {})[id + ':a'], w = !on && !!(P.attente || {})[id]; return `<button class="cc ${on ? 'on' : w ? 'wait' : ''}" aria-pressed="${on || w}" data-cours="${esc(id)}">${esc(coursNom(E, k))}${on ? ' ✓' : w ? ' · en attente' : ''}</button>`; }).join('')}</div><p class="note">Choisis ce que fait un appui, puis touche les cours : vert = appris (ses rappels démarrent), gris = en attente (sorti du planning jusqu'à ce que tu le rendes disponible). Touche à nouveau pour annuler.</p>` : ''}
      ${!x.passe ? `<div class="act"><button class="bg sm" data-term="${esc(E.id)}">Épreuve terminée</button></div>` : `<form class="fx" data-bilan="${esc(E.id)}"><h4 style="margin:6px 0">Comment ça s'est passé ?</h4><div class="row2"><label class="field"><span>Ressenti</span><select name="ressenti"><option value="">—</option>${['Bien', 'Moyen', 'Difficile'].map(v => `<option ${E.ressenti === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="field"><span>Note (si tu l'as)</span><input name="note" value="${esc(E.noteObtenue || '')}" placeholder="ex. 14/20"></label></div><div class="act"><button class="bg sm">Enregistrer</button>${E.termine ? `<button type="button" class="bg sm" data-unterm="${esc(E.id)}">Remettre dans le planning</button>` : ''}</div></form>`}
      ${nq ? `<div class="act"><button class="b1 sm" data-quiz="${esc(E.ue || E.nom)}">Réviser ${esc(E.nom)} sur DECLIC (${nq})</button></div>` : n ? '<p class="note">Pas encore de questions DECLIC pour cette épreuve : elles arriveront avec tes cours. Tes flashcards perso comptent dès maintenant.</p>' : ''}
      <details><summary>Modifier l'épreuve</summary>${formExam(E)}</details></article>`; }).join('')}
      <details class="kid" ${R.examens.length ? '' : 'open'}><summary>Ajouter une épreuve</summary>${formExam(null)}</details>`;
  } else if (tab === 'contraintes') {
    const cs = (P.contraintes || []).slice().sort((a, b) => a.du < b.du ? -1 : 1);
    body = `<p class="sub">Une journée normale compte ${fmtH((+P.heuresJour || 0) * 60)} de bureau (réglable). Ajoute ici ce qui change : un déplacement, une indisponibilité, une journée plus courte. Tout le planning se recalcule aussitôt.</p>
    ${cs.map(C => `<article class="kid"><div class="kid-h"><h3>${esc(TYPES_C[C.type] || C.type)}</h3><small>${esc(fmtD(C.du))}${C.au && C.au > C.du ? ' → ' + esc(fmtD(C.au)) : ''}</small></div><p class="sub" style="margin:6px 0">${C.type === 'indispo' ? 'Aucune révision' : [C.route ? `trajet ${fmtH(C.route * 60)} (audio, DECLIC)` : '', C.bureau != null && C.bureau !== '' ? `bureau ${fmtH(C.bureau * 60)}` : C.type === 'deplacement' ? 'pas de bureau' : ''].filter(Boolean).join(' · ')}${C.rappelsSeuls ? ' · rappels seulement' : ''}${C.note ? ' · ' + esc(C.note) : ''}</p><details><summary>Modifier</summary>${formContrainte(C)}</details></article>`).join('')}
    <details class="kid" ${cs.length ? '' : 'open'}><summary>Ajouter une contrainte</summary>${formContrainte(null)}</details>`;
  } else {
    body = `<form class="fx kid" id="fReg"><h3>Réglages</h3>
    <div class="row2"><label class="field"><span>Heures de bureau d'une journée normale</span><input name="heuresJour" type="number" step="0.5" min="0" max="14" value="${esc(P.heuresJour)}"></label><label class="field"><span>Heures possibles un jour d'examen</span><input name="heuresExamen" type="number" step="0.5" min="0" max="10" value="${esc(P.heuresExamen ?? 2)}"></label></div>
    <label class="field"><span>Marge pour les imprévus (% du temps de bureau laissé libre)</span><input name="marge" type="number" min="0" max="40" value="${esc(P.marge ?? 15)}"></label>
    <div class="act"><button class="b1">Enregistrer</button></div></form>
    <article class="kid"><h3>La méthode</h3>
    <p><b>Trois passages par cours.</b> 1er passage : une fiche d'une page et des flashcards. 2e passage, quelques jours avant l'examen : annales, QCM, cas cliniques. Puis examen blanc et veille consacrée aux points faibles et aux questions pièges.</p>
    <p><b>Méthode des J.</b> Entre les deux, chaque cours revient en rappel actif à J+1, J+3, J+7, J+14 (on récite sans regarder, puis on vérifie). Si l'examen est proche, les intervalles se resserrent automatiquement. Un rappel « difficile » revient dès le lendemain.</p>
    <p><b>Le bon endroit pour chaque tâche.</b> Les rappels passent d'abord sur les trajets (audio, flashcards, quiz DECLIC), jamais de lecture en voiture. Le bureau sert aux fiches, annales et examens blancs.</p>
    <p><b>Tout se réajuste.</b> Le calcul repart chaque jour d'aujourd'hui : une tâche non faite est replanifiée, une contrainte ajoutée redistribue tout. Si le temps manque, DECLIC réduit d'abord les 2e passages et te le dit, sans jamais sacrifier le 1er passage d'un cours.</p>
    <p><b>Durée proposée.</b> Environ 1 h de 1er passage par cours, 4 rappels de 12 min et 40 min de 2e passage (plus ou moins selon l'importance), moins si les quiz DECLIC montrent que c'est déjà maîtrisé. Tu peux la changer pour chaque épreuve.</p></article>
    ${modelePlanning() ? `<article class="kid"><h3>Planning préparé pour toi</h3><p class="sub">${modelePlanning().examens.length} épreuves et ${(modelePlanning().contraintes || []).length} contraintes, prêtes à l'emploi. ${planVide() ? '' : 'L\'importer remplace tes épreuves, contraintes et réglages actuels ; les tâches déjà cochées sont gardées.'}</p><div class="act"><button class="b1" id="pImp2">Importer le planning préparé</button></div></article>` : ''}
    <article class="kid"><h3>Recommencer</h3><p class="sub">Efface le planning (épreuves, contraintes et tâches cochées). Tes quiz et flashcards sont conservés.</p><div class="act"><button class="bg" id="pDel">Effacer mon planning</button></div></article>`;
  }
  const b = R.bilan;
  app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · mon compte', 'plan')}
  <div class="hero" style="grid-template-columns:1fr"><div><h1>Mon planning de révisions</h1><p>${fut.length ? `${fut.length} épreuve${fut.length > 1 ? 's' : ''} jusqu'au ${esc(fmtD(fut[fut.length - 1].E.date, true))}. Prévu : ${fmtH(b.planBureau)} de bureau sur ${fmtH(b.capBureau)} disponibles${b.capMobile ? `, et ${fmtH(b.capMobile)} de trajets pour l'audio et DECLIC` : ''}.` : 'Ajoute tes épreuves pour commencer.'}</p></div></div></div></header>
  <nav class="tabs"><div class="wrap">${tabs.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div></nav>
  <section><div class="wrap">${planVide() && modelePlanning() && tab !== 'reglages' ? `<div class="alerte"><p>Un planning a été préparé pour toi (${modelePlanning().examens.length} épreuves).</p><div class="act" style="margin-top:6px"><button class="b1 sm" id="pImp">Importer mon planning</button></div></div>` : ''}${R.alertes.length && tab !== 'examens' && tab !== 'frise' ? `<div class="alerte">${R.alertes.map(a => `<p>${esc(a)}</p>`).join('')}<p class="note" style="margin-bottom:0">Pistes : ajouter des heures dans une journée, baisser la marge, choisir toi-même le temps d'une épreuve, ou cibler les chapitres « priorité partiel ».</p></div>` : ''}${body}</div></section>`;
  bindTop(CUR); bindPlanning(); bindFrise();
  app.querySelectorAll('[data-tab]').forEach(x => x.onclick = () => planningScreen(x.dataset.tab));
  app.querySelectorAll('form[data-exam]').forEach(f => f.onsubmit = ev => {
    ev.preventDefault(); const v = Object.fromEntries(new FormData(f));
    const id = f.dataset.exam; let E = id ? P.examens.find(x => x.id === id) : null;
    if (!E) { E = { id: 'e' + uid8() }; P.examens.push(E); }
    Object.assign(E, { nom: v.nom.trim(), date: v.date, nbCours: num(v.nbCours) || 0, importance: +v.importance || 2, ue: (v.ue || '').trim() || v.nom.trim(), ordre: num(v.ordre), prepa: num(v.prepa), cours: (v.cours || '').split('\n').map(x => x.trim()).filter(Boolean) });
    save(); toast('Épreuve enregistrée, planning recalculé.'); planningScreen('examens');
  });
  app.querySelectorAll('[data-delex]').forEach(x => armer(x, () => { P.examens = P.examens.filter(E => E.id !== x.dataset.delex); for (const k of Object.keys(P.fait || {})) if (k.startsWith(x.dataset.delex + ':')) delete P.fait[k]; save(); planningScreen('examens'); }));
  app.querySelectorAll('form[data-dur]').forEach(f => f.onsubmit = ev => { ev.preventDefault(); const E = P.examens.find(x => x.id === f.dataset.dur), h = num(new FormData(f).get('h')); E.heures = h > 0 ? h : null; save(); toast(h > 0 ? `C'est noté : ${fmtH(h * 60)} pour ${E.nom}. Le planning s'adapte.` : 'Retour au calcul DECLIC.'); planningScreen('examens'); });
  app.querySelectorAll('[data-auto]').forEach(x => x.onclick = () => { P.examens.find(E => E.id === x.dataset.auto).heures = null; save(); planningScreen('examens'); });
  app.querySelectorAll('[data-cm]').forEach(x => x.onclick = () => { CHIPMODE = x.dataset.cm; planningScreen('examens'); });
  app.querySelectorAll('[data-cours]').forEach(x => x.onclick = () => {
    const cid = x.dataset.cours, id = cid + ':a'; P.fait = P.fait || {}; P.attente = P.attente || {};
    if (CHIPMODE === 'attente') { if (P.fait[id]) return toast('Ce cours est déjà appris.'); if (P.attente[cid]) delete P.attente[cid]; else P.attente[cid] = true; }
    else if (P.fait[id]) delete P.fait[id];
    else { delete P.attente[cid]; P.fait[id] = CHIPMODE === 'auj' ? { d: today(), ok: true, min: 60, mode: 'bureau' } : { d: PL.addDays(today(), -1), ok: true, min: 0, avant: true }; P.prio = (P.prio || []).filter(z => z !== cid); }
    save(); planningScreen('examens'); if (P.fait[id]) proposerQuiz(id);
  });
  app.querySelectorAll('[data-term]').forEach(x => armer(x, () => { P.examens.find(E => E.id === x.dataset.term).termine = true; save(); toast('Épreuve terminée : elle sort du planning et du plan du jour. Le temps libéré va aux suivantes.'); planningScreen('examens'); }, 'Confirmer : épreuve terminée'));
  app.querySelectorAll('[data-unterm]').forEach(x => x.onclick = () => { P.examens.find(E => E.id === x.dataset.unterm).termine = false; save(); planningScreen('examens'); });
  app.querySelectorAll('form[data-bilan]').forEach(f => f.onsubmit = ev => { ev.preventDefault(); const v = Object.fromEntries(new FormData(f)), E = P.examens.find(E => E.id === f.dataset.bilan); E.ressenti = v.ressenti || null; E.noteObtenue = (v.note || '').trim() || null; save(); toast('Bilan enregistré. Bravo pour cette épreuve !'); planningScreen('examens'); });
  app.querySelectorAll('form[data-ctr]').forEach(f => f.onsubmit = ev => {
    ev.preventDefault(); const v = Object.fromEntries(new FormData(f));
    const id = f.dataset.ctr; let C = id ? P.contraintes.find(x => x.id === id) : null;
    if (!C) { C = { id: 'c' + uid8() }; P.contraintes.push(C); }
    Object.assign(C, { type: v.type, du: v.du, au: v.au && v.au > v.du ? v.au : null, bureau: num(v.bureau), route: num(v.route), rappelsSeuls: !!v.rappelsSeuls, note: (v.note || '').trim() });
    save(); toast('Contrainte enregistrée, planning recalculé.'); planningScreen('contraintes');
  });
  app.querySelectorAll('[data-delc]').forEach(x => armer(x, () => { P.contraintes = P.contraintes.filter(C => C.id !== x.dataset.delc); save(); planningScreen('contraintes'); }));
  const fr = $('#fReg'); if (fr) fr.onsubmit = ev => { ev.preventDefault(); const v = Object.fromEntries(new FormData(fr)); P.heuresJour = num(v.heuresJour) ?? 8; P.heuresExamen = num(v.heuresExamen) ?? 2; P.marge = num(v.marge) ?? 15; save(); toast('Réglages enregistrés.'); planningScreen('reglages'); };
  const pi = $('#pImp2'); if (pi) { const go = () => { importerPlanning(); planningScreen('jours'); }; if (planVide()) pi.onclick = go; else armer(pi, go, 'Confirmer : remplacer mon planning'); }
  const pp = $('#pPrint'); if (pp) pp.onclick = () => imprimer(R);
  const pd = $('#pDel'); if (pd) armer(pd, () => { st.plan = null; save(); dash(); });
}

/* =====================================================================
   Frise « Prévu / réalisé » : un jour sous l'autre, le programme à gauche,
   ce qui a été fait à droite. Même écran pour l'enfant (son planning) et
   pour les parents (celui de chaque enfant). Lecture seule.
   ===================================================================== */
const KC = { a: '1er passage', r: 'Rappels', p: '2e passage', b: 'Examen blanc', v: 'Veille d\'examen', e: 'Préparation', l: 'Audio ou DECLIC' };
function friseJours(s, Qs) {
  const P = s.plan, T = today(), maitrise = maitriseDe(s, Qs);
  PL.archiver(P, T, maitrise);
  const fait = P.fait || {}, exs = P.examens || [], ex = id => exs.find(E => E.id === id);
  const tache = (id, min, mob) => {
    if (id.startsWith('libre:')) return { id, kind: 'l', min, mob };
    const [e, a, b] = id.split(':'), E = ex(e); if (!E) return null;       // épreuve supprimée depuis
    return { id, E, kind: (b || a)[0], nom: b ? coursNom(E, +a) : null, min, mob };
  };
  const quiz = d => {      // l'historique est plus complet (séances interrompues), mais plus court que la liste des séances
    const h = (s.hist || []).filter(x => x.d === d), l = (s.seances || []).filter(x => x.d === d);
    const n = l.reduce((a, x) => a + x.n, 0);
    return h.length >= n ? { n: h.length, ok: h.filter(x => x.ok).length } : { n, ok: l.reduce((a, x) => a + x.ok, 0) };
  };
  const grouper = ts => { const g = new Map(); for (const t of ts) { const k = `${t.E ? t.E.id : ''}|${t.kind}|${t.mob ? 1 : 0}`; if (!g.has(k)) g.set(k, []); g.get(k).push(t); } return [...g.values()]; };
  const examens = d => exs.filter(E => E.date === d);
  const out = Object.keys(P.prog || {}).filter(d => d <= T).sort().map(d => {
    const o = P.prog[d], ts = o.t.map(([id, min, mob]) => tache(id, min, mob)).filter(Boolean), prevus = new Set(ts.map(t => t.id));
    for (const t of ts) { const v = fait[t.id]; if (v && v.avant) t.avant = true; else if (v && v.d === d) t.fait = v.ok === false ? 'difficile' : 'oui'; else if (v && v.d > d) t.apres = v.d; }
    const suivies = ts.filter(t => t.kind !== 'l' && !t.avant);
    const plus = Object.entries(fait).filter(([id, v]) => v.d === d && !v.avant && !prevus.has(id)).map(([id, v]) => tache(id, v.min || 0, v.mode === 'mobile')).filter(Boolean);
    return { d, type: o.ty, notes: o.n || [], approx: !!o.approx, examens: examens(d), groupes: grouper(ts.filter(t => !t.avant)), plus, quiz: quiz(d), n: suivies.length, k: suivies.filter(t => t.fait).length };
  });
  for (const j of PL.compute(P, { today: T, maitrise }).jours) if (j.d > T) out.push({ d: j.d, type: j.type, notes: j.notes, examens: examens(j.d), groupes: grouper(j.taches.map(t => tache(t.id, t.min, t.mode === 'mobile')).filter(Boolean)), plus: [], n: 0, k: 0 });
  return out;
}
function friseHtml(jours, enfant, prenom) {
  const par = prenom ? ' par ' + esc(prenom) : '';      // « Coché par Adrien » : une case cochée, pas un quiz fait
  const T = today(), cls = j => j.examens.length ? 'exam' : j.d < T ? 'passe' : j.d === T ? 'auj' : 'avenir';
  const quand = d => { const n = daysBetween(T, d); return n === 0 ? 'Aujourd\'hui' : n === -1 ? 'Hier' : n === 1 ? 'Demain' : n < 0 ? `Il y a ${-n} jours` : `Dans ${n} jours`; };
  const s = n => n > 1 ? 's' : '';
  const gauche = g => `<div class="fc"><b>${g[0].E ? `<span class="fue">${esc(g[0].E.nom)}</span> · ` : ''}${KC[g[0].kind]}</b><small>${g[0].nom ? `${g.length} cours · ` : ''}${fmtH(g.reduce((a, t) => a + t.min, 0))}${g[0].mob ? ' · en trajet' : ''}</small></div>`;
  const droite = (g, j) => {
    if (g[0].kind === 'l') return '<div class="fc vide"><small>Temps libre, non suivi</small></div>';
    const n = g.length, k = g.filter(t => t.fait).length, dif = g.filter(t => t.fait === 'difficile').length, ap = g.filter(t => t.apres).length, reste = n - k - ap, auj = j.d === T;
    const det = [ap ? `${ap} coché${s(ap)} plus tard` : '', reste ? (auj ? `${reste} encore à faire` : `${reste} pas coché${s(reste)} ce jour-là`) : '', dif ? `${dif} jugé${s(dif)} difficile${s(dif)}` : ''].filter(Boolean).join(' · ');
    if (!k) return `<div class="fc non"><b>${auj ? 'Pas encore coché' : ap === n ? 'Coché plus tard' + par : 'Pas coché'}</b><small>${auj ? 'La journée continue' : ap === n ? `le ${esc(fmtD(g.map(t => t.apres).sort().pop()))}` : ap ? `${ap} coché${s(ap)} plus tard` : 'Reporté par le planning'}</small></div>`;
    return `<div class="fc ${k < n ? 'part' : 'oui'}"><b>${k < n ? `${k} sur ${n} coché${s(k)}${par}` : n > 1 ? `✓ Les ${n} cochés${par}` : '✓ Coché' + par}</b><small>${det || 'Tout est coché'}</small></div>`;
  };
  const etat = (t, j) => t.fait ? ['oui', t.fait === 'oui' ? '✓ Coché' : '✓ Coché, difficile'] : t.apres ? ['', `Coché le ${esc(fmtD(t.apres))}`] : ['', j.d === T ? 'À faire' : 'Pas coché'];
  const ligne = (g, j) => {
    const r = `<div class="fg">${gauche(g)}${droite(g, j)}</div>`;
    return g[0].nom ? `<details class="fl"><summary>${r}</summary>${g.map(t => { const [c, x] = etat(t, j); return `<div class="fg"><div class="fi">${esc(t.nom)}</div><div class="fi ${c}">${x}</div></div>`; }).join('')}</details>` : `<div class="fl">${r}</div>`;
  };
  const paire = (a, b) => `<div class="fl"><div class="fg">${a}${b}</div></div>`;
  const bilan = E => { const x = [E.ressenti ? `Ressenti : ${esc(E.ressenti.toLowerCase())}` : '', E.noteObtenue ? `Note : ${esc(E.noteObtenue)}` : ''].filter(Boolean); return x.length ? `<div class="fc oui"><b>${x.join('<br>')}</b></div>` : `<div class="fc vide"><small>${E.date <= T ? 'Ressenti et note pas encore indiqués' : enfant ? 'Après l\'épreuve : ton ressenti et ta note' : 'Après l\'épreuve : ressenti et note, si votre enfant les indique'}</small></div>`; };
  const carte = j => {
    const vu = j.d <= T, tot = j.groupes.flat().reduce((a, t) => a + t.min, 0);
    let c = j.examens.map(E => paire(`<div class="fc ex"><small>Examen</small><b>${esc(E.nom)}</b></div>`, bilan(E))).join('');
    if (vu) {
      c += j.groupes.map(g => ligne(g, j)).join('');
      if (j.plus.length) c += paire('<div class="fc vide"><small>Pas prévu ce jour-là</small></div>', `<div class="fc oui"><b>${j.plus.length} tâche${s(j.plus.length)} en plus</b>${j.plus.map(t => `<small>${esc(t.E.nom)} · ${KC[t.kind]}${t.nom ? ' · ' + esc(t.nom) : ''}</small>`).join('')}</div>`);
      if (j.quiz.n) c += paire('<div class="fc vide"><small>Quiz et flashcards DECLIC</small></div>', `<div class="fc oui"><b>${j.quiz.n} question${s(j.quiz.n)} répondue${s(j.quiz.n)}</b><small>${j.quiz.ok} réponse${s(j.quiz.ok)} juste${s(j.quiz.ok)}</small></div>`);
    } else if (j.groupes.length) c += paire(`<div class="fpile">${j.groupes.map(gauche).join('')}</div>`, '<div class="fc vide"><small>À venir</small></div>');
    if (!c) c = paire(`<div class="fc"><b>${j.type === 'indispo' ? 'Pas de révision' : 'Rien de prévu'}</b></div>`, `<div class="fc vide"><small>${vu ? 'Aucune activité' : 'À venir'}</small></div>`);
    return `<article class="fj ${cls(j)}" data-d="${j.d}"><div class="fh"><h3>${esc(fmtD(j.d, true))}</h3><span class="tag quand-j">${quand(j.d)}</span>${vu && j.n ? `<span class="tag">${j.k} sur ${j.n} tâche${s(j.n)} cochée${s(j.n)}</span>` : !vu && tot ? `<span class="tag">${fmtH(tot)} prévues</span>` : ''}${j.approx ? '<span class="tag">Programme reconstitué</span>' : ''}${j.notes.length ? `<p class="note">${esc(j.notes.join(' · '))}</p>` : ''}</div>${c}</article>`;
  };
  const passes = jours.filter(j => j.d < T && j.n), plein = passes.filter(j => j.k === j.n).length, zero = passes.filter(j => !j.k).length, part = passes.length - plein - zero;
  return `<div class="frise"><div class="fsum">${passes.length ? `<p><b>${plein}</b>jour${s(plein)} complet${s(plein)}</p><p><b>${part}</b>jour${s(part)} en partie</p>${enfant ? '' : `<p><b>${zero}</b>jour${s(zero)} sans tâche cochée</p>`}` : ''}<button class="b1" data-auj="1">Aller à aujourd'hui</button></div>
  <div class="fleg"><span class="passe"><i></i>Jour passé</span><span class="auj"><i></i>Aujourd'hui</span><span class="avenir"><i></i>À venir</span><span class="exam"><i></i>Examen</span></div>
  ${jours.some(j => j.approx) ? '<p class="note">« Programme reconstitué » : ce jour-là, DECLIC n\'enregistrait pas encore le programme. Il est recalculé avec les réglages actuels, il peut donc différer de ce qui était affiché.</p>' : ''}
  <div class="fbar"><div class="frub">${jours.map(j => `<button class="${cls(j)}" data-aller="${j.d}" aria-label="${esc(fmtD(j.d, true))}">${JOURS[dObj(j.d).getDay()]}<b>${dObj(j.d).getDate()}</b>${j.d <= T && j.n ? `<u><i style="width:${Math.round(100 * j.k / j.n)}%"></i></u>` : ''}</button>`).join('')}</div><div class="fcols"><span>Prévu</span><span>Réalisé</span></div></div>
  ${jours.map(carte).join('')}
  <p class="note">« Coché » : ${enfant ? 'tu as' : 'votre enfant a'} coché la tâche du planning, par exemple une première lecture ; ce n'est pas un quiz. Les quiz ont leur propre ligne, « Quiz et flashcards DECLIC ». Les durées sont celles prévues par le planning, le temps réel n'est pas mesuré.</p></div>`;
}
let friseSpy = null;
function bindFrise() {
  if (friseSpy) { window.removeEventListener('scroll', friseSpy); friseSpy = null; }
  const F = $('.frise'); if (!F) return;
  const aller = d => { const e = F.querySelector(`.fj[data-d="${d}"]`); if (e) e.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
  F.querySelector('[data-auj]').onclick = () => aller(today());
  F.querySelectorAll('[data-aller]').forEach(b => b.onclick = () => aller(b.dataset.aller));
  const rub = F.querySelector('.frub'), bs = [...rub.children], js = [...F.querySelectorAll('.fj')]; let cur = -1;
  const spy = () => {          // la bande de dates suit le défilement
    if (!F.isConnected) { window.removeEventListener('scroll', spy); return; }
    let i = 0; js.forEach((e, n) => { if (e.getBoundingClientRect().top < 190) i = n; });
    if (i === cur) return; cur = i;
    bs.forEach((b, n) => b.classList.toggle('ici', n === i));
    rub.scrollLeft = bs[i].offsetLeft - rub.clientWidth / 2 + 20;
  };
  friseSpy = spy; window.addEventListener('scroll', spy, { passive: true }); spy();
}

/* Version papier A4 à afficher au bureau : un tableau jour par jour, avec cases à cocher */
function resumeGroupe(g) {
  const E = exOf(g.ex), tot = fmtH(g.items.reduce((a, t) => a + t.min, 0));
  const lib = { a: '1er passage (fiche + flashcards)', r: 'rappels', p: '2e passage (annales, QCM)', b: 'examen blanc', v: 'veille : points faibles', e: 'préparation' }[g.kind];
  if (g.kind === 'l') return `Trajet : audio ou DECLIC, tout mélangé (${tot})`;
  const c = g.kind === 'a' || g.kind === 'p' ? ` cours ${plage(g.items.map(t => t.k))}` : g.kind === 'r' ? ` ${g.items.length} cours` : '';
  return `<b>${esc(E ? E.nom : '')}</b> ${lib}${c} (${tot})${g.mode === 'mobile' ? ' · en trajet' : ''}`;
}
function imprimer(R) {
  const fut = R.examens.filter(x => !x.passe);
  const lignes = R.jours.map(j => {
    const ty = typeJour(j);
    const prog = j.taches.length ? groupes(j.taches).map(g => `<div class="pl">☐ ${resumeGroupe(g)}</div>`).join('') : `<div class="pl">${j.type === 'indispo' ? 'Pas de révision' : j.type === 'examen' ? 'Bonne chance !' : 'Libre'}</div>`;
    return `<tr class="${j.type}"><td class="pd">${esc(fmtD(j.d))}</td><td class="pt2">${esc(ty.txt)}${j.notes.length ? `<small>${esc(j.notes.join(' · '))}</small>` : ''}${j.sansNouveau ? '<small>Rappels seulement</small>' : ''}</td><td>${prog}</td></tr>`;
  }).join('');
  const box = document.getElementById('print') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'print' }));
  box.innerHTML = `<h1>Planning de révisions · ${esc(me.prenom)}</h1>
  <p class="pm">${fut.map(x => `<b>${esc(x.E.nom)}</b> ${esc(fmtD(x.E.date))}`).join(' · ')}</p>
  <table><thead><tr><th>Jour</th><th>Lieu, temps</th><th>Programme (coche quand c'est fait)</th></tr></thead><tbody>${lignes}</tbody></table>
  <p class="pm">Méthode : 1er passage puis rappels à J+1, J+3, J+7, J+14 (réciter sans regarder), 2e passage juste avant l'examen. Bureau par cycles de 50 min + 10 min de pause. En trajet : audio et DECLIC, pas de lecture.<br>Imprimé le ${esc(new Date().toLocaleDateString('fr-FR'))}. Le planning se réajuste chaque jour dans DECLIC : réimprime-le après un changement.</p>`;
  document.body.classList.add('impression');
  const fin = () => { document.body.classList.remove('impression'); window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  setTimeout(() => window.print(), 50);
}

/* =====================================================================
   Flashcards : celles de Claude (dans la banque) + celles de l'enfant
   ===================================================================== */
function flashScreen() {
  CUR = flashScreen;
  const cartes = st.cartes || [];
  const claude = bank.filter(q => q.t === 'flash' && !q.perso);
  const ues = [...new Set([...(st.plan ? st.plan.examens.map(E => E.ue || E.nom) : []), ...bank.map(q => q.ue).filter(Boolean)])];
  const parUe = {}; for (const c of cartes) (parUe[c.ue || 'Divers'] = parUe[c.ue || 'Divers'] || []).push(c);
  const form = c => `<form class="fx" data-carte="${esc(c ? c.id : '')}">
    <label class="field"><span>Épreuve</span><input name="ue" list="dlUe" required value="${esc(c ? c.ue : (cartes.length ? cartes[cartes.length - 1].ue : ues[0] || ''))}"></label>
    <label class="field"><span>Recto : la question</span><textarea name="q" rows="2" required>${esc(c ? c.q : '')}</textarea></label>
    <label class="field"><span>Verso : la réponse</span><textarea name="r" rows="3" required>${esc(c ? c.r : '')}</textarea></label>
    <div class="act"><button class="b1">${c ? 'Enregistrer' : 'Ajouter la carte'}</button>${c ? `<button type="button" class="bg" data-delk="${esc(c.id)}">Supprimer</button>` : ''}</div></form>`;
  app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · mon compte', 'flash')}
  <div class="hero" style="grid-template-columns:1fr"><div><h1>Flashcards</h1><p>Une question au recto, la réponse au verso. Elles entrent dans tes séances DECLIC et dans tes rappels du planning, même hors connexion.</p>
  <div class="go">${cartes.length ? `<button class="b1" id="rvP">Réviser mes flashcards (${cartes.length})</button>` : ''}${claude.length ? `<button class="b2" id="rvC">Flashcards de mes cours (${claude.length})</button>` : ''}</div></div></div></div></header>
  <section><div class="wrap"><datalist id="dlUe">${ues.map(u => `<option value="${esc(u)}">`).join('')}</datalist>
  <article class="kid"><h3>Nouvelle carte</h3>${form(null)}</article>
  ${claude.length ? '' : '<p class="note" style="margin-top:14px">Les flashcards préparées à partir de tes cours arriveront ici dès que tes cours seront dans le Drive.</p>'}
  ${Object.entries(parUe).map(([u, l]) => `<h2 style="margin-top:26px">${esc(u)} <small class="note">${l.length} carte${l.length > 1 ? 's' : ''}</small></h2><div class="pts">${l.slice().reverse().map(c => `<div class="pt"><b>${esc(c.q)}</b><small style="white-space:pre-line">${esc(c.r)}</small><details><summary>Modifier</summary>${form(c)}</details></div>`).join('')}</div>`).join('')}
  </div></section>`;
  bindTop(flashScreen);
  const a = $('#rvP'); if (a) a.onclick = () => start('perso');
  const b = $('#rvC'); if (b) b.onclick = () => start('ue', [...new Set(claude.map(q => q.ue).filter(Boolean))].join(','));
  app.querySelectorAll('form[data-carte]').forEach(f => f.onsubmit = ev => {
    ev.preventDefault(); const v = Object.fromEntries(new FormData(f)); st.cartes = st.cartes || [];
    let c = f.dataset.carte ? st.cartes.find(x => x.id === f.dataset.carte) : null;
    if (!c) { c = { id: 'perso-' + uid8(), d: today() }; st.cartes.push(c); }
    Object.assign(c, { ue: v.ue.trim(), q: v.q.trim(), r: v.r.trim() });
    rebuild(); save(); toast('Carte enregistrée.'); flashScreen();
    const t = app.querySelector('form[data-carte=""] textarea'); if (t) t.focus();
  });
  app.querySelectorAll('[data-delk]').forEach(x => armer(x, () => { st.cartes = st.cartes.filter(c => c.id !== x.dataset.delk); delete st.q[x.dataset.delk]; rebuild(); save(); flashScreen(); }));
}

/* =====================================================================
   Espace parents
   ===================================================================== */
const JOURS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const de = n => (/^[aeiouyhàâéèêëîïôöûüœ]/i.test(n) ? 'd\u2019' : 'de ') + n;
function depuis(d) {
  if (!d) return null; const n = daysBetween(d, today());
  return n <= 0 ? 'aujourd\'hui' : n === 1 ? 'hier' : `il y a ${n} jours`;
}
/* Jour de la dernière réponse à une question. Les réponses d'avant l'ajout de « d » n'ont pas de
   date : on la prend dans l'historique ou, s'il a été raccourci, on la déduit de la date de révision. */
function jourReponse(s, h) {
  if (s.d) return s.d;
  if (h) return h.d;
  if (!s.due) return null;
  return addDays(s.due, -(s.last === false || s.dern === 0.5 || !s.box ? 1 : DUE[s.box]));
}
function enfantResume(m, data, lots) {
  const s = Object.assign(blank(), data || {});
  const { chap: C, bank: B } = buildBank([...(lots || []), persoLot(m.profil, s.cartes)]);
  const Qs = B.filter(q => q.profil === m.profil);
  const a = analyse(s, Qs, C);
  const chs = C.map(c => ({ c, s: a.chStat(c) })).filter(x => x.s);
  const last = s.jours.length ? [...s.jours].sort().pop() : null;
  const vuLe = new Map(s.hist.map((h, i) => [h.id, { d: h.d, i }]));   // dernière réponse connue, et son rang
  const sem = (s.seances || []).filter(x => daysBetween(x.d, today()) < 7);
  return {
    m, s, a, Qs, C, chs, last,
    nbQ: Qs.length, ues: [...new Set(Qs.map(q => q.ue).filter(Boolean))],
    actifs7: a.joursActifs(7), actifs14: a.joursActifs(14), serie: a.serie(),
    pct: a.pctTot(), vues: a.vues(), prio: a.prio(),
    seances7: sem.length, questions7: s.hist.filter(h => daysBetween(h.d, today()) < 7).length,
    reussite: (() => { let n = 0, ok = 0; for (const q of Qs) { const x = s.q[q.id]; if (x) { n += x.n || 0; ok += x.ok || 0; } } return { n, ok, pct: n ? Math.round(100 * ok / n) : null }; })(),
    parChap: chs.filter(x => x.s.seen).map(x => { let n = 0, ok = 0; for (const q of Qs.filter(q => q.ch === x.c.id)) { const y = s.q[q.id]; if (y) { n += y.n || 0; ok += y.ok || 0; } } const q0 = Qs.find(q => q.ch === x.c.id); let jour = null, rang = -1; for (const q of Qs) { if (q.ch !== x.c.id || !s.q[q.id]) continue; const h = vuLe.get(q.id), d = jourReponse(s.q[q.id], h); if (d && (!jour || d > jour)) jour = d; if (h) rang = Math.max(rang, h.i); } return { c: x.c, st: x.s, n, ok, pct: n ? Math.round(100 * ok / n) : 0, ue: (q0 && q0.ue) || 'Autres', jour, rang }; }),
    note: noteSur20(Qs, s.q),
    noteUe: u => noteSur20(Qs.filter(q => q.ue && normUe(q.ue) === normUe(u)), s.q),
    seancesRec: (s.seances || []).slice(-8).reverse(),
    maitrises: chs.filter(x => x.s.cls === 'm'), aRevoir: chs.filter(x => x.s.cls === 'k').sort((x, y) => y.s.ko - x.s.ko), pasVus: chs.filter(x => !x.s.seen),
    erreurs: a.errors(),
    plan: s.plan ? PL.compute(s.plan, { today: today(), maitrise: maitriseDe(s, Qs.filter(q => q.profil === m.profil)) }) : null
  };
}
/* Moyenne d'une matière, mise en avant : note en grand, couleur selon le niveau */
const moyenne = n => `<div class="moy ${noteCls(n.note)}">${n.n ? `<span>Moyenne</span><b>${fmtNote(n.note)}<i>/20</i></b><small>sur ${n.n} question${n.n > 1 ? 's' : ''}</small>` : '<span>Moyenne</span><b>–</b><small>pas encore de quiz</small>'}</div>`;
function planParent(r) {
  const ex = r.plan ? r.plan.examens : [], fut = ex.filter(x => !x.passe), finis = ex.filter(x => x.passe);
  // matières déjà travaillées mais sans épreuve à venir dans le planning : leur moyenne reste visible
  const prevues = new Set(fut.map(x => normUe(x.E.ue || x.E.nom)));
  const autres = r.ues.filter(u => !prevues.has(normUe(u))).map(u => ({ u, n: r.noteUe(u) })).filter(x => x.n.n);
  if (!fut.length && !finis.length && !autres.length) return '';
  const j = r.plan && r.plan.jours[0];
  const faits = r.plan ? Object.values(r.s.plan.fait || {}).filter(v => v.d === today() && !v.avant).length : 0;
  const reste = j && j.d === today() ? j.taches.filter(t => t.kind !== 'l').length : 0;
  return `<div class="blk"><h4>${ex.length ? 'Planning de révisions et moyennes' : 'Moyennes par matière'}</h4><div class="pts">${fut.map(x => `<div class="pt mat"><div><b class="matn">${esc(x.E.nom)}</b><small>${esc(fmtD(x.E.date))} · ${x.jour ? 'aujourd\'hui' : 'J-' + x.jours}</small><div class="bar" style="margin-top:8px"><i style="width:${x.pret}%"></i></div><small>Prêt à ${x.pret} %${x.alertes.length ? ' · temps serré' : ''}</small></div>${moyenne(r.noteUe(x.E.ue || x.E.nom))}</div>`).join('')}${autres.map(x => `<div class="pt mat"><div><b class="matn">${esc(x.u)}</b>${ex.length ? '<small>Pas d\'épreuve à venir dans le planning</small>' : ''}</div>${moyenne(x.n)}</div>`).join('')}</div>
  ${finis.length ? `<p class="note">Terminées : ${finis.map(x => esc(x.E.nom) + (x.E.ressenti ? ` (${esc(x.E.ressenti.toLowerCase())}${x.E.noteObtenue ? ', ' + esc(x.E.noteObtenue) : ''})` : x.E.noteObtenue ? ` (${esc(x.E.noteObtenue)})` : '')).join(' · ')}.</p>` : ''}
  ${ex.length ? `<p class="note">Aujourd'hui : ${faits} tâche${faits > 1 ? 's' : ''} cochée${faits > 1 ? 's' : ''}${reste ? `, ${reste} encore prévue${reste > 1 ? 's' : ''}` : ''}.</p>` : ''}</div>`;
}
/* Quiz commencés et pas commencés, matière par matière (sans les flashcards écrites par l'enfant).
   À ne pas confondre avec les tâches cochées du planning, qui ne disent rien des quiz. */
function quizParUe(r) {
  const ex = r.plan ? r.plan.examens : [], finies = new Set((r.s.uesFinies || []).map(normUe)), m = new Map();
  for (const x of r.chs) {
    const q = r.Qs.find(q => q.ch === x.c.id); if (!q || q.perso) continue;
    const u = q.ue || 'Autres'; if (!m.has(u)) m.set(u, []); m.get(u).push(x);
  }
  return [...m].map(([ue, l]) => {
    const E = ex.find(x => normUe(x.E.ue || x.E.nom) === normUe(ue));
    return { ue, n: l.length, faits: l.filter(x => x.s.seen), reste: l.filter(x => !x.s.seen), finie: finies.has(normUe(ue)) || !!(E && E.passe), date: E ? E.E.date : '9999' };
  }).sort((a, b) => a.finie - b.finie || a.date.localeCompare(b.date) || a.ue.localeCompare(b.ue));
}
function blocQuizUe(r) {
  const l = quizParUe(r); if (!l.length) return '';
  const s = n => n > 1 ? 's' : '';
  return `<div class="blk"><h4>Quiz commencés par matière</h4><p class="note">Seules les questions répondues comptent ici. Un cours coché dans le planning n'est pas un quiz fait.</p><div class="pts">${l.map(x => `<div class="pt quiz-ue"><div class="cours-h"><b class="matn">${esc(x.ue)}</b><span class="tag ${x.reste.length ? '' : 'm'}">${x.faits.length} chapitre${s(x.faits.length)} sur ${x.n}</span></div><div class="bar" style="margin:8px 0"><i style="width:${100 * x.faits.length / x.n}%"></i></div>${x.finie ? '<small>Épreuve terminée</small>' : x.reste.length ? `<details open><summary>Quiz pas commencé${s(x.reste.length)} (${x.reste.length})</summary><ul>${x.reste.map(y => `<li>${y.c.prof ? `<b>${esc(y.c.prof)}</b> · ` : ''}${esc(y.c.nom)}</li>`).join('')}</ul></details>` : '<small>Tous les quiz sont commencés</small>'}</div>`).join('')}</div></div>`;
}
/* Détail par épreuve : une bulle par cours, le quiz le plus récent en premier */
function detailCours(r) {
  const l = r.parChap.slice().sort((a, b) => (b.jour || '').localeCompare(a.jour || '') || b.rang - a.rang);
  return `<div class="pts">${l.map(x => `<div class="pt"><div class="cours-h"><div><span class="tag ue">${esc(x.ue)}</span> <b>${esc(x.c.nom)}</b></div>${noteTag(x.st)}</div>${x.jour ? `<div class="quand">Dernier quiz : <b>${esc(fmtD(x.jour))}</b> · ${esc(depuis(x.jour))}</div>` : ''}<small>${x.c.prof ? esc(x.c.prof) + ' · ' : ''}${x.st.seen}/${x.st.n} questions vues (${Math.round(100 * x.st.seen / x.st.n)} %) · toutes tentatives : ${x.ok} juste${x.ok > 1 ? 's' : ''} sur ${x.n}</small></div>`).join('')}</div>`;
}
function conseils(r) {
  const n = r.m.prenom, out = [];
  if (!r.nbQ) return [`Les cours ${de(n)} ne sont pas encore chargés dans DECLIC. Dès qu'ils sont dans le Drive, les questions peuvent être préparées.`];
  if (!r.s.total) return [`${n} n'a pas encore commencé. Proposez une première séance de 10 minutes, sans pression : le but est de découvrir l'outil.`];
  const inactif = r.last ? daysBetween(r.last, today()) : 99;
  if (inactif >= 4) out.push(`Pas de séance depuis ${inactif} jours. Un petit mot d'encouragement suffit souvent : dix minutes par jour valent mieux qu'une longue séance la veille du partiel.`);
  else if (r.actifs7 >= 5) out.push(`Très belle régularité cette semaine (${r.actifs7} jours sur 7). Dites-le-lui, ça compte !`);
  else if (r.actifs7 >= 2) out.push(`${r.actifs7} jours de révision cette semaine : c'est un bon rythme. L'idéal est une courte séance presque chaque jour.`);
  if (r.aRevoir.length) out.push(`Le chapitre « ${r.aRevoir[0].c.nom} » résiste un peu : c'est normal, les erreurs reviennent automatiquement dans les séances suivantes. Vous pouvez lui proposer de vous l'expliquer : expliquer aide à retenir.`);
  if (r.maitrises.length) out.push(`${r.maitrises.length} chapitre${r.maitrises.length > 1 ? 's' : ''} déjà maîtrisé${r.maitrises.length > 1 ? 's' : ''} : de quoi féliciter ${n}.`);
  if (r.prio.n && r.prio.ok < r.prio.n && r.s.total >= 30) out.push(`Pour le partiel : ${r.prio.ok} questions prioritaires acquises sur ${r.prio.n}. Le bouton « Révision express partiel » cible celles qui restent.`);
  return out.slice(0, 3);
}
function texteSynthese(r) {
  const L = [`DECLIC · ${r.m.prenom} (${r.m.niveau || ''}) · synthèse du ${new Date().toLocaleDateString('fr-FR')}`];
  if (!r.nbQ) { L.push('Cours pas encore chargés.'); if (r.plan) for (const x of r.plan.examens.filter(x => !x.passe)) L.push(`Planning · ${x.E.nom} le ${fmtD(x.E.date)} : prêt à ${x.pret} %.`); return L.join('\n'); }
  L.push(`Régularité : ${r.actifs7} jour(s) actif(s) sur les 7 derniers, ${r.seances7} séance(s), ${r.questions7} questions. Série en cours : ${r.serie} jour(s).`);
  L.push(`Dernière séance : ${r.last ? depuis(r.last) : 'aucune'}.`);
  L.push(`Réussite sur les questions répondues : ${r.reussite.pct ?? 0} % (${r.reussite.ok}/${r.reussite.n} réponses justes).`);
  L.push(`Mémorisation globale (3 bonnes réponses par question = 100 %) ${r.ues.join(', ')} : ${r.pct} % ; ${r.vues}/${r.nbQ} questions vues (${r.nbQ ? Math.round(100 * r.vues / r.nbQ) : 0} % réalisé).`);
  if (r.note.n) L.push(`Note actuelle : ${fmtNote(r.note.note)}/20 sur ${r.note.n} questions répondues.`);
  for (const u of [...new Set(r.parChap.map(x => x.ue))]) {
    const nu = r.noteUe(u); L.push(`${u}${nu.n ? ` : note ${fmtNote(nu.note)}/20 sur ${nu.n} questions` : ''}`);
    for (const x of r.parChap.filter(x => x.ue === u)) L.push(`  · ${x.c.nom} : ${x.st.note != null ? `note ${fmtNote(x.st.note)}/20, ` : ''}${x.st.seen}/${x.st.n} vues (toutes tentatives ${x.ok}/${x.n}).`);
  }
  if (r.prio.n) L.push(`Priorité partiel : ${r.prio.ok}/${r.prio.n} acquises.`);
  L.push(`Chapitres maîtrisés : ${r.maitrises.map(x => x.c.nom).join(' ; ') || 'aucun pour l\'instant'}.`);
  L.push(`À retravailler : ${r.aRevoir.map(x => x.c.nom).join(' ; ') || 'rien de particulier'}.`);
  for (const x of quizParUe(r).filter(x => !x.finie)) L.push(`Quiz commencés ${x.ue} : ${x.faits.length} chapitre(s) sur ${x.n}${x.reste.length ? `. Pas commencés : ${x.reste.map(y => y.c.nom).join(' ; ')}` : ''}.`);
  if (r.plan) for (const x of r.plan.examens.filter(x => !x.passe)) L.push(`Planning · ${x.E.nom} le ${fmtD(x.E.date)} : prêt à ${x.pret} %${x.alertes.length ? ' (temps serré)' : ''}.`);
  return L.join('\n');
}
function carteEnfant(r) {
  const n = r.m.prenom;
  const head = `<div class="kid-h"><h3>${esc(n)}</h3><small>${esc(r.m.niveau || '')}${r.ues.length ? ' · ' + esc(r.ues.join(', ')) : ''}</small></div>`;
  if (!r.nbQ || !r.s.total) return `<article class="kid">${head}${planParent(r)}${blocQuizUe(r)}<div class="conseil">${conseils(r).map(c => `<p>${esc(c)}</p>`).join('')}</div>${r.nbQ ? `<div class="act"><button class="bg" data-test="${esc(r.m.user_id)}">Tester ses questions (à blanc)</button></div>` : ''}</article>`;
  const days = []; for (let i = 13; i >= 0; i--) { const d = addDays(today(), -i); const [y, mo, dd] = d.split('-').map(Number); const on = r.s.jours.includes(d); days.push(`<span class="day ${on ? 'on' : ''}" title="${esc(new Date(y, mo - 1, dd).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))}${on ? ' : a révisé' : ''}">${JOURS[new Date(y, mo - 1, dd).getDay()]}</span>`); }
  const chip = (x, cls) => `<span class="tag ${cls}">${esc(x.c.nom)}${cls === 'k' ? ' · ' + x.s.ko : ''}</span>`;
  const pts = r.erreurs.slice(0, 6).map(q => { const c = r.C.find(x => x.id === q.ch) || {}; return `<div class="pt">${esc(plain(q))}<small>${esc([c.prof, c.nom].filter(Boolean).join(' · '))}${q.e ? ' — ' + esc(q.e) : ''}</small></div>`; }).join('');
  return `<article class="kid">${head}
  <p class="note" style="margin:6px 0 0">Dernière séance : <b>${esc(depuis(r.last))}</b></p>
  <div class="kstats"><div class="kstat"><b>${r.actifs7}/7</b><span>jours actifs cette semaine</span></div><div class="kstat"><b>${r.serie}</b><span>jour${r.serie > 1 ? 's' : ''} de suite</span></div><div class="kstat"><b>${r.note.note == null ? '–' : fmtNote(r.note.note) + '/20'}</b><span>note actuelle sur ${r.note.n} question${r.note.n > 1 ? 's' : ''} répondue${r.note.n > 1 ? 's' : ''} · toutes tentatives : ${r.reussite.pct ?? 0} % justes (${r.reussite.ok}/${r.reussite.n})</span></div><div class="kstat"><b>${r.pct}%</b><span>mémorisation globale (3 bonnes réponses par question = 100 %) · ${r.vues}/${r.nbQ} questions vues (${r.nbQ ? Math.round(100 * r.vues / r.nbQ) : 0} % réalisé)</span></div><div class="kstat"><b>${r.prio.ok}/${r.prio.n}</b><span>priorités partiel acquises</span></div></div>
  ${planParent(r)}
  ${blocQuizUe(r)}
  <div class="blk"><h4>Régularité sur 14 jours</h4><div class="days" role="img" aria-label="${r.actifs14} jours actifs sur 14">${days.join('')}</div></div>
  <details open><summary>Détail par épreuve et par chapitre (${r.parChap.length} chapitre${r.parChap.length > 1 ? 's' : ''} travaillé${r.parChap.length > 1 ? 's' : ''})</summary>
  <p class="note">Du quiz le plus récent au plus ancien. Note sur 20 : la dernière réponse à chaque question déjà répondue, donc ce qu'il sait aujourd'hui. « Toutes tentatives » compte aussi les erreurs déjà corrigées : c'est normal qu'il soit plus bas.</p>
  ${detailCours(r)}
  ${r.seancesRec.length ? `<h4 style="margin-top:12px">Dernières séances</h4><div class="chips">${r.seancesRec.map(x => `<span class="tag">${esc(new Date(x.d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))} · ${x.ok}/${x.n} (${x.n ? Math.round(100 * x.ok / x.n) : 0} %)</span>`).join('')}</div>` : ''}</details>
  <div class="blk"><h4>Chapitres maîtrisés (${r.maitrises.length})</h4><div class="chips">${r.maitrises.map(x => chip(x, 'm')).join('') || '<span class="note">Pas encore : ça viendra avec la répétition.</span>'}</div></div>
  <div class="blk"><h4>À retravailler (${r.aRevoir.length})</h4><div class="chips">${r.aRevoir.map(x => chip(x, 'k')).join('') || '<span class="note">Rien en souffrance.</span>'}</div></div>
  ${conseils(r).length ? `<div class="conseil"><b>Pour l'accompagner</b>${conseils(r).map(c => `<p>${esc(c)}</p>`).join('')}</div>` : ''}
  ${r.erreurs.length ? `<details><summary>Les notions qui coincent (${r.erreurs.length})</summary><div class="pts">${pts}</div>${r.erreurs.length > 6 ? `<p class="note">et ${r.erreurs.length - 6} autre(s).</p>` : ''}</details>` : ''}
  <div class="act"><button class="bg" data-copy="${esc(r.m.user_id)}">Copier la synthèse</button><button class="bg" data-test="${esc(r.m.user_id)}">Tester ses questions (à blanc)</button></div></article>`;
}
let PTAB = 'synthese', PKID = null;      // onglet et enfant affichés dans l'espace parents
function friseParent(R) {
  const r = R.find(x => x.m.user_id === PKID) || R.find(x => x.s.plan && (x.s.plan.examens || []).length) || R[0];
  if (!r) return '<p class="sub">Aucun compte enfant pour l\'instant.</p>';
  PKID = r.m.user_id;
  const ok = r.s.plan && (r.s.plan.examens || []).length;
  return `<div class="fkids">${R.map(x => `<button class="bg ${x === r ? 'on' : ''}" aria-pressed="${x === r}" data-pkid="${esc(x.m.user_id)}">${esc(x.m.prenom)}</button>`).join('')}</div>
  ${ok ? friseHtml(friseJours(r.s, r.Qs), false, r.m.prenom) : `<div class="empty"><h2>Pas encore de planning pour ${esc(r.m.prenom)}</h2><p class="sub">La frise apparaîtra dès que ses épreuves seront saisies dans son menu « Planning ».</p></div>`}`;
}
async function parentHome() {
  BLANC = null;
  app.innerHTML = '<div class="wrap" style="padding:40px 18px">Chargement des progressions…</div>';
  let membres = [], progs = [], lots = [];
  try { [membres, progs, lots] = await Promise.all([store.membres(), store.allProg(), store.banque()]); }
  catch (e) { console.warn(e); app.innerHTML = '<div class="wrap" style="padding:40px 18px"><div class="err">Impossible de charger les données. Vérifiez la connexion puis rechargez la page.</div></div>'; return; }
  const enfants = membres.filter(m => m.role === 'enfant').sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
  const R = enfants.map(m => enfantResume(m, (progs.find(p => p.user_id === m.user_id) || {}).data, lots));
  const affiche = () => {
  app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · compte')}
  <div class="hero" style="grid-template-columns:1fr"><div><h1>Espace parents</h1><p>Où en est chacun, chapitre par chapitre, et comment l'encourager. Chaque enfant avance à son rythme sur ses propres cours : il n'y a volontairement ni classement ni comparaison.</p></div></div></div></header>
  <nav class="tabs"><div class="wrap">${[['synthese', 'Synthèse'], ['frise', 'Prévu / réalisé']].map(([k, l]) => `<button class="${k === PTAB ? 'on' : ''}" data-ptab="${k}">${l}</button>`).join('')}</div></nav>
  <section><div class="wrap">${PTAB === 'frise' ? friseParent(R) : `<div class="kids">${R.map(carteEnfant).join('')}</div>`}
  <p class="note" style="margin-top:22px">Mis à jour à chaque séance. Les enfants savent que vous voyez leur régularité, leurs chapitres et leur planning jour par jour ; leurs réponses écrites ne sont pas enregistrées.</p></div></section>`;
  $('#acc').onclick = () => accountScreen(parentHome);
  bindFrise();
  app.querySelectorAll('[data-ptab]').forEach(b => b.onclick = () => { PTAB = b.dataset.ptab; affiche(); });
  app.querySelectorAll('[data-pkid]').forEach(b => b.onclick = () => { PKID = b.dataset.pkid; affiche(); });
  app.querySelectorAll('[data-test]').forEach(b => b.onclick = () => { const r = R.find(x => x.m.user_id === b.dataset.test); blancStart(r); });
  app.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    const r = R.find(x => x.m.user_id === b.dataset.copy); const txt = texteSynthese(r);
    try { await navigator.clipboard.writeText(txt); toast('Synthèse copiée : vous pouvez la coller dans un message.'); }
    catch (e) { window.prompt('Copiez la synthèse :', txt); }
  });
  };
  affiche();
}

/* =====================================================================
   Test à blanc (parents) : répondre aux questions d'un enfant sans rien
   enregistrer, et noter des remarques sur les questions douteuses
   ===================================================================== */
const RK = () => 'declic-remarques-' + me.user_id;
function remarques() { try { return JSON.parse(localStorage.getItem(RK()) || '{}'); } catch (e) { return {}; } }
function signaler(q) {
  const all = remarques(), prev = all[q.id] ? all[q.id].txt : '';
  const txt = window.prompt('Qu\'est-ce qui ne va pas dans cette question ? (réponse discutable, formulation, hors programme…)', prev);
  if (txt === null) return;
  if (txt.trim()) all[q.id] = { txt: txt.trim(), q: plain(q), profil: q.profil, d: today() }; else delete all[q.id];
  try { localStorage.setItem(RK(), JSON.stringify(all)); } catch (e) {}
  const b = $('#sig'); if (b) b.textContent = all[q.id] ? 'Remarque notée ✓' : 'Signaler cette question';
}
function blancStart(r) {
  BLANC = { enfant: r.m };
  bank = r.Qs; chap = r.C; st = blank(); A = analyse(st, bank, chap);
  blancMenu();
}
function blancMenu() {
  const n = BLANC.enfant.prenom, rem = Object.entries(remarques()).filter(([, v]) => v.profil === BLANC.enfant.profil);
  const groups = [...new Set(chap.filter(c => A.chStat(c)).map(c => c.prof || ''))];
  app.innerHTML = `<header class="top"><div class="wrap"><div class="brand"><div class="logo">DECL<b>I</b>C</div><button class="who" id="bk">Retour à l'espace parents</button></div>
  <div class="hero" style="grid-template-columns:1fr"><div><h1>Test à blanc · questions ${esc(de(n))}</h1><p>Vous répondez aux mêmes questions, avec les mêmes corrections. Rien n'est enregistré : la progression ${esc(de(n))} n'est pas touchée. Une question vous semble fausse ou mal posée ? Bouton « Signaler cette question ».</p>
  <div class="go"><button class="b1" id="t10">10 questions au hasard</button></div></div></div></div></header>
  <section><div class="wrap"><h2>Par chapitre</h2><p class="sub">${bank.length} questions. Un chapitre se parcourt en entier.</p>
  ${groups.map(pr => { const cs = chap.filter(c => (c.prof || '') === pr && A.chStat(c)); return `<div class="prof"><h3>${esc(pr || 'Chapitres')} ${cs[0].format ? `<small>format d'examen : ${esc(cs[0].format)}</small>` : ''}</h3><div class="chs">${cs.map(c => { const s = A.chStat(c); return `<div class="ch" style="grid-template-columns:minmax(0,1fr) auto"><div><div class="n">${esc(c.nom)}</div><div class="st">${s.n} question${s.n > 1 ? 's' : ''}${s.seen ? ` · ${s.seen} faite${s.seen > 1 ? 's' : ''} pendant ce test` : ''}</div></div><button class="bg" data-c="${esc(c.id)}">Parcourir</button></div>`; }).join('')}</div></div>`; }).join('')}
  </div></section>
  <section style="padding-top:0"><div class="wrap"><h2>Vos remarques (${rem.length})</h2>
  ${rem.length ? `<div class="pts">${rem.map(([id, v]) => `<div class="pt">${esc(v.q)}<small>${esc(v.txt)} · ${esc(id)}</small></div>`).join('')}</div>
  <div class="act"><button class="bg" id="cprem">Copier mes remarques</button></div><p class="note">Collez-les dans la conversation avec Claude pour corriger les questions.</p>`
  : '<p class="sub">Aucune pour l\'instant. Elles restent sur cet appareil.</p>'}</div></section>`;
  $('#bk').onclick = parentHome; $('#t10').onclick = () => start('tout');
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => start('chap', b.dataset.c));
  const c = $('#cprem'); if (c) c.onclick = async () => {
    const txt = `Remarques sur les questions DECLIC ${de(n)} :\n` + rem.map(([id, v]) => `- [${id}] ${v.q}\n  → ${v.txt}`).join('\n');
    try { await navigator.clipboard.writeText(txt); toast('Remarques copiées.'); } catch (e) { window.prompt('Copiez vos remarques :', txt); }
  };
}

/* =====================================================================
   Démarrage
   ===================================================================== */
async function boot() {
  if (DEMO) { const w = $('#warn'); w.dataset.kind = 'demo'; w.innerHTML = '<div class="warn"><div class="wrap">Mode démonstration : données fictives, enregistrées sur cet appareil.</div></div>'; }
  if (!DEMO && !window.supabase) { app.innerHTML = '<div class="wrap" style="padding:40px 18px"><div class="err">Le module de connexion n\'a pas pu se charger.</div></div>'; return; }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
  let uid = null; try { uid = await store.userId(); } catch (e) { console.warn(e); }
  if (!uid && !DEMO && !navigator.onLine) { try { uid = localStorage.getItem('declic-last-uid'); } catch (e) {} }
  if (uid) enter(uid); else loginScreen();
}
window.DECLIC_TEST = { analyse, buildBank, enfantResume, conseils, texteSynthese, quizParUe, matchTrou, persoLot, maitriseDe, friseJours };
boot();
})();
