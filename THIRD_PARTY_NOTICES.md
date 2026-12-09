# Third-party notices

本项目沿用 Apache-2.0 许可。npm 依赖分别遵守其自身许可证，详见各软件包的 LICENSE。

## 得意黑 / Smiley Sans

- 来源：https://github.com/atelier-anchor/smiley-sans
- 字体文件：`src/assets/fonts/SmileySans-Oblique.woff2`
- 许可：SIL Open Font License 1.1，原文保存在 `src/assets/fonts/OFL.txt`。
- 安装包附带对应字体许可，位置为 Resources/licenses/SmileySans-OFL.txt。

项目使用 shadcn/ui（MIT）、Radix UI（MIT）、React（MIT）及 Electron（MIT）。品牌图形与其他素材的权利不因第三方软件许可证而改变。

## 本地 Skill 改编

本地规则参考并改编了以下 MIT 项目的部分写作、格式与图文规划原则：

- cl-victor1/wechat-article-workflow-skill
- JimLiu/baoyu-skills
- OneFav/wechat-article-formatter-workflow

固定来源版本与改编范围见 `skills/manifest.json`、各 Skill 的 `SOURCES.md` 及 `docs/local-skills-sources.md`。完整上游 MIT 许可位于各改编目录的 `LICENSE.upstream.txt` 和 `skills/licenses/`，随 `skills/**/*` 打包。原创新增及本地改编部分沿用本仓库 Apache-2.0 许可，原始许可声明保留。

doocs/md、Markdown Nice、Ghost、Gutenberg 和 Outline 用于公开产品及排版研究，本轮没有复制它们的源代码、主题 CSS、商标或图文素材。其具体许可证及使用边界见 `docs/layout-research.md`。

## Archify 工作流查看器

`docs/design/editorial-workflow-v2.html` 由 Archify 2.15 生成，包含其独立查看器运行时。Archify 采用 MIT 许可，完整许可和原始版权声明保存在相邻的 `docs/design/LICENSE.archify.txt`。流程拓扑、中文内容和配套规格为本项目设计；查看器不属于已接入应用的工作流执行器。
