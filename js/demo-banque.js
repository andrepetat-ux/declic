// Questions d'exemple pour le mode démonstration (aucun contenu de cours réel).
// Les vraies questions sont stockées dans la base Supabase, accessibles
// seulement aux comptes de la famille.
window.DECLIC_DEMO_BANQUE = [{
  profil: 'adrien',
  contenu: {
    chapitres: [
      { id: 'd1', prof: 'Exemple', nom: 'Chapitre de démonstration A', format: 'QCM' },
      { id: 'd2', prof: 'Exemple', nom: 'Chapitre de démonstration B', format: 'Textes à trous' }
    ],
    questions: [
      { id: 'demo-1', ue: 'UE A', ch: 'd1', t: 'qcm', p: 1, q: 'Question d\'exemple : quelles réponses sont justes ?', o: ['Bonne réponse 1', 'Bonne réponse 2', 'Piège', 'Autre piège'], a: [0, 1], e: 'Explication de la bonne réponse, tirée du cours.', s: { d: 'Document de cours', c: 'Citation exacte du cours.' } },
      { id: 'demo-2', ue: 'UE A', ch: 'd1', t: 'qcm', p: 0, q: 'Deuxième question d\'exemple (une seule bonne réponse).', o: ['Oui', 'Non'], a: [0], e: 'Explication.', s: { d: 'Document de cours', c: 'Citation.' } },
      { id: 'demo-3', ue: 'UE A', ch: 'd2', t: 'trou', p: 1, q: 'Le mot à trouver est {{declic}} et le second est {{revision|révision}}.', e: 'Les accents et majuscules ne comptent pas.', s: { d: 'Document de cours', c: 'Citation.' } },
      { id: 'demo-4', ue: 'UE A', ch: 'd2', t: 'courte', p: 0, q: 'Question courte d\'exemple : expliquez le principe.', r: 'Réponse modèle : l\'élève compare et s\'auto-corrige.', e: '', s: { d: 'Document de cours', c: 'Citation.' } },
      { id: 'demo-5', ue: 'UE A', ch: 'd1', t: 'flash', p: 0, q: 'Flashcard d\'exemple : recto (la question).', r: 'Verso : la réponse, courte.', e: '' }
    ]
  }
}];

// Planning d'exemple (dates calculées à partir d'aujourd'hui, lieux fictifs)
(function () {
  const j = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  window.DECLIC_DEMO_BANQUE.push({ profil: 'adrien', contenu: { planning: {
    v: 1, debut: j(0), heuresJour: 8, heuresExamen: 2, marge: 15,
    examens: [
      { id: 'ua', nom: 'UE A', ue: 'UE A', date: j(12), nbCours: 6, importance: 2, ordre: 2 },
      { id: 'ub', nom: 'UE B', ue: 'UE B', date: j(13), nbCours: 9, importance: 3, ordre: 1 },
      { id: 'lg', nom: 'Langue (oral)', ue: 'Langue', date: j(14), nbCours: 0, prepa: 1.5, importance: 1 }
    ],
    contraintes: [
      { id: 'k1', type: 'deplacement', du: j(4), route: 3, bureau: 2, rappelsSeuls: true, note: 'Trajet (exemple)' },
      { id: 'k2', type: 'indispo', du: j(5), note: 'Journée en famille' },
      { id: 'k3', type: 'dispo', du: j(6), au: j(7), bureau: 4, note: 'Demi-journées' }
    ],
    fait: {}
  } } });
})();
