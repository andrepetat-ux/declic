// Usage : node make-sql.js lot.json id-du-lot profil > sortie.sql
const fs=require('fs');
const [,,file,id,profil]=process.argv;
const lot=JSON.parse(fs.readFileSync(file,'utf8'));
const json=JSON.stringify(lot);
let tag='declic';while(json.includes('$'+tag+'$'))tag+='x';
const lit=s=>"'"+String(s).replace(/'/g,"''")+"'";
process.stdout.write(`-- DECLIC : questions ${id} (${lot.questions.length} questions)
-- À coller dans Supabase > SQL Editor > Run. Relançable : remplace le lot existant.
insert into public.banque (id, profil, contenu, updated_at)
values (${lit(id)}, ${lit(profil)}, $${tag}$${json}$${tag}$::jsonb, now())
on conflict (id) do update set profil = excluded.profil, contenu = excluded.contenu, updated_at = now();
select id, profil, jsonb_array_length(contenu->'questions') as nb_questions from public.banque order by id;
`);
