const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const binary = require('@sparticuz/chromium').default;
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
 const p=await browser.newPage({viewport:{width:320,height:700}});
 const round={id:'fixture',user_id:'u1',round_name:'ซ้อมจบรอบ',course_name:'สนามจำลอง',play_date:'2026-12-31',created_at:'2026-12-31T00:00:00Z',hole_count:9,hole_pars:Array(9).fill(4),closed_at:null};
 const players=[{id:'p1',player_name:'ชื่อเดิม',is_me:true,sort_order:0},{id:'p2',player_name:'เพื่อน',is_me:false,sort_order:1}];
 let scores=[{player_id:'p1',hole_number:1,strokes:4}]; let finishCalls=[];
 const token=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const user={id:'u1',aud:'authenticated',email:'fixture@example.invalid',user_metadata:{},app_metadata:{}};
 const expires_at=Math.floor(Date.now()/1000)+3600;
 const session={access_token:token({alg:'HS256'})+'.'+token({sub:'u1',exp:expires_at,aud:'authenticated'})+'.stub',refresh_token:'mock',expires_at,user};
 await p.addInitScript(s=>localStorage.setItem('sb-local-fixture-auth-token',JSON.stringify(s)),session);
 await p.route('https://local-fixture.supabase.co/**',async route=>{
  const req=route.request(),url=new URL(req.url()),table=url.pathname.split('/').at(-1);
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'content-range'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  let json;
  switch(table){
   case 'user':json=user;break;
   case 'profiles':json=[{nickname:'ไอซ์',first_name:'ชื่อจริง'}];break;
   case 'casual_rounds':{
    const list=url.searchParams.get('closed_at')==='is.null';
    json=list?(round.closed_at?[]:[round]):[round];headers['content-range']=json.length?'0-0/1':'*/0';break;
   }
   case 'casual_round_players': json=players;break;
   case 'casual_round_scores':{
    if(req.method()==='POST'){
      for(const s of req.postDataJSON()){
       scores=scores.filter(x=>x.player_id!==s.player_id||x.hole_number!==s.hole_number);
       scores.push(s);
      }
      json=null;
    }else json=scores;
    break;
   }
   case 'finish_casual_round':{
    const body=req.postDataJSON();finishCalls.push(body);
    if(body.p_expected_missing!==undefined)round.closed_at='2026-12-31T03:40:00Z';
    json={closed_at:round.closed_at,missing_holes:8,member_missing_holes:8};break;
   }
   case 'list_casual_round_history':{
    const query=req.postDataJSON()?.p_query||'';
    json=round.closed_at && (!query||round.round_name.includes(query)||round.course_name.includes(query))?[round]:[];break;
   }
   default:json=[];
  }
  await route.fulfill({json,headers});
 });
 await p.goto('http://127.0.0.1:3169/start-round/fixture');
 await p.getByText('เพื่อน (Guest)',{exact:true}).first().waitFor({timeout:15000});
 const guestInput=p.getByText('เพื่อน (Guest)',{exact:true}).first().locator('../../..').getByRole('spinbutton');
 await guestInput.fill('3');
 await p.getByRole('button',{name:'จบรอบ',exact:true}).click();
 await p.getByText('บันทึกคะแนนที่แก้ไว้ก่อน แล้วค่อยกดจบรอบ',{exact:true}).waitFor();
 assert.equal(finishCalls.length,0);
 await p.getByRole('button',{name:/บันทึกคะแนนทุกคน/}).click();
 await p.getByText(/บันทึกคะแนนเรียบร้อยแล้ว/).waitFor();
 assert.ok(scores.some(x=>x.player_id==='p2'&&x.strokes===3));
 await p.getByRole('button',{name:'จบรอบ',exact:true}).click();
 await p.getByRole('dialog').getByText('ยังมี 8 หลุมที่จดสกอร์ไม่ครบ').waitFor();
 await p.getByRole('dialog').getByRole('button',{name:'ยืนยันจบรอบ'}).click();
 await p.getByText('จบรอบแล้ว · เปิดดูได้อย่างเดียว',{exact:true}).waitFor();
 assert.equal(finishCalls[1].p_expected_missing,8);
 assert.equal(finishCalls[1].p_expected_member_missing,8);
 assert.equal(await p.getByRole('spinbutton').count(),0);
 assert.equal(await p.getByRole('button',{name:/บันทึกคะแนนทุกคน/}).count(),0);
 assert.equal(await p.getByRole('button',{name:/เปลี่ยน Course/}).count(),0);
 await p.getByRole('button',{name:/สกอร์การ์ด ▼/}).click();
 await p.getByText('เพื่อน (Guest)',{exact:true}).first().waitFor();
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await p.getByRole('button',{name:/กลับหน้าเริ่มออกรอบ/}).click();
 await p.getByText('ไม่มีรอบที่ยังไม่จบ',{exact:true}).waitFor();
 await p.getByRole('button',{name:'ประวัติรอบ',exact:true}).click();
 await p.locator('p').filter({hasText:/^ซ้อมจบรอบ$/}).waitFor();
 assert.equal(await p.getByRole('button',{name:'ลบรอบ',exact:true}).count(),0);
 await p.getByRole('searchbox').fill('ไม่พบ');await p.getByText('ไม่พบรอบที่ตรงกับคำค้น',{exact:true}).waitFor();
 await p.getByRole('searchbox').fill('ซ้อม');await p.locator('p').filter({hasText:/^ซ้อมจบรอบ$/}).waitFor();
 console.log('PASS: 320px personal guest, unsaved score warning, close confirmation, read-only archive, history search and no delete');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
