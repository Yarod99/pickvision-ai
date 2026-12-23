import test from 'node:test';
import assert from 'node:assert/strict';
import {project,estimate,rankMarkets,backtest,parseCSV,importMatches,netFor,bankStats} from '../assets/engine.mjs';
import {normalizeESPN,normalizeOpenfootball,normalizeOpenLiga,seasonFor} from '../assets/providers.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const mk=(id,date,home,away,hg,ag)=>({source:'csv',league:'Test',id:String(id),date,home,away,hg,ag,status:'finished'});
function sample(){
  return Array.from({length:40},(_,i)=>mk(i,'2025-01-'+String(1+i%20).padStart(2,'0'),i%2?'A':'B',i%2?'B':'A',i%2?2:0,i%2?0:1));
}
test('Poisson normalized and complementary markets',()=>{
  for(const [a,b] of [[0,0],[1.4,1.1],[8,8]]){
    const {p}=project(a,b);near(p.home+p.draw+p.away,1);near(p.over25+p.under25,1);near(p.btts+p.noBtts,1);
    near(p.x2,p.draw+p.away);near(p['1x'],p.draw+p.home);
    Object.values(p).forEach(x=>assert.ok(x>=0&&x<=1+1e-10));
  }
  near(project(0,0).p.draw,1);assert.throws(()=>project(-1,2));assert.throws(()=>project(NaN,1));
});
test('estimation requires sample and excludes future / same-day scores',()=>{
  const m=mk('target','2025-01-21','A','B',5,0), rows=sample();
  assert.equal(estimate(m,rows.slice(0,3)),null);
  const base=estimate(m,rows);assert.ok(base);
  const future=estimate(m,[...rows,m,mk('f','2025-01-22','A','B',99,0)]);
  near(base.home,future.home);near(base.away,future.away);
});
test('quote comparison sorts by EV and excludes invalid odds',()=>{
  const pr=project(1.4,1.1);
  const r=rankMarkets(pr,[{market:'home',odds:2,book:'A'},{market:'home',odds:3,book:'B'},{market:'home',odds:1,book:'C'}]);
  assert.equal(r.length,2);assert.equal(r[0].book,'B');near(r[0].ev,pr.p.home*3-1);
});
test('backtest no fabricated ROI, excludes quotes after kickoff',()=>{
  const rows=sample(), target={...mk('target','2025-01-21T14:00:00Z','A','B',1,0),historicalOdds:{home:2,draw:3,away:4}};
  let r=backtest([...rows,target],{from:'2025-01-21'});
  assert.equal(r.n,1);assert.equal(r.priced,0);assert.equal(r.roi,null);
  r=backtest([...rows,{...target,oddsTime:'2025-01-21T15:00:00Z'}],{from:'2025-01-21'});assert.equal(r.priced,0);
  r=backtest([...rows,{...target,oddsTime:'2025-01-21T13:00:00Z'}],{from:'2025-01-21'});
  assert.equal(r.priced,1);assert.ok(Number.isFinite(r.brier));assert.ok(Number.isFinite(r.roi));
});
test('CSV supports quoted names, blank scores, rejects partial results',()=>{
  assert.equal(parseCSV('a,b\r\n"x,y","a""b"')[0].b,'a"b');
  const h='date,league,home,away,hg,ag\n';
  const m=importMatches(h+'2025-01-01,L,"A, Club",B,0,2\n2025-01-02,L,B,A,,');
  assert.equal(m[0].home,'A, Club');assert.equal(m[0].hg,0);assert.equal(m[1].status,'scheduled');
  assert.throws(()=>importMatches(h+'2025-01-01,L,A,B,1,'));
});
test('bank segregates currencies and handles pending, win, loss, void and cash out',()=>{
  const mk=(currency,status,amount=100,returned=0)=>({currency,status,amount,odds:2,returned});
  const entries=[mk('CRC','pending'),mk('CRC','win'),mk('CRC','loss'),mk('CRC','void'),mk('CRC','cash',100,70),mk('USD','win',10)];
  const a=bankStats(1000,entries,'CRC'),b=bankStats(20,entries,'USD');
  assert.equal(a.net,-30);assert.equal(a.balance,970);assert.equal(a.available,870);assert.equal(a.turnover,300);near(a.roi,-.1);
  assert.equal(b.net,10);assert.equal(b.available,30);assert.equal(netFor({legacy:true,amount:100,net:-13}),-13);
  assert.throws(()=>netFor(mk('CRC','cash',100,-1)));
});
test('ESPN parsing preserves zero goals rejects cancellations and converts explicit odds',()=>{
  const fixture={id:'123',date:'2025-02-01T12:00:00Z',competitions:[{status:{type:{completed:true,state:'post',name:'STATUS_FINAL'}},competitors:[
    {homeAway:'home',team:{displayName:'A'},score:'0'},{homeAway:'away',team:{displayName:'B'},score:{value:2}}],
    odds:[{provider:{name:'Book'},homeTeamOdds:{moneyLine:-200},awayTeamOdds:{moneyLine:180}}]}]};
  let [m]=normalizeESPN({events:[fixture]},'eng.1');assert.equal(m.status,'finished');assert.equal(m.hg,0);assert.equal(m.ag,2);near(m.quotes[0].odds,1.5);
  fixture.competitions[0].status.type.name='STATUS_CANCELED';[m]=normalizeESPN({events:[fixture]},'eng.1');assert.equal(m.status,'other');
});
test('OpenFootball and OpenLigaDB normalization, including missing finals',()=>{
  assert.equal(seasonFor('2026-01-02'),2025);assert.equal(seasonFor('2026-07-01'),2026);
  const [open]=normalizeOpenfootball({matches:[{date:'2025-01-01',team1:'A',team2:'B',score:{ft:[0,0]}}]},'eng.1');assert.equal(open.status,'finished');
  const [m]=normalizeOpenLiga([{matchID:1,matchDateTimeUTC:'2025-01-01T12:00:00Z',team1:{teamName:'A'},team2:{teamName:'B'},matchIsFinished:true,matchResults:[{resultTypeID:1,pointsTeam1:1,pointsTeam2:0},{resultTypeID:2,pointsTeam1:2,pointsTeam2:1}]}],'ger.1');
  assert.equal(m.hg,2);assert.equal(m.ag,1);assert.equal(m.status,'finished');
});
