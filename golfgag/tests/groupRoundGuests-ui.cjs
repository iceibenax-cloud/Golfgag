const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const binary = require('@sparticuz/chromium').default;
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try{
 const p=await browser.newPage({viewport:{width:320,height:700}});
 const round={id:'fixture',group_id:'g',created_by:'u1',round_name:'รอบจำลอง',course_name:'สนามจำลอง',play_date:'2026-12-31',hole_count:9,round_type:'group',course_revision:1,closed_at:null,golf_course_id:'course'};
 const members=[{user_id:'u1',nickname:'ไอซ์',full_name:'ชื่อจริง'},{user_id:'u2',nickname:'เพื่อนสมาชิก',full_name:null}];
 let players=[{id:'p1',user_id:'u1',guest_name:null}];
 let scores=[], rosterCalls=[], saveCalls=[];
 const token=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const user={id:'u1',aud:'authenticated',email:'fixture@example.invalid',user_metadata:{},app_metadata:{}};
 const expires_at=Math.floor(Date.now()/1000)+3600;
 const session={access_token:token({alg:'HS256'})+'.'+token({sub:'u1',exp:expires_at,aud:'authenticated'})+'.stub',refresh_token:'mock',expires_at,user};
 await p.addInitScript(s=>localStorage.setItem('sb-local-fixture-auth-token',JSON.stringify(s)),session);
 await p.route('https://local-fixture.supabase.co/**',async route=>{
  const req=route.request(), url=new URL(req.url()), table=url.pathname.split('/').at(-1);
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
  let json;
  switch(table){
   case 'user':json=user;break;
   case 'golf_rounds':json=[round];break;
   case 'golf_groups':json=[{owner_id:'u1'}];break;
   case 'golf_round_players':json=players;break;
   case 'golf_group_members':json=members;break;
   case 'get_group_player_names':json=members;break;
   case 'golf_round_layouts':json=[{play_order:1,golf_course_layouts:{id:'par',layout_name:'Front',hole_count:9,hole_pars:Array(9).fill(4)}}];break;
   case 'golf_round_scores':json=scores;break;
   case 'manage_group_round_roster': {
    const body=req.postDataJSON();rosterCalls.push(body);
    players=players.filter(x=>x.user_id?body.p_user_ids.includes(x.user_id):!body.p_remove_guest_ids.includes(x.id));
    for(const uid of body.p_user_ids) if(!players.some(x=>x.user_id===uid)) players.push({id:'p'+uid,user_id:uid,guest_name:null});
    for(const name of body.p_new_guest_names)players.push({id:'guest'+name,user_id:null,guest_name:name});
    json=null;break;
   }
   case 'save_round_scores_checked':{const body=req.postDataJSON();saveCalls.push(body);scores=body.p_scores;json=null;break;}
   default: json=[];
  }
  await route.fulfill({json,headers});
 });
 await p.goto('http://127.0.0.1:3168/group/g/round/fixture');
 await p.getByRole('button',{name:/จัดการผู้เล่น/}).click({timeout:15000});
 await p.getByRole('textbox',{name:'ชื่อ Guest'}).fill('แขกทดสอบ');
 await p.getByRole('button',{name:'+ เพิ่ม Guest',exact:true}).click();
 assert.equal(await p.getByText('เลือกทั้งหมด 2 คน',{exact:true}).count(),1);
 await p.getByRole('button',{name:'บันทึก',exact:true}).click();
 await p.getByText('แขกทดสอบ (Guest)',{exact:true}).first().waitFor();
 assert.deepEqual(rosterCalls[0].p_new_guest_names,['แขกทดสอบ']);
 assert.deepEqual(rosterCalls[0].p_user_ids,['u1']);
 await p.getByText('แขกทดสอบ (Guest)',{exact:true}).first().locator('../..').getByRole('spinbutton').fill('4');
 await p.getByRole('button',{name:/บันทึกคะแนนทุกคน/}).click();
 await p.getByText(/บันทึกคะแนนเรียบร้อยแล้ว/).waitFor();
 assert.ok(saveCalls[0].p_scores.some(x=>x.player_id==='guestแขกทดสอบ'&&x.strokes===4));
 await p.getByRole('button',{name:/สกอร์การ์ด ▼/}).click();
 await p.getByText('แขกทดสอบ (Guest)',{exact:true}).first().waitFor();
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 // Existing guest is maintained when a member is added via the roster.
 await p.getByRole('button',{name:/จัดการผู้เล่น/}).click();
 await p.getByText('เพื่อนสมาชิก',{exact:true}).click();
 await p.getByRole('button',{name:'บันทึก',exact:true}).click();
 await p.getByRole('button',{name:/จัดการผู้เล่น/}).waitFor();
 assert.deepEqual(rosterCalls[1].p_remove_guest_ids,[]);
 assert.ok(players.some(x=>x.guest_name==='แขกทดสอบ'));
 await p.getByRole('button',{name:/จัดการผู้เล่น/}).click();
 await p.getByRole('checkbox',{name:'เก็บ แขกทดสอบ ในรอบ'}).uncheck();
 p.once('dialog',d=>d.accept());
 await p.getByRole('button',{name:'บันทึก',exact:true}).click();
 await p.waitForFunction(()=>!document.body.innerText.includes('แขกทดสอบ (Guest)'));
 assert.equal(rosterCalls[2].p_confirm_delete,true);
 assert.deepEqual(rosterCalls[2].p_remove_guest_ids,['guestแขกทดสอบ']);
 console.log('PASS: mobile 320px add guest, save guest strokes, displayed in card, no page overflow, save member preserves guest, explicit confirmed guest removal');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
