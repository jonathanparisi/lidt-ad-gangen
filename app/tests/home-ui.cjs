const fs=require('fs'),vm=require('vm'),assert=require('assert');
// The overview helpers run against small stand-ins for the app's own functions.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const context={console,esc,structuredClone,now:'2026-11-12',minutes:10*60,days:{},evs:[],preps:[],saved:[],finance:null,config:{}};
vm.createContext(context);
vm.runInContext(`
 function today(){return now}
 function move(key,n){const d=new Date(key+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
 function weekday(key){return ['søndag','mandag','tirsdag','onsdag','torsdag','fredag','lørdag'][new Date(key+'T12:00:00Z').getUTCDay()]}
 function nowMinutes(){return minutes}
 function toMinutes(t){return Number(t.slice(0,2))*60+Number(t.slice(3))}
 function settings(){return config}
 function day(key){return days[key]||{tasks:[]}}
 function taskItems(key){return day(key).tasks.map(t=>({...t,kind:'task',day:key}))}
 function overdue(){return Object.keys(days).filter(k=>k<today()&&k>=move(today(),-7)).flatMap(taskItems).filter(t=>!t.done&&!routineExpired(t)).map(t=>({...t,late:true}))}
 function events(){return evs}
 function prepItems(){return preps}
 function eventCard(e){return '<event '+esc(e.title)+'>'}
 function prepCard(p){return '<prep '+esc(p.title)+'>'}
 function itemRow(i){return '<row '+esc(i.title)+(i.late?' late':'')+'>'}
 function financePreviewHTML(){return '<finance>'}
 let connections={get finance(){return finance}};
 async function save(id,kind,key,payload){saved.push({id,payload});days[key]=payload}
 function render(){} function scheduleNudge(){} function toast(text){saved.push({toast:text})}
`,context);
vm.runInContext(fs.readFileSync(__dirname+'/../public/home-ui.js','utf8'),context);
const run=code=>vm.runInContext(code,context);let checks=0;const ok=(value,name)=>{assert(value,name);checks++};

// Weekly routines: defaults, the user's own days, and no guilt after two days.
ok(run('JSON.stringify(routineSettings())')==='{"shop":{"on":true,"weekday":6},"wash":{"on":true,"weekday":7},"clean":{"on":true,"weekday":3}}','routines default to Saturday, Sunday and Wednesday');
run(`config={routines:{wash:{on:false,weekday:2}}}`);ok(run('routineSettings().wash.on===false&&routineSettings().wash.weekday===2&&routineSettings().shop.on'),'saved routine choices win over the defaults');
run(`days={'2026-11-10':{tasks:[{id:'r1',title:'Vask tøj',routine:'wash'}]},'2026-11-09':{tasks:[{id:'r2',title:'Gør rent: støvsug',routine:'clean'},{id:'t1',title:'Ring til <tandlægen>',note:''}]}}`);
ok(run('overdue().map(t=>t.id).join()')==='r1,t1'||run('overdue().map(t=>t.id).sort().join()')==='r1,t1','a routine is late for two days, then it lets go; ordinary to-dos stay');

// One hanging to-do gets one question; routines never do.
ok(run('staleTask().id')==='t1','a to-do that is three days old is the one that hangs');
ok(run('staleHTML()').includes('Har stået siden mandag')&&run('staleHTML()').includes('&lt;tandlægen&gt;')&&!run('staleHTML()').includes('<tandlægen>'),'the question names the day and escapes the title');
ok(run('staleHTML().split("data-stale=").length-1')===3,'three answers: tomorrow, two minutes, drop');
ok(!run('todayHTML(now)').includes('tandlægen')&&run('todayHTML(now)').includes('<row Vask tøj late>'),'the hanging to-do is asked about once, not also listed');
(async()=>{
 await run(`resolveStale('small')`);
 ok(run(`days['2026-11-09'].tasks.length===1&&days[now].tasks[0].id==='t1'&&days[now].tasks[0].note==='Bare begynd. To minutter tæller.'&&!('late' in days[now].tasks[0])&&!('kind' in days[now].tasks[0])`),'"Kun 2 minutter" moves it to today as a small start');
 ok(run('staleTask()')===undefined&&run('staleHTML()')==='','nothing hangs afterwards');
 run(`days={'2026-11-08':{tasks:[{id:'t2',title:'Betal regning',note:'x'}]}}`);await run(`resolveStale('tomorrow')`);
 ok(run(`days['2026-11-13'].tasks[0].id==='t2'&&days['2026-11-13'].tasks[0].note==='x'&&days['2026-11-08'].tasks.length===0`),'"I morgen" moves it to tomorrow');
 run(`days={'2026-11-08':{tasks:[{id:'t3',title:'Ryd skab'}]}}`);await run(`resolveStale('drop')`);
 ok(run(`days['2026-11-08'].tasks.length===0&&!days[now]&&!days['2026-11-13']`),'"Drop den" removes it everywhere');

 // The rest of today, in order, and what is over is gone.
 run(`days={[now]:{tasks:[{id:'a',title:'Sen',time:'16:00'},{id:'b',title:'Tidlig',time:'11:00'},{id:'c',title:'Uden tid'},{id:'d',title:'Klaret',done:true}]}};evs=[{id:'e1',date:now,time:'08:00',title:'Forbi'},{id:'e2',date:now,time:'14:00',title:'Psykolog'},{id:'e3',date:'2026-11-13',time:'09:00',title:'Arbejde',leave:'08:10'},{id:'e4',date:'2026-11-13',time:'13:00',title:'Møde'},{id:'e5',date:'2026-11-13',time:'16:00',title:'Tandlæge'},{id:'e6',date:'2026-11-25',time:'10:00',title:'Langt ude'}]`);
 const todayView=run('todayHTML(now)');
 ok(todayView.includes('<event Psykolog>')&&!todayView.includes('Forbi')&&!todayView.includes('Arbejde'),'today shows what is left of today only');
 ok(todayView.indexOf('Tidlig')<todayView.indexOf('Sen')&&todayView.indexOf('Sen')<todayView.indexOf('Uden tid')&&!todayView.includes('Klaret'),'to-dos come in time order, done ones are gone');
 ok(run('comingHTML(now)').includes('<event Arbejde>')&&!run('comingHTML(now)').includes('Psykolog')&&!run('comingHTML(now)').includes('Langt ude'),'the next days exclude today and anything beyond a week');

 // Tomorrow at a glance, only in the evening.
 ok(run('tomorrowHTML()')==='','no look-ahead during the day');
 run(`minutes=19*60;days['2026-11-13']={tasks:[{id:'x',title:'Køb ind'}]};preps=[{id:'p1',title:'Pak tasken',date:now,done:false},{id:'p2',title:'Senere',date:'2026-11-13',done:false}]`);
 const tomorrow=run('tomorrowHTML()');
 ok(tomorrow.includes('<strong>09:00 · Arbejde</strong>')&&tomorrow.includes('Gå hjemmefra kl. 08:10'),'the evening shows the first thing tomorrow and when to leave');
 ok(tomorrow.includes('2 aftaler mere')&&tomorrow.includes('1 to-do')&&tomorrow.includes('Travl dag'),'and the size of the day');
 ok(tomorrow.includes('<prep Pak tasken>')&&!tomorrow.includes('Senere'),'what can be made ready tonight is right there');
 run(`evs=[];days={};preps=[]`);ok(run('tomorrowHTML()').includes('Ingen aftaler'),'an empty tomorrow says so');

 // Food spending stays off the overview until a budget is nearly used.
 ok(run('budgetHTML()')==='','no finance card without data');
 run(`finance={data:{months:[{month:'2026-11',categories:[{name:'Dagligvarer',spent:700,budget:1000},{name:'Mad ude',spent:50,budget:null}]}]}}`);ok(run('budgetHTML()')==='','nor while there is room in the budget');
 run(`finance.data.months[0].categories[0].spent=850`);ok(run('budgetHTML()')==='<finance>','it shows when 80 % of a budget is used');
 console.log(checks+' overview checks passed');
})().catch(error=>{console.error(error);process.exit(1)});
