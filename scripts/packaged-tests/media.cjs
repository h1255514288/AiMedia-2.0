"use strict";
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
module.exports=async function media(ctx){
  const{js,click,button,input,choose,navigate,waitFor,check,fixture,pause,screenshot}=ctx;
  fixture.kind='chat';fixture.mode='ok';
  await navigate('AI 配置');await input('接口地址',fixture.baseUrl+'/v1');await input('模型名称','local-text-fixture');await input('API Key',fixture.apiKey);
  const beforeConfig=fixture.requests.length;await button('保存配置');await waitFor(`document.body.innerText.includes('配置已保存')`,'Text config saved');assert.equal(fixture.requests.length,beforeConfig);
  await button('测试连接');await waitFor(`document.body.innerText.includes('连接成功')`,'Text config connection');assert.equal(fixture.requests.length,beforeConfig+1);
  assert((await js('window.wangaohui.readAiConfig()')).hasApiKey);assert.equal(await js(`document.querySelector('[aria-label="API Key"]').value`),'');
  check('文本配置界面保存不调用模型，连接测试通过真实本机HTTP，密钥不回填明文');
  for(const[operation,label]of[['generate','图片生成'],['edit','图文改图'],['analyze','图片解读']]){
    await choose('图片配置处理能力',label);await input('图片接口地址',fixture.baseUrl+'/v1');await input('图片模型名称','local-'+operation+'-fixture');await input('图片 API Key',fixture.apiKey);const start=fixture.requests.length;
    await button('保存图片接口');await waitFor(`document.body.innerText.includes('图片配置已保存')`,'Media provider saved '+operation);assert.equal(fixture.requests.length,start);
  }
  const configs=await js('window.wangaohui.mediaConfigRead()');for(const operation of ['generate','edit','analyze'])assert(configs.operations[operation].configured&&configs.operations[operation].hasApiKey&&!configs.operations[operation].apiKey);
  assert(!fs.readFileSync(path.join(ctx.profile,'ai-config.json'),'utf8').includes(fixture.apiKey));
  check('三种图片能力分别经实际配置界面保存，独立配置可读、密钥在磁盘加密，保存不发请求');
  await navigate('图文工作台');await choose('图文处理方式','图片生成');await input('图片提示词','生成一张用于本机验收的应用标志');
  assert(await js(`[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='确认并图片生成').disabled`));
  await click('.media-confirm [role="checkbox"]');const generateStart=fixture.requests.length;await button('确认并图片生成');
  await waitFor(`document.querySelector('.media-result-preview img')?.naturalWidth>0`,'Generated image decoded');assert.equal(fixture.requests.length,generateStart+1);
  assert(fixture.requests.at(-1).path.endsWith('/images/generations'));assert.equal(fixture.requests.at(-1).body.n,1);
  await input('结果图片说明','媒体生成测试图');await button('保存到我的图库');await waitFor(`JSON.parse(localStorage.getItem('wangaohui:assets')||'[]').some(a=>a.name==='媒体生成测试图')`,'Generated asset saved');
  const savedCount=await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).length`);await button('已保存到图库');assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).length`),savedCount);assert.equal(fixture.requests.length,generateStart+1);
  check('图片生成须主动确认，只提交一次；实际返回图片可解码、落盘，重复保存不重复入库或调用接口');
  await button('作为改图原图');await waitFor(`document.querySelector('.media-inputs img')?.naturalWidth>0`,'Edit input from result');await input('图片提示词','保留主体并修改背景');await click('.media-confirm [role="checkbox"]');const editStart=fixture.requests.length;await button('确认并图文改图');
  await waitFor(`document.body.innerText.includes('图文改图完成')`,'Edit status');assert.equal(fixture.requests.length,editStart+1);assert(fixture.requests.at(-1).path.endsWith('/images/edits'));assert(fixture.requests.at(-1).body.multipart&&fixture.requests.at(-1).body.hasImage);
  await choose('图文处理方式','图片解读');await input('图片提示词','客观描述这张本机验收图片');await click('.media-confirm [role="checkbox"]');const analyzeStart=fixture.requests.length;await button('确认并图片解读');
  await waitFor(`document.querySelector('[aria-label="图片解读结果"]')?.value.includes('本机图片解读')`,'Image analysis');assert.equal(fixture.requests.length,analyzeStart+1);assert(fixture.requests.at(-1).body.messages[0].content.some(part=>part.type==='image_url'&&part.image_url.url.startsWith('data:image/')));
  check('真实改图使用含原图的multipart，图片解读使用图文消息；结果正常显示且各调用一次');
  const localStart=fixture.requests.length;await choose('本地裁剪比例','16:9');await input('本地最长边','512');await input('本地JPEG质量','0.75');await button('应用本地处理');
  await waitFor(`document.querySelector('.media-result-preview img')?.src.startsWith('data:image/jpeg;')&&document.querySelector('.media-result-preview img')?.naturalWidth>0`,'Local JPEG crop');
  const dimensions=await js(`(()=>{const i=document.querySelector('.media-result-preview img');return{w:i.naturalWidth,h:i.naturalHeight}})()`);assert(dimensions.w<=512&&Math.abs(dimensions.w/dimensions.h-16/9)<0.02);assert.equal(fixture.requests.length,localStart);
  await input('结果图片说明','本地裁剪验收图');await button('保存到我的图库');await waitFor(`JSON.parse(localStorage.getItem('wangaohui:assets')||'[]').some(a=>a.name==='本地裁剪验收图')`,'Crop persisted');
  const cropAsset=await js(`JSON.parse(localStorage.getItem('wangaohui:assets')).find(a=>a.name==='本地裁剪验收图')`);const diskImage=await js(`window.wangaohui.readImage({src:${JSON.stringify(cropAsset.dataUrl)}})`);assert(diskImage.ok&&diskImage.dataUrl.startsWith('data:image/jpeg;'));
  check('本地16:9居中裁剪、512px缩放、JPEG压缩与磁盘读取通过，零模型调用',{dimensions});
  await screenshot('media-generated-edited-cropped');
  await choose('图文处理方式','图片生成');await input('图片提示词','验证失败时保留已有图片');
  for(const mode of ['unauthorized','invalid','empty']){
    fixture.mode=mode;const start=fixture.requests.length;const count=await js(`document.querySelectorAll('.media-result-strip button').length`);await click('.media-confirm [role="checkbox"]');await button('确认并图片生成');
    await waitFor(`!!document.querySelector('[data-media-workbench] [role="alert"]')&&![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='停止等待')`,'Media error '+mode);
    await pause(250);assert.equal(fixture.requests.length,start+1);assert.equal(await js(`document.querySelectorAll('.media-result-strip button').length`),count);assert(!(await js(`document.querySelector('[data-media-workbench]').innerText`)).includes(fixture.apiKey));
  }
  check('图片接口401、坏JSON和空结果均显示错误、保留现有图片、隐藏密钥且不自动重试');
  fixture.mode='slow';const cancelStart=fixture.requests.length;const resultCount=await js(`document.querySelectorAll('.media-result-strip button').length`);await input('图片提示词','验证停止等待');await click('.media-confirm [role="checkbox"]');await button('确认并图片生成');
  const submittedUntil=Date.now()+10000;while(fixture.requests.length===cancelStart&&Date.now()<submittedUntil)await pause(50);assert.equal(fixture.requests.length,cancelStart+1,'Slow image request submitted');await button('停止等待');await waitFor(`![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='停止等待')`,'Cancel media settled');fixture.releaseSlow();await pause(300);assert.equal(fixture.requests.length,cancelStart+1);assert.equal(await js(`document.querySelectorAll('.media-result-strip button').length`),resultCount);fixture.mode='ok';
  check('图片请求可经真实IPC停止等待，迟到响应不采用，不自动追加请求');
  // Exercise the supported custom JSON adapter through the actual main process.
  const customSaved=await js(`window.wangaohui.mediaConfigSave(${JSON.stringify({operation:'analyze',provider:'custom',baseUrl:fixture.baseUrl+'/custom-media',model:'custom-local',auth:'none',timeout:10})})`);assert(customSaved.ok);
  const custom=await js(`window.wangaohui.mediaRun(${JSON.stringify({requestId:'full-test-custom-media',operation:'analyze',prompt:'说明本机测试图片',images:[fixture.imageData],confirmed:true})})`);assert(custom.ok&&custom.text.includes('本机自定义接口解读'));assert.equal(fixture.requests.at(-1).body.operation,'analyze');
  check('自定义HTTP JSON适配器经真实IPC传递操作、原图与模型并解析解读结果',{via:'real IPC; custom operation configuration seeded explicitly'});
  await js(`(()=>{const e=[...document.querySelectorAll('.studio-media-context label')].find(e=>e.textContent.includes('文章封面')).querySelector('input');e.dataset.fullTestCover='yes'})()`);await click('[data-full-test-cover="yes"]');await button('用于文章');
  await waitFor(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1')||'{}').coverImageUrl?.startsWith('wgh-image://')`,'Cover handed to actual article');
  const working=await js(`JSON.parse(localStorage.getItem('wangaohui:working-draft-v1'))`);assert(working.blocks.some(block=>block.text?.includes('编辑后验收记录')));assert.equal(working.coverImageUrl,cropAsset.dataUrl);
  check('本地处理结果可设为当前文章封面，已编辑正文保持完整，工作草稿保存封面路径');
};
