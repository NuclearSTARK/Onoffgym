"""Notice push navigation, saved edits and comments. Only isolated fake API calls."""
import pathlib
fixture=pathlib.Path(__file__).with_name('member-events.py')
exec(compile(fixture.read_text().split('\nasync def main():')[0],str(fixture),'exec'))
notice_id='40000000-0000-4000-8000-000000000001'
row={'id':notice_id,'title':'검증 공지','body':'공지 본문','category':'공지사항','serverNotice':True,'author':'검증 운영자','author_id':ADMIN,'date':'2026-12-23','created_at':'2026-12-23T01:00:00Z','pinned':True,'comments':[],'joined':[],'viewCount':12}
viewer_role='admin'
visible=False;save_calls=[];comment_calls=[];boot_calls=0;fail_save_once=False;lose_comment_once=False
async def backend(route):
 global boot_calls,fail_save_once,lose_comment_once
 u=urlparse(route.request.url);body=route.request.post_data_json if route.request.method=='POST' else None
 if u.path.endswith('/api/bootstrap'):
  boot_calls+=1
  data={'viewer':dict(members[0],email='notices@example.invalid',role=viewer_role,coach_permissions=['notices']),'members':members,'workouts':{},'records':[],'rms':[],'posts':[],'notices':[dict(row)] if visible else [],'library':[],'preferences':{'pushOnboardingSeen':True},'membership':None,'attendance':[],'push':{},'releaseTime':'22:00','revision':'fixed-revision','serverNow':'2026-12-23T13:00:00Z','calendar':{'dates':{}},'privacyReviewRequired':False}
 elif u.path.endswith('/api/revision'):data={'revision':'fixed-revision','serverNow':'2026-12-23T13:00:00Z'}
 elif u.path.endswith('/api/community/read'):data={'ok':True,'viewCount':12}
 elif u.path.endswith('/api/notices'):
  save_calls.append(body)
  if fail_save_once:
   fail_save_once=False;await route.fulfill(status=503,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps({'error':'검증용 저장 실패'}));return
  row.update({k:body[k] for k in ['title','body','pinned']});data={'ok':True,'id':notice_id,'pushQueued':body['sendPush']}
 elif u.path.endswith('/api/notices/comment'):
  comment_calls.append(body)
  if not any(c['id']==body['requestId'] for c in row['comments']):row['comments'].append({'id':body['requestId'],'text':body['text'],'author':'검증 운영자','authorId':ADMIN})
  if lose_comment_once:
   lose_comment_once=False;await route.fulfill(status=503,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps({'error':'검증용 응답 유실'}));return
  data={'ok':True,'comments':row['comments']}
 else:await route.fallback();return
 await route.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(data))
async def push_open(page):
 await page.evaluate('(url)=>navigator.serviceWorker.dispatchEvent(new MessageEvent("message",{data:{type:"ONOFF_OPEN_URL",url}}))',origin+'/?notice='+notice_id+'#community')
 await page.wait_for_selector('#modal[open] [data-thread-kind="notice"]')
async def close_modal(page):
 await page.locator('#modal .modal-close').click();await page.wait_for_function('()=>!document.querySelector("#modal").open')
async def main():
 global visible,fail_save_once,lose_comment_once,viewer_role
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
  context,page=await setup(browser,ADMIN);await context.route('https://approval-test.invalid/**',backend)
  await page.goto(origin+'/#community');await page.wait_for_selector('.community-post-count');assert await page.locator('.post-card').count()==0
  before=boot_calls;visible=True;await push_open(page);assert boot_calls>before
  assert await page.locator('#modal .post-body').inner_text()=='공지 본문'
  await page.locator('[data-notice-edit]').click();await page.locator('#notice-post-form [name=title]').fill('수정된 공지')
  await page.locator('#notice-post-form [name=sendPush]').check();await page.locator('#notice-post-form .primary').click()
  await page.wait_for_function('()=>!document.querySelector("#modal").open');assert save_calls[-1]['sendPush'] is True
  await page.wait_for_function('()=>document.querySelector("#toast").textContent.includes("푸시 발송을 예약")')
  # Repeated tap on the same notification must fetch fresh data despite unchanged revision.
  row['body']='다른 기기에서 변경한 본문';before=boot_calls;await push_open(page);assert boot_calls>before
  assert await page.locator('#modal .post-body').inner_text()=='다른 기기에서 변경한 본문'
  await page.locator('[data-notice-edit]').click();await page.locator('#notice-post-form [name=body]').fill('실패 후 유지되는 본문')
  await page.locator('#notice-post-form [name=sendPush]').check();fail_save_once=True
  await page.locator('#notice-post-form .primary').click();await page.wait_for_function('()=>document.querySelector("[data-notice-save-status]")?.textContent.includes("검증용 저장 실패")')
  assert await page.locator('#notice-post-form [name=body]').input_value()=='실패 후 유지되는 본문'
  assert await page.locator('#notice-post-form [name=sendPush]').is_checked()
  failed_id=save_calls[-1]['requestId'];await page.locator('#notice-post-form .primary').click();await page.wait_for_function('()=>!document.querySelector("#modal").open');assert save_calls[-1]['requestId']==failed_id
  await push_open(page);await page.locator('#comment-form [name=text]').fill('<img src=x onerror=alert(1)> 확인했습니다')
  lose_comment_once=True;await page.locator('#comment-form .comment-submit').click();await page.wait_for_function('()=>document.querySelector(".thread-status")?.textContent.includes("입력한 내용은 유지")')
  first_id=comment_calls[-1]['requestId'];await page.locator('#comment-form .comment-submit').click();await page.wait_for_function('()=>document.querySelector("#thread-comments-count")?.textContent==="댓글 1"')
  assert comment_calls[-1]['requestId']==first_id;assert len(row['comments'])==1
  assert await page.locator('#thread-comments img').count()==0
  assert await page.locator('#comment-form [name=text]').input_value()==''
  assert await page.locator('#modal [data-community-view-count]').inner_text()=='조회 12'
  await close_modal(page)
  # Cold open with a direct link also opens the notice after login restoration.
  await page.goto(origin+'/?notice='+notice_id+'#community');await page.wait_for_selector('#modal[open] [data-thread-kind="notice"]')
  assert await page.locator('#thread-comments-count').inner_text()=='댓글 1'
  for theme in ['navy','mint','orange']:
   await page.evaluate('(t)=>document.documentElement.dataset.theme=t',theme)
   for width in [320,390,768]:
    await page.set_viewport_size({'width':width,'height':844})
    assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(theme,width)
  pathlib.Path('/workspace/scratch/notices').mkdir(exist_ok=True)
  await page.set_viewport_size({'width':390,'height':844});await page.screenshot(path='/workspace/scratch/notices/comments-mobile.png')
  await close_modal(page);viewer_role='coach';await page.reload();await page.wait_for_selector('.post-card');await page.locator('[data-action=new-post]').click()
  push=page.locator('#post-form [name=sendPush]');assert await push.is_disabled();assert not await push.is_visible()
  await page.locator('#post-category').select_option('자유글');await page.locator('#post-category').select_option('공지사항')
  assert await push.is_disabled();assert not await push.is_visible()
  assert not errors,errors
  await context.close();await browser.close()
 server.shutdown();print('PASS: warm/cold notice links, forced refresh, edit+push acknowledgement, failed save retry ID, comments with lost response retry, XSS, view counts, 3 themes x 3 widths; fake API only.')
asyncio.run(main())
