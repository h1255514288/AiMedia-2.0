"use strict";
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {launch}=require('./packaged-tests/harness.cjs');
const {startFixture}=require('./packaged-tests/fixture.cjs');
const out=path.resolve('.tmp-full-test',new Date().toISOString().replace(/[:.]/g,'-'));
let context,fixture;
(async()=>{
  fixture=await startFixture();context=await launch({out,executable:process.argv[2]&&path.resolve(process.argv[2])});context.fixture=fixture;
  const{js,check,navigate,command,report,screenshot}=context;
  assert.equal(await js('window.wangaohui.appVersion()'),context.metadata.version);
  assert.equal(await js('window.wangaohui.updateCheck().then(x=>x.disabled)'),true);
  const config=await js('window.wangaohui.readAiConfig()');assert(!config.hasApiKey);
  const unconfigured=await js(`window.wangaohui.generateArticle({requestId:crypto.randomUUID(),sourceText:'本机验收素材',words:300})`);assert.equal(unconfigured.ok,false);assert.equal(fixture.requests.length,0);
  check('Fresh profile, real preload/version, disabled updates and missing text configuration fail without submitting a request');
  const pages=['工作台','创作工坊','选题与对标','图文工作台','图库中心','模板中心','资源管理','内容发布','账号中心','自动托管','Skill 管理','AI 配置','使用帮助'];
  for(const width of [1440,1024]){
    await command('Emulation.setDeviceMetricsOverride',{width,height:width===1440?1000:768,deviceScaleFactor:1,mobile:false});
    for(const name of pages){await navigate(name);assert(await js('document.documentElement.scrollWidth<=innerWidth+2'),'Overflow '+name+' at '+width)}
  }
  check('All thirteen pages navigate at 1440px and 1024px without horizontal overflow');
  await command('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  for(const moduleName of ['creation','media','gallery','operations']){
    report.currentModule=moduleName;await require('./packaged-tests/'+moduleName+'.cjs')(context);
  }
  const legacyPayload={baseUrl:fixture.baseUrl+'/image-host',testOnly:true};
  assert((await js(`window.wangaohui.saveImageHostConfig(${JSON.stringify(legacyPayload)})`)).ok);
  assert.deepEqual((await js('window.wangaohui.readImageHostConfig()')).config,legacyPayload);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(context.profile,'imagehost.json'))),legacyPayload);
  check('Legacy image-host IPC writes and reads the isolated user profile instead of the read-only app archive');
  await navigate('工作台');await screenshot('final-dashboard');
  assert.deepEqual(report.rendererErrors,[],'No uncaught renderer exceptions');
  report.limitations.push('No real API/platform credentials are configured. Text/image responses came from loopback fixtures; live login, account synchronization, model quality, real paid rewrite service and platform drafts/publication remain unverified.');
  report.fixtureRequests=fixture.requests.map(({path,method,mode,kind,authorized,closedBeforeResponse})=>({path,method,mode,kind,authorized,closedBeforeResponse}));
  report.ok=true;report.completedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log('PASS: packaged full-function checks ('+report.checks.length+' groups). Report: '+path.join(out,'report.json'));
})().catch(async error=>{
  console.error(error);if(context){context.report.ok=false;context.report.error=error.stack||String(error);try{await context.screenshot('failure');context.report.pageText=await context.js('document.body.innerText')}catch{}fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(context.report,null,2))}process.exitCode=1;
}).finally(async()=>{if(context)await context.close();if(fixture)await fixture.close()});
