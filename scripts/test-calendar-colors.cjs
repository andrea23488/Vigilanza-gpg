const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {renderCalendar,record,colors:c,theme:t}=require('./test-calendar-real.cjs');
const day=(r,n)=>r.nodes.find(x=>x.testID===`calendar-day-${n}`);
const orario = mark => [].concat(mark.children)[0].props;
const flat=x=>Array.isArray(x)?Object.assign({},...x):x;
const style=(r,n,pressed=false)=>flat(day(r,n).style({pressed}));
const render=(records,extra={})=>renderCalendar({props:{records,...extra}});
for(const [start,key] of [['05:00','mattina'],['12:59','mattina'],['13:00','pomeriggio'],['19:59','pomeriggio'],['20:00','notte'],['21:00','notte'],['04:59','notte'],['22:00','notte']]){
 test(`colore storico ${start}, anche con fine il giorno dopo`,()=>{
  const shift=record(1,2,start,'06:00');const r=render([shift]);
  assert.equal(style(r,2).backgroundColor,c.COLORI_CALENDARIO[key].sfondo);
  const mark=r.nodes.find(n=>n.testID==='calendar-shift-2-0');
  const text=orario(mark);
  assert.ok(t.rapportoContrasto(flat(text.style).color,flat(mark.style).backgroundColor)>=4.5);
  assert.equal(c.coloriServizio(shift),c.COLORI_CALENDARIO[key]);
 });
}
for(const [tipo,label] of Object.entries({riposo:'RIP',ferie:'FER',malattia:'MAL',permesso:'PER',congedo80:'C80',congedo30:'C30',legge104:'104'})){
 test(`badge storico ${tipo}`,()=>{
  const r=render([record(1,2,'','',{tipo})]);const mark=r.nodes.find(n=>n.testID==='calendar-shift-2-0');
  assert.equal(orario(mark).children,label);
  assert.equal(style(r,2).backgroundColor,'#17243A');
  assert.ok(t.rapportoContrasto(flat(orario(mark).style).color,flat(mark.style).backgroundColor)>=4.5);
  if(tipo==='riposo') assert.equal(flat(mark.style).backgroundColor,'#2B3B57');
  else assert.equal(flat(mark.style).backgroundColor,c.indicatoreServizio({tipo},'#17243A').sfondo);
 });
}
test('multipli: fondo del primo turno cronologico, colori distinti, ordine e record invariati',()=>{
 const rows=[record(1,2,'22:00','06:00'),record(2,2),record(3,2,'14:00','20:00')];
 const before=JSON.stringify(rows);const r=render(rows);
 assert.equal(style(r,2).backgroundColor,'#07333D');
 const marks=r.nodes.filter(n=>n.testID?.startsWith('calendar-shift-2-'));
 assert.equal(marks.length,2);assert.notEqual(flat(orario(marks[0]).style).color,flat(orario(marks[1]).style).color);
 assert.equal(r.nodes.find(n=>n.testID==='calendar-count-2').children[0],3);
 assert.equal(JSON.stringify(rows),before);
 assert.match(day(r,2).accessibilityLabel,/22:00–06:00; 06:00–14:00; 14:00–20:00/);
 const detail=renderCalendar({dayModal:2,props:{records:rows}});
 assert.equal(detail.nodes.filter(n=>n.accessibilityLabel?.startsWith('Apri turno ')).length,3);
});
test('tutti i temi, sfondi manuali chiari/scuri: contrasto sul fondo reale e temi immutati',()=>{
 const prefs=[...t.TEMI_PREIMPOSTATI,...t.TEMI_SPECIALI].map(p=>({version:1,preset:p.id,background:null,accent:null}));
 prefs.push(...['#FFFFFF','#808080','#000000'].map(background=>({version:1,preset:'originale',background,accent:'#FFEE00'})));
 for(const pref of prefs){
  const palette=t.generaPalette(pref),before=JSON.stringify(palette);
  for(const tipo of ['turno','riposo','ferie']){
   const rows=[record(1,2,'22:00','06:00',{tipo})];const r=render(rows,{paletteHome:palette,giornoSelezionato:2});
   assert.equal(style(r,2).backgroundColor,tipo==='turno'?'#1B1740':'#17243A');
   assert.equal(style(r,2,true).backgroundColor,style(r,2).backgroundColor);
   assert.ok(t.rapportoContrasto(style(r,2).borderColor,style(r,2).backgroundColor)>=3);
   const number=day(r,2).children[0].props;
   assert.ok(t.rapportoContrasto(flat(number.style).color,style(r,2).backgroundColor)>=4.5);
   const mark=r.nodes.find(n=>n.testID==='calendar-shift-2-0');
   assert.ok(t.rapportoContrasto(flat(orario(mark).style).color,flat(mark.style).backgroundColor)>=4.5);
  }
  assert.equal(JSON.stringify(palette),before);
 }
});
test('oggi e selezione mantengono fondo di servizio; filtro personale resta neutro',()=>{
 const now=new Date(),n=now.getDate();const r=render([record(1,n,'22:00','06:00')],{anno:now.getFullYear(),mese:now.getMonth(),giornoSelezionato:n});
 assert.equal(style(r,n).backgroundColor,'#1B1740');
 assert.equal(flat(day(r,n).children[0].props.style).textDecorationLine,'underline');
 const personal=render([record(1,2)],{filtroAgenda:'personale'});
 assert.notEqual(style(personal,2).backgroundColor,'#07333D');
});
test('input sconosciuti non introducono categorie arbitrarie',()=>{
 for(const inizio of ['',null,'xx:yy','24:00']) assert.equal(c.coloriServizio({tipo:'turno',inizio}),c.COLORI_CALENDARIO.altro);
 assert.equal(c.coloriServizio({tipo:'altro'}),c.COLORI_CALENDARIO.altro);
});

test('stati rapidi: selezione, salvataggio e conferma mantengono i colori',()=>{
 const rows=[record(1,2,'22:00','06:00')];
 const selected=renderCalendar({panel:true,selected:'delete',dates:['2026-10-02'],props:{records:rows}});
 assert.equal(style(selected,2).backgroundColor,'#1B1740');
 assert.equal(style(selected,2).borderWidth,2);
 assert.equal(style(selected,2).borderStyle,'dashed');
 assert.ok(day(selected,2).children.some(n=>n?.props?.name==='checkmark-circle'));
 for(const status of ['saving','saved']){
  const busy=status==='saving';
  const ops={getState:()=>({busy,status,pendingDate:'2026-10-02',lastId:1}),subscribe:()=>()=>{}};
  const r=renderCalendar({panel:true,selected:'saved',savedSession:busy ? {} : {1:'2026-10-02'},props:{records:rows,operazioniRapide:ops}});
  assert.equal(style(r,2).backgroundColor,'#1B1740');
  assert.equal(day(r,2).disabled,false);
  assert.equal(day(r,2).accessibilityState.busy,busy);
  const indicator=day(r,2).children.find(n=>n?.props?.testID==='rapid-saving'||n?.props?.name==='checkmark-circle');
  assert.ok(indicator);
  assert.ok(t.rapportoContrasto(indicator.props.color,style(r,2).backgroundColor)>=3);
 }
});
test('palette recuperata dal Calendar storico della stessa sorgente',()=>{
 const legacy=fs.readFileSync('App.js','utf8').split('function Calendar({')[1];
 assert.ok(legacy);
 for(const palette of Object.values(c.COLORI_CALENDARIO)) for(const value of Object.values(palette)) assert.ok(legacy.includes("'"+value+"'"),value);
 for(const value of ['#2B3B57','#D0DCF0','rgba(90,120,255,0.18)','rgba(130,160,255,0.45)','#DCE5FF']) assert.ok(legacy.includes(value),value);
});

test('dettaglio giornaliero: tutti i servizi hanno colori distinti e testo leggibile',()=>{
 const records=[record(1,2),record(2,2,'14:00','22:00'),record(3,2,'22:00','06:00'),record(4,2,'','',{tipo:'ferie'})];
 const r=renderCalendar({dayModal:2,props:{records,paletteHome:t.generaPalette({version:1,preset:'originale',background:'#FFFFFF',accent:'#FFFF00'})}});
 const items=r.nodes.filter(n=>n.accessibilityLabel?.startsWith('Apri turno ')||n.accessibilityLabel?.startsWith('Apri servizio '));
 assert.equal(items.length,4);
 assert.equal(new Set(items.map(n=>flat(n.style).backgroundColor)).size,4);
 for(const item of items){
  const background=flat(item.style).backgroundColor;
  for(const text of item.children[0].props.children) assert.ok(t.rapportoContrasto(flat(text.props.style).color,background)>=4.5);
 }
});
