-- =====================================================================
-- DECLIC : rattacher les comptes de la famille à leur rôle
-- À lancer APRÈS avoir créé les comptes dans
-- Supabase > Authentication > Users > Add user > Create new user
-- (cocher « Auto Confirm User »).
-- Remplacez les adresses e-mail ci-dessous par celles utilisées.
-- =====================================================================

insert into public.membres (user_id, prenom, role, profil, niveau, ordre)
select id, 'Adrien', 'enfant', 'adrien', 'K3 · kinésithérapie, 3e année', 1
from auth.users where email = 'ADRESSE-ADRIEN@exemple.fr'
on conflict (user_id) do update set prenom = excluded.prenom, role = excluded.role,
  profil = excluded.profil, niveau = excluded.niveau, ordre = excluded.ordre;

insert into public.membres (user_id, prenom, role, profil, niveau, ordre)
select id, 'Gabriel', 'enfant', 'gabriel', 'P2 · médecine, 2e année', 2
from auth.users where email = 'ADRESSE-GABRIEL@exemple.fr'
on conflict (user_id) do update set prenom = excluded.prenom, role = excluded.role,
  profil = excluded.profil, niveau = excluded.niveau, ordre = excluded.ordre;

insert into public.membres (user_id, prenom, role, profil, niveau, ordre)
select id, 'Anaé', 'enfant', 'anae', 'Première scientifique', 3
from auth.users where email = 'ADRESSE-ANAE@exemple.fr'
on conflict (user_id) do update set prenom = excluded.prenom, role = excluded.role,
  profil = excluded.profil, niveau = excluded.niveau, ordre = excluded.ordre;

-- Parent(s) : dupliquer ce bloc pour un deuxième parent
insert into public.membres (user_id, prenom, role, profil, niveau, ordre)
select id, 'André', 'parent', null, null, 0
from auth.users where email = 'ADRESSE-PARENT@exemple.fr'
on conflict (user_id) do update set prenom = excluded.prenom, role = excluded.role,
  profil = excluded.profil, niveau = excluded.niveau, ordre = excluded.ordre;

-- Vérification : doit afficher une ligne par personne
select m.prenom, m.role, m.profil, u.email
from public.membres m join auth.users u on u.id = m.user_id
order by m.ordre;
