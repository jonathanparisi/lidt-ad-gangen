const fs=require('fs'),vm=require('vm'),assert=require('assert');
(async()=>{
 const src=fs.readFileSync(__dirname+'/../public/app.js','utf8'),part=src.slice(src.indexOf('let loginBusy=false;'),src.indexOf("\n$('close-panel')"));
 const elements={},buttons=[],listeners={};
 function element(id){return elements[id]||(elements[id]= {value:'',hidden:false,disabled:false,dataset:{},classList:{toggle(){},add(){},remove(){}},setAttribute(){},addEventListener(type,fn){this[type]=fn},focus(){},innerHTML:''})}
 for(const key of [...'1234567890','delete'])buttons.push({...element('key'+key),dataset:{pin:key},click(){this.onclick()}});
 const dots=Array.from({length:4},()=>element('dot'+Math.random()));
 let requests=0,initialized=0,fail=false;
 const context={status:{pinLength:4},$:element,document:{querySelectorAll:s=>s==='#pin-dots span'?dots:buttons,querySelector:s=>buttons.find(b=>s===`[data-pin="${b.dataset.pin}"]`),addEventListener:(type,fn)=>listeners[type]=fn},api:async(action,method,data)=>{requests++;assert.equal(data.password.length,4);if(fail)throw Error('Forkert kode');return {ok:true}},init:async()=>{initialized++},setTimeout:fn=>fn()};
 vm.createContext(context);vm.runInContext(part,context);element('login').hidden=false;vm.runInContext('setupPin()',context);
 const press=key=>listeners.keydown({key,target:{},preventDefault(){}});
 press('1');press('2');press('Backspace');assert.equal(element('password').value,'1');assert.equal(requests,0);
 press('2');press('3');press('4');await new Promise(setImmediate);assert.equal(requests,1);assert.equal(initialized,1);assert.equal(element('password').value,'');
 fail=true;for(const key of '1234')press(key);await new Promise(setImmediate);assert.equal(requests,2);assert.equal(element('password').value,'');assert.equal(element('login-message').textContent,'Forkert kode');assert(buttons.every(b=>!b.disabled));
 element('password').value='a12b345';element('password').input();await new Promise(setImmediate);assert.equal(requests,3);assert.equal(element('password').value,'');
 console.log('PIN keyboard, deletion, automatic login, paste and retry checks passed');
})().catch(error=>{console.error(error);process.exitCode=1});
