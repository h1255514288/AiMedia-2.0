"use strict";
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {listen}=require('./harness.cjs');
async function startFixture(){
  const image=fs.readFileSync(path.resolve('build/icon.png'));
  const fixture={mode:'ok',kind:'chat',requests:[],apiKey:crypto.randomUUID(),image,imageData:'data:image/png;base64,'+image.toString('base64'),
    structure:{readerTask:'完成明确的创作任务',titlePromise:'说明操作目标与条件',openingFunction:'先说明适用对象与已有材料',sectionFunctions:['明确准备条件','按操作顺序提供可观察结果','检查完成状态与未解决问题'],evidencePattern:'用实际记录支持每个步骤',boundaries:'缺少记录的步骤保留待核实项',closingFunction:'以完成检查回应目标'},
    article:'# 本机图文流程验收\n\n本次测试使用本机准备的素材、图片和接口服务，检查文章从创作到图文排版的完整操作。测试记录与真实业务数据分开保存，不能据此推断实际传播效果。\n\n## 准备素材\n\n先确定文章要回答的问题，再整理已有事实。每项材料保留来源和时间，缺少证据的内容标为待核实，不编造采访、数字和操作效果。\n\n## 编排图文\n\n图片用于说明具体信息。操作截图放在相关步骤之后，图注交代来源与用途；同一层级的标题使用一致样式，并在窄屏预览中检查可读性。\n\n## 核对结果\n\n保存草稿后重新打开，确认正文、图片和指定封面仍然存在。接口返回错误时保留已有内容，停止等待后不自动追加调用。\n\n> 这是一份本机功能验收稿，不代表真实业务案例。\n\n- 检查正文与材料对应。\n- 检查图片和封面。\n- 核对平台草稿后再决定发布。'};
  const waiting=new Set();
  const server=http.createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);const raw=Buffer.concat(chunks),contentType=req.headers['content-type']||'';let body;try{body=JSON.parse(raw)}catch{body={multipart:/multipart/i.test(contentType),hasImage:raw.includes(Buffer.from('name="image"')),bytes:raw.length}}
    const entry={path:req.url,method:req.method,body,authorized:req.headers.authorization===`Bearer ${fixture.apiKey}`,mode:fixture.mode,kind:fixture.kind,closedBeforeResponse:false};fixture.requests.push(entry);
    res.on('close',()=>{if(!res.writableEnded)entry.closedBeforeResponse=true;waiting.delete(res)});
    const finish=()=>{
      waiting.delete(res);if(res.destroyed)return;
      res.setHeader('Content-Type','application/json');
      if(entry.mode==='unauthorized'){res.writeHead(401);return res.end(JSON.stringify({error:{message:'invalid '+fixture.apiKey}}))}
      if(entry.mode==='invalid')return res.end('not valid JSON');
      if(entry.mode==='empty')return res.end(JSON.stringify({choices:[],data:[]}));
      if(req.url==='/image.png'){res.setHeader('Content-Type','image/png');return res.end(image)}
      if(req.url==='/invalid-image')return res.end('not an image');
      if(req.url==='/gallery-feed')return res.end(JSON.stringify({items:[{title:'验收图库图片',imageUrl:fixture.baseUrl+'/image.png',sourceUrl:fixture.baseUrl+'/source',categoryId:'full-gallery',tags:['验收','图库'],creator:'本机测试',license:'仅本机验收'},{title:'验收无效图片',imageUrl:fixture.baseUrl+'/invalid-image',categoryId:'full-gallery',tags:['验收']}]}));
      if(/images\/(generations|edits)/.test(req.url)||req.url==='/custom-media'){
        if(req.url==='/custom-media'&&body.operation==='analyze')return res.end(JSON.stringify({text:'本机自定义接口解读：测试图片包含应用标志。'}));
        return res.end(JSON.stringify({data:[{b64_json:image.toString('base64'),revised_prompt:'本机测试图片'}]}))
      }
      const vision=body.messages?.some(message=>Array.isArray(message.content));
      const content=vision?'本机图片解读：这是一张用于验收的应用标志，图片内容由测试夹具提供。':entry.kind==='structure'?JSON.stringify(fixture.structure):entry.kind==='article'?fixture.article:'连接成功 OK';
      res.end(JSON.stringify({choices:[{message:{content}}]}));
    };
    if(entry.mode==='slow'){waiting.add(res);res.__finish=finish;const timer=setTimeout(finish,15000);timer.unref();res.once('close',()=>clearTimeout(timer));return}
    finish();
  });
  fixture.baseUrl='http://127.0.0.1:'+await listen(server);
  fixture.releaseSlow=()=>{for(const response of [...waiting])response.__finish?.()};
  fixture.close=async()=>{fixture.releaseSlow();server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve))};
  return fixture;
}
module.exports={startFixture};
