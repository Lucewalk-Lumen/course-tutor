# 数字教材基座 · 核心指引（本专家的主功能）

> 本专家（course-tutor / 课研导师）的**主要功能**：把课程资料生成**沉浸式数字教材**——统一构建在「海底」基座之上。
> 学情回流只是**"如何记录学情"的一个示例模块**，不是主功能。本文件讲清楚：基座是什么、海底为什么是唯一内置风格、为什么"只改 UI 就能换风格"、以及从三件套到教材的生成与质检。
> 配套：`../agents/course-tutor.md` 主指令 §3。

## 1. 基座 = 数字教材的呈现层（单真源）
- 一本数字教材 = 一个**纯前端、离线可跑**的阅读器包；唯一内容真源是 `data/book.js`（`window.BOOK_DATA`）。
- 壳分两层：**教材层**（`js/app.js` 路由与阅读器、`js/theme.js` 主题、`js/interactive.js` 交互判分、`js/kgraph.js` 知识星图、`data/*.js` 数据）承载全部教学功能；**氛围层**（`js/ocean.js` 粒子海、`js/creatures.js`/`js/sealife.js` 海洋生物、`assets/img/` 背景图）只做观感，可整体停用而不影响教学与判分。
- 已就绪的能力：四层"海域"框架、章节/小节、概念卡、术语表、知识星图、自测选择题、思考题、案例研读、间隔复习（Leitner）、三类高亮/笔记/书签、整章 TTS、全书潜搜、阅读进度。
- 增强交互块（`js/interactive.js`，已实现并自测通过）：`io.order` 排序、`io.fill` 填空、`io.pair` 连线配对、`io.hotspot` 热区标注（**做错即判、可重来**）、`media.structured`（带 alt/字幕的多模态）、`note`（提示/警示卡）。
- 阅读页「🔁 导出学情回流 JSON」把本地 io/mcq 作答导出为契约事件；顶栏「🧪 自检报告」渲染 `meta.bloomReport`（对齐/覆盖/统计/无障碍/出版标识），可打印。

## 2. 海底 = 唯一完整内置风格；其余是示例；用户可自建
**约定（重要，关乎用户自主性）**：基座**只完整设计一种内置风格——海底 / 深蓝书阁**。`star/tundra/sand/ink` 是**示例皮肤**（在皮肤弹层标了「示例」角标，可删可改），用来演示"换肤=换一整个自洽世界"，**不是要替用户做满**。除非用户点名，不要把示例皮肤继续打磨成"最终成品"。

换观感有两条路，数据与逻辑始终不动：
1. **运行时自建主题（推荐，零改码）**：左下角 🎨 →「➕ 自定义主题」，填 名称/图标/强调色/底色/分区词，基座会自动派生一整套全站主题（含 `--accent/--ink/--glass/--bg/--sea-*/--z-*`、知识星图节点、氛围层），并记忆在本机（`localStorage`，可一键删除）。
2. **写代码新增主题**：`js/theme.js` 的 `THEME_META` 加一条 + `css/main.css` 一组 `:root[data-skin]` 变量 + 一个 🎨 按钮。

**皮肤是"一整个自洽世界"**：切主题成套换品牌名/图标/标语/动词/分区词/分区名/配色，并且**知识星图节点**与**全站氛围层**也随主题（不再泄漏海洋元素）。**星空示例=八大行星**（分区按行星带、星图=太阳+行星、隐藏游鱼）；海底保留海洋生物；其它示例用主题分区名+纯色球。**不是只换背景**。

**样式层已 token 化**：全部 DOM 配色/圆角/字体都是 `:root` 变量——
```
--sea-surface/shallow/mid/deep/abyss   海洋深度色谱
--bio-cyan/teal/blue/glow              生物荧光强调色
--ink-0..3                             文字层级
--paper / --paper-ink / --accent-*     纸面与强调
--radius-s/m/l · --font-ui / --font-read
:root[data-theme=paper|dusk|night|mint|forest]  只切"阅读纸面"，不动全站
```
改这套变量 + `body` 背景渐变，即可把整站 DOM 观感换掉（例：星空、苔原、暖沙）。

**待补齐（要让"只改 UI"100% 成立）**：早期基座的动态视觉曾在 JS 里硬编码配色。
**现状口径（v3.0.0 已落地）**：`js/theme.js` init 时读 `:root` 变量导出 `window.SEA`，`ocean.js`/`kgraph.js` 已改为读 `window.SEA`（缺省回退保旧值）；提供 🎨「➕ 自定义主题」**运行时创作 + `localStorage` 记忆 + 一键删除**（`window.Theme.registerTheme/deriveVars/openCreator`），并有 **皮肤包 JSON 导入/导出**（`exportSkinPack/importSkinPackText`，让用户互相分享自建主题）；另有 4 套**示例**皮肤 `?skin=star|tundra|sand|ink`（`main.css` `:root[data-skin]` 变量组）与默认海底。至此"改一处即可全站换肤（含动效）"成立，且**用户自主性优先**；`creatures.js` 物种插画按设计保留角色本色。

## 3. 从三件套到教材（生成流程）

> **已交付**：生成器 `scripts/course_textbook.py`（**包内 `scripts/`**，纯本地零依赖）+ 示例三件套 `sample-course/`（课程=组织学习理论）。quiz_bank 的 `type:order/fill/pair/hotspot` 会自动生成对应 io 交互块；输出**布鲁姆层级目标覆盖报告**（`book.meta.bloomReport`）与**元数据/合规清单 `book.meta.manifest`**（GB/T 41469 式 dc.* + 三层属性自评 + 出版性/审核/AIGC + `publishGaps` 待补门槛，呼应 `digital_textbook_standards.md`）。
> 直接跑：`python3 scripts/course_textbook.py --course sample-course --out data/book.js`，或 `--shell <基座目录>` 写入其 `data/book.js`；会打印对齐/质检、覆盖报告与 manifest 摘要（含"尚未正式出版/未封装"等诚实门槛提示）。

本专家已能建好课程三件套（`config.json` / `knowledge_hub.json` / `socratic_testset.md`，可选 `quiz_bank.md`）。生成器按下表投影成 `data/book.js`，**知识点 `kp_id` 全链可追溯**（沿用 `teacher_data_contract.md` 的 kp_id 严格口径）：

| 三件套 | book.js 字段 |
|---|---|
| `config.json` 章节/单元/KP | `levels[]` / `chapters[].num,title,id` / `concepts[{t,d,tags}]`（tags 带 kp_id+布鲁姆层） |
| `knowledge_hub.json` terms/cases/关系 | `concepts[].d` / `case{blocks,structured}` / `keywords`；关系边随产物写入 `meta.graphEdges`（知识星图当前自建树形结构，边作后续消费位） |
| `socratic_testset.md`（不给答案） | `chapters[].questions[]`（开放思考题，保留不答设计） |
| `quiz_bank.md`（带答案） | `chapters[].mcq[{q,opts,a,why,sec,goalRef}]` + 可映射为 `io` |
| 教学大纲/目标 | `chapters[].goals[]` + `goalLevels[]` + `sections[].goalRefs` |

```
教师：「把这门课生成数字教材」
1. 读本 course_versions 行给出的三路径 → config/hub/testset/quiz_bank
2. 按上表投影生成 data/book.js（kp_id 回填）
3. 过 §4 对齐体检 + §5 质检，不过项列给教师确认
4. 复制基座壳（css/js/index.html/serve，不含任何真实 file_id）→ 写 book.js
5. 产出：离线 zip（双击即看）/ 可选托管链接
```
**安全铁律**：公开教材包**不内嵌**任何真实 `hub_file_id` / 全量题库答案（同主指令 §1.3 定位 ID 保密铁律）。

## 4. 目标—活动—评价对齐体检（生成前必过）
- 每条 `goal` 至少被一个 `section.goalRefs` 或 `mcq.goalRef`/`io.goalRef` 承载；
- 每条目标至少有一个评价点；每章至少一个 `io` 交互（不能全是段落+选择题）；
- 未满足 → 列缺口，不静默通过。

## 5. 教材质检（呼应数字教材规范）
- 每个 io 块有 `answer/a`，答错有反馈 + 回链小节；
- book.js 全部知识点引用命中 config 的 `kp_id`（悬空=超纲，删或归位）；
- 无障碍：媒体块有 `alt`、视频有字幕 `track`、对比度≥4.5:1、键盘可翻章（GB/T 37668 口径）；
- AIGC 内容留 `aigc` 标识与审核人（《生成式内容标识办法》口径）；seq 全局连续。

## 6. 学情回流——只是"记录学情"的一个示例模块
数字教材本身是本地、单机的；**是否记录学情、怎么记录，是可插拔的示例**。最轻的做法：阅读器把作答/进度导出成标准 JSON（`student + events[{kp_id,kind,correct,ts}]`），教师愿意的话再回写数据中枢 `usage`（映射到"首学/复习"环节）。
> 这只是一例。基座也可以只保留**本地**学习记录（进度/笔记/复习）不外传，或换成本地 CSV、或接入别的学情系统——回流方式不绑定，导出 JSON 的字段口径见 `teacher_data_contract.md` 的 kp_id 口径仅作参考。

## 7. 可扩展的功能位（后续可补，均不影响已跑通的能力）
§2 换肤（`js/theme.js`）与 §3 生成器（`scripts/course_textbook.py`）均已交付并实测通过。后续可选增强：交互作答实时回写、皮肤包跨设备同步、按布鲁姆层级自动补配更多评价、图中标注（hotspot）自动定位等。理论依据见 `references/digital_textbook_standards.md`，配套能力见 `references/courseware_and_paper.md`。
