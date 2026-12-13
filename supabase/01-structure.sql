-- =====================================================================
-- DECLIC : structure de la base et règles de sécurité (Supabase)
-- À coller une seule fois dans Supabase > SQL Editor > New query > Run.
-- =====================================================================
-- Principe :
--   * chaque enfant ne lit et n'écrit QUE sa propre progression ;
--   * un enfant ne voit QUE les questions de son propre profil ;
--   * un compte « parent » lit la progression et les questions de tous,
--     mais ne peut pas modifier la progression d'un enfant ;
--   * personne ne peut se donner le rôle parent depuis l'application :
--     les rôles se fixent uniquement ici, dans l'éditeur SQL.
-- Ces règles sont appliquées par le serveur (Row Level Security) :
-- elles tiennent même si quelqu'un modifie la page web.
-- =====================================================================

-- 1. Les membres de la famille (qui est qui)
create table if not exists public.membres (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  prenom   text not null,
  role     text not null check (role in ('enfant', 'parent')),
  profil   text unique,              -- 'adrien', 'gabriel', 'anae' (vide pour un parent)
  niveau   text,                     -- ex. 'K3 · kinésithérapie, 3e année'
  ordre    int  not null default 0,  -- ordre d'affichage (fixe, pas un classement)
  check (role = 'parent' or profil is not null)
);

-- 2. La progression de chaque enfant (un seul document par enfant)
create table if not exists public.progression (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- 3. La banque de questions (un « lot » par cours, au format DECLIC)
create table if not exists public.banque (
  id          text primary key,      -- ex. 'adrien-ue21'
  profil      text not null,         -- à qui s'adressent ces questions
  contenu     jsonb not null,        -- { "chapitres": [...], "questions": [...] }
  updated_at  timestamptz not null default now()
);

-- Fonctions d'aide (exécutées avec les droits du propriétaire pour éviter
-- qu'une règle de sécurité ne s'appelle elle-même en boucle)
create or replace function public.est_parent()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.membres where user_id = auth.uid() and role = 'parent');
$$;

create or replace function public.mon_profil()
returns text language sql stable security definer set search_path = public as $$
  select profil from public.membres where user_id = auth.uid();
$$;

revoke all on function public.est_parent() from public, anon;
revoke all on function public.mon_profil() from public, anon;
grant execute on function public.est_parent() to authenticated;
grant execute on function public.mon_profil() to authenticated;

-- Activer la sécurité ligne par ligne
alter table public.membres     enable row level security;
alter table public.progression enable row level security;
alter table public.banque      enable row level security;

-- Droits de base : rien pour les visiteurs non connectés
revoke all on public.membres, public.progression, public.banque from anon;
revoke all on public.membres, public.progression, public.banque from authenticated;
grant select                 on public.membres     to authenticated;
grant select                 on public.banque      to authenticated;
grant select, insert, update on public.progression to authenticated;

-- membres : chacun se voit lui-même ; un parent voit tout le monde
drop policy if exists membres_lecture on public.membres;
create policy membres_lecture on public.membres
  for select to authenticated
  using (user_id = auth.uid() or public.est_parent());

-- progression : lecture de la sienne, ou de toutes pour un parent
drop policy if exists progression_lecture on public.progression;
create policy progression_lecture on public.progression
  for select to authenticated
  using (user_id = auth.uid() or public.est_parent());

-- progression : écriture uniquement de la sienne, et seulement par un enfant
drop policy if exists progression_creation on public.progression;
create policy progression_creation on public.progression
  for insert to authenticated
  with check (user_id = auth.uid() and public.mon_profil() is not null);

drop policy if exists progression_maj on public.progression;
create policy progression_maj on public.progression
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.mon_profil() is not null);

-- banque : un enfant lit les questions de son profil ; un parent lit tout
drop policy if exists banque_lecture on public.banque;
create policy banque_lecture on public.banque
  for select to authenticated
  using (profil = public.mon_profil() or public.est_parent());

-- (Aucune règle d'écriture sur membres et banque : seul l'éditeur SQL
--  de Supabase, qui contourne ces règles, peut les modifier.)
