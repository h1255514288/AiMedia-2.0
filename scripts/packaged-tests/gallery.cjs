"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createGalleryServer } = require("../../server/gallery-server.cjs");

// Uses only media assets created by this test run and a loopback gallery server.
module.exports = async function galleryTests(ctx) {
  const { js, waitFor, click, button, input, select, navigate, screenshot, check, fixture } = ctx;
  const localAssets = () => js(`JSON.parse(localStorage.getItem('wangaohui:assets')||'[]')`);
  const filesUnder = directory => {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
      ? filesUnder(path.join(directory, entry.name)) : [path.join(directory, entry.name)]).sort();
  };
  const before = await localAssets();
  const png = before.find(item => item.name === "媒体生成测试图");
  const jpeg = before.find(item => item.name === "本地裁剪验收图");
  assert(png && jpeg && png.id !== jpeg.id, "Gallery tests require the two explicitly created media test assets");
  const renamed = "图库验收主图";

  await navigate("图库中心"); await click("#gallery-tab-local");
  await input("搜索本机图片", "媒体生成测试图");
  await waitFor(`document.querySelectorAll('[data-gallery-card]').length===1`, "Local gallery name search");
  await click('[aria-label="查看图片 媒体生成测试图"]');
  await input("图片名称", renamed); await input("图片分类", "验收截图"); await input("图片标签", "本机验收，接口测试");
  await button("保存分类与标签");
  const renamedAsset = (await localAssets()).find(item => item.id === png.id);
  assert.equal(renamedAsset.name, renamed); assert.equal(renamedAsset.category, "验收截图");
  assert.deepEqual(renamedAsset.tags, ["本机验收", "接口测试"]); assert.equal(renamedAsset.tagSource, "manual");
  await input("搜索本机图片", "接口测试");
  await waitFor(`document.querySelectorAll('[data-gallery-card]').length===1`, "Edited tag searchable");
  await input("搜索本机图片", "不存在的图片FULL_GALLERY_EMPTY");
  await waitFor(`document.querySelector('#gallery-panel-local')?.innerText.includes('没有匹配的图片')`, "Local search empty state");
  await button("清空筛选");
  check("本机图库可按名称和标签搜索，详情改名、分类、标签真实保存，空结果和清空筛选正确", { assets: [png.id, jpeg.id], fixtureOnly: true });

  await click(`[aria-label="选择图片 ${renamed}"]`); await click('[aria-label="选择图片 本地裁剪验收图"]');
  await button("批量分类"); await input("批量图片分类", "全功能验收分类"); await button("保存分类");
  let saved = await localAssets();
  for (const id of [png.id, jpeg.id]) assert.equal(saved.find(item => item.id === id).category, "全功能验收分类");
  await button("取消选择"); await click('[aria-label="选择图片 本地裁剪验收图"]');
  const countBeforeDelete = saved.length;
  await button("移除"); await button("取消"); assert.equal((await localAssets()).length, countBeforeDelete);
  await button("移除"); await button("确认移除");
  await waitFor(`!JSON.parse(localStorage.getItem('wangaohui:assets')||'[]').some(item=>item.id===${JSON.stringify(jpeg.id)})`, "Confirmed test JPEG record removal");
  saved = await localAssets(); assert.equal(saved.length, countBeforeDelete - 1); assert(saved.some(item => item.id === png.id));
  for (const item of before.filter(item => item.id !== jpeg.id)) assert(saved.some(value => value.id === item.id), "Unrelated assets must remain");
  check("批量分类仅更新所选记录；取消移除保留记录，确认只移除本轮JPEG测试资产，其他图片保留", { removedRecord: jpeg.id, physicalFileDeletion: false });

  fixture.mode = "ok";
  const gallery = createGalleryServer({ dataDir: path.join(ctx.out, "gallery-server"), config: {
    port: 0, token: fixture.apiKey,
    categories: [{ id: "full-gallery", name: "验收图片", keywords: ["验收"] }],
    sources: [{ id: "full-gallery-fixture", name: "本机验收清单", enabled: true, trusted: true,
      url: fixture.baseUrl + "/gallery-feed", allowedImageHosts: [new URL(fixture.baseUrl).host], categoryIds: ["full-gallery"] }],
  } });
  let stopped = false;
  try {
    const address = await gallery.listen(); const serverUrl = "http://127.0.0.1:" + address.port;
    await button("连接设置"); await input("图库服务地址", serverUrl); await select("图库鉴权方式", "bearer"); await input("图库连接密钥", fixture.apiKey); await button("保存连接");
    const config = await js(`window.wangaohui.galleryConfigRead()`); assert(config.ok && config.hasApiKey && !config.apiKey);
    await click("#gallery-tab-collect");
    await waitFor(`!!document.querySelector('[aria-label="采集目标分类"] option[value="full-gallery"]')`, "Real gallery categories loaded");
    await select("采集目标分类", "full-gallery"); await input("采集搜索词", "验收"); await input("采集数量", "2");
    await button("开始分类采集"); await waitFor(`document.querySelector('.gallery-job-state')?.textContent==='部分完成'`, "Collection reports a real invalid image");
    const jobId = await js(`document.querySelector('.gallery-job-id').textContent.replace(/^任务\\s+/,'').trim()`);
    const result = await js(`window.wangaohui.galleryJob({id:${JSON.stringify(jobId)}})`);
    assert(result.ok && result.job.status === "partial"); assert.equal(result.job.failed, 1); assert.equal(result.job.added, 1); assert.equal(result.job.imageIds.length, 1);
    assert.equal(result.job.errors[0].item,'items[1]');
    const errorText=await js(`document.querySelector('.gallery-job-errors').innerText`);
    assert(errorText.includes(result.job.errors[0].item)&&errorText.includes(result.job.errors[0].message));
    const assetCount = (await localAssets()).length; const physicalBefore = filesUnder(path.join(ctx.profile, "images"));
    await button("导入本次结果 1 张");
    await waitFor(`JSON.parse(localStorage.getItem('wangaohui:assets')||'[]').find(item=>item.id===${JSON.stringify(png.id)})?.gallerySources?.length>0`, "Duplicate import keeps provenance");
    const afterImport = await localAssets(); const merged = afterImport.find(item => item.id === png.id);
    assert.equal(afterImport.length, assetCount); assert.deepEqual(filesUnder(path.join(ctx.profile, "images")), physicalBefore);
    assert.equal(merged.name, renamed); assert.equal(merged.category, "全功能验收分类"); assert(merged.tags.includes("本机验收"));
    const relation = merged.gallerySources.find(source => source.server === serverUrl && source.imageId === result.job.imageIds[0]);
    assert(relation && relation.category === "验收图片" && relation.license === "仅本机验收" && relation.creator === "本机测试");
    check("真实分类采集的坏PNG逐项报错并部分完成，只导入本次一个成功ID；相同字节复用本机文件与资产并追加许可、分类和出处关联", {
      transport: "real loopback gallery/HTTP/IPC", jobId, jobStatus: result.job.status, added: result.job.added, failed: result.job.failed,
      duplicateAssetId: png.id, fileCountBefore: physicalBefore.length, fileCountAfter: filesUnder(path.join(ctx.profile, "images")).length,
    });

    await button("查看分类并选择导入");
    await waitFor(`document.querySelectorAll('#gallery-panel-online [data-gallery-card]').length===1`, "Online gallery successful item");
    await js(`document.querySelector('#gallery-panel-online .gallery-card-preview')?.scrollIntoView({block:'center'})`);
    await waitFor(`[...document.querySelectorAll('#gallery-panel-online .gallery-card-preview img')].some(image=>image.src.startsWith('data:image/')&&image.complete&&image.naturalWidth>0)`, "Authenticated online image preview decoded");
    assert.equal(await js(`[...document.querySelectorAll('#gallery-panel-online img')].some(image=>/^https?:/.test(image.src))`), false);
    await click('[aria-label="查看图片 验收图库图片"]');
    await waitFor(`document.querySelector('.gallery-detail-preview img')?.naturalWidth>0`, "Authenticated detail preview");
    assert((await js(`document.querySelector('.gallery-source-details').innerText`)).includes("仅本机验收"));
    await ctx.escape(); await button("连接设置");
    assert.equal(await js(`document.querySelector('[aria-label="图库连接密钥"]').value`), ""); await button("取消");
    await input("搜索在线图片", "不存在FULL_ONLINE_EMPTY"); await button("搜索");
    await waitFor(`document.querySelector('#gallery-panel-online')?.innerText.includes('这里还没有匹配的图片')`, "Online search empty state");
    await input("搜索在线图片", "验收"); await button("搜索");
    await waitFor(`document.querySelectorAll('#gallery-panel-online [data-gallery-card]').length===1`, "Online search restored");
    await screenshot("gallery-online-authenticated");
    check("在线图库搜索与空结果正确，真实鉴权预览为已解码dataURL，详情保留许可且配置不回填密钥", { transport: "real authenticated local service", publicCredentials: false });

    await gallery.close(); stopped = true;
    await click('[aria-label="刷新在线图库"]');
    await waitFor(`!!document.querySelector('#gallery-panel-online .gallery-error')`, "Stopped server error shown");
    assert((await js(`document.querySelector('#gallery-panel-online .gallery-error').innerText`)).includes("重新加载"));
    await button("连接设置"); await input("图库服务地址", ""); await select("图库鉴权方式", "none"); await button("保存连接");
    await waitFor(`document.querySelector('#gallery-panel-online')?.innerText.includes('连接你的在线图库')`, "Empty online configuration guidance");
    const cleared = await js(`window.wangaohui.galleryConfigRead()`); assert(!cleared.baseUrl && !cleared.hasApiKey);
    await click("#gallery-tab-local"); await input("搜索本机图片", renamed);
    await waitFor(`document.querySelectorAll('#gallery-panel-local [data-gallery-card]').length===1`, "Local assets available without server");
    await screenshot("gallery-local-provenance");
    check("服务器断开显示连接错误和重试入口；清空地址同时清除旧密钥，本机图库继续可用", { stoppedOwnServer: true });
  } finally {
    if (!stopped) await gallery.close();
  }
};
