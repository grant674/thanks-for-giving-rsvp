-- Waitlist support. Run once against the database the live site uses, BEFORE deploying the waitlist code.
-- Safe to run more than once. Existing RSVPs keep waitlisted = false, so confirmed guests stay confirmed.
alter table public.tfg_rsvps add column if not exists waitlisted boolean not null default false;

-- Caterer counts cover confirmed seats only.
create or replace view public.tfg_entree_counts as
 select entree, count(*)::integer as guests
   from ( select tfg_rsvps.entree
            from public.tfg_rsvps
           where tfg_rsvps.attending and not tfg_rsvps.waitlisted and tfg_rsvps.entree is not null
         union all
          select tfg_rsvps.guest_entree
            from public.tfg_rsvps
           where tfg_rsvps.attending and not tfg_rsvps.waitlisted and tfg_rsvps.guest_entree is not null and tfg_rsvps.guest_entree <> ''::text) e
  group by entree;
