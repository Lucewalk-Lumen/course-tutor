---
name: textbook-mcq-paper
description: Generate a fixed-layout 16-question single-choice practice paper (.docx) from a textbook PDF for a user-specified knowledge scope, informed by recent gaokao questions found via web search. A reference .docx is used only for styling, not to imitate its question count/format. Use when the user asks to "根据某教材内容，就某知识范围出16道选择题" or similar. Any subject's textbook works, not only 思想政治.
version: 1.0.0
description_zh: 把教材 PDF 按指定知识范围命制固定版式的十六题单项选择题试卷 docx，含答题卡与逐题答案解析，并结合近年高考真题与易错点校准命题。
description_en: Generate a fixed-layout 16-question single-choice practice paper (.docx) from a textbook PDF for a chosen knowledge scope, with answer sheet, per-question explanations and gaokao-informed question design.
author: "Xing Bu"
name_zh: 教材选择题出题
---

# 教材选择题出题（textbook-mcq-paper）

把“教材PDF + 知识范围”变成一份**固定版式、固定16道单项选择题、含答题卡与答案解析**的试卷 docx。
**通用**：机制对任意学科的文字型教材都适用（政治/历史/地理/生物……），教材出处与命题说明措辞按学科替换即可。脚本已固化，直接调用，避免重复摸索。

## v3 固定版式（务必保持；不再“仿照参考练习的题目/题量”）
**固定 16 道单项选择题 + 下面这套排版**。参考 docx 现在**只作样式与页面设置来源**（字体、页宽、页边距、页脚、样式 id），不再决定题量或题型。
- **答题卡**：单栏，位于页面顶部。题号固定覆盖到 16（16 题分 2 组、每组 8 列）。**题号行高度不变**；其下“填答案”空行高度 `--ansh` 默认 **720**（约 2 倍行高，即 v2 的 2/3）。
- **姓名/班级/日期行**：给足上下书写空间——固定行带 `spacing line=720 lineRule=atLeast`（约 36 磅，≈1.3cm，方便手写）；三个字段之间用 **4 个全角空格**分隔（左右间距为默认的两倍）。
- **答题卡 → 题目**：**continuous 分节，答题卡下方紧接着题目，不另起一页**。
- **题目区**：**两栏**；**答题卡 + 题目整体目标控制在 2 页内**（脚本打印“答题卡+题目估算”页数，>2 会 WARN）。
- **组合选择题**：题肢 `item=①…②…③…④…` **各占一行且顶格**（不缩进、不空两格）。
- **ABCD 选项排布**：按字数**自动**——四个都“短”（半角宽 ≤ `--pairmax`，默认20≈10个汉字）→ **成对**（A B 一行、C D 一行，制表位对齐到栏宽中线，A↔B 与 C↔D 等距）；“长”→ 各占一行。可 `mode=pair/line` 强制。
- **参考答案与解析**：**单栏，另起一页**（不限页数）；含“答案速查 + 逐题 N．答案　知识点 + 解析”。
- **带图题**：`image=` 指向本地 PNG/JPG 时尝试**真正内嵌**（图片自占一行，排在题干/题肢后、选项前）；导入失败自动降级为“占位框 + 图注(`imagecap=`) + 来源链接(`imagelink=)”，方便手动插图。
- **页宽/页边距/页脚**：从样式 docx 的原 `<w:sectPr>` 复用。

## 运行环境与依赖（先探测，不沿用旧机器假设）
- 先确认当前环境是否有 `perl`、`unzip`，以及 `Compress::Zlib`、`IO::Compress::Zip`、`File::Find`、`File::Path`、`POSIX` 等模块。缺少解释器、命令或模块时，明确报告“未完成 docx 实跑”，不得只凭静态检查宣称已生成。
- Python、Node、poppler、LibreOffice 的有无随运行环境变化，不要预设“一定没有”。无 poppler 时可用 `assets/pdfx.pl` 提取文字型 PDF；扫描版 PDF 仍需另行 OCR。
- 无 Word/LibreOffice 等渲染器时，不能离线核实最终页数；只能做 XML 结构自检与版面估算，交付时注明“分页以 Word/WPS 打开为准”。
- 只访问用户授权的教材、样式文件与输出目录；文件访问失败时先核对授权和路径，不臆测固定报错。
- 不递归删除用户文件；临时工作目录使用唯一名（可用 `--work` 指定），需要清理时遵守当前环境的删除与回收站规则。

## 固定工作流（最少调用）
1. 授权（各一次 access=read）：① 本技能所在目录（授权时用绝对路径指向技能安装位置）；② 教材/样式 docx 所在目录（如桌面）。之后用绝对路径调用脚本。
2. 选样式 docx：任意一份既有练习/试卷 docx 均可（只为取样式与页面设置，题量恒为16）。`unzip -p "<样式docx>" word/document.xml` 看它有没有 styles/content-types（正常 Word 文件都有）。
3. 定位教材页码：`perl assets/pdfx.pl "<教材pdf>" 1 999 > 教材.txt`，按每页首行“书页码↔PDF页码”换算目标页区间（偏移通常固定）。
4. 取教材原文：`perl assets/pdfx.pl "<教材pdf>" <from> <to>`，以原文命制题干与答案。内嵌方框/图注常无 ToUnicode→乱码忽略；**扫描图片版 PDF 提不出字**（需另配 OCR）。
5. 联网校准：用联网搜索工具搜“<知识范围> 高考真题/易错点 <学科>”，取近年**卷别**写进命题说明、取**高频易错点**设计干扰项。
6. 命制 `content.txt`：**16 道单选题**（含组合/排序题），答案字母 A/B/C/D 尽量各 4 个；规格见下。
7. **题量硬门（必调、先检后交）**：`python3 assets/check_question_count.py content.txt --expect 16`。
   exit 1 = 题块不足 / 超额 / 缺字段 → 按输出的文件与行号修正 `content.txt` 后重检；**exit 1 不得进入第 8 步，也不得交付**。
   exit 0 才继续生成。该脚本是本门控的可执行判据，不以人工读数替代。
8. 生成：`perl assets/make_paper.pl --template <样式docx> --content content.txt --out outputs/<名>.docx [--cols 8] [--sz 21] [--ansh 720] [--pairmax 20] [--n 16] [--work <目录>]`。题量不符时脚本以非零状态退出并打印 HARD STOP，不再只给 NOTE；环境无 Perl 时按「运行环境与依赖」降级，不得声称已生成 docx。
9. 交付：脚本打印 `questions=16 / answerbox=16 / xml_wellformed=yes` 且无 `>2页` WARN 后，才用文件呈现工具交付，并说明出题依据（教材页码+联网卷别）。**如反馈超2页或答题卡与题目之间空了页**：`--sz 18` 重跑后重新核对三项读数。

## content.txt 规格（UTF-8；值不带“A．”前缀；固定16题）
```
TITLE=卷标题（知识范围名）
SUBTITLE=（可选，居中小字，写“统编版《学科》必修X 第X课第X框”；不再写“仿照某练习”）
NAMELINE=（可选，默认 姓名：____　班级：____　日期：____）
@Q
stem=题干……（　　）
item=①题肢一            ← 组合题：每个 item 单独顶格占一行；无 item 视为普通单选
item=②题肢二
item=③题肢三
item=④题肢四
image=C:\绝对\路径\x.png ← 带图题；本地 PNG/JPG 尝试内嵌，失败降级占位
imagecap=图注文字
imagelink=来源网址/页码
a=选项A文本
b=选项B文本
c=选项C文本
d=选项D文本              ← 也可一行写“a=… b=… c=… d=…”，脚本自动拆分
mode=pair|line          ← 可选；省略按字数自动
ans=B                    ← 正确字母
know=知识点小标题
exp=解析正文（逐项对/错，可含“易错点：…”）
@Q
…（共 16 个 @Q 块）
@MING
命题说明：范围/固定16题单选(含组合排序)/对标高考卷别/核心考点/高频易错点/学科核心素养/答案分布。
```

## 脚本
- `assets/check_question_count.py <content.txt> --expect 16`：题量硬门，数 `@Q` 块（排除 `@MING`）并校验题干、四个选项与答案字母；不足 / 超额 / 缺字段时打印文件与行号并以 exit 1 停止。
- `assets/pdfx.pl <pdf> <from> <to>`：解压 FlateDecode + ToUnicode CMap(bfchar/bfrange) 按 Tf 解 Identity-H CID→Unicode，提中文正文（学科通用）。
- `assets/make_paper.pl ...`：一体化生成+（可选）内嵌图+打包+自检，固定16题版式。**执行**它，勿读进上下文。

## 易错点（都踩过）
- **document.xml 必须 `>:encoding(UTF-8)` 写回**，不能用 `:raw` 的通用 spit——否则中文单字节乱码（tag 平衡只看内存会误报 yes）。
- 解析 sectPr 取页边距：`my ($pgMar)=/(<w:pgMar\b[^>]*>)/` **要带捕获括号**，否则得到 1、页边距退默认、栏宽算错。
- 分节模型：`<w:sectPr>` 管辖其**之前**的内容；而其中 `<w:type>` 决定**该 sectPr 所代表那一节的“起始方式”**（不是下一节）。所以要让**题目**紧接答题卡同页，必须把**题目节**的 sectPr 设 `continuous`；解析另起一页则把**末节(解析)** 的 sectPr 设默认 `nextPage`。踩过的坑：曾把 `continuous` 放在答题卡节、题目节留 `nextPage`，结果题目被顶到新页、答题卡下方一大片空白。
- **答题卡(表格)与后续之间不要塞空段**（v2 的 `tbl.para_gap()` 会造成答题卡下留白），直接接 continuous 分节即可让题目紧随。
- 题肢顶格：`para_item` 用无缩进的 PPR（旧的 `$PPRI` 带 `ind left=340` 已弃用）。
- 姓名行书写空间：单独 `para_nameline` 使用 `spacing line=720 lineRule=atLeast`；答题卡填答案行的 `--ansh` 默认 720 是另一处高度，二者不要混改。
- 打包**必须**用 `IO::Compress::Zip` OO 接口 `new(Name=>)`+逐个 `newStream(Name=>)`；`zip(...,Append=>1)` 会生成畸形包。
- 内嵌图片顺序：写 media → rels 追加新 rId(现有最大+1) → Content_Types 补 Default → 根补 `xmlns:wp/a/pic`；extent 用 EMU(twips×635、px×9525)按栏宽等比；任一失败 `eval` 捕获后降级占位，不阻断。
- `local $/` 写在文件作用域会泄漏→“解析到0题”；脚本用 `do{}` 包住。content.txt CRLF 已 `s/\r$//`+去 BOM。
- 校验内部文件别用 `unzip -p "<f>" "[Content_Types].xml"`（`[]`被当通配符→卡住/超时）；整包解压到临时目录再读磁盘文件。

## 验证
脚本打印 `questions= / answerbox= / xml_wellformed= / 答题卡+题目估算≈N页`，估算>2 会 WARN。二次确认：
- `unzip -t "<out.docx>"` 无错误；
- 解压后看 `word/document.xml`：中文不乱码、`grep -o 'w:trHeight w:val="720"'`、`grep -o 'w:line="480"'`、`grep -o '<w:cols w:num="[0-9]*"'` 依次为 1→2→1、题号 1..16、题肢顶格分行、图片占位/内嵌。
- 无法离线数页数时，以 Word/WPS 打开为准，超页用 `--sz 18`；没有实际运行 Perl 或打开 docx 时，只能声明“静态复核”，不能声明“已生成、已排版验证”。
