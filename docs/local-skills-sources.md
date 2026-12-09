# 本地 Skill 来源、许可与执行范围

本轮把两套远程 Gitee 下载规则替换为随应用打包的 8 套本地规则。名称与 `official:wechat-article-workflow`、`official:gzh-paiban-skill` 选择键保留，以兼容旧任务。`official` 是历史存储字段，界面显示“本地内置”，不表示联网服务。

| 本地规则 | 用途 | 来源与固定核对版本 |
| --- | --- | --- |
| 公众号深度写作、资讯解读与来源保真 | 正文写作 | [cl-victor1/wechat-article-workflow-skill](https://github.com/cl-victor1/wechat-article-workflow-skill/tree/e64b33ea74c2d74fde5b792a01539d665c8b57b8)，MIT |
| 长文结构与可读性、图文配图规划 | 写作与辅助规划 | [JimLiu/baoyu-skills](https://github.com/JimLiu/baoyu-skills/tree/bf1ff076e25f8da4a339eb1c8cf03361fea5ea4c)，MIT；参考 format-markdown 与 article-illustrator 的结构与图文用途原则 |
| 公众号自动排版、头条清晰阅读排版、公众号编辑部红白排版 | 本地主题选择 | [OneFav/wechat-article-formatter-workflow](https://github.com/OneFav/wechat-article-formatter-workflow/tree/b3ee1200309c08775a85428ba27d694eb40a7af6)，MIT；参考内联样式与克制层级原则，视觉实现仍由本应用渲染器提供 |
| 事实与表达审稿 | 辅助审稿 | 本仓库原创，Apache-2.0 |

检索和核对日期：2026-12-09。每套目录包含 `SOURCES.md`；涉及上游改编的目录附完整 `LICENSE.upstream.txt`，原始许可另归档于 `skills/licenses/`。本地新增与改编部分遵守仓库 Apache-2.0 许可。上游名称用于说明来源，不代表授权背书或服务关联。

另核对了 [doocs/md](https://github.com/doocs/md/tree/7ee0e9d4e2af3043fe6113d534595b59d213878f)，其仓库许可为 WTFPL。此次未复制该仓库源码、主题文件或资源，只参考其公开的 Markdown/内联样式产品思路。检索到无明确许可证的其他 WeChat Skills 未导入。

## 如何生效

- 本地内置规则首次启动即可读取；不定时下载，不连接 Gitee，也不安装或运行上游脚本。
- 写作只读取被选择的 `SKILL.md` 正文和其中显式链接的 `references/*.md`，参考文本会实际加入现有的正文生成提示，不增加额外模型请求。参考文件有数量和长度上限。
- 排版 Skill 通过 `themeId` 选择本地确定性主题。默认 `auto` 依正文选择；定制副本可选择六种固定主题。修改 `SKILL.md` 的说明正文不会改变渲染结果，实际视觉仅由管理页的主题选择控制。需要逐项调整字号、颜色和组件样式时，使用创作工坊固定模板的「主题生成器」。规则文字用于查看和说明，不会执行任意 CSS、脚本或让模型生成排版代码。
- 图文规划和审稿标记为辅助阶段，默认不会追加图片生成或审稿调用。本文不声称已接入自动审稿执行器。
- 修改内置规则会保存独立定制副本；修改已有定制规则只保存该副本。同步/恢复内置不会覆盖定制目录。
- 旧远程官方规则若有本地文件，会在第一次同步时保留成“旧版保留”定制副本；旧官方选择键切换为随应用提供的本地内置版本。
- 用户 ZIP 导入保留；可导入本地 Markdown 和参考资源，不执行压缩包内的脚本。来源许可由用户确认。

## 验证

`node scripts/local-skills-check.cjs` 使用临时目录及模拟 Electron 验证无网络初始化、旧规则迁移、参考文本加载、定制保存和内置恢复隔离、ZIP 导入及选中写作规则。真实正文生成仍取决于用户配置的模型服务，离线可用指规则和排版可用，并非云端模型推理免费或离线。
