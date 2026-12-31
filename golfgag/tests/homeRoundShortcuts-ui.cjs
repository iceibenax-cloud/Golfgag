const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const binary=require('@sparticuz/chromium').default;
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
 try {
 const page=await browser.newPage({viewport:{width:320,height:700}});
 let many=false;let secondPageSeen=false;
 let groups=[{id:"g1",group_name:"Fairway 67"},{id:"g2",group_name:"Sunday Golf"}];
 const member={id:"m1",user_id:"u1",member_id:1,role:"owner",joined_at:"2026-12-01"};
 const groupRound={id:"resume",group_id:"g1",round_name:"รอบล่าสุด",course_name:"สนามจำลอง",play_date:"2026-12-30",created_at:"2026-12-30T05:00:00Z",closed_at:null,round_type:"group",created_by:"u1",hole_count:9,course_revision:0,golf_course_id:"course"};
 const personal={id:"personal",round_name:"รอบส่วนตัว",course_name:"สนามเดิม",play_date:"2026-12-29",created_at:"2026-12-29T02:00:00Z",closed_at:null,hole_count:9};
 const user={id:"u1",aud:"authenticated",email:"fixture@example.invalid",user_metadata:{},app_metadata:{}};
 const token=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
 const expires_at=Math.floor(Date.now()/1000)+3600;
 const session={access_token:token({alg:"HS256"})+"."+token({sub:"u1",exp:expires_at,aud:"authenticated"})+".stub",refresh_token:"mock",expires_at,user};
 await page.addInitScript(s=>localStorage.setItem("sb-local-fixture-auth-token",JSON.stringify(s)),session);
 const rosterCalls=[];let groupFilterSeen=false;
 await page.route("https://local-fixture.supabase.co/**",async route=>{
   const req=route.request(),url=new URL(req.url()),table=url.pathname.split("/").at(-1),method=req.method();
   const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-expose-headers":"content-range"};
   if(method==="OPTIONS")return route.fulfill({status:204,headers});
   let json;
   switch(table){
    case "user":json=user;break;
    case "get_golf_experience":json={me:{exp:51},members:[]};break;
    case "golf_group_members":
     json=url.searchParams.get("user_id")==="eq.u1"?groups.map(g=>({group_id:g.id,golf_groups:g})):[member];break;
    case "golf_groups": {
     const groupId=url.searchParams.get("id")?.slice(3)||"g1";
     json={id:groupId,group_name:groups.find(g=>g.id===groupId)?.group_name||"Fairway 67",owner_id:"u1",group_no:1,invite_code:"ABC123"};break;
    }
    case "golf_rounds":
     if(method==="POST"){
       json={id:"new-round",...req.postDataJSON(),created_at:"2026-12-31T04:00:00Z"};
     }else if(url.searchParams.has("golf_round_players.user_id")){
       groupFilterSeen=url.searchParams.get("golf_round_players.user_id")==="eq.u1" && url.searchParams.get("closed_at")==="is.null";
       const all=groups.some(g=>g.id==="g1")?[groupRound,...(many?Array.from({length:54},(_,i)=>({...groupRound,id:`old-${i+1}`,round_name:`รอบที่ ${i+1}`,play_date:"2026-12-29",created_at:`2026-12-29T${String(23-Math.floor(i/3)).padStart(2,"0")}:00:00Z`})):[])]:[];
       const offset=Number(url.searchParams.get("offset")||0), limit=Number(url.searchParams.get("limit")||all.length);
       if(offset>=50)secondPageSeen=true;
       json=all.slice(offset,offset+limit);
     }else if(url.searchParams.has("id")){
       json=[{...groupRound,id:url.searchParams.get("id").slice(3)}];
     }else json=[];
     headers["content-range"]=Array.isArray(json)&&json.length?"0-0/1":"*/0";break;
    case "casual_rounds":json=[personal];break;
    case "get_group_player_names":json=[{user_id:"u1",nickname:"ไอซ์",full_name:"ชื่อจริง"}];break;
    case "golf_courses":json=[{id:"course",course_name:"สนามจำลอง",province:"กรุงเทพ"}];break;
    case "golf_course_layouts":json=[{id:"layout",golf_course_id:"course",layout_name:"Front",hole_count:9,hole_pars:Array(9).fill(4)}];break;
    case "golf_round_layouts":json=method==="POST"?null:[{play_order:1,golf_course_layouts:{id:"layout",layout_name:"Front",hole_count:9,hole_pars:Array(9).fill(4)}}];break;
    case "golf_round_players":json=method==="POST"?null:[{id:"p1",user_id:"u1",guest_name:null}];break;
    case "golf_round_scores":json=[];break;
    case "manage_group_round_roster":rosterCalls.push(req.postDataJSON());json=null;break;
    default:json=[];
   }
   await route.fulfill({json,headers});
 });
 const base="http://127.0.0.1:3170";
 await page.goto(base);
 await page.getByRole("button",{name:"เล่นต่อ",exact:true}).waitFor({timeout:20000});
 assert.ok(groupFilterSeen);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 if(process.env.SHORTCUT_SCREENSHOT)await page.screenshot({path:process.env.SHORTCUT_SCREENSHOT,fullPage:true});
 await page.getByRole("button",{name:"เล่นต่อ",exact:true}).click();
 await page.getByRole("dialog").getByText(/มี 2 รอบ/).waitFor();
 assert.equal(new URL(page.url()).pathname,"/");
 await page.getByRole("dialog").getByText("รอบส่วนตัว",{exact:true}).waitFor();
 await page.getByRole("dialog").getByText("เป็นก๊วน",{exact:false}).waitFor();
 await page.getByRole("dialog").getByRole("button",{name:"ปิด",exact:true}).click();
 await page.getByRole("button",{name:/เป็นก๊วน/}).click();
 await page.getByRole("dialog").getByText("เลือกก๊วนที่จะออกรอบ",{exact:true}).waitFor();
 await page.getByRole("dialog").getByText("Sunday Golf",{exact:false}).click();
 await page.getByRole("dialog").getByRole("button",{name:"สร้างรอบก๊วน",exact:true}).click();
 await page.getByRole("heading",{name:"สร้างรอบก๊วน",exact:true}).waitFor({timeout:15000});
 assert.ok(new URL(page.url()).pathname.endsWith("/group/g2"));
 assert.equal(await page.getByRole("button",{name:"คนเดียว",exact:false}).count(),0);
 await page.getByRole("textbox",{name:"ชื่อ Guest"}).fill("เพื่อน Guest");
 await page.getByRole("button",{name:"+ เพิ่ม Guest",exact:true}).click();
 await page.getByPlaceholder("พิมพ์ชื่อสนามอย่างน้อย 2 ตัวอักษร...").fill("สนาม");
 await page.getByRole("button",{name:/สนามจำลอง/}).click();
 await page.getByRole("button",{name:/Front \(9\)/}).click();
 await page.getByRole("button",{name:"สร้างรอบ",exact:true}).click();
 await page.waitForURL("**/group/g2/round/new-round",{timeout:15000});
 assert.equal(rosterCalls.length,1);
 assert.deepEqual(rosterCalls[0].p_new_guest_names,["เพื่อน Guest"]);
 groups=[{id:"g1",group_name:"Fairway 67"}];
 await page.goto(base);
 await page.getByRole("button",{name:"เล่นต่อ",exact:true}).click({timeout:15000});
 await page.getByRole("dialog").getByRole("button",{name:"เล่นต่อ รอบล่าสุด",exact:true}).click({timeout:15000});
 await page.waitForURL("**/group/g1/round/resume");
 many=true;
 await page.goto(base);
 await page.getByRole("button",{name:"เล่นต่อ",exact:true}).click({timeout:15000});
 await page.getByRole("dialog").getByText(/มี 56 รอบ/).waitFor({timeout:15000});
 assert.ok(secondPageSeen);
 await page.getByRole("dialog").getByRole("button",{name:"เล่นต่อ รอบที่ 54",exact:true}).click();
 await page.waitForURL("**/group/g1/round/old-54");
 many=false;
 await page.goto(base);
 await page.getByRole("button",{name:/เป็นก๊วน/}).click({timeout:15000});
 await page.getByRole("heading",{name:"สร้างรอบก๊วน",exact:true}).waitFor({timeout:15000});
 assert.ok(new URL(page.url()).pathname.endsWith("/group/g1"));
 assert.equal(await page.getByRole("dialog").count(),0);
 groups=[];
 await page.goto(base);
 await page.getByRole("button",{name:/เป็นก๊วน/}).click({timeout:15000});
 await page.getByText("คุณยังไม่ได้เข้าก๊วน",{exact:false}).waitFor();
 await page.getByRole("button",{name:"ไปก๊วนของฉัน",exact:true}).click();
 await page.waitForURL("**/group");
 await page.goto(base);
 await page.getByRole("button",{name:/ส่วนตัว/}).click();
 await page.waitForURL("**/start-round");
 console.log("PASS mobile 320px, popup before resume, all 56 open rounds via two pages, select older round, member-filtered resume, multi-group chooser/quick create with guest and auto scorecard, single group skip, no-group route, personal route");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
