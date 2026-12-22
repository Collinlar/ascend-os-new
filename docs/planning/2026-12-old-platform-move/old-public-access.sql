-- Run in the OLD AscendSME project's SQL Editor. It only reads.
-- Lists every rule that lets somebody who is not signed in reach a table.
-- Rules only: no customer details.
select tablename as "table", policyname as rule, cmd as allows, roles::text as who,
       coalesce(qual, '') as "rows they can reach", coalesce(with_check, '') as "rows they can write"
  from pg_policies
 where schemaname = 'public' and permissive = 'PERMISSIVE'
   and (roles && array['anon', 'public']::name[])
   and coalesce(qual, with_check, '') !~ 'auth\.uid\(\)'
 order by tablename, cmd, policyname;
