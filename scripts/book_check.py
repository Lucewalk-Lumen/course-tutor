#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""book_check.py · 教材双向校验（D3 · 吸收轮新增，零依赖 python3，不联网）
------------------------------------------------------------------------
方向 A（默认）：md 三件套 → 重生成 book，与现存 book.js 逐字段比对 + 六项结构体检；
方向 B（--roundtrip）：book.js → 导出 md 至 tempfile 临时目录（用后即删）→ 按
  p→段落 / `### `→h / `- `→li / 结构化数据以 fenced JSON 整体导出 的规则解析回 book →
  往返 diff 比对（结构化块保真为必要增强；p/h/li 三型映射吸收自盘面版 parse_book.py:104-117）。

吸收来源注明（仅作算法来源说明，非包内路径、非运行时依赖）：往返 diff 算法 = 盘面版
tools/book_to_md.py:163-198（diff_book 逐字段比对，忽略派生字段 chars/totalChars）；
自检思想 = qwen tools/check.py:1-14；目标-评价对齐与重生成复用本包 course_textbook.py
（import 复用，不复制逻辑）。

CLI：
  python3 scripts/book_check.py --course <三件套目录> [--book <book.js路径>] [--roundtrip] [--strict]
  --book 缺省取 <course>/../shell/data/book.js，不成立时报错提示显式传参；
  --export-md 仅留 CLI 位（本轮不实现，落盘导出仍只在 tempfile 中完成）。

exit 码口径：0=全过；1=存在 errs（结构破坏/字段违约/往返不一致，门禁只拦这个）；
2=仅 warns（封面缺存在性、模板权重≠100 等诚实提醒）且未加 --strict；
--strict 把 warns 升级为 exit 1（发布前自查用）。
"""
import argparse, json, os, re, sys, tempfile, shutil

sys.dont_write_bytecode = True   # 交付卫生：import course_textbook 不留 __pycache__
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import course_textbook as ct

IGNORE_DIFF = {"chars", "totalChars"}   # 派生字段，往返/比对视为一致（吸收 book_to_md.py 口径）

# ---------------------------------------------------------------- diff（吸收 book_to_md.py:163-198）
def diff_book(a, b, path=""):
    """返回差异描述列表；忽略派生字段。"""
    out = []
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k in IGNORE_DIFF:
                continue
            if k not in a:
                out.append("%s.%s 缺失于原数据" % (path, k))
            elif k not in b:
                out.append("%s.%s 缺失于回解析结果" % (path, k))
            else:
                out += diff_book(a[k], b[k], "%s.%s" % (path, k))
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            out.append("%s 长度 %d != %d" % (path, len(a), len(b)))
        else:
            for i, (x, y) in enumerate(zip(a, b)):
                out += diff_book(x, y, "%s[%d]" % (path, i))
    else:
        if a != b:
            out.append("%s: %r != %r" % (path, str(a)[:80], str(b)[:80]))
    return out

# ---------------------------------------------------------------- book.js 读写
def load_book_js(path):
    txt = open(path, encoding="utf-8").read()
    m = re.search(r"window\.BOOK_DATA\s*=\s*", txt)
    if not m:
        raise ValueError("book.js 中找不到 window.BOOK_DATA 赋值")
    start = txt.index("{", m.end())
    end = txt.rindex("}")
    return json.loads(txt[start:end + 1])

def regenerate(course_dir, warns, notes):
    """重新走生成器全流程（与 course_textbook.main() 同一道工序），返回 (book, errs)。"""
    cfg = ct._read_json(os.path.join(course_dir, "config.json"))
    hub = ct._read_json(os.path.join(course_dir, "knowledge_hub.json"))
    try:
        testset = ct._extract_json_blocks(os.path.join(course_dir, "socratic_testset.md"))
        quiz = ct._extract_json_blocks(os.path.join(course_dir, "quiz_bank.md"))
    except (OSError, ValueError) as ex:
        raise ValueError("题集 JSON 解析失败，请先修复输入：%s" % ex) from ex
    book, edges = ct.build_book(cfg, hub, testset, quiz, warns, course_dir=course_dir, notes=notes)
    w2, errs = ct.align_and_qa(book, edges)
    warns.extend(w2)
    report = ct.bloom_report(book)
    book.setdefault("meta", {})["bloomReport"] = report
    book["meta"]["manifest"] = ct.build_manifest(cfg, book, report, warns, errs)
    if edges:
        book["meta"]["graphEdges"] = edges
    for key in ("hub_file_id", "usage_file_id"):
        book.get("meta", {}).pop(key, None)
    ct._apply_assessment(cfg, book, warns)
    return book, errs

# ---------------------------------------------------------------- 方向 A：六项结构体检
def check_direction_a(book, regen, hub_kp, course_dir, warns, errs, notes):
    # A1 章节结构：章号从 1 连续唯一；小节号章内连续；id=chN 与 num 一致
    nums = [c.get("num") for c in book.get("chapters", [])]
    if nums != list(range(1, len(nums) + 1)):
        errs.append("A1 章号非从 1 连续唯一：%s" % nums)
    for c in book.get("chapters", []):
        n = c.get("num")
        if c.get("id") != "ch%s" % n:
            errs.append("A1 第%s章 id=%s 与 num 不一致" % (n, c.get("id")))
        sn = [s.get("num") for s in c.get("sections", [])]
        if sn != list(range(1, len(sn) + 1)):
            errs.append("A1 第%s章 小节号不连续：%s" % (n, sn))

    # A2 目标-评价对齐（口径同 course_textbook.py；未覆盖项生成器已自动补自检反思题，此处以 warn 提醒）
    for c in book.get("chapters", []):
        covered = set()
        for s in c.get("sections", []):
            covered.update(s.get("goalRefs", []) or [])
        for m in c.get("mcq", []):
            covered.add(m.get("goalRef"))
        for s in c.get("sections", []):
            for b in s.get("blocks", []):
                if b.get("type") == "io":
                    covered.add(b.get("goalRef"))
        miss = [gi for gi in range(1, len(c.get("goals", [])) + 1) if gi not in covered]
        if miss:
            warns.append("A2 第%s章 目标 %s 无活动/评价承载（生成器已自动补自检反思题，请教师复核）" % (c.get("num"), miss))

    # A3 io 题型字段：四 kind 逐字段对照 interactive.js 契约
    for c in book.get("chapters", []):
        n = c.get("num")
        for s in c.get("sections", []):
            for b in s.get("blocks", []):
                if b.get("type") != "io":
                    continue
                kind = b.get("kind")
                loc = "第%s章第%s节 io[%s]" % (n, s.get("num"), kind)
                if kind == "order":
                    items, ans = b.get("items", []) or [], b.get("answer", []) or []
                    if len(ans) != len(items):
                        errs.append("%s answer 与 items 数量不等" % loc)
                    for i in ans:
                        if not isinstance(i, int) or not (0 <= i < len(items)):
                            errs.append("%s answer 下标越界：%r" % (loc, i))
                elif kind == "fill":
                    for it in b.get("items", []) or []:
                        if "____" not in str(it.get("q", "")):
                            errs.append("%s fill 题 q 缺 ____ 空位" % loc)
                        if not (isinstance(it.get("a"), list) and it.get("a")):
                            errs.append("%s fill 题 a 非空数组缺失" % loc)
                elif kind == "pair":
                    L, R = len(b.get("left", []) or []), len(b.get("right", []) or [])
                    for k, v in (b.get("answer") or {}).items():
                        if not (isinstance(k, (int, str)) and str(k).lstrip("-").isdigit() and 0 <= int(k) < L):
                            errs.append("%s pair answer 左下标越界：%r" % (loc, k))
                        if not (isinstance(v, int) and 0 <= v < R):
                            errs.append("%s pair answer 右下标越界：%r" % (loc, v))
                elif kind == "hotspot":
                    for t in b.get("targets", []) or []:
                        for ax in ("x", "y", "r"):
                            if not isinstance(t.get(ax), (int, float)):
                                errs.append("%s hotspot targets.%s 非数值" % (loc, ax))
                    v, ws, _ = ct._check_image(b.get("image"), course_dir)
                    if v != (b.get("image") or ""):
                        warns.append("A5 第%s章 hotspot image 复检不合规：%s" % (n, "；".join(ws)))
                else:
                    errs.append("%s 未知题型 kind=%r（契约仅 order/fill/pair/hotspot）" % (loc, kind))

    # A4 星图边：端点 kp_id 必须能对回 hub kp 清单 / 章 keywords
    ok_ids = set(hub_kp)
    for c in book.get("chapters", []):
        ok_ids.update(c.get("keywords", []) or [])
    for e in book.get("meta", {}).get("graphEdges", []) or []:
        if isinstance(e, dict):
            a_, b_ = e.get("from"), e.get("to")
        elif isinstance(e, (list, tuple)) and len(e) >= 2:
            a_, b_ = e[0], e[1]
        else:
            errs.append("A4 graphEdges 边形态不识别：%r" % (e,))
            continue
        for endpoint in (a_, b_):
            if endpoint not in ok_ids:
                errs.append("A4 graphEdges 端点 kp_id 无法对回 hub/keywords：%r" % (endpoint,))

    # A5 章级封面 image 复检（复用 §1 _check_image 同一函数）
    for c in book.get("chapters", []):
        val = c.get("image")
        v, ws, ns = ct._check_image(val, course_dir)
        if v != (val or ""):
            warns.append("A5 第%s章 封面 image 复检不合规已置空：%s" % (c.get("num"), "；".join(ws)))
        else:
            notes.extend("A5 第%s章 %s" % (c.get("num"), x) for x in ns)

    # A6 与重生成一致性：diff_book 零差异（忽略派生字段）
    diffs = diff_book(book, regen)
    if diffs:
        errs.append("A6 现存 book.js 与重生成结果不一致（%d 处），前 5 处：%s" % (len(diffs), " | ".join(diffs[:5])))

# ---------------------------------------------------------------- 方向 B：md 导出 / 回解析（tempfile 往返）
def export_md(book, exp_dir):
    """book.js → md。普通 p/h/li 走文本映射；io/mcq/meta 等结构化数据以 fenced JSON 整体导出。"""
    top = {k: book[k] for k in ("title", "subtitle", "edition", "description", "levels", "meta") if k in book}
    with open(os.path.join(exp_dir, "book.md"), "w", encoding="utf-8") as f:
        f.write("# BOOK\n\n<!--book\n%s\n-->\n" % json.dumps(top, ensure_ascii=False, indent=1))
    for c in book.get("chapters", []):
        sec_metas = [{"num": s.get("num"), "title": s.get("title"), "goalRefs": s.get("goalRefs", [])}
                     for s in c.get("sections", [])]
        cm = {k: v for k, v in c.items() if k != "sections"}
        cm["sectionMetas"] = sec_metas
        lines = ["# 第%s章 %s\n" % (c.get("num"), c.get("title"))]
        for s in c.get("sections", []):
            lines.append("## 第%s节 %s" % (s.get("num"), s.get("title")))
            for b in s.get("blocks", []):
                t = b.get("type")
                if t == "h":
                    lines.append("### %s" % b.get("html", ""))
                elif t == "li":
                    lines.append("- %s" % b.get("html", ""))
                elif t == "io":
                    lines.append("```io")
                    lines.append(json.dumps(b, ensure_ascii=False, indent=1))
                    lines.append("```")
                else:
                    lines.append(str(b.get("html", "")))
            lines.append("")
        with open(os.path.join(exp_dir, "ch%02d.md" % c.get("num")), "w", encoding="utf-8") as f:
            f.write("<!--ch\n%s\n-->\n\n" % json.dumps(cm, ensure_ascii=False, indent=1))
            f.write("\n".join(lines))

def parse_export(exp_dir):
    """md → book（与 export_md 对偶）。返回 (book, errs)。"""
    errs = []
    book = None
    chapters = []
    for fn in sorted(os.listdir(exp_dir)):
        if not fn.endswith(".md"):
            continue
        text = open(os.path.join(exp_dir, fn), encoding="utf-8").read()
        if fn == "book.md":
            m = re.search(r"<!--book\s*(\{.*?\})\s*-->", text, re.S)
            if not m:
                errs.append("book.md 缺 <!--book--> 元数据块")
                continue
            book = json.loads(m.group(1))
            continue
        m = re.search(r"<!--ch\s*(\{.*?\})\s*-->", text, re.S)
        if not m:
            errs.append("%s 缺 <!--ch--> 元数据块" % fn)
            continue
        meta = json.loads(m.group(1))
        secs, cur, blocks, fence = [], None, [], None
        for ln in text[m.end():].split("\n"):
            s = ln.strip()
            if fence is not None:
                if s == "```":
                    blocks.append(json.loads("\n".join(fence)))
                    fence = None
                else:
                    fence.append(ln)
                continue
            if s.startswith("```"):
                fence = []
                continue
            if s.startswith("## "):
                if cur is not None:
                    cur["blocks"] = blocks
                    secs.append(cur)
                k = len(secs)
                if k >= len(meta.get("sectionMetas", [])):
                    errs.append("%s 节标题数与 sectionMetas 不符" % fn)
                    break
                cur = dict(meta["sectionMetas"][k])
                blocks = []
                continue
            if not s:
                continue
            if s.startswith("### "):
                blocks.append({"type": "h", "html": s[4:].strip()})
            elif s.startswith("- "):
                blocks.append({"type": "li", "html": s[2:].strip()})
            else:
                blocks.append({"type": "p", "html": s})
        if fence is not None:
            errs.append("%s 有未闭合的 fenced JSON 块" % fn)
        if cur is not None:
            cur["blocks"] = blocks
            secs.append(cur)
        if len(secs) != len(meta.get("sectionMetas", [])):
            errs.append("%s 解析出 %d 节 ≠ 元数据 %d 节" % (fn, len(secs), len(meta.get("sectionMetas", []))))
        ch = {k: v for k, v in meta.items() if k != "sectionMetas"}
        ch["sections"] = secs
        chapters.append(ch)
    if book is None:
        errs.append("未找到可解析的 book.md")
        book = {"chapters": []}
    book["chapters"] = chapters
    return book, errs

def check_roundtrip(book, errs):
    tmp = tempfile.mkdtemp(prefix="book_check_md_")
    try:
        export_md(book, tmp)
        rebook, perrs = parse_export(tmp)
        errs.extend(perrs)
        diffs = diff_book(book, rebook)
        if diffs:
            errs.append("方向B 往返不一致（%d 处），前 5 处：%s" % (len(diffs), " | ".join(diffs[:5])))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)   # 用后即删，不污染包交付态

# ---------------------------------------------------------------- CLI
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--course", required=True, help="三件套所在目录")
    ap.add_argument("--book", default="", help="book.js 路径（缺省取 <course>/../shell/data/book.js）")
    ap.add_argument("--roundtrip", action="store_true", help="追加方向 B：book.js → md → book 往返校验")
    ap.add_argument("--strict", action="store_true", help="warns 升级为 exit 1（发布前自查）")
    ap.add_argument("--export-md", default="", help="[留位] 落盘导出 md 目录（本轮未实现，往返仅在 tempfile 完成）")
    args = ap.parse_args()
    if args.export_md:
        print("[留位] --export-md 本轮未实现：往返校验在 tempfile 临时目录完成，不落盘污染交付态")

    course_dir = os.path.abspath(args.course)
    book_path = args.book or os.path.join(os.path.dirname(course_dir), "shell", "data", "book.js")
    if not os.path.exists(book_path):
        print("[缺文件] 未找到 %s ——请用 --book 显式传 book.js 路径" % book_path)
        sys.exit(1)

    errs, warns, notes = [], [], []
    try:
        book = load_book_js(book_path)
    except Exception as ex:
        print("[错误] book.js 解析失败：%s" % ex)
        print("（若为交付态骨架文件，请先运行 scripts/course_textbook.py 生成真实 book.js 再校验）")
        sys.exit(1)

    try:
        regen, gerrs = regenerate(course_dir, warns, notes)
        hub_kp = _hub_kp(course_dir)
    except SystemExit:
        raise
    except (OSError, ValueError, TypeError, AttributeError) as ex:
        print("[错误] 重新生成或读取 knowledge_hub.json 失败：%s" % ex)
        sys.exit(1)
    errs.extend(gerrs)
    check_direction_a(book, regen, hub_kp, course_dir, warns, errs, notes)
    if args.roundtrip:
        check_roundtrip(book, errs)

    for n in notes:
        print("[提示] " + n)
    for w in warns:
        print("[提醒] " + w)
    for e in errs:
        print("[错误] " + e)
    if errs:
        print("[FAIL] book_check：%d 错误 / %d 提醒（exit 1）" % (len(errs), len(warns)))
        sys.exit(1)
    if warns and args.strict:
        print("[FAIL] book_check（--strict）：%d 条提醒升级为失败（exit 1）" % len(warns))
        sys.exit(1)
    if warns:
        print("[WARN] book_check：0 错误 / %d 提醒（未加 --strict，exit 2；门禁不拦截）" % len(warns))
        sys.exit(2)
    print("[OK] book_check：六项结构体检全过%s，0 错误 0 提醒（exit 0）"
          % (" + md 往返保真" if args.roundtrip else ""))
    sys.exit(0)

def _hub_kp(course_dir):
    hub = ct._read_json(os.path.join(course_dir, "knowledge_hub.json"))
    if not isinstance(hub, dict):
        raise ValueError("knowledge_hub.json 顶层必须是对象")
    kp = hub.get("kp", {})
    if not isinstance(kp, dict):
        raise ValueError("knowledge_hub.json 的 kp 必须是对象")
    return kp

if __name__ == "__main__":
    main()
