begin;
do $$
declare admin_id uuid:=gen_random_uuid(); member_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); person uuid;
 fixture_notice uuid:=gen_random_uuid(); comment_id uuid:=gen_random_uuid(); save_id uuid:=gen_random_uuid(); denied boolean; v jsonb; day date:=(now() at time zone 'Asia/Seoul')::date;
begin
 foreach person in array array[admin_id,member_id,other_id] loop
  insert into auth.users(id,email,raw_user_meta_data) values(person,'notice-'||person||'@example.invalid',jsonb_build_object('full_name','공지 검증','gender','male','age_over_14',true,'privacy_consent',true,'privacy_version','privacy-2026-11-05','disclosure_consent',true));
 end loop;
 update public.gym_members set status='approved',role=case when id=admin_id then 'admin' else 'member' end where id in(admin_id,member_id,other_id);
 set local role service_role;
 v:=public.onoff_save_notice_photos(admin_id,jsonb_build_object('id',fixture_notice,'title','Synthetic','body','Initial','pinned',true,'sendPush',true,'requestId',save_id));
 if v->>'pushQueued'<>'true' then raise exception 'missing push acknowledgement';end if;
 perform public.onoff_save_notice_photos(admin_id,jsonb_build_object('id',fixture_notice,'title','Synthetic','body','Initial','pinned',true,'sendPush',true,'requestId',save_id));
 if (select count(*) from public.gym_push_jobs where id='notice:'||fixture_notice::text||':'||save_id::text)<>1 then raise exception 'duplicate push reservation';end if;
 if (select payload->>'url' from public.gym_push_jobs where id='notice:'||fixture_notice::text||':'||save_id::text) is distinct from '/Onoffgym/?notice='||fixture_notice::text||'#community' then raise exception 'notice link missing';end if;
 perform public.onoff_save_notice_photos(admin_id,jsonb_build_object('id',fixture_notice,'title','Synthetic','body','Edited without push','pinned',false,'sendPush',false));
 perform public.onoff_save_notice_photos(admin_id,jsonb_build_object('id',fixture_notice,'title','Synthetic','body','Edited resend','pinned',false,'sendPush',true,'requestId',gen_random_uuid()));
 if (select count(*) from public.gym_push_jobs where payload->>'noticeId'=fixture_notice::text)<>2 then raise exception 'explicit resend missing';end if;
 -- Queue failure must roll back the edit too.
 denied:=false;begin perform public.onoff_save_notice_photos(admin_id,jsonb_build_object('id',fixture_notice,'title','Must roll back','body','Synthetic','pinned',false,'sendPush',true,'requestId','invalid'));exception when invalid_text_representation then denied:=true;end;
 if not denied or (select title from public.gym_notices where id=fixture_notice)<>'Synthetic' then raise exception 'save was not atomic';end if;
 v:=public.onoff_notice_comment(member_id,jsonb_build_object('id',fixture_notice,'requestId',comment_id,'text','확인했습니다.'));
 perform public.onoff_notice_comment(member_id,jsonb_build_object('id',fixture_notice,'requestId',comment_id,'text','확인했습니다.'));
 if jsonb_array_length(v->'comments')<>1 or (select count(*) from public.gym_notice_comments c where c.notice_id=fixture_notice and c.id=comment_id)<>1 then raise exception 'comment retry duplicated';end if;
 denied:=false;begin perform public.onoff_notice_comment(other_id,jsonb_build_object('id',fixture_notice,'requestId',comment_id,'text','확인했습니다.'));exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'comment identity spoof accepted';end if;
 reset role;
 insert into public.gym_memberships(user_id,id,kind,start_date,end_date,months) values(member_id,gen_random_uuid(),'period',day-30,day-1,1);
 set local role service_role;
 perform public.onoff_notice_comment(member_id,jsonb_build_object('id',fixture_notice,'requestId',gen_random_uuid(),'text','Grace day'));
 reset role;
 update public.gym_memberships set end_date=day-2 where user_id=member_id;
 set local role service_role;
 denied:=false;begin perform public.onoff_notice_comment(member_id,jsonb_build_object('id',fixture_notice,'requestId',gen_random_uuid(),'text','Expired'));exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'expired pass commented';end if;
 reset role;
 update public.gym_members set disclosure_consent=false where id=other_id;
 set local role service_role;
 denied:=false;begin perform public.onoff_notice_comment(other_id,jsonb_build_object('id',fixture_notice,'requestId',gen_random_uuid(),'text','Private'));exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'non-consenting member commented';end if;
 reset role;
 -- Limited notice managers may edit, but cannot broadcast without push rights.
 update public.gym_members set role='coach',coach_permissions='["notices"]'::jsonb,disclosure_consent=true where id=other_id;
 set local role service_role;
 denied:=false;begin perform public.onoff_save_notice_photos(other_id,jsonb_build_object('id',fixture_notice,'title','Unauthorized edit','body','Synthetic','pinned',false,'sendPush',true));exception when insufficient_privilege then denied:=true;end;
 if not denied or (select title from public.gym_notices where id=fixture_notice)<>'Synthetic' then raise exception 'limited coach broadcast or edited on denial';end if;
 denied:=false;begin perform public.onoff_notice_comment(admin_id,jsonb_build_object('id',fixture_notice,'requestId',gen_random_uuid(),'text',repeat('a',301)));exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'oversize comment accepted';end if;
 denied:=false;begin perform public.onoff_notice_comment(admin_id,jsonb_build_object('id',gen_random_uuid(),'requestId',gen_random_uuid(),'text','Missing'));exception when no_data_found then denied:=true;end;
 if not denied then raise exception 'missing notice accepted';end if;
 reset role;
 delete from public.gym_notices where id=fixture_notice;
 if exists(select 1 from public.gym_notice_comments where id=comment_id) then raise exception 'notice deletion left comments';end if;
end $$;
select true as notice_tests_passed,
 not has_table_privilege('anon','public.gym_notice_comments','select') as anon_blocked,
 not has_function_privilege('authenticated','public.onoff_notice_comment(uuid,jsonb)','execute') as direct_rpc_blocked;
rollback;
