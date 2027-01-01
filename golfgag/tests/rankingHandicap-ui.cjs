const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const binary=require('@sparticuz/chromium').default;
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:700}});
  const user={id:'u1',aud:'authenticated',email:'fixture@example.invalid',user_metadata:{},app_metadata:{}};
  const token=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const expires_at=Math.floor(Date.now()/1000)+3600;
  const session={access_token:token({alg:'HS256'})+'.'+token({sub:'u1',exp:expires_at,aud:'authenticated'})+'.stub',refresh_token:'mock',expires_at,user};
  await page.addInitScript(s=>localStorage.setItem('sb-local-fixture-auth-token',JSON.stringify(s)),session);
  const members=[{position:1,player_name:'ไอซ์ (ชื่อจริงยาว)',exp:80,is_me:true,handicap:18.5},{position:2,player_name:'อาร์ต (ชื่อจริง)',exp:30,is_me:false,handicap:0},{position:3,player_name:'สมาชิกใหม่',exp:0,is_me:false,handicap:null}];
  let period,holes;
  await page.route('https://local-fixture.supabase.co/**',async route=>{
   const req=route.request(),table=new URL(req.url()).pathname.split('/').at(-1);
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let json=[];
   if(table==='user') json=user;
   if(table==='golf_group_members') json=[{golf_groups:{id:'g1',group_name:'Fairway 67'}}];
   if(table==='get_golf_experience') json={me:{exp:80,completed_rounds:4},members};
   if(table==='get_golf_group_ranking_with_handicap'){
     ({p_period:period,p_holes:holes}=req.postDataJSON());
     json=members.map((m,i)=>({...m,average_gross:90+i,best_gross:85+i,rounds_played:2}));
   }
   return route.fulfill({json,headers});
  });
  await page.goto('http://127.0.0.1:3171/ranking');
  await page.getByText('HCP 18.5',{exact:true}).waitFor({timeout:15000});
  await page.getByText('HCP 0.0',{exact:true}).waitFor();
  await page.getByText('HCP –',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.EXP_SCREENSHOT) await page.screenshot({path:process.env.EXP_SCREENSHOT,fullPage:true});
  await page.getByRole('button',{name:'อันดับสกอร์',exact:true}).click();
  await page.getByText('HCP 18.5',{exact:true}).waitFor();
  await page.getByText('HCP 0.0',{exact:true}).waitFor();
  await page.getByText('HCP –',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('button',{name:'เดือนนี้'}).click();
  await page.getByText('HCP 18.5',{exact:true}).waitFor();assert.equal(period,'month');
  await page.getByRole('button',{name:'9 หลุม',exact:true}).click();
  await page.getByText('HCP 18.5',{exact:true}).waitFor();assert.equal(holes,9);
  if(process.env.SCORE_SCREENSHOT) await page.screenshot({path:process.env.SCORE_SCREENSHOT,fullPage:true});
  console.log('PASS: 320px EXP and score ranking, HCP 18.5/0.0/unknown, 9/18 and period filters, no horizontal overflow.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
