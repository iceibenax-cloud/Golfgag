import assert from "node:assert/strict";
import test from "node:test";
import { settleBestTeamRound } from "../src/lib/bestTeamRound.ts";

const hole = { number: 1, par: 4 };
function inputs(cards, number = 1) {
  const scores = {};
  const teams = cards.map((team, i) => team.map((n,j) => {
    const id = i + "_" + j;
    if (n !== null) scores[id + "-" + number] = String(n);
    return id;
  }));
  return { teams, scores };
}

function row(cards, best = 1, payout = 0, unitSatang = 2000, par = 4) {
  const { teams, scores } = inputs(cards);
  return settleBestTeamRound(teams, [{...hole, par}], scores, { best,payout,unitSatang })[0];
}

test("Best 1, 2 and 3 compare corresponding best positions across all three team pairs", () => {
  const cards = [[4,8,9],[5,6,7],[6,7,8]];
  assert.deepEqual(row(cards,1).points,[2,1,0]);
  assert.deepEqual(row(cards,2).points,[2,3,1]);
  assert.deepEqual(row(cards,3).points,[2,5,2]);
  assert.deepEqual(row([[9,4,8],[7,6,5],[8,6,7]],3), row(cards,3));
});

test("team order is based on weighted wins; birdie 2, eagle 3, albatross 4, HIO 10 without stacking", () => {
  assert.deepEqual(row([[3],[4],[5]]).points,[4,1,0]);
  assert.deepEqual(row([[2],[3],[4]]).points,[6,2,0]);
  assert.deepEqual(row([[1],[2],[3]],1,0,2000,3).points,[20,2,0]);
  assert.deepEqual(row([[1],[2],[3]]).points,[20,3,0]);
  assert.deepEqual(row([[1],[1],[2]]).points,[10,10,0]);
  assert.deepEqual(row([[3,7],[4,5],[4,6]],2).points,[4,2,1]);
});

test("all payout choices assign units each hole independently; money is optional", () => {
  const cards=[[4],[5],[6]];
  assert.deepEqual(row(cards,1,0).satang,[2000,0,-2000]);
  assert.deepEqual(row(cards,1,1).satang,[4000,-2000,-2000]);
  assert.deepEqual(row(cards,1,2).satang,[4000,-1000,-3000]);
  assert.equal(row(cards,1,2,null).satang,null);
  const {teams,scores}=inputs(cards);
  const round=settleBestTeamRound(teams,[{number:2,par:4},hole],{...scores,...inputs([[6],[4],[5]],2).scores},{best:1,payout:2,unitSatang:3000});
  assert.deepEqual(round.map(r=>r.satang),[[6000,-1500,-4500],[-4500,6000,-1500]]);
});

test("ranking ties share ranking slots; all equal voids; no recalculation with incomplete scores", () => {
  assert.deepEqual(row([[4],[4],[5]],1,2).units,[0.75,0.75,-1.5]);
  assert.deepEqual(row([[4],[5],[5]],1,2).units,[2,-1,-1]);
  assert.deepEqual(row([[4],[4],[5]],1,2,1001).satang,[750,750,-1500]);
  assert.equal(row([[4],[4],[4]],1,2).status,"void");
  assert.equal(row([[4,5],[4,null],[5,6]]).status,"incomplete");
});

test("no duplicate players, excess Best slots or invalid currencies", () => {
  const {teams,scores}=inputs([[4],[5],[6]]);
  for (const [roster,best,rate] of [[teams,2,2000],[[teams[0],teams[0],teams[1]],1,2000],[teams.slice(0,1),1,2000],[teams,1,NaN],[teams,1,-1]]) {
    assert.deepEqual(settleBestTeamRound(roster,[hole],scores,{best,payout:0,unitSatang:rate}),[]);
  }
});

test("every three-team score combination keeps satang balanced and treats tied teams equally", () => {
  for(let a=1;a<=7;a++) for(let b=1;b<=7;b++) for(let c=1;c<=7;c++) for(let payout=0;payout<3;payout++) {
    const d=row([[a],[b],[c]],1,payout,2001);
    assert.equal(d.units.reduce((a,b)=>a+b),0);
    assert.equal(d.satang.reduce((a,b)=>a+b),0);
    assert.ok(d.satang.every(Number.isSafeInteger));
    for(let i=0;i<3;i++) for(let j=i+1;j<3;j++) if(d.points[i]===d.points[j]) assert.equal(d.satang[i],d.satang[j]);
  }
});

test("two teams compare Best 1/2/3 head-to-head and settle each hole at +1/-1", () => {
  const cards = [[3,5,9], [4,5,6]];
  assert.deepEqual(row(cards,1).points,[2,0]);
  assert.deepEqual(row(cards,2).points,[2,0]);
  assert.deepEqual(row(cards,3).points,[2,1]);
  assert.deepEqual(row(cards,3,2,2530).satang,[2530,-2530]);
  assert.deepEqual(row([[4,8],[5,6]],2).points,[1,1]);
  assert.equal(row([[4,8],[5,6]],2).status,"void");
  assert.deepEqual(row([[4,8],[5,6]],2).satang,[0,0]);
  assert.deepEqual(row([[2],[1]],1).points,[0,10]);
  assert.deepEqual(row([[2],[1]],1).satang,[-2000,2000]);
  assert.equal(row([[3,null],[4,5]],1).status,"incomplete");
});

test("person settlement applies each win multiplier to the two paired players, not the hole", () => {
  const {teams,scores}=inputs([[1,5,7],[3,4,7]]);
  const [match]=settleBestTeamRound(teams,[hole],scores,{best:3,payout:0,unitSatang:3000,settlement:"person"});
  assert.deepEqual(match.pairs,[{left:"0_0",right:"1_0",units:10},{left:"0_1",right:"1_1",units:-1},{left:"0_2",right:"1_2",units:0}]);
  assert.deepEqual(match.units,[9,-9]);
  assert.deepEqual(match.satang,[27000,-27000]);
  const {teams: tiedTeams,scores: tiedScores}=inputs([[4,8],[5,6]]);
  const opts={best:2,payout:0,unitSatang:2000};
  assert.equal(settleBestTeamRound(tiedTeams,[hole],tiedScores,{...opts,settlement:"person"})[0].status,"settled");
  assert.equal(settleBestTeamRound(tiedTeams,[hole],tiedScores,{...opts,settlement:"hole"})[0].status,"void");
  const even=settleBestTeamRound(tiedTeams,[hole],tiedScores,{...opts,settlement:"person"})[0];
  assert.deepEqual(even.units,[0,0]);
  assert.deepEqual(even.pairs.map((x)=>x.units),[1,-1]);
});

test("optional turbo doubles each winning pair on the configured holes only", () => {
  const cards = [[3,6], [4,5]];
  const { teams } = inputs(cards, 9);
  const holes = [8,9,18].map(number => ({ number, par: 4 }));
  const scores = Object.assign({}, ...holes.map(({number}) => inputs(cards,number).scores));
  const opts = { best:2, payout:0, unitSatang:2000, settlement:"person", turboHoles:[9,18] };
  const rows = settleBestTeamRound(teams, holes, scores, opts);
  assert.deepEqual(rows.map(r=>r.points), [[2,1],[4,2],[4,2]]);
  assert.deepEqual(rows.map(r=>r.pairs.map(p=>p.units)), [[2,-1],[4,-2],[4,-2]]);
  assert.deepEqual(rows.map(r=>r.satang), [[2000,-2000],[4000,-4000],[4000,-4000]]);
  assert.deepEqual(rows[1].bonuses, [{playerId:"0_0",multiplier:2}]);
});

test("team mode can stack the winning team's best scoring bonus with turbo without changing ranking", () => {
  const { teams, scores } = inputs([[2,6], [3,5]], 9);
  const holes = [{ number:9,par:4 }];
  const opts = { best:2,payout:0,unitSatang:2000,turboHoles:[9] };
  const [ordinary] = settleBestTeamRound(teams,holes,scores,opts);
  const [bonus] = settleBestTeamRound(teams,holes,scores,{...opts,applyTeamBonus:true});
  assert.deepEqual(ordinary.points,[6,2]);
  assert.deepEqual(bonus.points,ordinary.points);
  assert.deepEqual(ordinary.satang,[4000,-4000]);
  assert.deepEqual(bonus.satang,[12000,-12000]);
  const ace = inputs([[1],[2]],9);
  const [aceRow] = settleBestTeamRound(ace.teams,holes,ace.scores,{...opts,best:1,applyTeamBonus:true});
  assert.equal(aceRow.teamBonusMultiplier,10);
  assert.deepEqual(aceRow.satang,[40000,-40000]);
});

test("three-team turbos and scoring bonuses preserve shared tied payouts and balanced totals", () => {
  const holes = [{number:9,par:4}];
  const opts = {best:1, payout:2,unitSatang:1001,turboHoles:[9],applyTeamBonus:true};
  const tied = inputs([[3],[3],[5]],9);
  const [tieRow]=settleBestTeamRound(tied.teams,holes,tied.scores,opts);
  assert.deepEqual(tieRow.points,[4,4,0]);
  assert.deepEqual(tieRow.satang,[3003,3003,-6006]);
  for (let a=1; a<=7; a++) for (let b=1;b<=7;b++) for (let c=1;c<=7;c++) {
    const { teams, scores } = inputs([[a],[b],[c]],9);
    const [result] = settleBestTeamRound(teams,holes,scores,opts);
    assert.equal(result.satang.reduce((sum,n)=>sum+n,0),0);
  }
  for (const [status, cards] of [["void",[[3],[3],[3]]],["incomplete",[[3],[null],[5]]]]) {
    const { teams, scores } = inputs(cards,9);
    const [result] = settleBestTeamRound(teams,holes,scores,opts);
    assert.equal(result.status,status);
    assert.deepEqual(result.satang,[0,0,0]);
  }
});

test("albatross wins at four, hole-in-one overrides albatross, and both can stack with turbo", () => {
  for (const [cards,par,points,label] of [
    [[[2],[4]],5,8,4],
    [[[1],[3]],4,20,10],
  ]) {
    const {teams,scores}=inputs(cards,9);
    const [result]=settleBestTeamRound(teams,[{number:9,par}],scores,{
      best:1,payout:0,unitSatang:2000,settlement:"person",turboHoles:[9],
    });
    assert.deepEqual(result.points,[points,0]);
    assert.deepEqual(result.bonuses,[{playerId:"0_0",multiplier:label}]);
    assert.deepEqual(result.satang,[points*2000,-points*2000]);
  }
});

test("uneven Best is opt-in and requires each team to fill every selected Best slot", () => {
  const {teams,scores}=inputs([[4,6,8],[5,7]]);
  const opts={best:2,payout:0,unitSatang:2000};
  assert.deepEqual(settleBestTeamRound(teams,[hole],scores,opts),[]);
  assert.deepEqual(settleBestTeamRound(teams,[hole],scores,{...opts,best:3,allowUnevenTeams:true}),[]);
  assert.deepEqual(settleBestTeamRound([teams[0],[]],[hole],scores,{...opts,best:1,allowUnevenTeams:true}),[]);
});

test("uneven two-team Best reselects players every hole and leaves unmatched players out of payment", () => {
  const {teams,scores}=inputs([[3,5,8],[4,6]]);
  const scores9=inputs([[8,5,3],[4,6]],9).scores;
  const holes=[hole,{number:9,par:4}];
  const opts={best:2,payout:0,unitSatang:2000,allowUnevenTeams:true,turboHoles:[9]};
  const rows=settleBestTeamRound(teams,holes,{...scores,...scores9},{...opts,settlement:"person"});
  assert.deepEqual(rows.map(x=>x.pairs.map(p=>[p.left,p.right,p.units])),[
    [["0_0","1_0",2],["0_1","1_1",1]],
    [["0_2","1_0",4],["0_1","1_1",2]],
  ]);
  assert.deepEqual(rows.map(x=>x.satang),[[6000,-6000],[12000,-12000]]);
  assert.deepEqual(settleBestTeamRound(teams,holes,{...scores,...scores9},{...opts,applyTeamBonus:true}).map(x=>x.satang),[[4000,-4000],[8000,-8000]]);
  assert.equal(settleBestTeamRound(teams,[hole],{...scores,"0_2-1":""},opts)[0].status,"incomplete");
});

test("uneven three-team Best uses the same number of slots for every matchup and balances payouts", () => {
  const {teams,scores}=inputs([[4,5,6,7],[5,6,7],[6,7,8,9,10]]);
  const [result]=settleBestTeamRound(teams,[hole],scores,{best:3,payout:2,unitSatang:2001,allowUnevenTeams:true});
  assert.deepEqual(result.points,[6,3,0]);
  assert.deepEqual(result.units,[2,-0.5,-1.5]);
  assert.equal(result.satang.reduce((a,b)=>a+b),0);
});
