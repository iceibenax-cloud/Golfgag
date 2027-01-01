export const MAX_PLAYERS = 200;
export const MAX_TEAMS = 12;
export const MAX_INPUT_LENGTH = 12000;

export function parseNames(value: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  if (value.length > MAX_INPUT_LENGTH) throw new Error("รายชื่อยาวเกินไป");
  for (const line of value.split(/\r\n|\n|\r/)) {
    const name = line.trim().replace(/\s+/g, " ").normalize("NFC");
    if (!name) continue;
    if (name.length > 60) throw new Error("แต่ละชื่อใส่ได้ไม่เกิน 60 ตัวอักษร");
    const key = name.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`มีชื่อซ้ำ: ${name} ถ้าเป็นคนละคน ให้ใส่นามสกุลหรือหมายเลขต่อท้าย`);
    }
    seen.add(key);
    names.push(name);
    if (names.length > MAX_PLAYERS) throw new Error(`ใส่รายชื่อได้ไม่เกิน ${MAX_PLAYERS} คน`);
  }
  if (names.length < 2) throw new Error("ใส่รายชื่ออย่างน้อย 2 คน");
  return names;
}

// Rejection sampling avoids giving some entries a higher chance.
export function randomIndex(max: number, random = globalThis.crypto): number {
  if (!Number.isInteger(max) || max < 1 || max > 2 ** 32) throw new RangeError("Invalid draw size");
  const value = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % max);
  do {
    random.getRandomValues(value);
  } while (value[0] >= limit);
  return value[0] % max;
}

export function drawOne(names: readonly string[], pick = randomIndex) {
  if (!names.length) return null;
  const index = pick(names.length);
  return {
    winner: names[index],
    remaining: [...names.slice(0, index), ...names.slice(index + 1)],
  };
}

export type GrandPrizeEligibility = "everyone" | "not-yet-won";

export function grandPrizePool(
  remaining: readonly string[],
  regularWinners: readonly string[],
  eligibility: GrandPrizeEligibility,
): readonly string[] {
  // These lists are a partition of the original, validated roster.
  return eligibility === "everyone" ? [...regularWinners, ...remaining] : remaining;
}

export function splitTeams(names: readonly string[], count: number, pick = randomIndex): string[][] {
  if (!Number.isInteger(count) || count < 2 || count > Math.min(names.length, MAX_TEAMS)) {
    throw new Error(`เลือกจำนวนทีมตั้งแต่ 2 ถึง ${Math.min(names.length, MAX_TEAMS)} ทีม`);
  }
  const shuffled = [...names];
  for (let last = shuffled.length - 1; last > 0; last--) {
    const index = pick(last + 1);
    [shuffled[last], shuffled[index]] = [shuffled[index], shuffled[last]];
  }
  const teams: string[][] = Array.from({ length: count }, () => []);
  shuffled.forEach((name, index) => teams[index % count].push(name));
  return teams;
}


export type TeamPlayer = { id: string; name: string; handicap: number | null };
export type TeamMode = "random" | "balanced";
export const teamName = (index: number) => `ทีม ${String.fromCharCode(65 + index)}`;
export function autoSizes(players: number, count: number) {
  if (!Number.isInteger(count) || count < 2 || count > MAX_TEAMS || players < count || players > MAX_PLAYERS) return [];
  return Array.from({length: count}, (_, i) => Math.floor(players/count) + (i < players%count ? 1 : 0));
}
export function parseHandicap(value:string):number|null {
  if (!value.trim()) return null;
  const x=Number(value);
  if (!Number.isFinite(x) || x < -100 || x > 999) throw new Error("Handicap ต้องเป็นตัวเลขระหว่าง -100 ถึง 999");
  return Math.round(x*10)/10;
}
export function average(team:readonly TeamPlayer[]):number|null {
  if (!team.length || team.some(p=>p.handicap==null || !Number.isFinite(p.handicap))) return null;
  return team.reduce((sum,p)=>sum+p.handicap!,0)/team.length;
}
export function spread(teams:readonly TeamPlayer[][]):number|null {
  const avgs=teams.map(average);
  if (!avgs.length || avgs.some(v=>v==null)) return null;
  return Math.max(...avgs as number[])-Math.min(...avgs as number[]);
}
function shuffle<T>(arr:readonly T[],pick:(n:number)=>number) {
  const out=[...arr];
  for(let i=out.length-1;i>0;i--){const j=pick(i+1);[out[i],out[j]]=[out[j],out[i]];}
  return out;
}
function cost(sums:number[],sizes:readonly number[],target:number):[number,number] {
  const means=sums.map((s,i)=>s/sizes[i]);
  return [Math.max(...means)-Math.min(...means),means.reduce((s,v)=>s+(v-target)**2,0)];
}
function better(a:[number,number],b:[number,number]) {
  return a[0]<b[0]-1e-8 || (Math.abs(a[0]-b[0])<1e-8 && a[1]<b[1]-1e-8);
}
// Exact bounded search for small groups plus greedy/random restarts and local
// swaps for bigger groups. Optimize differences in team means, never team sums.
export function divideTeams(players:readonly TeamPlayer[],sizes:readonly number[],mode:TeamMode,previous:readonly TeamPlayer[][]=[],locked:readonly boolean[]=[],pick=randomIndex):TeamPlayer[][] {
  if(players.length<2||players.length>MAX_PLAYERS||sizes.length<2||sizes.length>MAX_TEAMS||
     sizes.some(n=>!Number.isInteger(n)||n<1)||sizes.reduce((a,b)=>a+b,0)!==players.length)
    throw new Error("จำนวนคนในทุกทีมรวมกันต้องเท่ากับผู้เล่นที่เลือก และแต่ละทีมต้องมีอย่างน้อย 1 คน");
  const byId=new Map(players.map(p=>[p.id,p]));
  if(byId.size!==players.length)throw new Error("รายชื่อผู้เล่นซ้ำ");
  if(mode==="balanced"&&players.some(p=>p.handicap==null||!Number.isFinite(p.handicap)))throw new Error("กรุณาใส่ Handicap ให้ครบทุกคนก่อนแบ่งทีมสมดุล");
  const fixed=new Set<string>();
  const seed=sizes.map((n,i)=>{
    if(!locked[i])return [] as TeamPlayer[];
    if(previous[i]?.length!==n)throw new Error("ปลดล็อกทีมก่อนเปลี่ยนจำนวนผู้เล่น");
    return previous[i].map(p=>{
      const actual=byId.get(p.id);
      if(!actual||fixed.has(p.id))throw new Error("รายชื่อทีมที่ล็อกไว้มีการเปลี่ยนแปลง");
      fixed.add(p.id);return actual;
    });
  });
  const loose=players.filter(p=>!fixed.has(p.id));
  const open=sizes.map((_,i)=>i).filter(i=>!locked[i]);
  const fresh=()=>seed.map(t=>[...t]);
  function fill(order:TeamPlayer[]) {
    const teams=fresh();let n=0;
    for(const i of open)teams[i]=order.slice(n,n+=sizes[i]);
    return teams;
  }
  if(mode==="random")return fill(shuffle(loose,pick));
  if(open.length<=1)return fill(shuffle(loose,pick));
  const value=(p:TeamPlayer)=>p.handicap!;
  const target=players.reduce((a,p)=>a+value(p),0)/players.length;
  const sumsFor=(t:TeamPlayer[][])=>t.map(team=>team.reduce((a,p)=>a+value(p),0));
  let best=fill(shuffle(loose,pick)), bestCost=cost(sumsFor(best),sizes,target);
  const consider=(teams:TeamPlayer[][])=>{
    const c=cost(sumsFor(teams),sizes,target);
    if(better(c,bestCost)){bestCost=c;best=teams.map(t=>[...t]);}
  };
  // Balanced greedy placement by deviation from desired remaining average.
  for(let trial=0;trial<Math.min(24,Math.max(5,Math.floor(3200/players.length)));trial++){
    const order=shuffle(loose,pick).sort((a,b)=>trial%3===0?value(b)-value(a):trial%3===1?value(a)-value(b):0);
    const teams=fresh(), sums=sumsFor(teams);
    for(const player of order){
      const available=open.filter(i=>teams[i].length<sizes[i]);
      let chosen=available[0],score=Infinity;
      for(const i of available){
        const projected=(sums[i]+value(player)+(sizes[i]-teams[i].length-1)*target)/sizes[i];
        const delta=Math.abs(projected-target);
        if(delta<score-1e-8){score=delta;chosen=i;}
      }
      teams[chosen].push(player);sums[chosen]+=value(player);
    }
    // Bounded best-improving pair swaps; frozen teams are never touched.
    for(let pass=0;pass<Math.min(30,Math.max(4,Math.floor(1100/players.length)));pass++){
      let current=cost(sums,sizes,target),swap:[number,number,number,number]|null=null;
      for(let ai=0;ai<open.length;ai++)for(let bi=ai+1;bi<open.length;bi++){
        const a=open[ai],b=open[bi];
        for(let x=0;x<teams[a].length;x++)for(let y=0;y<teams[b].length;y++){
          const d=value(teams[b][y])-value(teams[a][x]);if(!d)continue;
          sums[a]+=d;sums[b]-=d;const c=cost(sums,sizes,target);sums[a]-=d;sums[b]+=d;
          if(better(c,current)){current=c;swap=[a,b,x,y];}
        }
      }
      if(!swap)break;
      const [a,b,x,y]=swap,d=value(teams[b][y])-value(teams[a][x]);sums[a]+=d;sums[b]-=d;
      [teams[a][x],teams[b][y]]=[teams[b][y],teams[a][x]];
    }
    consider(teams);
  }
  if(loose.length<=12){
    const order=shuffle(loose,pick).sort((a,b)=>Math.abs(value(b)-target)-Math.abs(value(a)-target));
    const teams=fresh(), sums=sumsFor(teams);
    let nodes=0;
    function search(n:number){
      if(++nodes>150000 || bestCost[0]<1e-8)return;
      if(n===order.length){const c=cost(sums,sizes,target);if(better(c,bestCost)){bestCost=c;best=teams.map(t=>[...t]);}return;}
      const p=order[n];const same=new Set<string>();
      for(const i of open){
        if(teams[i].length>=sizes[i])continue;
        const signature=`${sizes[i]}:${teams[i].length}:${sums[i].toFixed(6)}`;if(same.has(signature))continue;same.add(signature);
        teams[i].push(p);sums[i]+=value(p);search(n+1);sums[i]-=value(p);teams[i].pop();
        if(nodes>150000)break;
      }
    }
    search(0);
  }
  return best;
}
export function swapPlayers(teams:readonly TeamPlayer[][],a:string,b:string,locked:readonly boolean[]) {
  const ta=teams.findIndex(t=>t.some(p=>p.id===a)),tb=teams.findIndex(t=>t.some(p=>p.id===b));
  if(ta<0||tb<0||ta===tb||locked[ta]||locked[tb])throw new Error("เลือกผู้เล่นจากสองทีมที่ไม่ได้ล็อก");
  const next=teams.map(t=>[...t]);const x=next[ta].findIndex(p=>p.id===a),y=next[tb].findIndex(p=>p.id===b);
  [next[ta][x],next[tb][y]]=[next[tb][y],next[ta][x]];return next;
}
export const hcpText=(n:number|null)=>n==null?"–":n.toFixed(1);
export function teamSummary(teams:TeamPlayer[][],mode:TeamMode) {
  return [`Golfgag · ${mode==="random"?"สุ่มทีม":"แบ่งทีมสมดุล HCP"}`,`ส่วนต่าง HCP เฉลี่ย: ${hcpText(spread(teams))}`,...teams.map((t,i)=>
    `${teamName(i)} · ${t.length} คน · HCP เฉลี่ย ${hcpText(average(t))}\n${t.map(p=>`- ${p.name} (HCP ${hcpText(p.handicap)})`).join("\n")}`)].join("\n\n");
}
