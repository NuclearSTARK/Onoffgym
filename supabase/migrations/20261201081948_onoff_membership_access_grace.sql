-- Keep original expiry dates and reminder schedules. Only defer date-based
-- access blocking by one day: expiry Dec 1 -> blocked from Dec 3 00:00 KST.
-- Pauses, future starts and exhausted visit passes retain their existing checks.
do $patch$
declare signature text; definition text; old_guard text; new_guard text; expected integer; actual integer;
begin
 foreach signature in array array[
  'public.onoff_commit(uuid,text,jsonb)',
  'public.onoff_post_participation(uuid,uuid,boolean)',
  'public.onoff_workout_comments(uuid,jsonb)',
  'public.onoff_community_view_counts(uuid,uuid[],uuid[])'
 ] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  old_guard:=case when signature like 'public.onoff_commit(%' then 'old.end_date<day' else 'pass.end_date<day' end;
  new_guard:=replace(old_guard,'.end_date<day','.end_date + 1 < day');
  expected:=case when signature like 'public.onoff_commit(%' then 2 else 1 end;
  actual:=(length(definition)-length(replace(definition,old_guard,'')))/length(old_guard);
  if actual<>expected then raise exception 'Expected % access guards in %, found %',expected,signature,actual;end if;
  execute replace(definition,old_guard,new_guard);
 end loop;
end $patch$;
-- CREATE OR REPLACE retains SECURITY INVOKER, search_path and service-only ACLs.
