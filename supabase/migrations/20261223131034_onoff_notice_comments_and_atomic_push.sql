-- Comments use the same private service boundary as other community data.
create table public.gym_notice_comments (
 id uuid primary key,
 notice_id uuid not null references public.gym_notices(id) on delete cascade,
 author_id uuid not null references public.gym_members(id) on delete cascade,
 text text not null check(char_length(text) between 1 and 300 and text ~ '[^[:space:]]'),
 created_at timestamptz not null default now()
);
create index gym_notice_comments_thread_idx on public.gym_notice_comments(notice_id,created_at,id);
create index gym_notice_comments_author_idx on public.gym_notice_comments(author_id);
alter table public.gym_notice_comments enable row level security;
revoke all on public.gym_notice_comments from public,anon,authenticated;
grant all on public.gym_notice_comments to service_role;
create policy server_only on public.gym_notice_comments for all to service_role using(true) with check(true);
create trigger bump_revision after insert or update or delete on public.gym_notice_comments
 for each statement execute function public.onoff_bump_revision();

create function public.onoff_notice_comment(actor uuid,p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare member public.gym_members%rowtype; pass public.gym_memberships%rowtype;
 prior public.gym_notice_comments%rowtype; target uuid:=(p->>'id')::uuid;
 comment_id uuid:=(p->>'requestId')::uuid; body_text text:=btrim(coalesce(p->>'text',''));
 day date:=(now() at time zone 'Asia/Seoul')::date; items jsonb;
begin
 select * into member from public.gym_members where id=actor for share;
 if not found or member.status<>'approved' or member.delete_requested_at is not null or member.disclosure_consent is distinct from true then
  raise exception '승인 및 회원 간 공개 동의를 확인해주세요.' using errcode='42501';
 end if;
 select * into pass from public.gym_memberships where user_id=actor for share;
 if found and member.role not in ('admin','coach') and
  (pass.paused_at is not null or pass.start_date>day or pass.end_date + 1 < day or
   (pass.kind='visits' and pass.remaining_visits<=0 and not(pass.remaining_visits=0 and exists(
    select 1 from public.gym_attendance where user_id=actor and date=day and membership_id=pass.id)))) then
  raise exception '회원권 이용 상태를 확인해주세요.' using errcode='42501';
 end if;
 if comment_id is null or char_length(body_text) not between 1 and 300 or body_text !~ '[^[:space:]]' then
  raise exception '댓글은 1~300자로 입력해주세요.' using errcode='22023';
 end if;
 perform 1 from public.gym_notices where id=target for share;
 if not found then raise exception '공지를 찾을 수 없어요.' using errcode='P0002';end if;
 perform pg_advisory_xact_lock(hashtextextended('notice-comment:'||comment_id::text,0));
 select * into prior from public.gym_notice_comments where id=comment_id;
 if found then
  if prior.notice_id<>target or prior.author_id<>actor then raise exception '댓글 요청을 확인해주세요.' using errcode='42501';end if;
  if prior.text<>body_text then raise exception '댓글이 변경됐어요. 다시 확인해주세요.' using errcode='40001';end if;
 else
  insert into public.gym_notice_comments(id,notice_id,author_id,text) values(comment_id,target,actor,body_text);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'authorId',c.author_id,'author',m.name,'text',c.text,'created_at',c.created_at) order by c.created_at,c.id),'[]'::jsonb)
 into items from public.gym_notice_comments c join public.gym_members m on m.id=c.author_id
 where c.notice_id=target and (c.author_id=actor or (m.status='approved' and m.disclosure_consent=true));
 return jsonb_build_object('ok',true,'comments',items);
end $$;
revoke all on function public.onoff_notice_comment(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.onoff_notice_comment(uuid,jsonb) to service_role;

-- A save and its requested push reservation either both commit or both roll back.
-- The request ID survives a lost response, preventing duplicate broadcasts on retry.
do $patch$
declare definition text; old_return text:='return jsonb_build_object(''ok'',true,''id'',target);';
begin
 definition:=pg_get_functiondef('public.onoff_save_notice_photos(uuid,jsonb)'::regprocedure);
 if position(old_return in definition)=0 or position('perform pg_advisory_xact_lock' in definition)=0 then
  raise exception 'Unexpected notice save definition';
 end if;
 definition:=replace(definition,'perform pg_advisory_xact_lock',
  'if p ? ''sendPush'' and jsonb_typeof(p->''sendPush'') is distinct from ''boolean'' then raise exception ''푸시 설정을 확인해주세요.'';end if;
 if coalesce((p->>''sendPush'')::boolean,false) and not public.onoff_can(actor,''push'') then raise exception ''푸시 발송 권한이 필요해요.'' using errcode=''42501'';end if;
 perform pg_advisory_xact_lock');
 definition:=replace(definition,old_return,$new$
 if coalesce((p->>'sendPush')::boolean,false) then
  insert into public.gym_push_jobs(id,kind,payload) values(
   'notice:'||target::text||':'||coalesce((p->>'requestId')::uuid,gen_random_uuid())::text,'notices',
   jsonb_build_object('title',p->>'title','body',left(p->>'body',140),
    'url','/Onoffgym/?notice='||target::text||'#community','tag','notice:'||target::text,'noticeId',target))
   on conflict(id) do nothing;
 end if;
 return jsonb_build_object('ok',true,'id',target,'pushQueued',coalesce((p->>'sendPush')::boolean,false));
$new$);
 execute definition;
end $patch$;
