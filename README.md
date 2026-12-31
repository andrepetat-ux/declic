# DECLIC

Application de révision familiale : des séances de dix questions tirées des cours de chaque enfant, avec explication de chaque erreur, répétition espacée et carte de maîtrise par chapitre. Un espace parents montre où en est chacun, sans classement.

- **Chaque enfant** a son compte (e-mail + mot de passe) et ne voit que sa propre progression.
- **Les parents** ont un compte « parent » : ils voient la régularité, les chapitres maîtrisés ou à retravailler et les notions qui coincent, pour chaque enfant. Ils ne peuvent rien modifier. Le planning affiche la moyenne de chaque matière, et les cours travaillés sont listés du quiz le plus récent au plus ancien, avec leur date.
- **Test à blanc** : depuis l'espace parents, un parent peut répondre aux questions de chaque enfant (au hasard ou chapitre par chapitre) sans que rien ne soit enregistré, et signaler une question douteuse. Les remarques restent sur l'appareil et se copient en un clic.
- **Planning de révisions** : chaque enfant saisit ses examens et ses contraintes (indisponibilités, déplacements, journées courtes). DECLIC propose une durée de révision par épreuve (modifiable), répartit les cours selon la méthode des J et dit chaque jour quoi faire. Tout se recalcule dès qu'une contrainte change ou qu'une tâche n'est pas faite. Voir « Le planning de révisions » plus bas.
- **Flashcards** : celles préparées à partir des cours (dans la base) et celles que l'enfant écrit lui-même.
- **Hors connexion** : une fois ouverte avec du réseau, l'application marche sans réseau (zones blanches en voiture) ; tout est envoyé au retour du réseau.
- Ces règles sont appliquées **par la base de données** (Supabase, règles « Row Level Security ») : elles tiennent même si quelqu'un trafique la page.
- **Les questions de cours ne sont pas dans ce dépôt** : elles sont stockées dans la base, lisibles seulement par les comptes de la famille. Le dépôt peut donc être public sans exposer les cours.

## Contenu du dépôt

| Fichier | Rôle |
|---|---|
| `index.html`, `css/`, `js/app.js` | L'application (une page web, sans installation) |
| `js/planning.js` | Le calcul du planning de révisions (méthode des J, recalcul) |
| `sw.js` | Fonctionnement hors connexion (garde les fichiers de l'application sur le téléphone) |
| `js/config.js` | L'adresse de votre base Supabase et sa clé publique (à remplir) |
| `js/demo-banque.js` | Quatre questions fictives pour le mode démonstration |
| `supabase/01-structure.sql` | Tables et règles de sécurité, à lancer une fois |
| `supabase/02-famille.sql` | Rattache chaque compte à son rôle (enfant ou parent) |
| `outils/lot-vers-sql.js` | Transforme un lot de questions (JSON) en SQL à coller dans Supabase |
| `vendor/` | Bibliothèque officielle Supabase (copie locale, licence MIT) |

Tant que `js/config.js` n'est pas rempli, l'application tourne en **mode démonstration** (données fictives sur l'appareil).

## Mise en place (environ 30 minutes, une seule fois)

### 1. Créer la base (Supabase, gratuit)
1. Créez un compte sur [supabase.com](https://supabase.com), puis **New project**. Nom : `declic`. Région : *West EU (Paris)*. Notez le mot de passe de la base dans un endroit sûr (vous n'en aurez normalement pas besoin).
2. Menu **SQL Editor** > **New query** : collez tout le contenu de `supabase/01-structure.sql`, puis **Run**.

### 2. Fermer les inscriptions
Menu **Authentication** > **Sign In / Providers** (ou *Settings*) : désactivez **Allow new users to sign up**. Seuls les comptes que vous créez pourront se connecter.

### 3. Créer les comptes
Menu **Authentication** > **Users** > **Add user** > **Create new user**, cochez **Auto Confirm User**. Un compte par enfant, un par parent. Les enfants pourront changer leur mot de passe eux-mêmes dans l'application (« mon compte »).

### 4. Dire qui est qui
Ouvrez `supabase/02-famille.sql`, remplacez les adresses e-mail d'exemple par les vraies, collez dans **SQL Editor**, **Run**. Le tableau affiché à la fin doit lister chaque personne avec son rôle.

### 5. Charger les questions
Collez dans **SQL Editor** le fichier de questions fourni à part (par ex. `03-questions-adrien-ue21.sql`), **Run**. Ce fichier n'est pas dans le dépôt, exprès.

### 6. Brancher l'application sur la base
Menu **Project Settings** > **API** (ou *API Keys*) : copiez la **Project URL** et la clé **publishable** (ou *anon public*). Collez-les dans `js/config.js`. Ne mettez jamais la clé *secret* / *service_role*.

### 7. Publier sur GitHub Pages
Dans le dépôt GitHub : **Settings** > **Pages** > *Source* : **Deploy from a branch**, branche `main`, dossier `/ (root)`. L'adresse sera du type `https://<votre-identifiant>.github.io/declic/`.

### 8. Sur chaque téléphone
Ouvrir l'adresse, se connecter, puis **Partager > Sur l'écran d'accueil** (iPhone) ou **⋮ > Ajouter à l'écran d'accueil** (Android). La connexion reste mémorisée.

## Bon à savoir
- **Mot de passe oublié** : Supabase > Authentication > Users > le compte > *Send password recovery* ou modifier le mot de passe.
- **Projet gratuit en pause** : Supabase met en pause un projet gratuit resté inutilisé une semaine. Il suffit de le relancer depuis le tableau de bord (*Restore*). Les données sont conservées.
- **Ajouter des questions** : préparez un lot au format DECLIC (voir `format-questions`), puis `node outils/lot-vers-sql.js lot.json gabriel-ue1 gabriel > lot.sql` et collez `lot.sql` dans SQL Editor. Relancer le même identifiant de lot le remplace.
- **Hors connexion** : une séance faite sans réseau est gardée sur le téléphone et envoyée à la séance suivante.

## Le planning de révisions

**Ce que l'enfant saisit** (menu « Planning ») :
- ses **épreuves** : date, nombre de cours, importance ; pour une épreuve sans cours (oral, projet), un nombre d'heures de préparation ;
- ses **contraintes** : *indisponible* (aucune révision), *déplacement* (heures de trajet + heures de bureau possibles), *disponibilité modifiée* (journée plus courte). Option « rappels seulement » : pas de nouveau cours ces jours-là ;
- ses **réglages** : heures de bureau d'une journée normale, heures possibles un jour d'examen, marge pour les imprévus (15 % par défaut).

**Ce que DECLIC calcule** :
- par cours : 1er passage (fiche + flashcards, ~1 h), rappels actifs à J+1, J+3, J+7, J+14 (resserrés si l'examen est proche), 2e passage (annales, QCM) placé au plus près de l'examen ; par épreuve : examen blanc et veille « points faibles » ;
- une **durée proposée** par épreuve, réduite si les quiz DECLIC montrent que c'est déjà maîtrisé ; l'enfant peut la remplacer par la sienne ;
- les **trajets** ne reçoivent que des rappels (audio, flashcards, quiz DECLIC), jamais de lecture ;
- un rappel jugé « difficile » revient le lendemain ; une tâche non cochée est replanifiée ; si le temps manque, les 2e passages sont comprimés et l'application le dit ;
- une jauge « prêt pour l'examen » par épreuve, visible aussi dans l'espace parents ;
- **de la souplesse sans casser la méthode** : les rappels restent prioritaires et datés, mais l'ordre des nouveaux cours est libre. Le bouton « Échanger » sur un cours du jour propose d'autres cours à apprendre à la place ; un cours peut être mis « en attente » (pas encore disponible) et sort du planning jusqu'à son arrivée ; dans Planning > Épreuves, l'enfant marque les cours appris aujourd'hui ou avant ;
- **épreuves terminées** : passées ou marquées « terminées », elles sortent du planning et du plan du jour (le temps libéré va aux suivantes) ; l'enfant peut noter son ressenti et sa note, visibles dans l'espace parents ;
- **Mes cours** : tous les cours par épreuve, pour faire n'importe quel quiz librement, même après l'examen ;
- une frise **Prévu / réalisé** (Planning > Prévu / réalisé, et un onglet du même nom dans l'espace parents) : un jour sous l'autre, le programme prévu à gauche et ce qui a été coché ou répondu à droite. Chaque enfant ne voit que la sienne. Le programme de chaque jour est gardé 60 jours dans sa progression ; les jours d'avant cette fonction sont reconstitués et signalés. « Coché » veut dire que la tâche du planning est cochée, pas que le quiz est fait ; quand un enfant coche un cours, DECLIC lui propose le quiz de ce cours ;
- une **version papier A4** (Planning > Jour par jour > « Imprimer le planning ») à afficher au bureau, avec des cases à cocher.

**Préparer un planning à l'avance** : un planning modèle peut être chargé dans la table `banque` (lot dont le contenu est `{ "planning": { … } }`, profil de l'enfant). L'enfant voit alors « Importer mon planning » sur son accueil. Ces fichiers contiennent des dates et des lieux : ils restent hors du dépôt, comme les questions.

**Flashcards préparées à partir des cours** : même format de lot que les questions, avec `"t": "flash"`, `"q"` (recto), `"r"` (verso) et `"ue"` (code de l'épreuve, ex. `"UE18"`) pour qu'elles apparaissent dans les rappels de cette épreuve.

**Mise à jour de l'application** : après une modification des fichiers, changer le nom `declic-v8` dans `sw.js` (ex. `declic-v9`) pour que les téléphones reprennent tout. Sinon la nouvelle version arrive à la deuxième ouverture.
