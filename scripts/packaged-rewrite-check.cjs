"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {launch,listen}=require('./packaged-tests/harness.cjs');
const out=path.resolve('.tmp-packaged-rewrite',new Date().toISOString().replace(/[:.]/g,'-'));
let context,server,mode='changed',requests=0;
(async()=>{
 const apiKey=crypto.randomUUID();
 server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;requests++;
  try{assert.equal(req.headers.authorization,'Bearer '+apiKey);assert.equal(req.url,'/v1/chat/completions');const body=JSON.parse(raw),payload=JSON.parse(body.messages.find(m=>m.role==='user').content);assert.equal(body.model,'packaged-rewrite-local');assert(!payload.blocks.some(b=>b.type==='image'));
   if(mode==='error'){res.writeHead(503);res.end(JSON.stringify({error:{message:'Local rewrite fixture unavailable'}}));return;}
   const blocks=payload.blocks.map(b=>mode==='changed'&&b.id==='live-body'?{...b,text:'先核对资料，再把操作步骤写清楚。'}:b);
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({blocks})}}]}));
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:{message:e.message}}));}
 });const port=await listen(server);
 context=await launch({out,executable:process.argv[2]&&path.resolve(process.argv[2])});
 const {js,waitFor,command,navigate,click,button,screenshot,check,report,pause}=context;
 assert.equal(await js(`typeof window.wangaohui.editorialRewrite`),'function','Use the updated test package');
 const cfg=await js(`window.wangaohui.saveAiConfig(${JSON.stringify({baseUrl:`http://127.0.0.1:${port}/v1`,apiPath:'/chat/completions',model:'packaged-rewrite-local',apiKey,timeout:30})})`);assert(cfg.ok);
 const png='data:image/png;base64,'+fs.readFileSync('build/icon.png').toString('base64');const saved=await js(`window.wangaohui.saveImage(${JSON.stringify({dataUrl:png,kind:'library'})})`);assert(saved.ok);
 const blocks=[{id:'live-title',type:'title',text:'真实程序表达修订验收'},{id:'live-heading',type:'h2',text:'把操作写具体'},{id:'live-body',type:'p',text:'随着数字化进程不断发展，我们需要进一步提升文章质量。'},{id:'live-image',type:'image',src:saved.url,text:'独立的原图图注'},{id:'live-list',type:'list',items:['核对原始资料。','保留操作条件。']},{id:'live-card',type:'card',text:'读者不应猜测下一步操作。'}];
 const history={id:'packaged-rewrite-document',title:blocks[0].text,time:new Date().toISOString(),tag:'本机验收资料',source:'studio',kind:'article',templateId:'t33',layoutMode:'fixed',blocks,coverImageUrl:saved.url,status:'发布失败',error:'上一轮测试发布失败'};
 const draft={source:'本机明确播种验收资料，不是真实用户作品。',blocks,coverImageUrl:saved.url,contentType:'article',historyId:history.id,savedAt:new Date().toISOString()};
 await js(`localStorage.setItem('wangaohui:working-draft-v1',${JSON.stringify(JSON.stringify(draft))});localStorage.setItem('wangaohui:articleHistory',${JSON.stringify(JSON.stringify([history]))});localStorage.setItem('wangaohui:articleLayoutMode','fixed');localStorage.setItem('wangaohui:lastArticleTemplate','t33');true`);
 const reload=async()=>{await command('Page.reload');await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent==='工作台'`,'App ready');await navigate('创作工坊');await click('.creation-stepper button:nth-child(2)');};await reload();
 await button('去 AI / 降低 AI 痕迹');await waitFor(`document.querySelector('[data-editorial-rewrite]')?.innerText.includes('packaged-rewrite-local')`,'Configured custom text model');assert.equal(requests,0);
 await button('生成修订候选');await waitFor(`document.querySelector('[data-rewrite-state="candidate"]')`,'Real IPC/HTTP rewrite candidate');assert.equal(requests,1);
 assert.equal((await js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))`)).blocks[2].text,blocks[2].text);
 check('实际EXE使用独立自有文字配置经真实IPC和HTTP生成候选，候选阶段不覆盖正文');
 await screenshot('candidate-comparison');await button('采用修订');await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')).blocks[2].text==='先核对资料，再把操作步骤写清楚。'`,'Candidate adopted and saved');
 const adopted=await js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))`);assert.deepEqual(adopted.blocks.filter(b=>b.id!=='live-body'),blocks.filter(b=>b.id!=='live-body'));assert.equal(adopted.coverImageUrl,saved.url);const versions=await js(`JSON.parse(localStorage.getItem('wangaohui:articleHistory'))`);assert.equal(versions.length,2);assert.deepEqual(versions.find(h=>h.tag==='修订前备份').blocks,blocks);assert.equal(requests,1);
 assert.equal(versions.find(h=>h.id===history.id).status,'待发布');assert.equal(versions.find(h=>h.id===history.id).error,undefined);assert.equal(versions.find(h=>h.tag==='修订前备份').status,'发布失败');assert.equal(versions.find(h=>h.tag==='修订前备份').error,history.error);
 await reload();assert.deepEqual((await js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))`)).blocks,adopted.blocks);
 check('采用前真实保存原稿备份和修订，保留图片/图注/封面/类型/稳定ID，重新载入不丢失且不多次调用');
 mode='same';await button('去 AI / 降低 AI 痕迹');await button('生成修订候选');await waitFor(`document.querySelector('[data-rewrite-state="unchanged"]')`,'Identical response');assert.equal(requests,2);assert(await js(`[...document.querySelectorAll('.editorial-rewrite-dialog button')].find(e=>e.textContent==='采用修订').disabled`));await button('关闭');
 check('真实返回原样文字时明确显示无变化并禁用采用，不伪报改写生效');
 mode='error';await button('去 AI / 降低 AI 痕迹');await button('生成修订候选');await waitFor(`document.querySelector('[data-editorial-rewrite] [role="alert"]')?.innerText.includes('503')`,'Provider failure');await pause(250);assert.equal(requests,3);assert.deepEqual((await js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))`)).blocks,adopted.blocks);
 check('真实HTTP失败显示服务错误，保留原文，不隐式重试或再次备份');
 assert.deepEqual(report.rendererErrors,[]);assert.deepEqual(report.consoleErrors,[]);report.ok=true;report.requests=requests;report.seededData.push('Explicit isolated fixture article, local image, loopback model and no platform account.');report.limitations.push('HTTP responses are local fixtures. Real model quality is verified separately, no platform publishing occurs.');fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log('PASS: packaged rewrite '+report.checks.length+' groups: '+path.join(out,'report.json'));
})().catch(async e=>{console.error(e);process.exitCode=1;if(context){context.report.ok=false;context.report.error=e.stack;await context.screenshot('failure').catch(()=>{});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(context.report,null,2));}}).finally(async()=>{if(context)await context.close();if(server)await new Promise(r=>server.close(r));});
