import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Minimal DOM contract harness: checks view wiring and flows without a browser or network.
// This does not test real rendering/CSS.
class MockNode {
  constructor(tag='div'){this.tagName=tag;this.children=[];this.dataset={};this.style={};this.value='';this.hidden=false;this.disabled=false;this._text='';this.classList={toggle(){}};}
  set value(v){this._value=String(v);}
  get value(){return this._value??"";}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text+this.children.map(c=>c.textContent??String(c)).join('');}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this._text='';this.children=items;if(this.tagName==='select')this.value=items[0]?.value??'';}
  add(item){this.children.push(item);if(!this.value)this.value=item.value;}
  get options(){return this.children;}
  setAttribute(){}
  removeAttribute(){}
  reset(){}
}
class MockOption extends MockNode{constructor(name,value){super('option');this.textContent=name;this.value=value??name;}}
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const ids=new Map();for(const m of html.matchAll(/<([a-z][\w-]*)\b[^>]*\bid="([^"]+)"/gi)){
  assert.ok(!ids.has(m[2]),'Duplicate id '+m[2]);const n=new MockNode(m[1]);n.id=m[2];ids.set(n.id,n);
}
const $=id=>{assert.ok(ids.has(id),'Missing HTML id: '+id);return ids.get(id);};
const pages=['matches','analysis','picks','lab','bank','tools'];
const nav=pages.map(page=>{const n=new MockNode('button');n.dataset.page=page;return n;});
const storage=new Map([['crc','5000'],['usd','100'],['pvLedger',JSON.stringify([{desc:'Anterior',currency:'CRC',amount:100,net:-25}])]]);
globalThis.Node=MockNode;globalThis.Option=MockOption;
globalThis.document={getElementById:$,querySelectorAll:s=>s==='.page'?pages.map($):nav,createElement:t=>new MockNode(t),body:new MockNode('body')};
globalThis.location={hash:'#bank'};
globalThis.window={history:{replaceState(_,unused,hash){globalThis.location.hash=hash;}},addEventListener(){},confirm:()=>true,prompt:()=>null};
Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},configurable:true});
const set=(id,v)=>{$(id).value=String(v);};
const pressForm=id=>$(id).onsubmit({preventDefault(){}});
const dateOffset=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
set('fixture-status','all');set('bank-filter','all');set('entry-status','pending');set('entry-currency','CRC');set('pick-limit',25);set('lab-threshold',0);

test('static app: imported matches, analysis, quote ranking, picks, backtest, migration and bank ledger',async()=>{
  await import('../assets/app.mjs');
  assert.match($('bank-cards').textContent,/4[\s.,]?975/,'old CRC balance+simulation net');
  assert.match($('bank-table').textContent,/Migrado desde v0.3/);
  let csv='date,league,home,away,hg,ag\n';
  for(let i=40;i>=1;i--)csv+=dateOffset(-i)+',Test,'+(i%2?'Alpha,Beta,2,0':'Beta,Alpha,0,1')+'\n';
  const matchDate=dateOffset(1);csv+=matchDate+',Test,Alpha,Beta,,';
  await $('history-file').onchange({target:{files:[{size:csv.length,text:async()=>csv}],value:''}});
  assert.match($('import-status').textContent,/41 filas importadas/);
  set('league','Test');$('league').onchange();set('date',matchDate);await $('load').onclick();
  assert.equal($('m-count').textContent,'1');assert.equal($('games').children.length,1);
  await $('games').children[0].children[3].onclick();
  assert.match($('analysis-source').textContent,/Modelo histórico/);assert.equal($('main-probs').children.length,3);
  set('quote-book','Dorado');set('quote-market','home');set('quote-odds','2.20');pressForm('quote-form');
  set('quote-book','Bet');set('quote-odds','2.40');pressForm('quote-form');
  assert.match($('quote-table').textContent,/Mejor registrada/);assert.match($('quote-table').textContent,/Bet/);
  set('pick-threshold',0);await $('generate-picks').onclick();assert.match($('pick-status').textContent,/1 proyecciones/);
  await $('run-backtest').onclick();assert.match($('lab-status').textContent,/evaluados/);assert.ok(!$('export-backtest').disabled);
  set('crc',10000);set('usd',100);pressForm('initial-form');
  set('entry-desc','Nueva');set('entry-amount',1000);set('entry-odds',2);set('entry-status','pending');pressForm('bank-form');
  let bank=JSON.parse(storage.get('pv4Bank'));assert.equal(bank.entries.length,2);assert.equal(bank.entries.at(-1).status,'pending');
  // table wrapper -> table -> body -> first row -> state cell -> select
  const select=$('bank-table').children[0].children[0].children[1].children[0].children[4].children[0];
  select.value='win';select.onchange();bank=JSON.parse(storage.get('pv4Bank'));assert.equal(bank.entries.at(-1).status,'win');
});
