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
const blank = () => ({ q: {}, jours: [], serieMax: 0, suiteMax: 0, total: 0, bons: 0, badges: [], hist: [], seances: [] });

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
function analyse(st, Qs, CHs) {
  const qs = id => st.q[id];
  const chStat = c => {
    const list = Qs.filter(q => q.ch === c.id); if (!list.length) return null;
    let sum = 0, seen = 0, ko = 0;
    for (const q of list) { const s = qs(q.id); if (s) { seen++; sum += Math.min(s.box, 3) / 3; if (s.last === false) ko++; } }
    const pct = Math.round(100 * sum / list.length);
    let lab = 'Pas commencé', cls = '';
    if (seen) { lab = 'En cours'; if (ko) { lab = 'À retravailler (' + ko + ')'; cls = 'k'; } else if (pct >= 80) { lab = 'Maîtrisé'; cls = 'm'; } }
    return { n: list.length, seen, pct, lab, cls, ko };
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
let me = null, chap = [], bank = [], st = null, A = null, sess = null, saving = Promise.resolve();
let BLANC = null;        // test à blanc d'un parent : { enfant } ; rien n'est enregistré
const back = () => (BLANC ? blancMenu() : dash());

function localKey() { return 'declic-prog-' + me.user_id; }
async function loadMine() {
  let remote = null, local = null;
  try { remote = await store.loadProg(me.user_id); } catch (e) { console.warn(e); }
  try { const s = localStorage.getItem(localKey()); if (s) local = JSON.parse(s); } catch (e) {}
  // Si une séance a été faite hors connexion, la copie locale est plus avancée : on la garde.
  let data = remote;
  if (local && (!remote || (local.total || 0) > (remote.total || 0))) { data = local; }
  st = Object.assign(blank(), data || {});
  if (data && data !== remote) save();
}
function save() {
  if (BLANC) return;     // test à blanc : aucune écriture
  const data = JSON.parse(JSON.stringify(st));
  data.hist = data.hist.slice(-300); data.seances = (data.seances || []).slice(-120);
  try { localStorage.setItem(localKey(), JSON.stringify(data)); } catch (e) {}
  saving = saving.then(() => store.saveProg(me.user_id, data)).then(() => setOffline(false)).catch(e => { console.warn(e); setOffline(true); });
}
function setOffline(on) {
  const w = $('#warn');
  if (on) w.innerHTML = '<div class="warn"><div class="wrap">Pas de connexion : ta progression est gardée sur ce téléphone et sera envoyée à la prochaine séance.</div></div>';
  else if (w.dataset.kind !== 'demo') w.innerHTML = '';
}
function toast(msg) { const d = document.createElement('div'); d.className = 'warn'; d.innerHTML = `<div class="wrap">${esc(msg)}</div>`; $('#toast').replaceChildren(d); setTimeout(() => d.remove(), 4000); }
const ico = on => `<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15" fill="${on ? '#ffc94a' : 'none'}" stroke="${on ? '#e0a400' : 'currentColor'}" stroke-width="2"/><path d="M11 17.5l4 4 8-9" fill="none" stroke="${on ? '#16204a' : 'currentColor'}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/* =====================================================================
   Connexion
   ===================================================================== */
function loginScreen(msg) {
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
    try { const uid = await store.login($('#em').value, $('#pw').value); await enter(uid); }
    catch (e) { console.warn(e); loginScreen(/invalid/i.test(e.message || '') ? 'E-mail ou mot de passe incorrect.' : 'Connexion impossible pour le moment. Vérifie ta connexion internet.'); }
  };
  $('#em').focus();
}
async function enter(uid) {
  app.innerHTML = '<div class="wrap" style="padding:40px 18px">Chargement…</div>';
  try { me = await store.me(uid); } catch (e) { console.warn(e); me = null; }
  if (!me) { await store.logout(); loginScreen('Ce compte n\'est pas encore rattaché à la famille. Demande à tes parents de finir l\'installation.'); return; }
  let lots = [];
  try { lots = await store.banque(); } catch (e) { console.warn(e); }
  ({ chap, bank } = buildBank(lots));
  if (me.role === 'parent') return parentHome();
  bank = bank.filter(q => q.profil === me.profil);
  await loadMine();
  A = analyse(st, bank, chap);
  dash();
}
async function logout() { await store.logout(); me = null; st = null; loginScreen(); }

function accountScreen(back) {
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
function topBar(label) {
  return `<div class="brand"><div class="logo">DECL<b>I</b>C</div><div class="menu"><button class="who" id="acc">${esc(label)}</button></div></div>`;
}
function dash() {
  const mine = myQ();
  if (!mine.length) {
    app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · mon compte')}
    <div class="hero" style="grid-template-columns:1fr"><div><h1>Salut ${esc(me.prenom)} !</h1><p>${esc(me.niveau || '')}</p></div></div></div></header>
    <section><div class="wrap"><div class="empty"><h2>Tes cours arrivent bientôt</h2><p class="sub">Dès que tes cours sont déposés dans le Drive, DECLIC prépare tes questions, chapitre par chapitre, au format de tes examens.</p></div></div></section>`;
    $('#acc').onclick = () => accountScreen(dash); return;
  }
  const errs = A.dueErrors().length, prio = mine.filter(q => q.p).length;
  const ues = [...new Set(mine.map(q => q.ue).filter(Boolean))];
  const groups = [...new Set(chap.filter(c => A.chStat(c)).map(c => c.prof || ''))];
  app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · mon compte')}
  <div class="hero"><div><h1>${esc(greet())}</h1><p>${esc(ues.join(', '))} · ${mine.length} questions issues de tes cours, dont ${prio} signalées pour le partiel.</p>
  <div class="go"><button class="b1" id="g1">Séance du jour · 10 min</button><button class="b2" id="g2">Révision express partiel</button>${errs ? `<button class="b3" id="g3">Mes erreurs à revoir (${errs})</button>` : ''}</div></div>
  <div class="stats"><div class="stat"><b>${A.pctTot()}%</b><span>maîtrise globale</span></div><div class="stat"><b>${A.serie()}</b><span>jour${A.serie() > 1 ? 's' : ''} de suite</span></div><div class="stat"><b>${st.total ? Math.round(100 * st.bons / st.total) : 0}%</b><span>de bonnes réponses</span></div></div></div></div></header>
  <section><div class="wrap"><h2>Carte de couverture</h2><p class="sub">Chaque barre montre ta maîtrise du chapitre. Une notion est acquise quand tu l'as réussie plusieurs fois, à quelques jours d'écart.</p>
  ${groups.map(pr => { const cs = chap.filter(c => (c.prof || '') === pr && A.chStat(c)); return `<div class="prof"><h3>${esc(pr || 'Chapitres')} ${cs[0].format ? `<small>format d'examen : ${esc(cs[0].format)}</small>` : ''}</h3><div class="chs">${cs.map(c => { const s = A.chStat(c); return `<div class="ch"><div><div class="n">${esc(c.nom)}</div><div class="st">${s.seen}/${s.n} questions vues · <span class="tag ${s.cls}">${esc(s.lab)}</span></div></div><div class="bar" title="${s.pct}%"><i style="width:${s.pct}%"></i></div><button class="bg" data-c="${esc(c.id)}">S'entraîner</button></div>`; }).join('')}</div></div>`; }).join('')}
  </div></section>
  <section style="padding-top:0"><div class="wrap"><h2>Badges</h2><p class="sub">À débloquer en route.</p><div class="badges">${BADGES.map(b => { const on = st.badges.includes(b.id); return `<div class="badge ${on ? 'on' : ''}">${ico(on)}<div><b>${esc(b.nom)}</b><span>${esc(b.txt)}</span></div></div>`; }).join('')}</div>
  <p class="note" style="margin-top:22px">Ta progression est enregistrée en ligne, sur ton compte. Tes frères et sœur n'y ont pas accès. Tes parents voient ta régularité et tes chapitres (pas ce que tu écris). Pas de classement entre vous.</p></div></section>`;
  $('#acc').onclick = () => accountScreen(dash);
  $('#g1').onclick = () => start('jour'); $('#g2').onclick = () => start('partiel');
  if (errs) $('#g3').onclick = () => start('erreurs');
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => start('chap', b.dataset.c));
}

/* =====================================================================
   Séance de questions
   ===================================================================== */
function start(mode, cid) {
  const t = today(), mine = myQ(), qs = A.qs;
  let pool = [];
  const unseen = q => !qs(q.id), due = q => qs(q.id) && qs(q.id).due <= t;
  if (mode === 'chap' && BLANC) pool = shuffle(mine.filter(q => q.ch === cid));
  else if (mode === 'tout') pool = shuffle(mine.slice());
  else if (mode === 'chap') { const l = mine.filter(q => q.ch === cid); pool = [...shuffle(l.filter(q => due(q) && qs(q.id).last === false)), ...shuffle(l.filter(unseen)), ...shuffle(l.filter(q => due(q) && qs(q.id).last !== false)), ...shuffle(l.filter(q => !unseen(q) && !due(q)))]; }
  else if (mode === 'erreurs') pool = shuffle(A.dueErrors());
  else if (mode === 'partiel') { const l = mine.filter(q => q.p); pool = [...shuffle(l.filter(q => !qs(q.id) || qs(q.id).box < 3)), ...shuffle(l.filter(q => qs(q.id) && qs(q.id).box >= 3))]; }
  else {
    // séance du jour : erreurs à revoir, nouveautés réparties sur les chapitres les moins vus, révisions dues
    const errs = shuffle(A.dueErrors()).slice(0, 4);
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
  sess = { mode, list: pool, i: 0, ok: 0, res: [], suite: 0, retry: new Set(), newBadges: [] };
  ask();
}
const TL = { qcm: 'QCM', trou: 'Texte à trous', courte: 'Question courte', cas: 'Cas clinique' };
function ask() {
  const q = sess.list[sess.i], c = chap.find(x => x.id === q.ch) || { nom: q.ch, prof: '' };
  const n = sess.list.length;
  let body = '';
  if (q.t === 'qcm') {
    sess.ord = shuffle(q.o.map((_, i) => i));
    body = `<div class="hint">Plusieurs réponses possibles : coche toutes les bonnes.</div><div class="opts">${sess.ord.map(i => `<button class="opt" data-i="${i}" aria-pressed="false"><span class="bx"></span><span>${esc(q.o[i])}</span></button>`).join('')}</div>`;
  } else if (q.t === 'trou') { let k = 0; body = `<div class="qq" style="font-weight:500;margin-top:10px;line-height:2.1">${esc(q.q).replace(/\{\{([^}]*)\}\}/g, () => `<input class="trou" data-k="${k++}" autocomplete="off" aria-label="trou ${k}">`)}</div>`; }
  else body = `<textarea id="rep" placeholder="Écris ta réponse comme à l'examen, puis compare avec la correction."></textarea>`;
  app.innerHTML = `<div class="qtop"><div class="wrap"><div class="row"><button class="who" id="quit">Arrêter</button><span>Question ${sess.i + 1} sur ${n}</span></div><div class="prog"><i style="width:${100 * sess.i / n}%"></i></div></div></div>
  <div class="qbox"><div class="qcard"><div class="qmeta"><span class="tag">${esc(c.prof ? c.prof + ' · ' : '')}${esc(c.nom)}</span><span class="tag">${TL[q.t] || ''}</span>${q.p ? '<span class="tag p">Priorité partiel</span>' : ''}${sess.retry.has(q.id) ? '<span class="tag k">Deuxième chance</span>' : ''}</div>
  ${q.t === 'trou' ? '<div class="hint">Complète les trous.</div>' : `<div class="qq">${esc(q.q)}</div>`}${body}
  <div class="act"><button class="b1" id="val">${q.t === 'courte' || q.t === 'cas' ? 'Voir la correction' : 'Valider'}</button>${BLANC ? `<button class="bg" id="sig">${remarques()[q.id] ? 'Remarque notée ✓' : 'Signaler cette question'}</button>` : ''}</div><div id="fb"></div></div></div>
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
  s.n++;
  if (ok) { s.ok++; s.box = Math.min(5, s.box + 1); s.last = true; s.due = addDays(t, DUE[s.box]); }
  else if (half) { s.last = true; s.due = addDays(t, 1); }
  else { s.box = 0; s.last = false; s.due = addDays(t, 1); if (!sess.retry.has(q.id) && sess.list.length < SESSION + 4) { sess.retry.add(q.id); sess.list.push(q); retried = true; } }
  lastSnap = [q.id, prev, ok, retried];
  st.q[q.id] = s; st.total++; if (ok) st.bons++;
  sess.suite = ok ? sess.suite + 1 : 0; st.suiteMax = Math.max(st.suiteMax || 0, sess.suite);
  if (!st.jours.includes(t)) st.jours.push(t); st.jours = st.jours.slice(-120); st.serieMax = Math.max(st.serieMax, A.serie());
  st.hist.push({ d: t, id: q.id, ok: !!ok });
  sess.res.push({ q, ok }); if (ok) sess.ok++;
  save();
}
function next() { sess.i++; if (sess.i < sess.list.length) ask(); else finish(); }
function finish() {
  if (!BLANC) for (const b of BADGES) if (!st.badges.includes(b.id) && b.ok()) { st.badges.push(b.id); sess.newBadges.push(b); }
  const n = sess.res.length, ok = sess.ok, pct = n ? Math.round(100 * ok / n) : 0;
  st.seances = st.seances || []; st.seances.push({ d: today(), n, ok, mode: sess.mode });
  save();
  const msg = pct >= 90 ? 'Séance remarquable. Ces notions sont en train de s\'ancrer.' : pct >= 70 ? 'Très bonne séance ! Les erreurs reviendront dans quelques jours pour être sûres d\'être acquises.' : pct >= 50 ? 'Bonne base. Les points ratés sont notés : on les reverra demain.' : 'Séance utile : tu sais maintenant exactement quoi revoir. Les erreurs reviennent demain, et ça ira mieux.';
  const msgB = BLANC ? `Test à blanc terminé : ${ok} bonne${ok > 1 ? 's' : ''} réponse${ok > 1 ? 's' : ''} sur ${n}. Rien n'a été enregistré.` : null;
  const ko = sess.res.filter(r => !r.ok).map(r => r.q).filter((q, i, a) => a.indexOf(q) === i);
  app.innerHTML = `<header class="top"><div class="wrap end"><p style="color:#c9d1f0;margin:0 0 8px">Séance terminée</p><div class="big">${ok}/${n}</div><h1 style="margin-top:12px;font-size:clamp(24px,4vw,34px)">${esc(msgB || msg)}</h1>
  ${sess.newBadges.length ? `<div class="badges" style="justify-content:center;margin-top:18px">${sess.newBadges.map(b => `<div class="badge on" style="color:var(--ink)">${ico(true)}<div><b>Nouveau badge : ${esc(b.nom)}</b><span>${esc(b.txt)}</span></div></div>`).join('')}</div>` : ''}
  <div class="go" style="justify-content:center"><button class="b1" id="again">Encore 10 questions</button><button class="b2" id="back">Retour à ma carte</button></div></div></header>
  ${ko.length ? `<section><div class="wrap"><h2>À revoir</h2><p class="sub">${BLANC ? 'Les questions manquées, avec la correction.' : 'Ces notions reviendront dans ta prochaine séance.'}</p><div class="chs">${ko.map(q => `<div class="ch" style="grid-template-columns:1fr"><div><div class="n">${esc(plain(q))}</div><div class="st">${esc(q.e || '')}</div>${cite(q)}</div></div>`).join('')}</div></div></section>` : ''}`;
  $('#again').onclick = () => start(BLANC ? 'tout' : 'jour'); $('#back').onclick = back;
  if (BLANC) $('#back').textContent = 'Retour au test à blanc';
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
function enfantResume(m, data, lots) {
  const s = Object.assign(blank(), data || {});
  const { chap: C, bank: B } = buildBank(lots);
  const Qs = B.filter(q => q.profil === m.profil);
  const a = analyse(s, Qs, C);
  const chs = C.map(c => ({ c, s: a.chStat(c) })).filter(x => x.s);
  const last = s.jours.length ? [...s.jours].sort().pop() : null;
  const sem = (s.seances || []).filter(x => daysBetween(x.d, today()) < 7);
  return {
    m, s, a, Qs, C, chs, last,
    nbQ: Qs.length, ues: [...new Set(Qs.map(q => q.ue).filter(Boolean))],
    actifs7: a.joursActifs(7), actifs14: a.joursActifs(14), serie: a.serie(),
    pct: a.pctTot(), vues: a.vues(), prio: a.prio(),
    seances7: sem.length, questions7: s.hist.filter(h => daysBetween(h.d, today()) < 7).length,
    reussite: (() => { let n = 0, ok = 0; for (const q of Qs) { const x = s.q[q.id]; if (x) { n += x.n || 0; ok += x.ok || 0; } } return { n, ok, pct: n ? Math.round(100 * ok / n) : null }; })(),
    parChap: chs.filter(x => x.s.seen).map(x => { let n = 0, ok = 0; for (const q of Qs.filter(q => q.ch === x.c.id)) { const y = s.q[q.id]; if (y) { n += y.n || 0; ok += y.ok || 0; } } return { c: x.c, st: x.s, n, ok, pct: n ? Math.round(100 * ok / n) : 0 }; }),
    seancesRec: (s.seances || []).slice(-8).reverse(),
    maitrises: chs.filter(x => x.s.cls === 'm'), aRevoir: chs.filter(x => x.s.cls === 'k').sort((x, y) => y.s.ko - x.s.ko), pasVus: chs.filter(x => !x.s.seen),
    erreurs: a.errors()
  };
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
  if (!r.nbQ) { L.push('Cours pas encore chargés.'); return L.join('\n'); }
  L.push(`Régularité : ${r.actifs7} jour(s) actif(s) sur les 7 derniers, ${r.seances7} séance(s), ${r.questions7} questions. Série en cours : ${r.serie} jour(s).`);
  L.push(`Dernière séance : ${r.last ? depuis(r.last) : 'aucune'}.`);
  L.push(`Réussite sur les questions répondues : ${r.reussite.pct ?? 0} % (${r.reussite.ok}/${r.reussite.n} réponses justes).`);
  L.push(`Maîtrise globale ${r.ues.join(', ')} : ${r.pct} % ; ${r.vues}/${r.nbQ} questions vues (${r.nbQ ? Math.round(100 * r.vues / r.nbQ) : 0} % réalisé).`);
  for (const x of r.parChap) L.push(`  · ${x.c.nom} : ${x.pct} % de réussite (${x.ok}/${x.n}), ${x.st.seen}/${x.st.n} vues.`);
  if (r.prio.n) L.push(`Priorité partiel : ${r.prio.ok}/${r.prio.n} acquises.`);
  L.push(`Chapitres maîtrisés : ${r.maitrises.map(x => x.c.nom).join(' ; ') || 'aucun pour l\'instant'}.`);
  L.push(`À retravailler : ${r.aRevoir.map(x => x.c.nom).join(' ; ') || 'rien de particulier'}.`);
  if (r.pasVus.length) L.push(`Pas encore abordés : ${r.pasVus.length} chapitre(s).`);
  return L.join('\n');
}
function carteEnfant(r) {
  const n = r.m.prenom;
  const head = `<div class="kid-h"><h3>${esc(n)}</h3><small>${esc(r.m.niveau || '')}${r.ues.length ? ' · ' + esc(r.ues.join(', ')) : ''}</small></div>`;
  if (!r.nbQ || !r.s.total) return `<article class="kid">${head}<div class="conseil">${conseils(r).map(c => `<p>${esc(c)}</p>`).join('')}</div>${r.nbQ ? `<div class="act"><button class="bg" data-test="${esc(r.m.user_id)}">Tester ses questions (à blanc)</button></div>` : ''}</article>`;
  const days = []; for (let i = 13; i >= 0; i--) { const d = addDays(today(), -i); const [y, mo, dd] = d.split('-').map(Number); const on = r.s.jours.includes(d); days.push(`<span class="day ${on ? 'on' : ''}" title="${esc(new Date(y, mo - 1, dd).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))}${on ? ' : a révisé' : ''}">${JOURS[new Date(y, mo - 1, dd).getDay()]}</span>`); }
  const chip = (x, cls) => `<span class="tag ${cls}">${esc(x.c.nom)}${cls === 'k' ? ' · ' + x.s.ko : ''}</span>`;
  const pts = r.erreurs.slice(0, 6).map(q => { const c = r.C.find(x => x.id === q.ch) || {}; return `<div class="pt">${esc(plain(q))}<small>${esc([c.prof, c.nom].filter(Boolean).join(' · '))}${q.e ? ' — ' + esc(q.e) : ''}</small></div>`; }).join('');
  return `<article class="kid">${head}
  <p class="note" style="margin:6px 0 0">Dernière séance : <b>${esc(depuis(r.last))}</b></p>
  <div class="kstats"><div class="kstat"><b>${r.actifs7}/7</b><span>jours actifs cette semaine</span></div><div class="kstat"><b>${r.serie}</b><span>jour${r.serie > 1 ? 's' : ''} de suite</span></div><div class="kstat"><b>${r.reussite.pct ?? '–'}${r.reussite.pct === null ? '' : '%'}</b><span>de réussite sur les questions répondues (${r.reussite.ok}/${r.reussite.n})</span></div><div class="kstat"><b>${r.pct}%</b><span>maîtrise globale · ${r.vues}/${r.nbQ} questions vues (${r.nbQ ? Math.round(100 * r.vues / r.nbQ) : 0} % réalisé)</span></div><div class="kstat"><b>${r.prio.ok}/${r.prio.n}</b><span>priorités partiel acquises</span></div></div>
  <div class="blk"><h4>Régularité sur 14 jours</h4><div class="days" role="img" aria-label="${r.actifs14} jours actifs sur 14">${days.join('')}</div></div>
  <details open><summary>Détail par questionnaire réalisé (${r.parChap.length})</summary><div class="pts">${r.parChap.map(x => `<div class="pt"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>${esc(x.c.nom)}</b><span class="tag ${x.pct >= 70 ? 'm' : x.pct < 50 ? 'k' : ''}">${x.pct} % de réussite</span></div><small>${esc(x.c.prof || '')} · ${x.ok} bonne${x.ok > 1 ? 's' : ''} réponse${x.ok > 1 ? 's' : ''} sur ${x.n} · ${x.st.seen}/${x.st.n} questions vues (réalisation ${Math.round(100 * x.st.seen / x.st.n)} %)</small></div>`).join('')}</div>
  ${r.seancesRec.length ? `<h4 style="margin-top:12px">Dernières séances</h4><div class="chips">${r.seancesRec.map(x => `<span class="tag">${esc(new Date(x.d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))} · ${x.ok}/${x.n} (${x.n ? Math.round(100 * x.ok / x.n) : 0} %)</span>`).join('')}</div>` : ''}</details>
  <div class="blk"><h4>Chapitres maîtrisés (${r.maitrises.length})</h4><div class="chips">${r.maitrises.map(x => chip(x, 'm')).join('') || '<span class="note">Pas encore : ça viendra avec la répétition.</span>'}</div></div>
  <div class="blk"><h4>À retravailler (${r.aRevoir.length})</h4><div class="chips">${r.aRevoir.map(x => chip(x, 'k')).join('') || '<span class="note">Rien en souffrance.</span>'}</div></div>
  ${r.pasVus.length ? `<p class="note">${r.pasVus.length} chapitre${r.pasVus.length > 1 ? 's' : ''} pas encore abordé${r.pasVus.length > 1 ? 's' : ''} sur ${r.chs.length}.</p>` : ''}
  <div class="conseil"><b>Pour l'accompagner</b>${conseils(r).map(c => `<p>${esc(c)}</p>`).join('')}</div>
  ${r.erreurs.length ? `<details><summary>Les notions qui coincent (${r.erreurs.length})</summary><div class="pts">${pts}</div>${r.erreurs.length > 6 ? `<p class="note">et ${r.erreurs.length - 6} autre(s).</p>` : ''}</details>` : ''}
  <div class="act"><button class="bg" data-copy="${esc(r.m.user_id)}">Copier la synthèse</button><button class="bg" data-test="${esc(r.m.user_id)}">Tester ses questions (à blanc)</button></div></article>`;
}
async function parentHome() {
  BLANC = null;
  app.innerHTML = '<div class="wrap" style="padding:40px 18px">Chargement des progressions…</div>';
  let membres = [], progs = [], lots = [];
  try { [membres, progs, lots] = await Promise.all([store.membres(), store.allProg(), store.banque()]); }
  catch (e) { console.warn(e); app.innerHTML = '<div class="wrap" style="padding:40px 18px"><div class="err">Impossible de charger les données. Vérifiez la connexion puis rechargez la page.</div></div>'; return; }
  const enfants = membres.filter(m => m.role === 'enfant').sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
  const R = enfants.map(m => enfantResume(m, (progs.find(p => p.user_id === m.user_id) || {}).data, lots));
  app.innerHTML = `<header class="top"><div class="wrap">${topBar(me.prenom + ' · compte')}
  <div class="hero" style="grid-template-columns:1fr"><div><h1>Espace parents</h1><p>Où en est chacun, chapitre par chapitre, et comment l'encourager. Chaque enfant avance à son rythme sur ses propres cours : il n'y a volontairement ni classement ni comparaison.</p></div></div></div></header>
  <section><div class="wrap"><div class="kids">${R.map(carteEnfant).join('')}</div>
  <p class="note" style="margin-top:22px">Mis à jour à chaque séance. Les enfants savent que vous voyez leur régularité et leurs chapitres ; leurs réponses écrites ne sont pas enregistrées.</p></div></section>`;
  $('#acc').onclick = () => accountScreen(parentHome);
  app.querySelectorAll('[data-test]').forEach(b => b.onclick = () => { const r = R.find(x => x.m.user_id === b.dataset.test); blancStart(r); });
  app.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    const r = R.find(x => x.m.user_id === b.dataset.copy); const txt = texteSynthese(r);
    try { await navigator.clipboard.writeText(txt); toast('Synthèse copiée : vous pouvez la coller dans un message.'); }
    catch (e) { window.prompt('Copiez la synthèse :', txt); }
  });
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
  let uid = null; try { uid = await store.userId(); } catch (e) { console.warn(e); }
  if (uid) enter(uid); else loginScreen();
}
window.DECLIC_TEST = { analyse, buildBank, enfantResume, conseils, texteSynthese, matchTrou };
boot();
})();
