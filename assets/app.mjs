import {MARKETS,percent,validOdds,day,finished,matchKey,project,estimate,best1x2,rankMarkets,backtest,importMatches,netFor,bankStats,roundMoney} from './engine.mjs';
import {LEAGUES,sourceName,leagueName,seasonFor,fixtures,history,historicalSeason} from './providers.mjs';
const $=id=>document.getElementById(id), value=id=>$(id).value, num=id=>Number(value(id));
const element=(tag,cls='',text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const status=(id,message='',kind='')=>{$(id).textContent=message;$(id).className='status '+kind;};
const inputNumber=id=>value(id).trim()===''?NaN:num(id);
const money=(x,c)=>new Intl.NumberFormat('es-CR',{style:'currency',currency:c,minimumFractionDigits:2,maximumFractionDigits:2}).format(x);
const localToday=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
function read(key,fallback){try{const v=JSON.parse(localStorage.getItem(key));return v??fallback;}catch{return fallback;}}
function write(key, data){try{localStorage.setItem(key,JSON.stringify(data));return true;}catch{return false;}}
function legacy(key){try{return localStorage.getItem(key);}catch{return null;}}
const empty=(parent,text)=>{parent.replaceChildren(element('div','empty',text));};
const titles={matches:'Partidos',analysis:'Análisis',picks:'Picks automáticos',lab:'Backtesting',bank:'Bank',tools:'Calculadoras'};
let events=[], imported=read('pv4Matches',[]), activeMatch=null, projection=null, quotes=[], manualQuoteKey='manual',
  quoteStore=read('pv4Quotes',{}), queryVersion=0, selectionVersion=0, pickVersion=0, labVersion=0, lastBacktest=null, loaded=null;
if(!Array.isArray(imported))imported=[];
if(!quoteStore||typeof quoteStore!=='object'||Array.isArray(quoteStore))quoteStore={};
function page(id,updateHash=true){
  if(!Object.hasOwn(titles,id))id='matches';
  document.querySelectorAll('.page').forEach(el=>el.hidden=el.id!==id);
  document.querySelectorAll('.nav-btn').forEach(b=>{const selected=b.dataset.page===id;b.classList.toggle('active',selected);if(selected)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  $('page-name').textContent=titles[id]; if(updateHash&&location.hash!=='#'+id)historyReplace(id);
  if(id==='lab')refreshLabSource();
  if(id==='picks')refreshPickContext();
  if(id==='bank')drawBank();
}
function historyReplace(id){window.history.replaceState(null,'','#'+id);}
document.querySelectorAll('.nav-btn').forEach(b=>b.onclick=()=>page(b.dataset.page));
window.addEventListener('hashchange',()=>page(location.hash.slice(1),false));
function fillLeague(){
  const s=value('provider'), old=value('league');
  const items=s==='csv'?[['all','Todas las ligas importadas'],...[...new Set(imported.map(m=>m.league))].sort().map(l=>[l,l])]:
    LEAGUES.filter(l=>s==='espn'||(s==='openfootball'&&l[2])||(s==='openliga'&&l[3]));
  $('league').replaceChildren(...items.map(l=>new Option(l[1],l[0])));
  if(items.some(l=>l[0]===old))$('league').value=old;
  else if(s==='espn')$('league').value='all';
  $('source-badge').textContent=sourceName(s);
  refreshLabSource();
}
const config=read('pv4Config',{});
$('provider').value=['espn','openfootball','openliga','csv'].includes(config?.source)?config.source:'espn';
fillLeague(); if([...$('league').options].some(o=>o.value===config?.league))$('league').value=config.league;
$('date').value=localToday();
$('lab-year').value=seasonFor(localToday());
function invalidate(){
  queryVersion++;pickVersion++;labVersion++;events=[];loaded=null;lastBacktest=null;
  $('load').disabled=false;$('generate-picks').disabled=false;$('run-backtest').disabled=false;
  for(const id of ['m-count','m-scheduled','m-finished','m-leagues'])$(id).textContent='—';
  $('m-asof').textContent='Sin consultar';$('lab-metrics').replaceChildren();
  empty($('lab-results'),'Ejecuta una prueba para ver sus resultados.');$('export-backtest').disabled=true;status('lab-status');
  empty($('pick-results'),'No hay proyecciones generadas.');status('pick-status','Carga partidos programados para comenzar.');
  status('status','Filtros modificados. Pulsa Actualizar partidos.');renderFixtures();refreshPickContext();refreshLabSource();
}
$('provider').onchange=()=>{fillLeague();invalidate();};
$('league').onchange=invalidate;$('date').onchange=invalidate;
function changeDate(n){const d=new Date((value('date')||localToday())+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);$('date').value=d.toISOString().slice(0,10);invalidate();loadFixtures();}
$('prev-date').onclick=()=>changeDate(-1);$('next-date').onclick=()=>changeDate(1);
const states={scheduled:'Programado',live:'En curso',finished:'Finalizado',other:'Sin estado confirmado'};
function displayDate(m){if(!m.date.includes('T'))return m.date;const d=new Date(m.date);return Number.isFinite(d.getTime())?d.toLocaleString('es-CR',{timeZone:'America/Costa_Rica',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})+' CR':m.date;}
function renderFixtures(){
  const target=$('games'),q=value('filter').toLocaleLowerCase().trim(),st=value('fixture-status');
  const list=events.filter(m=>(st==='all'||m.status===st)&&[m.home,m.away,leagueName(m.league)].join(' ').toLocaleLowerCase().includes(q));
  if(!list.length){empty(target,events.length?'No hay partidos con esos filtros.':loaded?'No se recibieron partidos para esta consulta.':'Consulta una fecha y competición.');return;}
  target.replaceChildren();
  list.sort((a,b)=>String(a.date).localeCompare(String(b.date))).forEach(m=>{
    const article=element('article','fixture'), meta=element('div','fixture-time');
    meta.append(element('strong','',leagueName(m.league)),element('span','',displayDate(m)));
    const team=element('div','fixture-teams');
    for(const [name,score] of [[m.home,m.hg],[m.away,m.ag]]){const line=element('div','team-line');line.append(element('span','',name));if(m.status==='finished'||m.status==='live')line.append(element('b','',score??'—'));team.append(line);}
    const badge=element('span','tag status-'+m.status,states[m.status]||m.status);
    const btn=element('button','secondary','Analizar');btn.onclick=()=>analyse(m);
    article.append(meta,team,badge,btn);target.append(article);
  });
}
$('filter').oninput=renderFixtures;$('fixture-status').onchange=renderFixtures;
function refreshPickContext(){$('pick-context').textContent=loaded?sourceName(loaded.source)+' · '+leagueName(loaded.league)+' · '+loaded.date+' · '+events.length+' partidos recibidos':'Sin consulta de calendario activa.';}
function refreshLabSource(){$('lab-source').textContent=sourceName(value('provider'))+' / '+leagueName(value('league'));}
async function loadFixtures(){
  if(!value('date')){status('status','Selecciona una fecha.','error');return;}
  const params={source:value('provider'),league:value('league'),date:value('date')};const version=++queryVersion;
  pickVersion++;events=[];loaded=null;$('generate-picks').disabled=false;empty($('pick-results'),'No hay proyecciones generadas.');
  status('pick-status','Actualiza el calendario antes de generar proyecciones.');
  for(const id of ['m-count','m-scheduled','m-finished','m-leagues'])$(id).textContent='—';
  $('m-asof').textContent='Consultando…';$('load').disabled=true;status('status','Consultando '+sourceName(params.source)+'…');renderFixtures();refreshPickContext();
  try{
    const fetched=await fixtures(params.source,params.league,params.date,imported);
    if(version!==queryVersion)return;
    events=[...new Map(fetched.map(m=>[matchKey(m),m])).values()];loaded=params;
    $('m-count').textContent=events.length;$('m-scheduled').textContent=events.filter(m=>m.status==='scheduled').length;
    $('m-finished').textContent=events.filter(finished).length;$('m-leagues').textContent=new Set(events.map(m=>m.league)).size;
    $('m-asof').textContent='Consulta '+new Date().toLocaleTimeString('es-CR',{hour:'2-digit',minute:'2-digit'});
    status('status',events.length+' partidos recibidos de '+sourceName(params.source)+'. '+(params.source==='espn'?'Cobertura y disponibilidad variables; no es una API oficial.':'Los datos pueden estar incompletos o desactualizados.'),'good');
    write('pv4Config',{source:params.source,league:params.league});
  }catch(e){if(version!==queryVersion)return;status('status','No se pudo consultar la fuente: '+e.message+'. Prueba otra fuente o importa un CSV.','error');$('m-asof').textContent='Fuente no disponible';}
  finally{if(version===queryVersion){$('load').disabled=false;renderFixtures();refreshPickContext();}}
}
$('load').onclick=loadFixtures;
$('history-file').onchange=async e=>{
  const file=e.target.files?.[0];if(!file)return;
  try{if(file.size>5_000_000)throw Error('Máximo 5 MB por archivo.');
    const matches=importMatches(await file.text());
    imported=[...new Map([...imported,...matches].map(m=>[matchKey(m),m])).values()];
    const saved=write('pv4Matches',imported);$('provider').value='csv';fillLeague();invalidate();
    status('import-status',matches.length+' filas importadas. '+imported.length+' partidos únicos. '+(saved?'Guardados localmente.':'No se pudo persistir: disponibles durante esta sesión.'),saved?'good':'error');
    await loadFixtures();
  }catch(err){status('import-status',err.message,'error');}finally{e.target.value='';}
};
$('history-template').onclick=()=>{$('format-help').open=!$('format-help').open;};

// Analysis
for(const [k,n] of Object.entries(MARKETS))$('quote-market').add(new Option(n,k));
function currentQuoteKey(){return activeMatch?matchKey(activeMatch):manualQuoteKey;}
function getQuotes(m){
  const stored=quoteStore[m?matchKey(m):manualQuoteKey];
  const rows=[...(Array.isArray(m?.quotes)?m.quotes:[]),...(Array.isArray(stored)?stored:[])].filter(q=>q&&typeof q.book==='string'&&Object.hasOwn(MARKETS,q.market)&&validOdds(q.odds));
  return [...new Map(rows.map(q=>[q.book.toLowerCase()+'|'+q.market,q])).values()];
}
function projectionClear(){
  projection=null; for(const id of ['main-probs','prob-bars','market-bars','scorelines'])$(id).replaceChildren();
  empty($('prob-bars'),'Calcula una proyección para ver las probabilidades.');drawQuotes();
}
function bar(name,p){
  const row=element('div','bar-row'),track=element('div','bar-track'),fill=element('div','bar-fill');
  fill.style.width=String(Math.max(0,Math.min(100,p*100)))+'%';track.append(fill);row.append(element('span','',name),element('b','',percent(p)),track);return row;
}
function drawProjection(){
  if(!projection){projectionClear();return;}
  const p=projection.p, best=best1x2(projection).market;
  $('main-probs').replaceChildren(...['home','draw','away'].map(k=>{
    const tile=element('div','prob-tile '+(k===best?'best':''));tile.append(element('span','',MARKETS[k]),element('strong','',percent(p[k])));return tile;
  }));
  $('prob-bars').replaceChildren(...['home','draw','away','1x','x2'].map(k=>bar(MARKETS[k],p[k])));
  $('market-bars').replaceChildren(...['over15','over25','under25','btts','noBtts'].map(k=>bar(MARKETS[k],p[k])));
  $('scorelines').replaceChildren(...projection.scorelines.map(s=>{const tile=element('div','score-item');tile.append(element('strong','',s.score),element('small','',percent(s.p)));return tile;}));
  drawQuotes();
}
function manual(){
  selectionVersion++;activeMatch=null;manualQuoteKey='manual';quotes=getQuotes(null);$('analysis-match').textContent='Proyección manual';
  $('analysis-league').textContent='Manual';$('analysis-source').textContent='Introduce tus propias estimaciones de goles (0–8).';
  $('lambda-home').value='';$('lambda-away').value='';$('calculate').disabled=false;projectionClear();page('analysis');
}
$('manual').onclick=manual;
async function analyse(m){
  const version=++selectionVersion;activeMatch=m;quotes=getQuotes(m);
  $('analysis-match').textContent=m.home+' vs '+m.away;
  $('analysis-league').textContent=leagueName(m.league)+' · '+sourceName(m.source);
  $('analysis-source').textContent='Consultando historial anterior al partido…';
  $('lambda-home').value='';$('lambda-away').value='';$('calculate').disabled=true;projectionClear();page('analysis');
  try{
    const rows=await history(m.source,m.league,day(m.date),imported);if(version!==selectionVersion)return;
    const model=estimate(m,rows);
    if(!model)throw Error('Se requieren al menos 12 partidos de liga y 4 previos por equipo dentro de los últimos 400 días.');
    projection=model;$('lambda-home').value=model.home.toFixed(3);$('lambda-away').value=model.away.toFixed(3);
    $('analysis-source').textContent='Modelo histórico: '+model.sample[0]+' / '+model.sample[1]+' partidos por equipo · '+model.leagueSample+' de liga. Promedios ajustados, no xG medidos.';
    drawProjection();
  }catch(e){if(version!==selectionVersion)return;$('analysis-source').textContent='Historial insuficiente o no disponible. '+e.message+' Introduce estimaciones manuales si las conoces.';}
  finally{if(version===selectionVersion)$('calculate').disabled=false;}
}
$('calculate').onclick=()=>{
  try{projection=project(inputNumber('lambda-home'),inputNumber('lambda-away'));$('analysis-source').textContent='Proyección manual a partir de tus estimaciones. Sin validación histórica.';drawProjection();}
  catch(e){$('analysis-source').textContent=e.message;projectionClear();}
};
function table(headers,rows){
  const wrap=element('div','table-scroll'),t=element('table'),thead=element('thead'),tr=element('tr');
  for(const h of headers)tr.append(element('th','',h));thead.append(tr);t.append(thead);
  const tbody=element('tbody');
  for(const row of rows){const r=element('tr');for(const item of row){const cell=element('td');if(item instanceof Node)cell.append(item);else cell.textContent=String(item??'—');r.append(cell);}tbody.append(r);}
  t.append(tbody);wrap.append(t);return wrap;
}
function signed(n,text=percent(n)){return element('span',n>0?'positive':n<0?'negative':'',text);}
function drawQuotes(){
  const parent=$('quote-table');
  if(!quotes.length){empty(parent,'No hay cuotas disponibles. Agrega precios de tus casas para compararlos.');return;}
  const ranked=projection?rankMarkets(projection,quotes):quotes;
  const best=new Map();for(const q of quotes)best.set(q.market,Math.max(best.get(q.market)||0,q.odds));
  parent.replaceChildren(table(['Casa','Mercado','Cuota','Prob.','Cuota justa','EV',''],ranked.map(q=>{
    const book=element('div','',q.book);book.append(element('small','',q.source||'Manual'));
    const price=element('div',q.odds===best.get(q.market)?'positive':'',q.odds.toFixed(2));
    if(q.odds===best.get(q.market))price.append(element('small','','Mejor registrada'));
    const remove=element('button','secondary danger','Quitar');remove.disabled=q.source==='ESPN';remove.onclick=()=>{
      quotes=quotes.filter(x=>!(x.book===q.book&&x.market===q.market));persistQuotes();drawQuotes();
    };
    return [book,MARKETS[q.market],price,percent(q.p),Number.isFinite(q.fair)?q.fair.toFixed(2):'—',Number.isFinite(q.ev)?signed(q.ev):'—',remove];
  })));
}
function persistQuotes(){
  quoteStore[currentQuoteKey()]=quotes.filter(q=>q.source!=='ESPN');
  return write('pv4Quotes',quoteStore);
}
$('quote-form').onsubmit=e=>{
  e.preventDefault();const book=value('quote-book').trim(),market=value('quote-market'),odds=inputNumber('quote-odds');
  if(!book||!validOdds(odds)){status('quote-status','Introduce casa y cuota decimal válida.','error');return;}
  quotes=quotes.filter(q=>q.book.toLowerCase()!==book.toLowerCase()||q.market!==market);
  quotes.push({book,market,odds,source:'Manual'});
  status('quote-status',persistQuotes()?'Cuota registrada en este navegador.':'Cuota agregada solo para esta sesión.','good');
  drawQuotes();$('quote-odds').value='';
};

// Batch projections; bounded and only from actually scheduled matches.
$('generate-picks').onclick=async()=>{
  const threshold=inputNumber('pick-threshold')/100,limit=num('pick-limit');
  if(!Number.isFinite(threshold)||threshold<0||threshold>1){status('pick-status','Umbral inválido (0–100).','error');return;}
  const eligible=events.filter(m=>m.status==='scheduled'&&(m.date.includes('T')?Date.parse(m.date)>Date.now():day(m.date)>=localToday())).slice(0,limit);
  if(!eligible.length){status('pick-status','No hay partidos futuros programados en el calendario cargado.','error');return;}
  const version=++pickVersion;const data=new Map(),rows=[];let skipped=0,filtered=0;
  $('generate-picks').disabled=true;empty($('pick-results'),'Calculando…');
  try{
    for(let i=0;i<eligible.length;i++){
      if(version!==pickVersion)return;
      const m=eligible[i], key=[m.source,m.league,day(m.date)].join('|');
      status('pick-status','Analizando '+(i+1)+' de '+eligible.length+'…');
      if(!data.has(key)){try{data.set(key,await history(m.source,m.league,day(m.date),imported));}catch{data.set(key,[]);}}
      if(version!==pickVersion)return;
      const pr=estimate(m,data.get(key));if(!pr){skipped++;continue;}
      const pick=best1x2(pr);if(pick.p<threshold){filtered++;continue;}
      const quote=rankMarkets(pr,getQuotes(m)).find(q=>q.market===pick.market);
      rows.push({m,pick,pr,quote});
    }
    if(version!==pickVersion)return;
    rows.sort((a,b)=>b.pick.p-a.pick.p);
    status('pick-status',rows.length+' proyecciones · '+skipped+' sin historial suficiente · '+filtered+' por debajo del umbral.','good');
    if(!rows.length){empty($('pick-results'),'No hay proyecciones que cumplan los criterios.');return;}
    $('pick-results').replaceChildren(table(['Partido','Selección 1X2','Probabilidad','Cuota justa','Mejor cuota registrada','EV teórico',''],rows.map(({m,pick,quote})=>{
      const title=element('div','',m.home+' vs '+m.away);title.append(element('small','',leagueName(m.league)+' · '+displayDate(m)));
      const btn=element('button','secondary','Analizar');btn.onclick=()=>analyse(m);
      return [title,MARKETS[pick.market],percent(pick.p),(1/pick.p).toFixed(2),quote?quote.odds.toFixed(2)+' · '+quote.book:'—',quote?signed(quote.ev):'—',btn];
    })));
  }finally{if(version===pickVersion)$('generate-picks').disabled=false;}
};

// Walk-forward backtest
$('run-backtest').onclick=async()=>{
  const source=value('provider'),league=value('league'),year=inputNumber('lab-year'), threshold=inputNumber('lab-threshold')/100;
  if(!Number.isInteger(year)||year<2010||year>2100||!Number.isFinite(threshold)||threshold<0||threshold>1){status('lab-status','Año o umbral inválidos.','error');return;}
  const from=value('lab-from')||(source==='csv'?'':source==='espn'?year+'-01-01':year+'-07-01');
  const to=value('lab-to')||(source==='csv'?'':source==='espn'?year+'-12-31':(year+1)+'-06-30');
  if(from&&to&&from>to){status('lab-status','El rango de fechas no es válido.','error');return;}
  const v=++labVersion;$('run-backtest').disabled=true;$('export-backtest').disabled=true;lastBacktest=null;
  $('lab-metrics').replaceChildren();empty($('lab-results'),'Consultando datos históricos…');status('lab-status','Consultando '+sourceName(source)+'…');
  try{
    const rows=await historicalSeason(source,league,year,imported);if(v!==labVersion)return;
    const result=backtest(rows,{from,to,threshold});lastBacktest=result;
    status('lab-status',result.n+' evaluados de '+result.candidates+' finalizados en el rango; '+result.skipped+' omitidos. '+result.priced+' con cuota histórica elegible.','good');
    const metrics=[['Exactitud',percent(result.accuracy),'Acierto 1X2'],['Base local',percent(result.baseline),'Predecir siempre local'],['Brier',result.brier?.toFixed(3)??'—','Multiclase (0–2)'],['Log loss',result.logLoss?.toFixed(3)??'—','Menor es mejor'],['ROI histórico',percent(result.roi),result.priced+' con precios previos'],['Neto (unidades)',result.priced?result.net.toFixed(2):'—','Monto fijo de 1 por registro']];
    $('lab-metrics').replaceChildren(...metrics.map(([label,stat,sub])=>{const tile=element('div','metric');tile.append(element('span','',label),element('strong','',stat),element('small','',sub));return tile;}));
    if(!result.n){empty($('lab-results'),'No hay suficientes partidos previos en el rango.');return;}
    $('lab-results').replaceChildren(table(['Fecha','Partido','Proyección','Prob.','Real','Resultado','Neto u.'],result.rows.slice(-150).reverse().map(r=>[
      day(r.m.date),r.m.home+' vs '+r.m.away,MARKETS[r.pick.market],percent(r.pick.p),r.m.hg+' – '+r.m.ag,element('span',r.hit?'positive':'negative',r.hit?'Acierto':'Fallo'),r.profit===null?'—':r.profit.toFixed(2)
    ])));
    if(result.rows.length>150)$('lab-results').append(element('p','footnote','Mostrando los últimos 150. El CSV incluye todos los partidos evaluados.'));
    $('export-backtest').disabled=false;
  }catch(e){if(v!==labVersion)return;status('lab-status','No se pudo ejecutar: '+e.message,'error');empty($('lab-results'),'No hay resultados.');}
  finally{if(v===labVersion)$('run-backtest').disabled=false;}
};
function csvDownload(name,header,rows){
  // Prefix spreadsheet formula-like user strings; retain explicit numeric cells.
  const cell=v=>{let s=String(v??'');if(typeof v==='string'&&/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  const data=[header,...rows].map(row=>row.map(cell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF'+data],{type:'text/csv;charset=utf-8'})),link=element('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('export-backtest').onclick=()=>{if(lastBacktest)csvDownload('pickvision-backtest.csv',['fecha','liga','local','visitante','seleccion','probabilidad','real','acierto','neto_unidades'],lastBacktest.rows.map(r=>[r.m.date,r.m.league,r.m.home,r.m.away,r.pick.market,r.pick.p,r.actual,r.hit,r.profit]));};

// Accounting. Retain legacy balances and explicitly migrate old simulation entries.
const legacyInitial={CRC:Math.max(0,Number(legacy('crc'))||0),USD:Math.max(0,Number(legacy('usd'))||0)};
let bank=read('pv4Bank',null);
if(!bank||typeof bank!=='object'||!Array.isArray(bank.entries)||!bank.initial){
  const old=read('pvLedger',[]); const entries=Array.isArray(old)?old.filter(r=>['CRC','USD'].includes(r.currency)&&Number.isFinite(r.amount)&&r.amount>0&&Number.isFinite(r.net)&&r.amount+r.net>=0)
    .map((r,i)=>({id:'legacy-'+i,date:'',description:String(r.desc||'Simulación anterior'),currency:r.currency,amount:r.amount,odds:null,status:'legacy',net:r.net,legacy:true})):[];
  bank={initial:legacyInitial,entries};write('pv4Bank',bank);
}
bank.entries=bank.entries.filter(r=>{try{return ['CRC','USD'].includes(r.currency)&&Number.isFinite(netFor(r));}catch{return false;}});
for(const c of ['CRC','USD'])bank.initial[c]=Number.isFinite(bank.initial[c])&&bank.initial[c]>=0?bank.initial[c]:0;
$('crc').value=bank.initial.CRC;$('usd').value=bank.initial.USD;
function saveBank(message){const ok=write('pv4Bank',bank);status('bank-status',ok?message:'No se pudo guardar en el navegador; cambios solo durante esta sesión.',ok?'good':'error');drawBank();}
function drawBank(){
  $('bank-cards').replaceChildren(...['CRC','USD'].map(c=>{
    const s=bankStats(bank.initial[c],bank.entries,c),card=element('div','panel bank-card');
    const title=element('div','panel-heading');title.append(element('h2','',c==='CRC'?'Dorado':'Bet'),element('span','tag',c));
    const lines=element('div','bank-lines');
    for(const [name,stat] of [['Saldo inicial',money(s.initial,c)],['Resultado neto',money(s.net,c)],['Saldo contable',money(s.balance,c)],['Reservado (pendiente)',money(s.reserved,c)],['ROI liquidado',percent(s.roi)],['Movimientos',s.pending+' pendientes · '+s.closed+' cerrados']]){
      const line=element('div');line.append(element('span','',name),element('strong','',stat));lines.append(line);
    }
    card.append(title,element('p','','Saldo disponible'),element('div','big',money(s.available,c)),lines);return card;
  }));
  const filter=value('bank-filter'),rows=bank.entries.filter(r=>filter==='all'||r.currency===filter).slice().reverse();
  if(!rows.length){empty($('bank-table'),'Todavía no hay movimientos en esta cuenta.');return;}
  $('bank-table').replaceChildren(table(['Partido / mercado','Cuenta','Monto','Cuota','Estado','Neto',''],rows.map(r=>{
    const desc=element('div','',r.description);desc.append(element('small','',r.legacy?'Migrado desde v0.3':r.date?new Date(r.date).toLocaleDateString('es-CR'):''));
    const select=element('select');select.setAttribute('aria-label','Estado de '+r.description);
    const labels={pending:'Pendiente',win:'Ganada',loss:'Perdida',void:'Anulada',cash:'Cash out',legacy:'Migrado'};
    for(const [k,v] of Object.entries(labels))if(k!=='legacy'||r.legacy)select.add(new Option(v,k));select.value=r.status;select.disabled=!!r.legacy;
    select.onchange=()=>{
      const old=r.status;const next=select.value;
      if(next==='cash'){const input=window.prompt('Importe total recuperado (en '+r.currency+')',String(r.returned??''));if(input===null||!input.trim()||!Number.isFinite(Number(input))||Number(input)<0){select.value=old;return;}r.returned=roundMoney(Number(input));}
      r.status=next;saveBank('Movimiento actualizado.');
    };
    const del=element('button','secondary danger','Eliminar');del.onclick=()=>{if(window.confirm('¿Eliminar este movimiento del historial?')){bank.entries=bank.entries.filter(x=>x.id!==r.id);saveBank('Movimiento eliminado.');}};
    const net=netFor(r);
    return [desc,r.currency,money(r.amount,r.currency),r.legacy?'—':r.odds.toFixed(2),select,r.status==='pending'?'Pendiente':signed(net,money(net,r.currency)),del];
  })));
}
$('initial-form').onsubmit=e=>{e.preventDefault();const crc=inputNumber('crc'),usd=inputNumber('usd');if(![crc,usd].every(n=>Number.isFinite(n)&&n>=0)){status('bank-status','Saldos inválidos.','error');return;}bank.initial={CRC:roundMoney(crc),USD:roundMoney(usd)};saveBank('Saldos iniciales guardados.');};
$('entry-status').onchange=()=>{$('cash-field').hidden=value('entry-status')!=='cash';$('entry-return').required=value('entry-status')==='cash';};
$('bank-form').onsubmit=e=>{
  e.preventDefault();const currency=value('entry-currency'), statusValue=value('entry-status');
  const r={id:globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random(),date:new Date().toISOString(),description:value('entry-desc').trim(),currency,amount:roundMoney(inputNumber('entry-amount')),odds:inputNumber('entry-odds'),status:statusValue,returned:statusValue==='cash'?roundMoney(inputNumber('entry-return')):0};
  try{if(!r.description||!['CRC','USD'].includes(currency))throw Error('Completa la descripción y cuenta.');netFor(r);bank.entries.push(r);saveBank('Movimiento registrado.');$('bank-form').reset();$('entry-status').onchange();}
  catch(err){status('bank-status',err.message,'error');}
};
$('bank-filter').onchange=drawBank;
$('export-bank').onclick=()=>csvDownload('pickvision-bank.csv',['fecha','descripcion','moneda','monto','cuota','estado','importe_recuperado','neto'],bank.entries.map(r=>[r.date,r.description,r.currency,r.amount,r.legacy?'':r.odds,r.status,r.status==='cash'?r.returned:'',r.status==='pending'?'':netFor(r)]));
$('ev-form').onsubmit=e=>{e.preventDefault();const p=inputNumber('ev-p')/100,o=inputNumber('ev-odds');$('ev-result').textContent=p>=0&&p<=1&&validOdds(o)?'EV teórico: '+percent(p*o-1)+'\nProbabilidad implícita: '+percent(1/o)+'\nCuota justa: '+(p?(1/p).toFixed(2):'—'):'Valores inválidos.';};
$('cash-form').onsubmit=e=>{e.preventDefault();const s=inputNumber('cash-stake'),r=inputNumber('cash-return');$('cash-result').textContent=Number.isFinite(s)&&s>0&&Number.isFinite(r)&&r>=0?'Resultado neto: '+roundMoney(r-s).toFixed(2)+' · Retorno: '+percent((r-s)/s):'Valores inválidos.';};

quotes=getQuotes(null);projectionClear();drawBank();page(location.hash.slice(1)||'matches',false);
if(location.hash===''||location.hash==='#matches')loadFixtures();
