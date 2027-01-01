const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const binary=require('@sparticuz/chromium').default;
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try {
  const page=await browser.newPage({viewport:{width:320,height:760},acceptDownloads:true});
  const user={id:'u1',aud:'authenticated',email:'fixture@example.invalid',user_metadata:{},app_metadata:{}};
  const token=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const expires_at=Math.floor(Date.now()/1000)+3600;
  const session={access_token:token({alg:'HS256'})+'.'+token({sub:'u1',exp:expires_at,aud:'authenticated'})+'.stub',refresh_token:'mock',expires_at,user};
  await page.addInitScript(s=>localStorage.setItem('sb-local-fixture-auth-token',JSON.stringify(s)),session);
  const roster=[['โปร',16],['อาร์ต',18],['ติง',22],['บอม',24],['ไอซ์',30.4]].map(([player_name,handicap],i)=>({user_id:'u'+(i+1),player_name,handicap}));
  await page.route('https://local-fixture.supabase.co/**',async route=>{
   const req=route.request(),table=new URL(req.url()).pathname.split('/').at(-1);
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let json=[];
   if(table==='user')json=user;
   if(table==='golf_group_members')json=[{golf_groups:{id:'g1',group_name:'Fairway 67'}}];
   if(table==='get_golf_team_roster'){assert.equal(req.postDataJSON().p_group_id,'g1');json=roster;}
   return route.fulfill({json,headers});
  });
  await page.goto('http://127.0.0.1:3172/game-lucky-draw');
  const section=page.locator('#game-teams');
  await section.getByLabel('เลือกรายชื่อจากก๊วน').selectOption('g1',{timeout:20000});
  await section.getByLabel('HCP ไอซ์',{exact:true}).waitFor();
  await section.getByRole('button',{name:'เลือกทั้งหมด'}).click();
  await section.getByText('＋ เพิ่ม Guest / ใส่ HCP เอง',{exact:true}).click();
  await section.getByLabel('ชื่อผู้เล่น',{exact:true}).fill('Guest A');
  await section.getByLabel('HCP',{exact:true}).fill('28.4');
  await section.getByRole('button',{name:'เพิ่มผู้เล่น',exact:true}).click();
  await section.getByRole('button',{name:'⚖ ทีมสมดุล HCP',exact:true}).click();
  await section.getByRole('button',{name:'⚖ แบ่งทีมสมดุล',exact:true}).click();
  await section.getByRole('heading',{name:'ผลแบ่งทีม'}).waitFor();
  assert.equal(await section.getByText('0.7',{exact:true}).count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.TEAM_SCREENSHOT)await page.screenshot({path:process.env.TEAM_SCREENSHOT,fullPage:true});
  await section.getByRole('button',{name:'🔓 ล็อกทีม'}).first().click();
  assert.equal(await section.getByRole('button',{name:'↻ แบ่งใหม่'}).isDisabled(),true);
  await section.getByRole('button',{name:'🔒 ปลดล็อก'}).click();
  await section.getByRole('button',{name:'⇄ สลับผู้เล่น'}).click();
  const select1=section.getByLabel('ผู้เล่นคนที่ 1'),select2=section.getByLabel('ผู้เล่นคนที่ 2');
  await select1.selectOption({index:1});await select2.selectOption({index:1});
  await section.getByRole('button',{name:'ยืนยันสลับผู้เล่น'}).click();
  const download=page.waitForEvent('download');await section.getByRole('button',{name:'บันทึกผล (.txt)'}).click();assert.match((await download).suggestedFilename(),/Golfgag-teams/);
  assert.match(await section.getByRole('link',{name:'แชร์ LINE'}).getAttribute('href'),/^https:\/\/line.me\/R\/msg\/text\//);
  await section.getByRole('button',{name:'🎲 สุ่มทีม',exact:true}).click();
  await section.getByLabel('จำนวนคนต่อทีม').selectOption('custom');await section.getByLabel('จำนวนคน ทีม A').fill('4');await section.getByLabel('จำนวนคน ทีม B').fill('2');
  await section.getByRole('button',{name:'🎲 สุ่มแบ่งทีม',exact:true}).click();
  await section.getByRole('heading',{name:'ทีม A · 4 คน'}).waitFor();await section.getByRole('heading',{name:'ทีม B · 2 คน'}).waitFor();
  await page.getByRole('button',{name:'🎁 จับรางวัล',exact:true}).click();
  await page.getByRole('heading',{name:'จับรางวัล Lucky Draw'}).waitFor();
  console.log('PASS: mobile roster guest/HCP, balanced 0.7, lock/unlock, manual swap, save .txt/share URL, random uneven team size, Lucky Draw still accessible, no horizontal overflow');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
