# DECLIC

Application de révision familiale : des séances de dix questions tirées des cours de chaque enfant, avec explication de chaque erreur, répétition espacée et carte de maîtrise par chapitre. Un espace parents montre où en est chacun, sans classement.

- **Chaque enfant** a son compte (e-mail + mot de passe) et ne voit que sa propre progression.
- **Les parents** ont un compte « parent » : ils voient la régularité, les chapitres maîtrisés ou à retravailler et les notions qui coincent, pour chaque enfant. Ils ne peuvent rien modifier.
- **Test à blanc** : depuis l'espace parents, un parent peut répondre aux questions de chaque enfant (au hasard ou chapitre par chapitre) sans que rien ne soit enregistré, et signaler une question douteuse. Les remarques restent sur l'appareil et se copient en un clic.
- Ces règles sont appliquées **par la base de données** (Supabase, règles « Row Level Security ») : elles tiennent même si quelqu'un trafique la page.
- **Les questions de cours ne sont pas dans ce dépôt** : elles sont stockées dans la base, lisibles seulement par les comptes de la famille. Le dépôt peut donc être public sans exposer les cours.

## Contenu du dépôt

| Fichier | Rôle |
|---|---|
| `index.html`, `css/`, `js/app.js` | L'application (une page web, sans installation) |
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
