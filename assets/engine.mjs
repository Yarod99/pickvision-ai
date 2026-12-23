// Pure statistical and accounting functions. No network or browser dependencies.
export const MARKETS = {
  home:'Local', draw:'Empate', away:'Visitante', over15:'Más de 1.5',
  over25:'Más de 2.5', under25:'Menos de 2.5', btts:'Ambos anotan',
  noBtts:'Ambos no anotan', x2:'Empate o visitante', '1x':'Local o empate'
};
export const percent = n => Number.isFinite(n) ? (n*100).toFixed(1)+'%' : '—';
export const validOdds = n => Number.isFinite(n) && n>1 && n<=1000;
export const validGoals = n => Number.isInteger(n) && n>=0 && n<=99;
export const day = value => String(value || '').slice(0,10);
export const finished = m => m.status==='finished' && validGoals(m.hg) && validGoals(m.ag);
export const outcome = m => m.hg>m.ag?'home':m.hg===m.ag?'draw':'away';
export const matchKey = m => [m.source,m.league,m.id].join(':');
export function poisson(lambda) {
  if (!Number.isFinite(lambda)||lambda<0||lambda>8) throw Error('Estimación fuera de rango (0–8).');
  const a=[Math.exp(-lambda)]; for(let i=1;i<=40;i++) a.push(a[i-1]*lambda/i);
  return a;
}
export function project(home, away) {
  const p=Object.fromEntries(Object.keys(MARKETS).map(k=>[k,0]));
  const scores=[]; let mass=0;
  poisson(home).forEach((a,i)=>poisson(away).forEach((b,j)=>{
    const w=a*b; mass+=w; p[i>j?'home':i===j?'draw':'away']+=w;
    if(i+j>=2)p.over15+=w; p[i+j>=3?'over25':'under25']+=w;
    p[i>0&&j>0?'btts':'noBtts']+=w; if(i<=j)p.x2+=w; if(i>=j)p['1x']+=w;
    scores.push({score:i+' – '+j,p:w});
  }));
  for(const k in p)p[k]/=mass;
  return {p,scorelines:scores.sort((a,b)=>b.p-a.p).slice(0,4),home,away};
}
// Strictly prior calendar days: avoids leaking any same-day result when kickoff is unknown.
export function estimate(match, history, {window=12,min=4,prior=4,maxAgeDays=400}={}) {
  const cutoff=Date.parse(day(match.date));
  const previous=history.filter(m=>m.league===match.league && finished(m) && day(m.date)<day(match.date) && cutoff-Date.parse(day(m.date))<=maxAgeDays*86400000)
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const recent=previous.slice(0,200);
  if(recent.length<12)return null;
  const leagueHome=recent.reduce((s,m)=>s+m.hg,0)/recent.length;
  const leagueAway=recent.reduce((s,m)=>s+m.ag,0)/recent.length;
  function form(team, venue){
    const all=previous.filter(m=>m.home===team||m.away===team).slice(0,window);
    if(all.length<min)return null;
    const forAvg=venue==='home'?leagueHome:leagueAway, againstAvg=venue==='home'?leagueAway:leagueHome;
    // Recency and venue weights, shrink toward the league mean in small samples.
    let f=prior*forAvg,a=prior*againstAvg,w=prior;
    all.forEach((m,i)=>{
      const isHome=m.home===team, weight=Math.pow(.94,i)*(isHome===(venue==='home')?1:.65);
      f+=weight*(isHome?m.hg:m.ag); a+=weight*(isHome?m.ag:m.hg); w+=weight;
    });
    return {f:f/w,a:a/w,n:all.length};
  }
  const h=form(match.home,'home'), a=form(match.away,'away');
  if(!h||!a)return null;
  const clamp=x=>Math.min(8,Math.max(.05,x));
  return {...project(clamp((h.f+a.a)/2),clamp((a.f+h.a)/2)),sample:[h.n,a.n],leagueSample:recent.length};
}
export function rankMarkets(projection, quotes) {
  if(!projection)return [];
  return quotes.filter(q=>Object.hasOwn(MARKETS,q.market)&&validOdds(q.odds))
    .map(q=>({...q,p:projection.p[q.market],fair:projection.p[q.market]>0?1/projection.p[q.market]:Infinity,
      ev:projection.p[q.market]*q.odds-1})).sort((a,b)=>b.ev-a.ev);
}
export function best1x2(projection) {
  return ['home','draw','away'].map(market=>({market,p:projection.p[market]})).sort((a,b)=>b.p-a.p)[0];
}
export function backtest(history,{from='',to='',window=12,min=4,threshold=.0}={}) {
  const matches=history.filter(finished).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const unique=[...new Map(matches.map(m=>[matchKey(m),m])).values()];
  const rows=[]; let candidates=0,skipped=0,correct=0,brier=0,logLoss=0,baseline=0;
  let priced=0,net=0;
  for(const m of unique) {
    if((from&&day(m.date)<from)||(to&&day(m.date)>to))continue;
    candidates++;
    const model=estimate(m,unique,{window,min});
    if(!model){skipped++;continue;}
    const pick=best1x2(model); if(pick.p<threshold){skipped++;continue;}
    const actual=outcome(m), hit=pick.market===actual;
    correct+=Number(hit);
    brier+=['home','draw','away'].reduce((s,k)=>s+(model.p[k]-Number(k===actual))**2,0);
    logLoss-=Math.log(Math.max(model.p[actual],1e-15)); baseline+=Number(actual==='home');
    // Historical prices must include a timestamp strictly before the recorded kickoff.
    const q=m.historicalOdds?.[pick.market], stamp=Date.parse(m.oddsTime), kickoff=Date.parse(m.date);
    let profit=null;
    if(validOdds(q)&&Number.isFinite(stamp)&&Number.isFinite(kickoff)&&/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(m.date)&&/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(m.oddsTime||'')&&stamp<kickoff){
      priced++; profit=hit?q-1:-1; net+=profit;
    }
    rows.push({m,pick,actual,hit,profit});
  }
  const n=rows.length;
  return {rows,n,candidates,skipped,accuracy:n?correct/n:null,brier:n?brier/n:null,logLoss:n?logLoss/n:null,
    baseline:n?baseline/n:null,priced,net,roi:priced?net/priced:null};
}
export const CURRENCIES=['CRC','USD'];
export const roundMoney=n=>Math.round((n+Math.sign(n)*Number.EPSILON)*100)/100;
export function netFor(entry){
  const {amount,odds,status,returned}=entry;
  if(entry.legacy===true&&Number.isFinite(amount)&&amount>0&&Number.isFinite(entry.net)&&entry.net>=-amount)return roundMoney(entry.net);
  if(!Number.isFinite(amount)||amount<=0||!validOdds(odds))throw Error('Monto y cuota inválidos.');
  if(status==='win')return roundMoney(amount*(odds-1));
  if(status==='loss')return -amount;
  if(status==='void'||status==='pending')return 0;
  if(status==='cash'&&Number.isFinite(returned)&&returned>=0)return roundMoney(returned-amount);
  throw Error('Resultado o cash out inválido.');
}
export function bankStats(initial, entries, currency){
  const rows=entries.filter(r=>r.currency===currency);
  const done=rows.filter(r=>r.status!=='pending'), open=rows.filter(r=>r.status==='pending');
  const net=roundMoney(done.reduce((s,r)=>s+netFor(r),0));
  const reserved=roundMoney(open.reduce((s,r)=>s+r.amount,0));
  const turnover=roundMoney(done.filter(r=>r.status!=='void').reduce((s,r)=>s+r.amount,0));
  return {initial,net,reserved,balance:roundMoney(initial+net),available:roundMoney(initial+net-reserved),
    turnover,roi:turnover?net/turnover:null,pending:open.length,closed:done.length};
}
export function parseCSV(text) {
  const rows=[]; let row=[],field='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}
    else if(c==='"'&&field==='')quoted=true;
    else if(c===','){row.push(field.trim());field='';}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field.trim());if(row.some(Boolean))rows.push(row);row=[];field='';}
    else field+=c;
  }
  if(quoted)throw Error('CSV: comillas sin cerrar.');
  row.push(field.trim());if(row.some(Boolean))rows.push(row);
  const header=rows.shift()?.map(x=>x.replace(/^\uFEFF/,'').toLowerCase())||[];
  if(new Set(header).size!==header.length)throw Error('CSV: columnas duplicadas.');
  return rows.map((r,i)=>{if(r.length!==header.length)throw Error('CSV: columnas incorrectas en fila '+(i+2));return Object.fromEntries(header.map((h,j)=>[h,r[j]]));});
}
export function importMatches(csv){
  const rows=parseCSV(csv); if(!rows.length)throw Error('CSV sin filas.');
  return rows.map((r,i)=>{
    const {date,league,home,away}=r;
    if(!date||!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(day(date)+'T00:00:00Z').toISOString().slice(0,10)!==day(date)||!league||!home||!away||home===away)
      throw Error('Fila '+(i+2)+': fecha, liga o equipos inválidos.');
    const hg=r.hg===''||r.hg==null?null:Number(r.hg),ag=r.ag===''||r.ag==null?null:Number(r.ag);
    if((hg!==null||ag!==null)&&(!validGoals(hg)||!validGoals(ag)))throw Error('Fila '+(i+2)+': marcador inválido.');
    const historicalOdds={}; for(const k of ['home','draw','away'])if(validOdds(Number(r['odds_'+k])))historicalOdds[k]=Number(r['odds_'+k]);
    return {source:'csv',id:[date,home,away].join('|'),date,league,home,away,hg,ag,status:hg===null?'scheduled':'finished',historicalOdds,oddsTime:r.odds_time||''};
  });
}
