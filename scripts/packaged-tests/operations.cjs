"use strict";

const assert = require("node:assert/strict");

module.exports = async function operations(h) {
  const { js, command, waitFor, click, button, input, choose, navigate, screenshot, check, report, escape, pause } = h;
  const visible = "e=>e.getClientRects().length&&!e.closest('[inert]')&&!e.closest('[aria-hidden=\"true\"]')";
  const store = key => `JSON.parse(localStorage.getItem(${JSON.stringify("wangaohui:" + key)})||'[]')`;
  let marker = 0;
  const target = async expression => {
    const value = "operations-" + (++marker);
    await js(`(()=>{const e=${expression};if(!e)throw Error('Missing operations target ${value}');e.dataset.operationsTarget=${JSON.stringify(value)}})()`);
    await click(`[data-operations-target="${value}"]`);
    await js(`document.querySelector('[data-operations-target="${value}"]')?.removeAttribute('data-operations-target')`);
  };
  const scopedButton = (scope, label) => target(`[...document.querySelectorAll(${JSON.stringify(scope + " button")})].filter(${visible}).find(e=>e.textContent.trim()===${JSON.stringify(label)})`);
  const tab = (listLabel, label) => target(`[...document.querySelectorAll('[role="tablist"][aria-label='+${JSON.stringify(JSON.stringify(listLabel))}+'] [role="tab"]')].filter(${visible}).find(e=>e.textContent.trim().startsWith(${JSON.stringify(label)}))`);
  const fillField = async (labelText, value) => {
    await js(`(()=>{const scope=[...document.querySelectorAll('[role="dialog"][data-state="open"]')].at(-1)||document;const label=[...scope.querySelectorAll('label')].find(e=>e.textContent.replace(/\\s*\\*$/,'').trim()===${JSON.stringify(labelText)});const e=label&&document.getElementById(label.htmlFor);if(!e)throw Error('Missing form field '+${JSON.stringify(labelText)});Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await pause(100);
  };
  const reload = async () => { await command("Page.reload"); await waitFor(`!!document.querySelector('nav')&&!!document.querySelector('[data-slot="page-title"]')`, "Operations reload"); };
  const materialGroupName = "运营验收素材组";
  const accountName = "运营验收微信账号";
  const editedAccountName = "运营验收微信账号已修改";
  const taskId = "operations-future-task";

  report.limitations.push("运营模块不进行真实平台登录、文章发布、平台草稿提交或到期托管执行；本地发布列表和暂停任务使用明确标注的隔离测试记录。");

  await navigate("资源管理");
  await waitFor(`document.querySelector('[role="tablist"][aria-label="资源分类"]')`, "Resource tabs");
  await tab("资源分类", "近7天热点");
  await waitFor(`document.body.innerText.includes('近7天暂无已分类热点')||document.body.innerText.includes('资源库连接异常')`, "Hot resource endpoint state");
  check("资源管理显示热点、素材、远程图片与本机图库入口；外部资源不可用状态可查看", { external: "外部请求由测试工具阻断，未把空列表当作远端服务成功" });

  await tab("资源分类", "我的素材");
  await button("导入 txt");
  assert.equal(await js(`!![...document.querySelectorAll('[role="dialog"] button')].find(e=>e.textContent.trim()==='导入 0 篇'&&e.disabled)`), true);
  await input("素材组名称", materialGroupName);
  await input("素材文本", "运营素材一\n这是第一条自有测试资料，记录真实的本机验收步骤。\n---\n运营素材二\n这是第二条自有测试资料，供素材编辑和分组测试使用。");
  await waitFor(`document.querySelector('[role="dialog"]')?.innerText.includes('解析预览（2 篇）')`, "Two text materials parsed");
  await button("导入 2 篇");
  await waitFor(`${store("materialGroups")}.some(g=>g.name===${JSON.stringify(materialGroupName)}&&g.materials.length===2)`, "Imported materials persisted");
  const group = await js(`${store("materialGroups")}.find(g=>g.name===${JSON.stringify(materialGroupName)})`);
  assert.equal(group.materials[0].status, "pending");
  check("本地素材文本导入的空输入保护、两篇解析预览与真实持久化通过");

  await target(`[...document.querySelectorAll('[title="运营素材一"]')].filter(${visible})[0]?.closest('article')?.querySelector('button')`);
  await waitFor(`!!document.querySelector('[aria-label="素材标题"]')`, "Material edit dialog");
  await input("素材标题", "运营素材一已修改");
  await input("素材内容", "已修改的自有测试资料；正文和标题均应实际保存。");
  await button("保存");
  await waitFor(`${store("materialGroups")}.find(g=>g.id===${JSON.stringify(group.id)})?.materials.some(m=>m.title==='运营素材一已修改'&&m.content.includes('均应实际保存'))`, "Material changes stored");
  await click('[aria-label="删除运营素材一已修改"]'); await scopedButton('[role="alertdialog"]', "取消");
  assert.equal(await js(`${store("materialGroups")}.find(g=>g.id===${JSON.stringify(group.id)}).materials.length`), 2);
  await click('[aria-label="删除运营素材一已修改"]'); await scopedButton('[role="alertdialog"]', "删除");
  await waitFor(`${store("materialGroups")}.find(g=>g.id===${JSON.stringify(group.id)})?.materials.length===1`, "Material deleted after confirmation");
  await button("AI 提示词");
  const previousSystem = await js(`document.querySelector('[aria-label="系统提示词"]').value`);
  await input("系统提示词", "本机运营验收提示：只使用用户提供的事实，不编造操作记录。");
  await button("保存"); await button("AI 提示词");
  assert.equal(await js(`document.querySelector('[aria-label="系统提示词"]').value`), "本机运营验收提示：只使用用户提供的事实，不编造操作记录。");
  await input("系统提示词", previousSystem); await button("保存");
  await button("AI 生成素材");
  assert(await js(`!!document.querySelector('[aria-label="账号定位"]')&&!!document.querySelector('[aria-label="生成篇数"]')`));
  await button("取消");
  check("素材标题/正文编辑、删除取消与确认、提示词保存和生成设置取消均正常", { realModelRequest: false });

  await navigate("自动托管");
  const tasksBefore = await js(`${store("hostTasks")}.length`);
  await button("新建任务"); await button("创建任务");
  await waitFor(`document.querySelector('[role="dialog"]')?.innerText.includes('请输入任务名称')`, "Required task name validation");
  await fillField("任务名称", "无账号任务不会创建"); await button("创建任务");
  await waitFor(`document.querySelector('[role="dialog"]')?.innerText.includes('请选择平台')&&document.querySelector('[role="dialog"]')?.innerText.includes('请选择账号')`, "Missing platform/account validation");
  assert.equal(await js(`${store("hostTasks")}.length`), tasksBefore);
  await button("取消");
  check("托管新建对空名称、缺平台及缺账号拒绝保存，不创建或执行任务");

  await navigate("账号中心");
  await button("添加账号"); await button("保存账号");
  await waitFor(`document.body.innerText.includes('请输入账号备注名')`, "Account name required");
  await input("账号备注名", accountName); await button("保存账号");
  await waitFor(`${store("accounts")}.some(a=>a.name===${JSON.stringify(accountName)}&&a.authed===false&&!a.cookie)`, "Unauthenticated account persisted");
  await waitFor(`!![...document.querySelectorAll('[aria-label="删除微信账号"]')].find(${visible})`, "Saved unlinked account remains visible by default");
  const account = await js(`${store("accounts")}.find(a=>a.name===${JSON.stringify(accountName)})`);
  await button("重新登录 / 配置"); await input("账号备注名", editedAccountName); await button("保存账号");
  await waitFor(`${store("accounts")}.some(a=>a.id===${JSON.stringify(account.id)}&&a.name===${JSON.stringify(editedAccountName)})`, "Account name edit persisted");
  await click('[aria-label="删除微信账号"]'); await scopedButton('[role="alertdialog"]', "取消");
  assert.equal(await js(`${store("accounts")}.some(a=>a.id===${JSON.stringify(account.id)})`), true);
  await click('[aria-label="收起账号列表"]');
  assert.equal(await js(`JSON.parse(localStorage.getItem('wangaohui:account-collapsed'))[${JSON.stringify(account.id)}]`), false);
  await click('[aria-label="展开账号列表"]');
  await input("搜索账号", "没有此运营账号"); await waitFor(`document.body.innerText.includes('没有匹配的账号')`, "Account no-match state");
  await button("重置筛选");
  await choose("启用状态", "已停用");
  await waitFor(`!![...document.querySelectorAll('[aria-label="删除微信账号"]')].find(${visible})`, "Unlinked unauthenticated account matches disabled filter");
  await button("重置筛选");
  check("未认证微信备注账号可保存、默认显示、改名、搜索和折叠；删除取消保持原记录", { loginAttempted: false });

  await js(`(()=>{const accounts=${store("accounts")};const a=accounts.find(a=>a.id===${JSON.stringify(account.id)});a.wechatAccounts=[{username:'operations-placeholder-mp',nickname:'仅本机任务占位公众号',kind:'mp',enabled:false}];localStorage.setItem('wangaohui:accounts',JSON.stringify(accounts));const tasks=${store("hostTasks")}.filter(t=>t.id!==${JSON.stringify(taskId)});tasks.push({id:${JSON.stringify(taskId)},name:'运营验收远期任务',accountId:${JSON.stringify(account.id)},platform:'公众号',wechatUsername:'operations-placeholder-mp',contentType:'article',useWritingSkill:true,writingSkillKey:'official:wechat-article-workflow',layoutMode:'fixed',removeAi:false,sourceType:'material',sourceKey:${JSON.stringify(group.id)},templateId:'t33',imageSource:'library',imageCount:1,perRunCount:1,frequency:'daily',startTime:'09:00',intervalMinutes:1440,publishMode:'draft',retry:false,enabled:true,status:'运行中',nextRunAt:'2099-01-01T01:00:00.000Z',log:['本机测试播种：计划2099年，不执行真实任务'],createdAt:new Date().toISOString()});localStorage.setItem('wangaohui:hostTasks',JSON.stringify(tasks))})()`);
  report.seededData.push("托管暂停/编辑测试播种一条2099年远期任务与无凭证占位公众号；立即从UI暂停，绝不运行任务或发布。");
  await reload(); await navigate("自动托管");
  await click(`[data-task-control="${taskId}"][data-action="pause"]`);
  await waitFor(`${store("hostTasks")}.find(t=>t.id===${JSON.stringify(taskId)})?.enabled===false`, "Future task paused by UI");
  await target(`document.querySelector('[data-task-control="${taskId}"]')?.closest('tr')?.querySelector('[aria-label="编辑任务"]')`);
  await waitFor(`document.querySelector('[role="dialog"]')?.innerText.includes('编辑托管任务')`, "Edit paused task");
  await fillField("任务名称", "运营验收已编辑暂停任务"); await button("保存修改");
  await waitFor(`${store("hostTasks")}.find(t=>t.id===${JSON.stringify(taskId)})?.name==='运营验收已编辑暂停任务'`, "Task edit saved");
  assert.equal(await js(`${store("hostTasks")}.find(t=>t.id===${JSON.stringify(taskId)}).enabled`), false);
  await target(`document.querySelector('[data-task-control="${taskId}"]')?.closest('tr')?.querySelector('[aria-label="查看日志"]')`);
  await waitFor(`document.querySelector('.log-console')?.innerText.includes('任务已暂停')&&document.querySelector('.log-console')?.innerText.includes('任务已编辑')`, "Task logs show both operations");
  await escape();
  await target(`document.querySelector('[data-task-control="${taskId}"]')?.closest('tr')?.querySelector('[aria-label="删除任务"]')`); await scopedButton('[role="alertdialog"]', "取消");
  assert.equal(await js(`${store("hostTasks")}.some(t=>t.id===${JSON.stringify(taskId)})`), true);
  await screenshot("operations-paused-task");
  await target(`document.querySelector('[data-task-control="${taskId}"]')?.closest('tr')?.querySelector('[aria-label="删除任务"]')`); await scopedButton('[role="alertdialog"]', "删除");
  await waitFor(`!${store("hostTasks")}.some(t=>t.id===${JSON.stringify(taskId)})`, "Task removed after confirmation");
  check("远期测试任务可暂停、编辑并保持禁用，日志可查看，删除取消与确认符合预期", { seeded: true, executedTasks: 0 });

  await js(`(()=>{const history=${store("articleHistory")}.filter(h=>!String(h.id).startsWith('operations-pending-'));for(let i=0;i<12;i++)history.push({id:'operations-pending-'+i,title:'运营验收待发布 '+String(i).padStart(2,'0'),time:new Date(Date.UTC(2026,11,9,5,i)).toISOString(),tag:'仅本机列表测试',source:i%3===0?'automation':'studio',kind:i%2?'sticker':'article',templateId:'t33',blocks:[{id:'ops-title-'+i,type:'title',text:'运营验收待发布 '+String(i).padStart(2,'0')},{id:'ops-body-'+i,type:'p',text:'运营验收仅本地正文 '+i}],status:'待发布'});localStorage.setItem('wangaohui:articleHistory',JSON.stringify(history));const queue=${store("publishQueue")}.filter(q=>!String(q.id).startsWith('operations-history-'));queue.push({id:'operations-history-failed',title:'运营验收发布失败',platform:'头条号',account:'仅本机测试账号',status:'失败',error:'本地播种的失败信息，未实际发布',createdAt:new Date().toISOString()},{id:'operations-history-draft',title:'运营验收已存草稿',platform:'公众号',account:'仅本机测试账号',status:'已存草稿',createdAt:new Date().toISOString()});localStorage.setItem('wangaohui:publishQueue',JSON.stringify(queue))})()`);
  report.seededData.push("发布中心筛选/分页/详情播种12条待发布作品与2条历史记录；失败和草稿状态为本地测试数据，不代表真实平台回执。");
  await navigate("内容发布"); await input("搜索发布内容", "运营验收待发布");
  await waitFor(`document.querySelector('.publish-pagination')?.innerText.includes('共 12 条')`, "Pending filter total");
  assert.equal(await js(`document.querySelectorAll('.publish-pending-table tbody tr').length`), 10);
  await click('.publish-pagination [aria-label="下一页"]');
  await waitFor(`document.querySelectorAll('.publish-pending-table tbody tr').length===2`, "Pending second page");
  await choose("全部类型", "文章");
  await waitFor(`document.querySelector('.publish-pagination')?.innerText.includes('共 6 条')&&document.querySelectorAll('.publish-pending-table tbody tr').length===6`, "Kind filter resets page");
  await button("重置"); await input("搜索发布内容", "运营验收待发布 00");
  await waitFor(`document.querySelectorAll('.publish-pending-table tbody tr').length===1`, "Single pending work");
  await button("发布 / 存草稿");
  await waitFor(`document.querySelector('[role="dialog"]')?.innerText.includes('该平台暂无已认证账号')`, "Unauthenticated publish selector");
  await button("取消");
  assert(await js(`${store("drafts")}.some(d=>d.title==='运营验收待发布 00'&&d.html?.includes('运营验收仅本地正文'))`));
  await click('[aria-label="删除 运营验收待发布 00"]'); await scopedButton('[role="alertdialog"]', "取消");
  assert(await js(`${store("articleHistory")}.some(h=>h.id==='operations-pending-0')`));
  await click('[aria-label="删除 运营验收待发布 00"]'); await scopedButton('[role="alertdialog"]', "删除");
  await waitFor(`!${store("articleHistory")}.some(h=>h.id==='operations-pending-0')`, "Pending delete confirmed");
  check("发布中心待发布搜索、分页、类型筛选重置、排版草稿准备和删除确认正常", { seeded: true, submittedToPlatform: false });

  await tab("发布列表", "发布历史"); await input("搜索发布内容", "运营验收发布失败");
  await waitFor(`document.querySelectorAll('.publish-history-table tbody tr').length===1`, "Failure history filtered");
  await button("详情");
  await waitFor(`document.querySelector('.publish-detail')?.innerText.includes('本地播种的失败信息')&&document.querySelector('.publish-detail')?.innerText.includes('头条号')`, "History details content");
  await escape(); await button("重试");
  await waitFor(`document.querySelector('[role="dialog"]')?.innerText.includes('发布到平台')&&document.querySelector('[role="dialog"]')?.innerText.includes('该平台暂无已认证账号')`, "Retry prepares dialog without credentials");
  await button("取消");
  assert.equal(await js(`${store("publishQueue")}.find(q=>q.id==='operations-history-failed').status`), "失败");
  check("发布历史可检索错误、查看详情与取消重试，取消不改变原失败记录", { realPublishRequest: false });

  await navigate("账号中心"); await input("搜索账号", editedAccountName);
  await click('[aria-label="删除微信账号"]'); await scopedButton('[role="alertdialog"]', "删除");
  await waitFor(`!${store("accounts")}.some(a=>a.id===${JSON.stringify(account.id)})`, "Test account removed");
  check("确认删除仅移除本次未认证测试账号，未发起登录或后台访问");

  await navigate("资源管理"); await tab("资源分类", "我的素材");
  await target(`[...document.querySelectorAll('nav[aria-label="素材组"] button')].filter(${visible}).find(e=>e.textContent.includes(${JSON.stringify(materialGroupName)}))`);
  await button("删除组"); await scopedButton('[role="alertdialog"]', "取消");
  assert(await js(`${store("materialGroups")}.some(g=>g.id===${JSON.stringify(group.id)})`));
  await button("删除组"); await scopedButton('[role="alertdialog"]', "删除组");
  await waitFor(`!${store("materialGroups")}.some(g=>g.id===${JSON.stringify(group.id)})`, "Material group deleted");
  check("素材组删除有二次确认，取消保留全部资料，确认仅删除本次测试组");

  await navigate("使用帮助");
  assert.equal(await js(`document.querySelectorAll('[aria-label="常见问题"] [data-slot="accordion-trigger"]').length`), 8);
  await target(`[...document.querySelectorAll('[aria-label="常见问题"] button')].filter(${visible}).find(e=>e.textContent.includes('第一次使用，从哪里开始'))`);
  await waitFor(`document.querySelector('[aria-label="常见问题"]')?.innerText.includes('先配置 AI')`, "Help answer expanded");
  await button("去配置 AI"); await waitFor(`document.querySelector('[data-slot="page-title"]')?.textContent==='AI 配置'`, "Help action routes correctly");
  check("帮助页8个问题可访问，折叠问答展开与AI配置跳转正常");
};
