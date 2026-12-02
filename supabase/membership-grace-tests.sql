-- Synthetic fixtures only. Always keep BEGIN and ROLLBACK.
begin;
do $$
declare author uuid:=gen_random_uuid(); reader uuid:=gen_random_uuid(); blocked uuid:=gen_random_uuid(); person uuid;
 post_id uuid:=gen_random_uuid(); pass_id uuid:=gen_random_uuid(); blocked_pass uuid:=gen_random_uuid(); day date:=(now() at time zone 'Asia/Seoul')::date; result jsonb; denied boolean; operation text;
begin
 foreach person in array array[author,reader,blocked] loop
  insert into auth.users(id,email,raw_user_meta_data) values(person,'grace-'||person||'@example.invalid',jsonb_build_object('full_name','유예 검증','gender','male','age_over_14',true,'privacy_consent',true,'privacy_version','privacy-2026-11-05','disclosure_consent',true));
 end loop;
 update public.gym_members set status='approved' where id in(author,reader,blocked);
 insert into public.gym_memberships(user_id,id,kind,start_date,end_date,total_visits,remaining_visits) values(reader,pass_id,'visits',day-30,day-1,1,1),(blocked,blocked_pass,'visits',day-30,day-2,10,10);
 insert into public.gym_posts(id,author_id,category,title,body) values(post_id,author,'공동구매','Grace fixture','Synthetic');
 insert into public.gym_workouts(key,date,program,body,release_at) values('2096-01-03_WOD','2096-01-03','WOD','{"date":"2096-01-03","program":"WOD","sections":[{"text":"Synthetic","record":false}]}',now()-interval '1 hour');
 set local role service_role;
 -- One full grace day allows the same reads, comments and participation as before expiry.
 perform public.onoff_community_view_counts(reader,array[post_id]);
 perform public.onoff_workout_comments(reader,'{"action":"summary","date":"2096-01-03","program":"WOD"}');
 perform public.onoff_post_participation(reader,post_id,true);
 perform public.onoff_commit(reader,'comment',jsonb_build_object('id',post_id,'commentId',gen_random_uuid(),'text','Grace fixture'));
 perform public.onoff_commit(reader,'attendance');perform public.onoff_commit(reader,'attendance');
 if (select remaining_visits from public.gym_memberships where user_id=reader)<>0 then raise exception 'grace attendance did not debit exactly once';end if;
 if (select end_date from public.gym_memberships where user_id=reader)<>day-1 then raise exception 'expiry date was extended';end if;
 -- The final visit remains readable on that attendance day even during grace.
 perform public.onoff_community_view_counts(reader,array[post_id]);
 perform public.onoff_workout_comments(reader,'{"action":"summary","date":"2096-01-03","program":"WOD"}');
 foreach operation in array array['attendance','comment','participation','workout-comments','community-views'] loop
  denied:=false;
  begin
   if operation='attendance' then perform public.onoff_commit(blocked,'attendance');
   elsif operation='comment' then perform public.onoff_commit(blocked,'comment',jsonb_build_object('id',post_id,'commentId',gen_random_uuid(),'text','Must fail'));
   elsif operation='participation' then perform public.onoff_post_participation(blocked,post_id,true);
   elsif operation='workout-comments' then perform public.onoff_workout_comments(blocked,'{"action":"summary","date":"2096-01-03","program":"WOD"}');
   else perform public.onoff_community_view_counts(blocked,array[post_id]);end if;
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'second day expiry did not block %',operation;end if;
 end loop;
 reset role;
 -- Pauses/future starts/zero visits without today's attendance remain blocked.
 delete from public.gym_attendance where user_id=reader;
 set local role service_role;
 denied:=false;begin perform public.onoff_community_view_counts(reader,array[post_id]);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'empty visit pass got grace without attendance';end if;
 reset role;
 update public.gym_memberships set remaining_visits=1,paused_at=day-1 where user_id=reader;
 set local role service_role;
 denied:=false;begin perform public.onoff_community_view_counts(reader,array[post_id]);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'paused pass got grace';end if;
 reset role;
 update public.gym_memberships set paused_at=null,start_date=day+1,end_date=day+30 where user_id=reader;
 set local role service_role;
 denied:=false;begin perform public.onoff_community_view_counts(reader,array[post_id]);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'future pass got grace';end if;
 reset role;
end $$;
select true as membership_grace_tests_passed,
 not has_function_privilege('anon','public.onoff_commit(uuid,text,jsonb)','execute') as anon_blocked,
 not has_function_privilege('authenticated','public.onoff_community_view_counts(uuid,uuid[],uuid[])','execute') as client_blocked;
rollback;
