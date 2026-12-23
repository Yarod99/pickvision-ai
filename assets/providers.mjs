import {day, validGoals, matchKey} from './engine.mjs';
export const LEAGUES=[
 ['all','Todas (ESPN)',''],['crc.1','Costa Rica · Primera División',''],['eng.1','Inglaterra · Premier League','en.1'],
 ['eng.2','Inglaterra · Championship','en.2'],['eng.3','Inglaterra · League One','en.3'],['eng.4','Inglaterra · League Two','en.4'],
 ['esp.1','España · LaLiga','es.1'],['esp.2','España · Segunda','es.2'],['ger.1','Alemania · Bundesliga','de.1','bl1'],
 ['ger.2','Alemania · 2. Bundesliga','de.2','bl2'],['ita.1','Italia · Serie A','it.1'],['ita.2','Italia · Serie B','it.2'],
 ['fra.1','Francia · Ligue 1','fr.1'],['fra.2','Francia · Ligue 2','fr.2'],['por.1','Portugal','pt.1'],
 ['ned.1','Países Bajos','nl.1'],['bel.1','Bélgica','be.1'],['aut.1','Austria','at.1'],
 ['gre.1','Grecia','gr.1'],['sco.1','Escocia','sco.1'],['tur.1','Turquía · Süper Lig','tr.1'],['tur.2','Turquía · Segunda',''],
 ['arg.1','Argentina',''],['bra.1','Brasil',''],['mex.1','México',''],['col.1','Colombia',''],['chi.1','Chile',''],
 ['uru.1','Uruguay',''],['ecu.1','Ecuador',''],['per.1','Perú',''],['par.1','Paraguay',''],['usa.1','Estados Unidos · MLS',''],
 ['jpn.1','Japón',''],['aus.1','Australia',''],['ksa.1','Arabia Saudita',''],['chn.1','China',''],['kor.1','Corea del Sur',''],
 ['uefa.champions','UEFA Champions League',''],['uefa.europa','UEFA Europa League',''],['conmebol.libertadores','Copa Libertadores',''],
 ['conmebol.sudamericana','Copa Sudamericana',''],['fifa.world','Copa Mundial FIFA',''],['concacaf.champions','Concacaf Champions Cup','']
];
const base='https://site.api.espn.com/apis/site/v2/sports/soccer/';
const sourceNames={espn:'ESPN (no oficial)',openfootball:'OpenFootball',openliga:'OpenLigaDB',csv:'CSV importado'};
export const sourceName=s=>sourceNames[s]||s;
export const leagueName=id=>LEAGUES.find(l=>l[0]===id)?.[1]||id;
export const seasonFor=date=>Number(day(date).slice(0,4))-(Number(day(date).slice(5,7))<7?1:0);
const cache=new Map();
export async function fetchJSON(url,{ttl=300000}={}){
  const hit=cache.get(url); if(hit&&Date.now()-hit.time<ttl)return hit.value;
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),15000);
  try{
    const res=await fetch(url,{signal:ctrl.signal,credentials:'omit'});
    if(!res.ok)throw Error('HTTP '+res.status);
    const value=await res.json(); cache.set(url,{value,time:Date.now()});
    if(cache.size>80)cache.delete(cache.keys().next().value);
    return value;
  }catch(e){throw Error(e.name==='AbortError'?'Tiempo de espera agotado':e.message);}
  finally{clearTimeout(timer);}
}
function score(v){if(v===null||v===undefined||v==='')return null;const n=Number(v?.value??v?.displayValue??v);return validGoals(n)?n:null;}
export function normalizeESPN(payload,league){
  if(!Array.isArray(payload?.events))throw Error('Respuesta ESPN no reconocida.');
  return payload.events.flatMap(e=>{
    const c=e.competitions?.[0],h=c?.competitors?.find(t=>t.homeAway==='home'),a=c?.competitors?.find(t=>t.homeAway==='away');
    if(!h||!a||!e.id||!e.date)return [];
    const home=h.team?.displayName||h.team?.name,away=a.team?.displayName||a.team?.name;
    if(!home||!away)return [];
    const state=c.status?.type||e.status?.type||{}, s=state.state;
    const finalName=String(state.name||'').toUpperCase();
    const nonFinal=/CANCEL|POSTPON|ABANDON|SUSPEND|FORFEIT|SHOOTOUT|PENALT|EXTRA_TIME/.test(finalName);
    const hg=score(h.score),ag=score(a.score);
    const finished=state.completed&&!nonFinal&&hg!==null&&ag!==null;
    const idLeague=league==='all'?(e.league?.slug||c.league?.slug||e.league?.abbreviation||'unknown'):league;
    const quotes=[];
    for(const o of c.odds||[]){
      // Only explicit decimal moneyline fields; never infer prices from point spreads.
      const provider=o.provider?.name||'ESPN';
      for(const [market, item] of [['home',o.homeTeamOdds],['draw',o.drawOdds],['away',o.awayTeamOdds]]){
        const d=Number(item?.decimalOdds);
        const american=Number(item?.moneyLine);
        const odds=d>1?d:american>=100?1+american/100:american<=-100?1+100/Math.abs(american):0;
        if(Number.isFinite(odds)&&odds>1)quotes.push({book:provider,market,odds,source:'ESPN'});
      }
    }
    return [{id:String(e.id),source:'espn',league:idLeague,date:e.date,home,away,hg,ag,
      status:finished?'finished':nonFinal?'other':s==='in'?'live':s==='pre'?'scheduled':'other',quotes}];
  });
}
export function normalizeOpenfootball(payload,league){
  if(!Array.isArray(payload?.matches))throw Error('Respuesta OpenFootball no reconocida.');
  return payload.matches.flatMap(m=>{
    if(!m.date||!m.team1||!m.team2)return [];
    const [hg,ag]=m.score?.ft||[null,null];
    return [{source:'openfootball',id:[m.date,m.team1,m.team2].join('|'),league,date:m.date,home:m.team1,away:m.team2,
      hg:validGoals(hg)?hg:null,ag:validGoals(ag)?ag:null,status:validGoals(hg)&&validGoals(ag)?'finished':'scheduled'}];
  });
}
export function normalizeOpenLiga(payload,league){
  if(!Array.isArray(payload))throw Error('Respuesta OpenLigaDB no reconocida.');
  return payload.flatMap(m=>{
    const home=m.team1?.teamName,away=m.team2?.teamName,date=m.matchDateTimeUTC||m.matchDateTime;
    if(!home||!away||!date)return [];
    const final=(m.matchResults||[]).find(r=>r.resultTypeID===2);
    const hg=score(final?.pointsTeam1),ag=score(final?.pointsTeam2);
    return [{source:'openliga',id:String(m.matchID),league,date,home,away,hg,ag,
      status:m.matchIsFinished&&hg!==null&&ag!==null?'finished':m.matchIsFinished?'other':'scheduled'}];
  });
}
async function espn(league,dates){
  return normalizeESPN(await fetchJSON(base+encodeURIComponent(league)+'/scoreboard?dates='+dates+'&limit=1000'),league);
}
async function season(source,league,year){
  const row=LEAGUES.find(l=>l[0]===league);
  if(source==='openfootball'&&row?.[2]){
    const file=year+'-'+String(year+1).slice(-2)+'/'+row[2]+'.json';
    return normalizeOpenfootball(await fetchJSON('https://raw.githubusercontent.com/openfootball/football.json/master/'+file,{ttl:900000}),league);
  }
  if(source==='openliga'&&row?.[3])return normalizeOpenLiga(await fetchJSON('https://api.openligadb.de/getmatchdata/'+row[3]+'/'+year,{ttl:900000}),league);
  throw Error('Esta liga no está disponible en la fuente elegida.');
}
function unique(rows){return [...new Map(rows.map(m=>[matchKey(m),m])).values()];}
export async function fixtures(source,league,date,imported=[]){
  if(source==='csv')return imported.filter(m=>(league==='all'||m.league===league)&&day(m.date)===date);
  if(source==='espn')return espn(league,date.replaceAll('-',''));
  return (await season(source,league,seasonFor(date))).filter(m=>day(m.date)===date);
}
export async function history(source,league,date,imported=[]){
  if(source==='csv')return imported.filter(m=>m.league===league||league==='all');
  if(source==='espn'){
    if(league==='all'||league==='unknown'||!LEAGUES.some(x=>x[0]===league))throw Error('Selecciona una competición ESPN específica para obtener historial.');
    const end=new Date(date+'T12:00:00Z'), start=new Date(end);start.setUTCDate(start.getUTCDate()-180);
    const fmt=d=>d.toISOString().slice(0,10).replaceAll('-','');
    return espn(league,fmt(start)+'-'+fmt(end));
  }
  const y=seasonFor(date), results=await Promise.allSettled([season(source,league,y-1),season(source,league,y)]);
  const ok=results.filter(r=>r.status==='fulfilled');
  if(!ok.length)throw Error(results[0].reason?.message||'Historial no disponible');
  return unique(ok.flatMap(r=>r.value));
}
export async function historicalSeason(source,league,year,imported=[]){
  if(source==='csv')return imported.filter(m=>league==='all'||m.league===league);
  if(source==='espn'){
    if(league==='all')throw Error('Elige una competición específica.');
    // Backtest the calendar year, with the preceding 6 months as warm-up.
    const ranges=[[(year-1)+'0701',(year-1)+'1231'],[year+'0101',year+'0630'],[year+'0701',year+'1231']];
    const all=await Promise.all(ranges.map(([a,b])=>espn(league,a+'-'+b)));
    return unique(all.flat());
  }
  // Season and previous season for training; explicit error on missing evaluation season.
  const now=await season(source,league,year);
  let previous=[];try{previous=await season(source,league,year-1);}catch{}
  return unique([...previous,...now]);
}
