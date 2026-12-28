/* =====================================================================
   DECLIC : moteur du planning de révisions (calcul pur, sans affichage)
   ---------------------------------------------------------------------
   Entrée : le planning de l'enfant (examens, contraintes, tâches faites).
   Sortie : le programme jour par jour, de aujourd'hui au dernier examen.

   Méthode :
   * chaque cours passe par 3 étapes : 1er passage (fiche + flashcards),
     rappels espacés « méthode des J » (J+1, J+3, J+7, J+14…, comprimés
     si l'examen est proche), 2e passage (annales, QCM) juste avant
     l'examen ; puis examen blanc et veille « points faibles » ;
   * les rappels (flashcards, quiz DECLIC, audio) passent en priorité sur
     les temps de trajet ; la lecture et l'écriture restent au bureau ;
   * un rappel jugé « difficile » revient dès le lendemain ;
   * le calcul repart TOUJOURS d'aujourd'hui : une tâche non faite est
     replanifiée, une contrainte modifiée redistribue tout ;
   * si le temps manque, les 2e passages et examens blancs sont comprimés
     (jamais le 1er passage), et ce qui ne rentre pas est signalé.
   ===================================================================== */
(function (root) {
'use strict';

const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };
const daysBetween = (a, b) => { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5); };

const OFF = [1, 3, 7, 14, 30];                // méthode des J : jours après le 1er passage
const IMP = { 1: 0.8, 2: 1, 3: 1.25 };        // importance : normale, haute, très haute
const BASE = { learn: 60, rev: 12, deep: 40 }; // minutes par cours
const TOL = 5;                                // minutes de dépassement tolérées

function blankPlan(today) {
  return { v: 1, debut: today, heuresJour: 8, heuresExamen: 2, marge: 15, examens: [], contraintes: [], fait: {} };
}

/* Rappels « méthode des J » entre le 1er passage (L) et l'examen (E) */
function offsets(L, E) {
  const maxO = daysBetween(L, E) - 1;   // dernier rappel possible : la veille
  if (maxO < 1) return [];
  const o = OFF.filter(x => x <= maxO).slice(0, 4);
  const last = o[o.length - 1];
  if (o.length < 4 && maxO > last && (maxO - last >= 2 || o.length < 2)) o.push(maxO);
  return o;
}

/* Durées (minutes) d'une épreuve, selon maîtrise, importance, compression et choix de l'enfant */
function params(E, c, maitrise) {
  const n = Math.max(0, Math.round(+E.nbCours || 0));
  const m = maitrise == null ? null : Math.max(0, Math.min(1, maitrise));
  const k = m == null ? 1 : 1 - 0.5 * m;
  const imp = IMP[E.importance] || 1;
  const blanc = n >= 5 ? 100 + 2 * n : 0, veille = n ? Math.min(120, 45 + 2 * n) : 0;
  const ideal = n ? n * (BASE.learn + 4 * BASE.rev * k + BASE.deep * imp * k) + blanc + veille : (+E.prepa > 0 ? +E.prepa : 1.5) * 60;
  let u = 1, cc = c;
  if (+E.heures > 0) { u = (+E.heures * 60) / ideal; cc = 1; }
  const p = { n, m, ideal, u, cc, learn: BASE.learn * u, rev: BASE.rev * k * u, deep: BASE.deep * imp * k * u * cc, blanc: blanc * u * cc, veille: veille * u, prep: n ? 0 : ideal * u };
  p.propose = n ? n * (p.learn + 4 * p.rev + p.deep) + p.blanc + p.veille : p.prep;
  return p;
}

/* Capacité de chaque jour : bureau (lecture, écriture) et mobile (trajet : audio, DECLIC) */
function capacities(P, from, to) {
  const days = {}, list = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const x = { d, bureau: (+P.heuresJour || 0) * 60, mobile: 0, type: 'normal', notes: [], examens: [] }; days[d] = x; list.push(x); }
  for (const E of P.examens || []) { const x = days[E.date]; if (x) { x.examens.push(E); x.type = 'examen'; x.bureau = Math.min(x.bureau, (P.heuresExamen ?? 2) * 60); } }
  for (const C of P.contraintes || []) {
    if (!C.du) continue;
    const fin = C.au && C.au >= C.du ? C.au : C.du;
    for (let d = C.du < from ? from : C.du; d <= fin && d <= to; d = addDays(d, 1)) {
      const x = days[d]; if (!x) continue;
      if (C.type === 'indispo') { x.bureau = 0; x.mobile = 0; if (x.type !== 'examen') x.type = 'indispo'; }
      else if (C.type === 'deplacement') { x.mobile = (+C.route || 0) * 60; x.bureau = (+C.bureau || 0) * 60; if (x.type !== 'examen') x.type = 'deplacement'; }
      else { x.bureau = (C.bureau === '' || C.bureau == null ? +P.heuresJour || 0 : +C.bureau) * 60; if (+C.route) x.mobile = +C.route * 60; if (x.type !== 'examen') x.type = 'dispo'; }
      if (C.rappelsSeuls) x.sansNouveau = true;
      if (C.note) x.notes.push(C.note);
    }
  }
  return { days, list };
}

/* Une simulation complète pour un niveau de compression c (1 = aucune) */
function simulate(P, T, c, opt, adv) {
  const fait = P.fait || {};
  const exams = (P.examens || []).filter(E => E && E.id && E.date).slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (+b.nbCours || 0) - (+a.nbCours || 0));
  const futurs = exams.filter(E => E.date > T && !E.termine);
  const attente = P.attente || {}, reporte = P.reporte || {}, prio = (P.prio || []).filter(id => !attente[id] && !fait[id + ':a']);
  const last = futurs.length ? futurs[futurs.length - 1].date : T;
  const { days, list } = capacities(P, T, last);
  const marge = Math.max(0, Math.min(60, +P.marge || 0)) / 100;
  const eff = x => x.bureau * (1 - marge);
  const PR = {}; for (const E of exams) PR[E.id] = params(E, c, opt.maitrise ? opt.maitrise(E) : null);

  // Ce qui a déjà été fait aujourd'hui consomme la capacité du jour
  const aujourd = days[T]; let faitBureau = 0, faitMobile = 0;
  for (const v of Object.values(fait)) if (v && v.d === T && v.min) { if (v.mode === 'mobile') faitMobile += v.min; else faitBureau += v.min; }

  // État de chaque cours
  const C = [];
  for (const E of futurs) {
    const p = PR[E.id];
    for (let k = 0; k < p.n; k++) {
      const id = `${E.id}:${k}`, a = fait[id + ':a'];
      const s = { E, k, id, L: a ? a.d : null, appris: !!a, attente: !a && !!attente[id], offs: null, ri: 0, p: null, pOk: true, extra: 0, due: null, deep: !!fait[id + ':p'], deepPlan: null, late: false };
      if (s.L) initRev(s, fait, T);
      C.push(s);
    }
  }
  function initRev(s, fait, T) {
    s.offs = offsets(s.L, s.E.date);
    let i = 0; while (fait[`${s.id}:r${i + 1}`]) { const r = fait[`${s.id}:r${i + 1}`]; s.p = r.d; s.pOk = r.ok !== false; if (!s.pOk) s.extra++; i++; }
    s.ri = i; s.due = nextDue(s);
    if (s.due && s.due < T) { s.due = T; s.late = true; }
  }
  function nextDue(s) {
    const tot = s.offs.length + Math.min(2, s.extra);
    if (s.ri >= tot) return null;
    const tgt = s.ri < s.offs.length ? addDays(s.L, s.offs[s.ri]) : null;
    let due;
    if (s.ri === 0) due = tgt;
    else if (!s.pOk) due = addDays(s.p, 1);
    else { const gap = s.ri < s.offs.length ? s.offs[s.ri] - s.offs[s.ri - 1] : 2; const byPrev = addDays(s.p, gap); due = tgt && tgt > byPrev ? tgt : byPrev; }
    return due && due < s.E.date ? due : null;
  }
  const offOf = s => s.ri < s.offs.length ? s.offs[s.ri] : null;

  // Tâches d'épreuve : examen blanc, veille, séances de préparation (épreuves sans cours)
  const X = {};
  for (const E of futurs) {
    const p = PR[E.id], x = { E, p, blanc: p.blanc > 0 && !fait[E.id + ':b'], blancPlan: null, veille: p.veille > 0 && !fait[E.id + ':v'], prep: [] };
    if (p.prep > 0) {
      const sl = p.prep <= 90 ? 30 : 90; let rest = p.prep, i = 0;
      while (rest > 1) { const m = Math.min(sl, rest); const id = `${E.id}:e${++i}`; if (!fait[id]) x.prep.push({ id, min: m, plan: null }); rest -= m; }
    }
    X[E.id] = x;
  }

  // Réservation à rebours : les 2e passages de chaque épreuve se placent au plus près de son examen
  const resv = {}, release = {}, early = {};
  for (const E of futurs) {
    const x = X[E.id], p = x.p;
    const veilleDay = addDays(E.date, -1);
    if (x.veille && days[veilleDay]) resv[veilleDay] = (resv[veilleDay] || 0) + p.veille;
    let need = C.filter(s => s.E === E && !s.deep && !s.attente).length * p.deep + (x.blanc ? p.blanc : 0);
    let prepN = x.prep.length;
    let R = E.date;
    for (let d = addDays(E.date, -1); d >= T && (need > 1 || prepN > 0); d = addDays(d, -1)) {
      const day = days[d]; if (!day) continue;
      const free = eff(day) * 0.8 - (resv[d] || 0);
      if (prepN > 0) { if (free >= x.prep[prepN - 1].min - TOL) { resv[d] = (resv[d] || 0) + x.prep[prepN - 1].min; prepN--; R = d; } continue; }
      if (free <= 10) continue;
      const cl = Math.min(free, need); resv[d] = (resv[d] || 0) + cl; need -= cl; R = d;
    }
    release[E.id] = (need > 1 || prepN > 0) ? T : R;
    const r0 = addDays(release[E.id], -(adv || 0)); early[E.id] = r0 < T ? T : r0;
  }

  // Ordre d'apprentissage choisi par l'enfant (puis date d'examen)
  // L'épreuve que l'enfant a commencé à apprendre en dernier passe en tête : son choix est suivi
  let courant = null, dc = '';
  for (const [id, v] of Object.entries(fait)) { if (!/:a$/.test(id) || !v || v.avant || !v.d || v.d < dc) continue; const E = futurs.find(E => id.startsWith(E.id + ':')); if (E) { courant = E; dc = v.d; } }
  const rang = E => E === courant ? -1 : (+E.ordre || 99);
  const ordre = futurs.slice().sort((a, b) => (rang(a) - rang(b)) || (a.date < b.date ? -1 : 1));
  const learnQ = {}; for (const E of futurs) learnQ[E.id] = C.filter(s => s.E === E && !s.appris && !s.attente);

  const jours = [];
  for (const day of list) {
    const d = day.d;
    let desk = eff(day), mob = day.mobile;
    if (d === T) { mob -= faitMobile; if (mob < 0) { desk += mob; mob = 0; } desk -= faitBureau; if (desk < 0) desk = 0; }
    const taches = [];
    const add = (t, mode) => { t.mode = mode; taches.push(t); if (mode === 'mobile') mob -= t.min; else desk -= t.min; };
    const fits = (m, cap) => m <= cap + TOL;

    // 1. Rappels dus (trajet d'abord, sinon bureau)
    const dues = C.filter(s => s.due && s.due <= d && s.E.date > d).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (a.E.date < b.E.date ? -1 : 1) || a.k - b.k);
    for (const s of dues) {
      const m = PR[s.E.id].rev;
      const mode = fits(m, mob) ? 'mobile' : fits(m, desk) ? 'bureau' : null;
      if (!mode) continue;
      add({ id: `${s.id}:r${s.ri + 1}`, ex: s.E.id, k: s.k, kind: 'r', min: m, j: s.pOk ? offOf(s) : null, bis: !s.pOk, late: s.late || s.due < d, rang: s.ri + 1 }, mode);
      s.p = d; s.pOk = true; s.ri++; s.late = false; s.due = nextDue(s);
    }
    // 2. Veille d'examen
    for (const E of futurs) if (addDays(E.date, -1) === d && X[E.id].veille) { add({ id: E.id + ':v', ex: E.id, kind: 'v', min: PR[E.id].veille }, 'bureau'); X[E.id].veille = false; }
    // 3. Tâches d'épreuve dans leur fenêtre (2e passages, examens blancs, préparation), à l'échéance la plus proche
    const placeEpreuve = E => {
      const x = X[E.id], p = x.p;
      for (const s of C.filter(s => s.E === E && !s.deep && !s.deepPlan && s.L && daysBetween(s.L, d) >= 2)) {
        if (!fits(p.deep, desk)) break;
        add({ id: s.id + ':p', ex: E.id, k: s.k, kind: 'p', min: p.deep }, 'bureau'); s.deepPlan = d;
      }
      const toutPasse = C.filter(s => s.E === E && !s.attente).every(s => s.deep || s.deepPlan);
      if (x.blanc && toutPasse && d < addDays(E.date, -1) && fits(p.blanc, desk)) { add({ id: E.id + ':b', ex: E.id, kind: 'b', min: p.blanc }, 'bureau'); x.blanc = false; }
      else if (x.blanc && toutPasse && d === addDays(E.date, -2) && desk >= p.blanc * 0.5) { add({ id: E.id + ':b', ex: E.id, kind: 'b', min: p.blanc, serre: true }, 'bureau'); x.blanc = false; }
      const ps = x.prep.find(t => !t.plan);
      if (ps && fits(ps.min, desk)) { add({ id: ps.id, ex: E.id, kind: 'e', min: ps.min }, 'bureau'); ps.plan = d; }
    };
    for (const E of futurs) if (d >= release[E.id] && d < E.date) placeEpreuve(E);
    // 4. 1er passage des cours (ordre de l'enfant, sauf urgence)
    for (; !day.sansNouveau;) {
      const libre = x => !(reporte[x.id] && reporte[x.id] >= d);   // cours échangé : pas avant le lendemain
      const enCours = ordre.filter(E => learnQ[E.id].some(libre) && d < E.date);
      if (!enCours.length) break;
      let cible = null;
      for (const E of enCours.slice().sort((a, b) => release[a.id] < release[b.id] ? -1 : 1)) {
        let cap = 0; for (let dd = d; dd < release[E.id]; dd = addDays(dd, 1)) { const y = days[dd]; if (y) cap += Math.max(0, eff(y) - (resv[dd] || 0)); }
        if (learnQ[E.id].length * PR[E.id].learn >= 0.85 * cap) { cible = E; break; }
      }
      // Cours choisi par l'enfant (bouton « Échanger ») : passe avant tout le reste
      let choisi = null;
      while (prio.length && !choisi) { const id = prio[0]; const E = enCours.find(E => learnQ[E.id].some(s => s.id === id)); if (E) { choisi = E; } else prio.shift(); }
      if (choisi) cible = choisi;
      cible = cible || enCours[0];
      const m = PR[cible.id].learn;
      if (!fits(m, desk)) break;
      let s;
      if (choisi) { const i = learnQ[cible.id].findIndex(x => x.id === prio[0]); s = learnQ[cible.id].splice(i, 1)[0]; prio.shift(); }
      else { const i = learnQ[cible.id].findIndex(libre); s = learnQ[cible.id].splice(i, 1)[0]; }
      add({ id: s.id + ':a', ex: cible.id, k: s.k, kind: 'a', min: m, tard: d >= release[cible.id] && C.some(z => z.E === cible && z.deepPlan) }, 'bureau');
      s.L = d; s.offs = offsets(d, cible.date); s.ri = 0; s.p = null; s.pOk = true; s.extra = 0; s.due = nextDue(s);
    }
    // 3 bis. Temps de bureau restant : avancer les 2e passages si le calendrier est serré
    for (const E of futurs) if (d < release[E.id] && d >= early[E.id] && d < E.date) placeEpreuve(E);
    // 5. Trajet restant : audio ou DECLIC, toutes épreuves mélangées
    const appris = futurs.filter(E => E.date > d && C.some(s => s.E === E && s.L && s.L < d));
    if (mob >= 20 && appris.length) taches.push({ id: 'libre:' + d, ex: null, kind: 'l', min: Math.floor(mob / 5) * 5, mode: 'mobile', exs: appris.map(E => E.id) });
    jours.push({ d, type: day.type, sansNouveau: !!day.sansNouveau, notes: day.notes, examens: day.examens, cap: { bureau: day.bureau, mobile: day.mobile, utile: eff(day) }, taches, libreBureau: Math.max(0, desk) });
  }

  // Ce qui n'a pas pu être placé avant l'examen
  const manque = {};
  for (const E of futurs) {
    const p = PR[E.id], x = X[E.id];
    let m = 0, rappels = 0;
    m += learnQ[E.id].length * p.learn;
    m += C.filter(s => s.E === E && !s.deep && !s.deepPlan && !s.attente).length * p.deep;
    if (x.blanc) m += p.blanc;
    if (x.veille) m += p.veille;
    m += x.prep.filter(t => !t.plan).reduce((a, t) => a + t.min, 0);
    for (const s of C.filter(s => s.E === E && s.due)) rappels++;
    manque[E.id] = { min: m, rappels, appr: learnQ[E.id].length, attente: C.filter(s => s.E === E && s.attente).length };
  }
  return { jours, PR, C, X, release, manque, futurs, exams };
}

/* Point d'entrée : programme complet, avec compression automatique si le temps manque */
function compute(P, opt) {
  opt = opt || {};
  const T = opt.today;
  P = Object.assign(blankPlan(T), P || {});
  const total = r => Object.values(r.manque).reduce((a, x) => a + x.min, 0);
  // Si tout ne rentre pas : d'abord avancer les 2e passages, ensuite seulement les comprimer
  let c = 1, R = null;
  search: for (; c > 0.45; c = Math.round((c - 0.1) * 10) / 10) for (const adv of [0, 2, 4, 7]) { R = simulate(P, T, c, opt, adv); if (total(R) <= 1) break search; }
  if (c <= 0.45) c = 0.5;
  const fait = P.fait || {};
  const examens = R.exams.map(E => {
    const p = R.PR[E.id], passe = E.date < T || !!E.termine, jour = E.date === T && !E.termine;
    const n = p.n;
    let pret;
    const ids = Object.keys(fait).filter(id => id.startsWith(E.id + ':'));
    if (n) {
      let appris = 0, rev = 0, revPrev = 0, deep = 0;
      for (let k = 0; k < n; k++) {
        const a = fait[`${E.id}:${k}:a`];
        if (a) { appris++; revPrev += Math.max(1, offsets(a.d, E.date).length); } else revPrev += 4;
        let i = 1; while (fait[`${E.id}:${k}:r${i}`]) { rev++; i++; }
        if (fait[`${E.id}:${k}:p`]) deep++;
      }
      const m = p.m, blanc = !!fait[E.id + ':b'];
      pret = 35 * appris / n + 25 * Math.min(1, rev / revPrev) + 25 * deep / n + 15 * (m != null ? m : blanc ? 1 : 0);
    } else {
      const tot = Math.max(1, Math.ceil(p.prep / (p.prep <= 90 ? 30 : 90)));
      pret = 100 * ids.filter(id => /:e\d+$/.test(id)).length / tot;
    }
    const restant = passe || jour ? 0 : R.jours.reduce((a, j) => a + j.taches.filter(t => t.ex === E.id).reduce((b, t) => b + t.min, 0), 0) + (R.manque[E.id] ? R.manque[E.id].min : 0);
    const alertes = [];
    const mq = R.manque[E.id];
    if (mq && mq.min > 1) alertes.push(`${Math.round(mq.min / 6) / 10} h ne rentrent pas avant l'examen${mq.appr ? ` (dont ${mq.appr} cours jamais vu${mq.appr > 1 ? 's' : ''})` : ''}.`);
    if (mq && mq.attente) alertes.push(`${mq.attente} cours en attente (pas encore disponible${mq.attente > 1 ? 's' : ''}) : ils seront planifiés dès qu'ils arrivent.`);
    const tard = R.jours.find(j => j.taches.some(t => t.ex === E.id && t.kind === 'a' && t.tard));
    if (tard) alertes.push('Le 1er passage des cours finit tard : peu de temps pour les rappels.');
    return { E, p, passe, jour, ideal: p.ideal, propose: p.propose, choisi: +E.heures > 0 ? +E.heures * 60 : null, restant, pret: Math.round(Math.max(0, Math.min(100, pret))), release: R.release[E.id], alertes, jours: daysBetween(T, E.date) };
  });
  const capB = R.jours.reduce((a, j) => a + j.cap.utile, 0), capM = R.jours.reduce((a, j) => a + j.cap.mobile, 0);
  const planB = R.jours.reduce((a, j) => a + j.taches.filter(t => t.mode === 'bureau').reduce((b, t) => b + t.min, 0), 0);
  const planM = R.jours.reduce((a, j) => a + j.taches.filter(t => t.mode === 'mobile' && t.kind !== 'l').reduce((b, t) => b + t.min, 0), 0);
  const alertes = [];
  if (c < 1) alertes.push(`Temps serré : les 2e passages et examens blancs sont réduits à ${Math.round(c * 100)} % de la durée idéale pour que tout rentre.`);
  for (const x of examens) for (const a of x.alertes) alertes.push(`${x.E.nom} : ${a}`);
  return { today: T, compression: c, jours: R.jours, examens, alertes, bilan: { capBureau: capB, capMobile: capM, planBureau: planB, planMobile: planM } };
}

/* Mémoire du programme prévu, jour par jour (frise « Prévu / réalisé »).
   compute() repart toujours d'aujourd'hui : sans cette mémoire, le programme des jours passés serait perdu.
   P.prog[jour] = { t: [[id de tâche, minutes, 1 si trajet]…], ty: type de jour, n: notes, approx: 1 si reconstitué }.
   * Aujourd'hui : le programme tel qu'il était avant de cocher quoi que ce soit ; refait seulement si
     l'enfant change ses épreuves, contraintes, réglages, échanges ou cours en attente.
   * Jours sans ouverture de l'application : recalculés avec ce qui était coché la veille.
   * Jours d'avant l'existence de cette mémoire : reconstitués avec les réglages actuels, donc approximatifs.
   Renvoie true si P.prog a changé. */
const PROG_MAX = 60;                          // jours gardés
function archiver(P, T, maitrise) {
  if (!P || !(P.examens || []).length) return false;
  const tous = Object.entries(P.fait || {}).filter(([, v]) => v && v.d);
  const sig = JSON.stringify([P.examens.map(E => [E.id, E.date, E.nbCours, E.prepa, E.importance, E.ordre, E.heures, !!E.termine]), P.contraintes, P.heuresJour, P.heuresExamen, P.marge, P.prio, P.reporte, P.attente, tous.filter(([, v]) => v.avant).length]);
  const prog = P.prog || {}, connus = Object.keys(prog).filter(d => d < T).sort();
  if (prog[T] && P.progSig === sig) return false;
  const jour = (d, approx) => {
    const Q = Object.assign({}, P, { fait: Object.fromEntries(tous.filter(([, v]) => v.d < d)) });
    if (d < T) Q.examens = P.examens.map(E => E.date <= T ? Object.assign({}, E, { termine: false }) : E);
    if (approx) { Q.prio = []; Q.reporte = {}; }
    const j = compute(Q, { today: d, maitrise }).jours[0], o = { t: j.taches.map(t => [t.id, Math.round(t.min), t.mode === 'mobile' ? 1 : 0]), ty: j.type };
    if (j.notes.length) o.n = j.notes;
    if (approx) o.approx = 1;
    return o;
  };
  const min = addDays(T, -PROG_MAX), approx = !connus.length && !prog[T];
  let d;
  if (connus.length) d = addDays(connus[connus.length - 1], 1);
  else if (prog[T]) d = T;
  else d = tous.filter(([, v]) => !v.avant).map(([, v]) => v.d).sort()[0] || P.debut || T;
  if (d < min) d = min;
  const out = {};
  for (const k of connus) if (k >= min) out[k] = prog[k];
  for (; d < T; d = addDays(d, 1)) out[d] = jour(d, approx);
  out[T] = jour(T, false);
  P.prog = out; P.progSig = sig;
  return true;
}

const API = { compute, archiver, offsets, params, capacities, blankPlan, addDays, daysBetween };
root.DECLIC_PLAN = API;
if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
