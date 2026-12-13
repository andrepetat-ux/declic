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
      { id: 'demo-1', ch: 'd1', t: 'qcm', p: 1, q: 'Question d\'exemple : quelles réponses sont justes ?', o: ['Bonne réponse 1', 'Bonne réponse 2', 'Piège', 'Autre piège'], a: [0, 1], e: 'Explication de la bonne réponse, tirée du cours.', s: { d: 'Document de cours', c: 'Citation exacte du cours.' } },
      { id: 'demo-2', ch: 'd1', t: 'qcm', p: 0, q: 'Deuxième question d\'exemple (une seule bonne réponse).', o: ['Oui', 'Non'], a: [0], e: 'Explication.', s: { d: 'Document de cours', c: 'Citation.' } },
      { id: 'demo-3', ch: 'd2', t: 'trou', p: 1, q: 'Le mot à trouver est {{declic}} et le second est {{revision|révision}}.', e: 'Les accents et majuscules ne comptent pas.', s: { d: 'Document de cours', c: 'Citation.' } },
      { id: 'demo-4', ch: 'd2', t: 'courte', p: 0, q: 'Question courte d\'exemple : expliquez le principe.', r: 'Réponse modèle : l\'élève compare et s\'auto-corrige.', e: '', s: { d: 'Document de cours', c: 'Citation.' } }
    ]
  }
}];
