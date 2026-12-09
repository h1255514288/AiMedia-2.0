"use strict";
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {extractFile} = require('@electron/asar');
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const listen = server => new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve(server.address().port)})});

async function launch({out, executable=path.resolve('release-test/win-unpacked/aimedia-test.exe')}){
  const archive=path.join(path.dirname(executable),'resources/app.asar');
  const metadata=JSON.parse(extractFile(archive,'package.json'));
  assert.equal(metadata.buildFlavor,'local-test'); assert.equal(metadata.autoUpdateEnabled,false);
  fs.mkdirSync(out,{recursive:true});
  const profile=path.join(out,'profile');
  const report={executable,version:metadata.version,archiveSha256:crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex'),profile,checks:[],screenshots:[],rendererErrors:[],consoleErrors:[],blockedExternalRequests:[],limitations:[],seededData:[]};
  const probe=net.createServer(),port=await listen(probe);await new Promise(resolve=>probe.close(resolve));
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.VITE_DEV_SERVER_URL;
  const log=fs.createWriteStream(path.join(out,'application.log'));
  const child=spawn(executable,[`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--wgh-user-data-dir=${profile}`,'--wgh-hidden-test','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});
  let startupError,ws,sequence=0;const pending=new Map();child.on('error',error=>startupError=error);
  const close=async()=>{if(ws)ws.close();for(const task of pending.values())clearTimeout(task.timer);pending.clear();if(child.pid&&child.exitCode===null){const ended=new Promise(resolve=>child.once('exit',resolve));child.kill();await Promise.race([ended,pause(5000)])}log.end()};
  try{
    const until=Date.now()+30000;let target;
    while(Date.now()<until){if(startupError)throw startupError;if(child.exitCode!==null)throw Error('Application exited '+child.exitCode);try{target=(await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(item=>item.type==='page'&&item.url.startsWith('file:'));if(target)break}catch{}await pause(100)}
    assert(target,'No production renderer target');
    ws=new WebSocket(target.webSocketDebuggerUrl);
    const command=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},25000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))});
    ws.addEventListener('close',()=>{for(const task of pending.values()){clearTimeout(task.timer);task.reject(Error('Application connection closed'))}pending.clear()});
    ws.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const task=pending.get(message.id);if(task){clearTimeout(task.timer);pending.delete(message.id);message.error?task.reject(Error(JSON.stringify(message.error))):task.resolve(message.result)}}
      if(message.method==='Runtime.exceptionThrown')report.rendererErrors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);
      if(message.method==='Runtime.consoleAPICalled'&&message.params.type==='error')report.consoleErrors.push(message.params.args.map(arg=>arg.value||arg.description||'').join(' '));
      if(message.method==='Fetch.requestPaused'){const{requestId,request}=message.params;const url=new URL(request.url);const local=!/^https?:$/.test(url.protocol)||['localhost','127.0.0.1'].includes(url.hostname);if(!local)report.blockedExternalRequests.push(url.origin+url.pathname);command(local?'Fetch.continueRequest':'Fetch.failRequest',local?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{})}
    });
    await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
    const js=async expression=>{const result=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result?.value};
    const waitFor=async(expression,label='condition')=>{const end=Date.now()+20000;while(Date.now()<end){if(await js(`Boolean((${expression}))`))return;await pause(100)}throw Error('Not ready: '+label)};
    const click=async selector=>{const point=await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&!e.closest('[aria-hidden="true"]'));if(!e)throw Error('Missing control '+${JSON.stringify(selector)});if(e.disabled)throw Error('Disabled control '+${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);await command('Input.dispatchMouseEvent',{type:'mouseMoved',...point});for(const type of ['mousePressed','mouseReleased'])await command('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});await pause(160)};
    const button=async label=>{await js(`(()=>{const dialog=[...document.querySelectorAll('[role="dialog"][data-state="open"]')].at(-1),scope=dialog||document;const e=[...scope.querySelectorAll('button')].find(e=>e.getClientRects().length&&!e.closest('[inert]')&&!e.closest('[aria-hidden="true"]')&&e.textContent.trim()===${JSON.stringify(label)});if(!e)throw Error('Missing button '+${JSON.stringify(label)});e.dataset.fullTestClick='yes'})()`);await click('[data-full-test-click="yes"]');await js(`document.querySelector('[data-full-test-click]')?.removeAttribute('data-full-test-click')`)};
    const input=async(label,value)=>{await js(`(()=>{const e=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');if(!e)throw Error('Missing input '+${JSON.stringify(label)});Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);await pause(100)};
    const select=async(label,value)=>{await js(`(()=>{const e=document.querySelector('select[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');if(!e)throw Error('Missing native select');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);await pause(120)};
    const choose=async(label,text)=>{await click(`[role="combobox"][aria-label="${label}"]`);await waitFor(`!![...document.querySelectorAll('[role="option"]')].find(e=>e.textContent.trim()===${JSON.stringify(text)})`,'option '+text);await js(`(()=>{const e=[...document.querySelectorAll('[role="option"]')].find(e=>e.textContent.trim()===${JSON.stringify(text)});e.dataset.fullTestOption='yes'})()`);await click('[data-full-test-option="yes"]')};
    const navigate=async name=>{await click(`nav [aria-label="${name}"]`);await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent===${JSON.stringify(name)}`,name)};
    const screenshot=async name=>{await js('document.fonts.ready.then(()=>true)');const shot=await command('Page.captureScreenshot',{format:'png',fromSurface:true});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));report.screenshots.push(name+'.png')};
    const check=(name,details)=>{report.checks.push({name,status:'passed',...(details?{details}:{})});fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(report,null,2));console.log('PASS:',name)};
    const escape=async()=>{for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await pause(150)};
    await command('Runtime.enable');await command('Page.enable');await command('Fetch.enable',{patterns:[{urlPattern:'http://*'},{urlPattern:'https://*'}]});
    await command('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await waitFor(`window.wangaohui&&document.querySelector('nav')`,'Application ready');
    return{metadata,archive,out,profile,report,js,command,waitFor,click,button,input,select,choose,navigate,screenshot,check,escape,pause,close};
  }catch(error){await close();throw error}
}
module.exports={launch,listen,pause};
