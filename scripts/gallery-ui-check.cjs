const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
app.disableHardwareAcceleration();
const fixture = 'scripts/ui-test/.tmp-gallery-ui';
const out = path.resolve('.tmp-gallery-ui');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(fixture + '.html', '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="./.tmp-gallery-ui.tsx"></script></body></html>');
fs.writeFileSync(fixture + '.tsx', `
import React from 'react';
import {createRoot} from 'react-dom/client';
import GalleryCenter from '../../src/pages/GalleryCenter';
import '../../src/styles.css';
import '../../src/ui.css';
import '../../src/workspace.css';
const image=(color:string,title:string)=>{const canvas=document.createElement('canvas');canvas.width=720;canvas.height=460;const ctx=canvas.getContext('2d')!;ctx.fillStyle=color;ctx.fillRect(0,0,720,460);ctx.fillStyle='#ffffff';ctx.fillRect(50,65,390,280);ctx.fillStyle='#416655';ctx.font='24px sans-serif';ctx.fillText(title,80,120);ctx.fillRect(80,160,210,12);ctx.fillRect(80,200,280,12);ctx.fillStyle='#a0bbaa';ctx.fillRect(490,120,130,230);return canvas.toDataURL('image/png');};
const pictures=[image('#dce9df','Editor screenshot'),image('#bdd3c3','Work desk'),image('#8db09c','Nature cover'),image('#668975','Collected photo')];
const calls:any[]=[];const used:any[]=[];
(window as any).__galleryCalls=calls;(window as any).__galleryUsed=used;
let config={baseUrl:'',auth:'none',timeout:30,hasApiKey:false};
const items=Array.from({length:15},(_,index)=>({id:'remote-'+index,title:index===0?'编辑器截图':index===1?'在线封面':'自然照片 '+index,categoryId:index===0?'screenshots':'nature',tags:index===0?['界面','步骤']:['绿色','自然'],tagSource:'source+category-rules',sourceUrl:'https://example.invalid/photo/'+index,creator:'Mock author',license:'CC0',licenseUrl:'https://example.invalid/license',width:720,height:460,createdAt:'2026-12-09T01:00:00Z'}));
const categories=()=>[{id:'screenshots',name:'操作截图',count:items.filter(i=>i.categoryId==='screenshots').length},{id:'nature',name:'自然风景',count:items.filter(i=>i.categoryId==='nature').length}];
let polls=0;let job:any;
const api:any={
galleryConfigRead:async()=>({ok:true,...config}),
galleryConfigSave:async(payload:any)=>{config={baseUrl:payload.baseUrl,auth:payload.auth,timeout:payload.timeout,hasApiKey:!!payload.apiKey||config.hasApiKey&&!payload.clearApiKey};return {ok:true,...config};},
galleryCategories:async()=>({ok:true,configured:!!config.baseUrl,categories:categories()}),
gallerySearch:async(payload:any)=>{if((window as any).__galleryFailSearch)throw Error('模拟连接失败');if(payload.q==='old')await new Promise(r=>setTimeout(r,650));let rows=items.filter(item=>(!payload.category||item.categoryId===payload.category)&&(!payload.q||item.title.includes(payload.q)));return{ok:true,configured:true,items:rows.slice((payload.page-1)*payload.pageSize,payload.page*payload.pageSize),total:rows.length,page:payload.page,pageSize:payload.pageSize};},
galleryReadImage:async({id}:any)=>{const item=items.find(i=>i.id===id);if(!item)throw Error('图片不存在');const index=Number(id.replace('remote-',''));return{ok:true,id,dataUrl:pictures[index===0?0:index===1?2:index===99?3:1],item};},
galleryCollect:async(payload:any)=>{polls=0;job={id:'job-fixture',categoryId:payload.categoryId,query:payload.query,limit:payload.limit,status:'running',createdAt:'2026-12-09T01:00:00Z',updatedAt:'2026-12-09T01:00:00Z',processed:0,added:0,duplicates:0,skipped:0,failed:0,imageIds:[],errors:[]};return{ok:true,job};},
galleryJob:async()=>{polls++;if(!items.some(i=>i.id==='remote-99'))items.push({...items[1],id:'remote-99',title:'采集的新图'});job={...job,status:'partial',processed:3,added:1,duplicates:1,failed:1,imageIds:['remote-99'],errors:[{item:'source-unavailable',message:'来源暂不可用'}]};return{ok:true,job};},
selectImages:async()=>({ok:true,images:[{name:'新封面.png',dataUrl:pictures[2]},{name:'重复截图.png',dataUrl:pictures[0]}]}),
saveImage:async({dataUrl}:any)=>({ok:true,url:dataUrl}),readImage:async({src}:any)=>({ok:true,dataUrl:src})
};
(window as any).wangaohui=new Proxy(api,{get(target,name){return typeof target[name]==='function'?async(...args:any[])=>{calls.push({name,args});return target[name](...args)}:undefined;}});
localStorage.clear();localStorage.setItem('wangaohui:assets',JSON.stringify([{id:'local-screen',kind:'图片',name:'工具操作截图',dataUrl:pictures[0],tags:['旧截图分类','步骤'],createdAt:'2026-12-09T01:00:00Z'},{id:'local-work',kind:'图片',name:'桌面工作场景',dataUrl:pictures[1],category:'工作学习',tags:['办公'],tagSource:'manual',createdAt:'2026-12-09T01:00:00Z'}]));
createRoot(document.getElementById('root')!).render(<div className="studio-shell" style={{padding:24,marginLeft:210,minWidth:0}}><GalleryCenter active onUseImage={image=>used.push(image)} onOpenMedia={image=>used.push({...image,action:'media'})}/></div>);
`);
const cleanup = () => { for (const ext of ['tsx', 'html']) fs.rmSync(fixture + '.' + ext, { force: true }); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = { checks: [], screenshots: [] };
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 1000, useContentSize: true, show: false, webPreferences: { partition: 'gallery-check-' + Date.now(), backgroundThrottling: false } });
  const external = []; const errors = [];
  win.webContents.on('render-process-gone', (_event, details) => { fs.writeFileSync(path.join(out, 'renderer-exit.json'), JSON.stringify(details)); console.error('Renderer exited:', details); app.exit(1); });
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 2 && !message.includes('Electron Security Warning')) errors.push(message); });
  win.webContents.session.webRequest.onBeforeRequest((details, callback) => { const blocked = /^https?:/.test(details.url) && !['127.0.0.1', 'localhost'].includes(new URL(details.url).hostname); if (blocked) external.push(details.url); callback({ cancel: blocked }); });
  const js = source => win.webContents.executeJavaScript(source);
  const waitFor = async (expression, description, timeout = 15000) => { const until = Date.now() + timeout; while (Date.now() < until) { if (await js(expression)) return; await sleep(100); } assert.fail(description); };
  const click = async selector => {
    let point;
    for (let attempt = 0; attempt < 15; attempt++) {
      point = await js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing '+${JSON.stringify(selector)});if(el.disabled)throw Error('Disabled '+${JSON.stringify(selector)});el.scrollIntoView({block:'nearest'});const rect=el.getBoundingClientRect(),x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2),top=document.elementFromPoint(x,y);return{x,y,clear:!!top&&(top===el||el.contains(top))};})()`);
      if (point.clear) break; await sleep(80);
    }
    assert(point?.clear, 'Blocked control: ' + selector);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: point.x, y: point.y });
    await sleep(150);
  };
  const button = async name => { await js(`(()=>{const dialog=[...document.querySelectorAll('[role="dialog"][data-state="open"]')].at(-1),scope=dialog||document;const el=[...scope.querySelectorAll('button')].find(el=>el.getClientRects().length&&!el.closest('[inert]')&&el.textContent.trim()===${JSON.stringify(name)});if(!el)throw Error('Missing button '+${JSON.stringify(name)});el.dataset.galleryTestButton='target';})()`); await click('[data-gallery-test-button="target"]'); await js(`document.querySelector('[data-gallery-test-button="target"]')?.removeAttribute('data-gallery-test-button')`); };
  const input = async (label, value) => { await js(`(()=>{const el=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');if(!el)throw Error('Missing input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`); await sleep(100); };
  const select = async (label, value) => { await js(`(()=>{const el=document.querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(130); };
  const check = description => { report.checks.push(description); fs.writeFileSync(path.join(out, 'progress.json'), JSON.stringify(report, null, 2)); console.log('PASS:', description); };
  const timed = (promise, label) => Promise.race([promise, new Promise((_resolve, reject) => setTimeout(() => reject(Error(label)), 4000))]);
  const screenshot = async name => { await timed(js('Promise.all([...document.images].map(image=>{image.loading="eager";return image.decode().catch(()=>{})}))'), 'Image decode timed out'); await timed(js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))'), 'Frame timed out'); await sleep(100); const file = path.join(out, name + '.png'); fs.writeFileSync(file, (await timed(win.capturePage(), 'Capture timed out')).toPNG()); report.screenshots.push(file); };
  try {
    await win.loadURL('http://127.0.0.1:5173/' + fixture + '.html');
    win.webContents.focus();
    await waitFor(`document.querySelectorAll('[data-gallery-card]').length===2`, 'Local library loaded');
    assert.equal(await js(`window.__galleryCalls.filter(c=>c.name==='gallerySearch'||c.name==='galleryCollect').length`), 0);
    await screenshot('1440-local');
    await button('旧截图分类1');
    assert.equal(await js(`document.querySelectorAll('[data-gallery-card]').length`), 1);
    await input('搜索本机图片', '没有匹配');
    await waitFor(`document.body.innerText.includes('没有匹配的图片')`, 'Search empty state');
    await button('清空筛选');
    check('Local legacy tags remain categories; search resets accurately without online calls');
    await button('上传图片');
    await waitFor(`!!document.querySelector('[role=dialog]')`, 'Upload dialog');
    await input('上传图片分类', '封面插画'); await input('上传图片标签', '绿色，封面'); await button('确认入库');
    await waitFor(`JSON.parse(localStorage.getItem('wangaohui:assets')).length===3`, 'Upload deduplicated by bytes');
    assert((await js(`document.querySelector('.gallery-status').textContent`)).includes('跳过 1 张'));
    await click('[data-gallery-card="local-screen"] .gallery-card-preview');
    await input('图片分类', '操作截图'); await input('图片标签', '工具，教程'); await button('保存分类与标签');
    assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).find(i=>i.id==='local-screen').category`), '操作截图');
    await click('[data-gallery-card="local-screen"] .gallery-card-preview'); await button('设为封面');
    assert.equal(await js(`window.__galleryUsed.at(-1).usage`), 'cover');
    await click('[data-gallery-card="local-screen"] .gallery-card-preview'); await button('进入图文处理');
    assert.equal(await js(`window.__galleryUsed.at(-1).action`), 'media');
    check('Upload persists bytes with duplicate prevention, metadata edits and real image handoffs');
    await click('#gallery-tab-online');
    await waitFor(`document.body.innerText.includes('连接你的在线图库')`, 'Unconfigured guidance');
    await button('配置服务地址'); await input('图库服务地址', 'http://127.0.0.1:8787'); await select('图库鉴权方式', 'bearer'); await input('图库连接密钥', 'fixture-secret-not-in-url'); await button('保存连接');
    await waitFor(`document.querySelectorAll('[data-gallery-card]').length===12`, 'Online first page');
    assert((await js(`window.__galleryCalls.filter(c=>c.name==='galleryReadImage').length`)) >= 12);
    assert.equal(await js(`Array.from(document.querySelectorAll('[data-gallery-card] img')).some(i=>i.src.includes('fixture-secret')||/^https?:/.test(i.src))`), false);
    await button('下一页'); await waitFor(`document.querySelectorAll('[data-gallery-card]').length===3`, 'Remote pagination'); await button('上一页');
    await waitFor(`document.querySelectorAll('[data-gallery-card]').length===12`, 'Return first page');
    await screenshot('1440-online');
    await button('连接设置');
    assert.equal(await js(`document.querySelector('[aria-label="图库连接密钥"]').value`), ''); await button('取消');
    check('Online config never echoes saved keys; authenticated previews use IDs and pagination works');
    await click('[data-gallery-card="remote-0"] .gallery-card-preview'); await button('导入本机');
    await waitFor(`document.querySelector('.gallery-status')?.textContent.includes('已在本机')`, 'Remote duplicate reused');
    assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).length`), 3);
    assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).find(i=>i.id==='local-screen').gallerySources[0].license`), 'CC0');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await sleep(150);
    await js(`window.__galleryFailSearch=true`); await click('[aria-label="刷新在线图库"]');
    await waitFor(`document.body.innerText.includes('模拟连接失败')`, 'Visible service error');
    await js(`window.__galleryFailSearch=false`); await button('重新加载'); await waitFor(`document.querySelectorAll('[data-gallery-card]').length===12`, 'Retry recovers');
    await input('搜索在线图片', 'old'); await button('搜索'); await input('搜索在线图片', '在线封面'); await button('搜索'); await sleep(800);
    assert.equal(await js(`document.querySelectorAll('[data-gallery-card]').length`), 1);
    assert.equal(await js(`document.querySelector('.gallery-card-title').textContent`), '在线封面');
    check('Remote duplicate import preserves local count; service errors recover and stale searches cannot replace the latest result');
    await click('#gallery-tab-collect'); await select('采集目标分类', 'nature'); await input('采集搜索词', '自然'); await input('采集数量', '3'); await button('开始分类采集');
    await waitFor(`document.body.innerText.includes('部分完成')`, 'Collection poll terminal state');
    assert((await js(`document.querySelector('.gallery-job-errors').textContent`)).includes('来源暂不可用'));
    await button('导入本次结果 1 张'); await waitFor(`JSON.parse(localStorage.getItem('wangaohui:assets')).length===4`, 'Only job imageIds imported');
    const collected = await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).find(i=>i.remoteId==='remote-99')`);
    assert.equal(collected.creator, 'Mock author'); assert.equal(collected.license, 'CC0'); assert.equal(collected.tagSource, 'source+category-rules');
    await screenshot('1440-collection');
    check('Collection tracks counts and per-item errors, then imports only this job’s IDs with provenance');
    console.log('Checking batch category…');
    await click('#gallery-tab-local'); console.log('Batch: local tab'); await click('[aria-label="选择当前页全部图片"]'); console.log('Batch: selected'); await button('批量分类'); console.log('Batch: opened dialog'); await input('批量图片分类', '专题配图'); console.log('Batch: filled category'); await button('保存分类'); console.log('Batch: saved');
    assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).every(i=>i.category==='专题配图')`), true);
    console.log('Checking removal confirmation…'); await button('移除'); await button('取消');
    assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).length`), 4);
    await screenshot('1440-organized');
    win.setContentSize(1024, 900); await sleep(250); await screenshot('1024-local');
    assert.equal(await js(`document.documentElement.scrollWidth>innerWidth+1`), false, 'No horizontal overflow at 1024');
    await js(`document.querySelector('#gallery-tab-local').focus()`); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' });
    await waitFor(`document.querySelector('#gallery-tab-online').getAttribute('aria-selected')==='true'`, 'Keyboard tab navigation');
    check('Batch categories preserve image records; removal requires confirmation; 1024 layout and keyboard tabs work');
    assert.deepEqual(external, [], 'No real external requests'); assert.deepEqual(errors, [], 'No renderer errors');
    check('No external network or real collection/model calls occurred');
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log('Gallery UI checks passed:', report.checks.length); win.destroy(); cleanup(); app.exit(0);
  } catch (failure) { console.error(failure); fs.writeFileSync(path.join(out, 'failure.json'), JSON.stringify({ error: String(failure), errors, external }, null, 2)); try { await screenshot('failure'); } catch {} win.destroy(); cleanup(); app.exit(1); }
});
app.on('window-all-closed', () => {});
