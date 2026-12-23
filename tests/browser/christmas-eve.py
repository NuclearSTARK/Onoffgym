"""A one-date class exception, using fake Auth/API and no production writes."""
import pathlib
fixture=pathlib.Path(__file__).with_name('member-events.py')
exec(compile(fixture.read_text().split('\nasync def main():')[0],str(fixture),'exec'))
server_now='2026-12-23T13:51:00Z'
for day in ['2026-12-24','2026-12-31']:
 for program in ['B/T','WOD']:
  workouts[day+'_'+program]={'date':day,'program':program,'sections':[{'text':'표시 검증 '+program,'record':False,'kind':'시간'}]}
async def backend(route):
 u=urlparse(route.request.url)
 if u.path.endswith('/api/bootstrap'):
  data={'viewer':dict(members[0],email='schedule@example.invalid'),'members':members,'workouts':workouts,'records':[],'rms':[],'posts':[],'notices':[],'library':[],'preferences':{'pushOnboardingSeen':True},'membership':None,'attendance':[],'push':{},'releaseTime':'22:00','revision':0,'serverNow':server_now,'calendar':{'dates':{}},'privacyReviewRequired':False}
 elif u.path.endswith('/api/tv/bootstrap'):
  data={'date':'2026-12-24','serverNow':server_now,'releaseTime':'22:00','workouts':[w for w in workouts.values() if w['date']=='2026-12-24'],'preferences':{'orientation':'landscape','unit':'lbs'}}
 else:await route.fallback();return
 await route.fulfill(content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(data))
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
  context,page=await setup(browser,ADMIN);page.set_default_timeout(10000);await context.route('https://approval-test.invalid/**',backend)
  await page.goto(origin+'/#home');await page.wait_for_selector('.home-course-carousel [data-course]')
  assert await page.locator('.home-timetable .schedule-row').count()==4
  await page.locator('[data-action=next-date]').click()
  await page.wait_for_function('()=>document.querySelectorAll(".home-timetable .schedule-row").length===2')
  assert await page.locator('#main [data-program="B/T"]').count()==0
  assert await page.locator('.home-course-carousel [data-course="B/T"]').count()==0
  assert await page.locator('.home-course-carousel [data-course="WOD"]').count()==1
  assert '표시 검증 WOD' in await page.locator('.home-course-carousel').inner_text()
  assert await page.locator('.schedule-row').evaluate_all('(els)=>els.map(el=>el.dataset.session)')==['09:30','19:10']
  assert await page.locator('.schedule-row.sched-wod').count()==2
  assert await page.locator('.schedule-row.sched-open').count()==0
  await page.locator('.home-timetable summary').click()
  await page.locator('.schedule-foot').wait_for(state='visible')
  assert '오픈짐' not in await page.locator('.schedule-foot').inner_text()
  assert '두 수업만' in await page.locator('.schedule-foot').inner_text()
  for theme in ['navy','mint','orange']:
   await page.evaluate('(t)=>document.documentElement.dataset.theme=t',theme)
   for width in [320,390,768]:
    await page.set_viewport_size({'width':width,'height':844})
    assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(theme,width)
  pathlib.Path('/workspace/scratch/christmas-eve').mkdir(exist_ok=True)
  await page.set_viewport_size({'width':390,'height':844});await page.screenshot(path='/workspace/scratch/christmas-eve/home.png',full_page=True)
  await page.goto(origin+'/#admin/workouts');await page.wait_for_selector('[data-edit-workout="WOD"]')
  if await page.locator('[data-action=today]').is_enabled():await page.locator('[data-action=today]').click()
  await page.locator('[data-action=next-date]').click()
  assert await page.locator('[data-edit-workout="B/T"]').is_disabled()
  assert await page.locator('[data-edit-workout="WOD"]').is_enabled()
  for _ in range(7):await page.locator('[data-action=next-date]').click()
  assert await page.locator('[data-edit-workout="B/T"]').is_enabled()
  tv=await context.new_page();await tv.set_viewport_size({'width':1920,'height':1080});await tv.goto(origin+'/tv.html')
  await tv.wait_for_selector('[data-tv-program="WOD"]')
  assert await tv.locator('[data-tv-program="B/T"]').count()==0
  assert await tv.locator('.tv-columns.single').count()==1
  assert not errors,errors
  await context.close();await browser.close()
 server.shutdown();print('PASS: Christmas Eve home and TV show WOD only; timetable has exactly 09:30/19:10; admin BT disabled only on the restricted date; 3 themes x 3 widths; fake API only.')
asyncio.run(main())
