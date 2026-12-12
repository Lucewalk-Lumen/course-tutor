#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""course_textbook.py · 数字教材生成器（零依赖，纯本地，不联网）
------------------------------------------------------------
把一门课的「三件套」投影成海底数字教材的唯一真源 data/book.js，
并顺带做：目标—活动—评价对齐体检 + 教材质检（判分/无障碍/AIGC）。

输入目录（--course）需含：
  config.json          章节骨架 + 学习目标 + 知识点(kp)清单
  knowledge_hub.json   按 kp_id 的术语定义 / 案例 / 关系边
  socratic_testset.md  引导题（不给答案），内含 ```json 块 [{kp_id,q}]
  quiz_bank.md         (可选) 测评题（带答案），内含 ```json 块 [{kp_id,q,opts,a,why,sec}]

输出：
  默认写到 --out（缺省 stdout）；给 --shell <base 目录> 则直接写入 <shell>/data/book.js
规则：kp_id 全链可追溯；公开包不写任何真实 file_id / token。
"""
import argparse, json, os, re, sys

def _read_json(path):
    if not os.path.exists(path):
        raise SystemExit(f"[缺文件] 未找到 {path}")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)

def _extract_json_blocks(md_path):
    """抽取题集围栏块。

    明确标记为 json 的块是课程输入：解析失败或顶层不是数组/对象时必须报错，
    不能静默跳过而导致题目丢失。未标语言的围栏仍兼容旧格式，只有可解析的
    JSON 数组/对象才采纳；text/bash 等其他语言的说明块直接忽略。
    """
    if not os.path.exists(md_path):
        return []
    with open(md_path, "r", encoding="utf-8") as f:
        txt = f.read()
    out = []
    for m in re.finditer(r"```([^\n`]*)\n?(.*?)```", txt, re.S):
        lang = m.group(1).strip().lower()
        if lang and lang != "json":
            continue
        blob = m.group(2).strip()
        try:
            data = json.loads(blob)
        except ValueError as ex:
            if lang == "json":
                line = txt.count("\n", 0, m.start(2)) + 1
                raise ValueError(
                    f"{md_path}:{line} 的 json 题集块无法解析：{ex}"
                ) from ex
            continue  # 未标语言的普通说明围栏允许不是 JSON
        if isinstance(data, list):
            out.extend(data)
        elif isinstance(data, dict):
            out.append(data)
        elif lang == "json":
            line = txt.count("\n", 0, m.start(2)) + 1
            raise ValueError(
                f"{md_path}:{line} 的 json 题集块顶层必须是数组或对象，"
                f"实际为 {type(data).__name__}"
            )
    return out

def _clean(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()

# D2 章节封面位：image 路径校验（模块级导出，供 scripts/book_check.py A5 复用）
# 合法形态仅两种：①课程相对路径（相对三件套目录解析，文件须实存）；
#                ②${CODEBUDDY_PLUGIN_ROOT}/shell/ 前缀（包内资产，生成期无法解析
#                  文件系统，跳过存在性检查，仅记提示）。
# 违规即拒（绝对路径 / .. 段 / 协议前缀）：warn + 置空，不阻断生成（防路径穿越）。
def _check_image(val, course_dir=""):
    """返回 (净化值, warns, notes)：warns=违规提醒（置空），notes=非缺陷提示。"""
    warns, notes = [], []
    v = str(val or "").strip()
    if not v:
        return "", warns, notes
    low = v.lower()
    if low.startswith(("http://", "https://", "data:")):
        warns.append(f"封面 image 含协议前缀（{v}），已置空——离线教材包不允许外链/内联图")
        return "", warns, notes
    if v.startswith("/") or re.match(r"^[A-Za-z]:[\\/]", v):
        warns.append(f"封面 image 为绝对路径（{v}），已置空——只允许课程相对路径或包内 shell 资产")
        return "", warns, notes
    if ".." in [p for p in v.replace("\\", "/").split("/") if p]:
        warns.append(f"封面 image 含 .. 段（{v}），已置空——防路径穿越")
        return "", warns, notes
    if v.startswith("${CODEBUDDY_PLUGIN_ROOT}/shell/"):
        notes.append(f"封面 image 引用包内资产（{v}）——请确保该文件在包 shell/ 内实存")
        return v, warns, notes
    if course_dir:
        if os.path.exists(os.path.join(course_dir, v.replace("\\", "/"))):
            return v, warns, notes
        warns.append(f"封面 image 相对路径文件不存在（{v}），已置空——请把图放到 <课程目录>/{v}，"
                     f"或改用 ${{CODEBUDDY_PLUGIN_ROOT}}/shell/ 前缀引用包内资产")
        return "", warns, notes
    return v, warns, notes

def build_book(cfg, hub, testset, quiz, warns, course_dir="", notes=None):
    notes = notes if notes is not None else []
    kp = (hub or {}).get("kp", {}) or {}
    edges = (hub or {}).get("edges", []) or []
    ts_by_kp, quiz_by_kp = {}, {}
    for q in testset:
        ts_by_kp.setdefault(q.get("kp_id", ""), []).append(_clean(q.get("q")))
    for q in quiz:
        quiz_by_kp.setdefault(q.get("kp_id", ""), []).append(q)

    chapters = []
    for ch in cfg.get("chapters", []):
        num = ch["num"]
        secs, all_kp = [], []
        goalrefs = []  # 每条目标是否被某节承载
        goals = ch.get("goals", [])
        goal_used = [False] * len(goals)
        for s in ch.get("sections", []):
            kp_ids = s.get("kp_ids", [])
            all_kp.extend(kp_ids)
            blocks = [{"type": "p", "html": _clean(s.get("lead", s.get("title", "")))}]
            goal_refs = []
            for k in kp_ids:
                item = kp.get(k, {})
                if item.get("def"):
                    blocks.append({"type": "p", "html": f"<strong>{_clean(item.get('term', k))}</strong>：{_clean(item['def'])}"})
                # 该 KP 关联的引导题 → 思考题走 questions，不当 block
            # 该节服务哪些目标（用 goal_index 显式声明，缺省覆盖全部）
            for gi in s.get("goal_index", list(range(1, len(goals) + 1))):
                goal_refs.append(gi)
                if 1 <= gi <= len(goal_used):
                    goal_used[gi - 1] = True
            secs.append({"num": s["num"], "title": _clean(s.get("title")), "goalRefs": goal_refs, "blocks": blocks})

        # 同一 KP 可在多个小节复用，但章级概念/题目只能生成一次。
        # all_kp 同时驱动 concepts、quiz、questions 与 case；按首次出现顺序去重，
        # 避免跨节引用导致同一道题在章级重复出现（各小节正文仍保留各自 kp_ids）。
        all_kp = list(dict.fromkeys(all_kp))

        # 概念卡（按本章 kp 生成，tags 带 kp_id 与布鲁姆层）
        concepts = []
        for k in all_kp:
            item = kp.get(k, {})
            if not item:
                continue
            tags = list(item.get("tags", []) or [])
            tags = (["kp:" + k] + tags)
            concepts.append({"t": _clean(item.get("term", k)), "d": _clean(item.get("def", "")), "tags": tags})

        # 测评题：quiz_bank 每条按 type 分类——order/fill → 路由到对应小节的 io 交互块；其余 → 章级 mcq
        mcq = []
        for k in all_kp:
            for q in quiz_by_kp.get(k, []):
                typ = str(q.get("type") or q.get("kind") or "mcq").lower()
                goal = int(q.get("goal", _goal_for_kp(k, ch, goal_used) or 1))
                sec = int(q.get("sec", secs[0]["num"] if secs else 1))
                target = next((s for s in secs if s["num"] == sec), (secs[-1] if secs else None))
                if target is not None and not any(s["num"] == sec for s in secs):
                    warns.append(f"quiz 题 sec={sec}（kp_id={q.get('kp_id', '')}）不存在对应小节，已路由到末节（第{target['num']}节）")
                if typ in ("order", "fill", "pair", "hotspot") and target is not None:
                    if typ == "order":
                        target["blocks"].append({
                            "type": "io", "kind": "order",
                            "label": _clean(q.get("label", "排序题（操作型）")),
                            "prompt": _clean(q.get("q")),
                            "items": [_clean(x) for x in (q.get("items") or [])],
                            "answer": [int(i) for i in (q.get("answer") or [])],
                            "goalRef": goal, "sec": sec, "retry": bool(q.get("retry", True)),
                            "html": '<div class="io-stub">排序题（需 interactive.js 渲染）</div>'
                        })
                    elif typ == "pair":
                        target["blocks"].append({
                            "type": "io", "kind": "pair",
                            "label": _clean(q.get("label", "连线配对（诊断型）")),
                            "prompt": _clean(q.get("q")),
                            "left": [_clean(x) for x in (q.get("left") or [])],
                            "right": [_clean(x) for x in (q.get("right") or [])],
                            "answer": {str(k): int(v) for k, v in (q.get("answer") or {}).items()},
                            "goalRef": goal, "sec": sec, "retry": bool(q.get("retry", True)),
                            "html": '<div class="io-stub">连线题（需 interactive.js 渲染）</div>'
                        })
                    elif typ == "hotspot":
                        target["blocks"].append({
                            "type": "io", "kind": "hotspot",
                            "label": _clean(q.get("label", "热区标注（操作型）")),
                            "prompt": _clean(q.get("q")),
                            "image": q.get("image", ""), "alt": _clean(q.get("alt")),
                            "targets": [{"x": float(t.get("x", 50)), "y": float(t.get("y", 50)), "r": float(t.get("r", 10)), "label": _clean(t.get("label"))} for t in (q.get("targets") or [])],
                            "goalRef": goal, "sec": sec, "retry": bool(q.get("retry", True)),
                            "html": '<div class="io-stub">热区标注（需 interactive.js 渲染）</div>'
                        })
                    else:
                        fill_items = [{"q": _clean(it.get("q")), "a": [_clean(x) for x in (it.get("a") or ([it.get("a")] if it.get("a") else []))]} for it in (q.get("items") or [])]
                        target["blocks"].append({
                            "type": "io", "kind": "fill",
                            "label": _clean(q.get("label", "填空题（诊断型）")),
                            "prompt": _clean(q.get("q")),
                            "items": fill_items,
                            "goalRef": goal, "sec": sec, "retry": bool(q.get("retry", True)),
                            "html": '<div class="io-stub">填空题（需 interactive.js 渲染）</div>'
                        })
                else:
                    # 静默丢弃防线：io 型题路由失败 / 未知题型，显式警告而不是悄悄变形
                    if typ in ("order", "fill", "pair", "hotspot"):
                        warns.append(f"quiz 题型 {typ}（kp_id={q.get('kp_id', '')}）无目标小节可路由，已按 mcq 降级（结构字段可能丢失）")
                    elif typ not in ("mcq", "choice"):
                        warns.append(f"quiz 未知题型 type={typ}（kp_id={q.get('kp_id', '')}），已按 mcq 处理——若缺 opts/a 将无法判分")
                    mcq.append({
                        "q": _clean(q.get("q")),
                        "opts": [ _clean(o) for o in (q.get("opts") or [])[:4] ],
                        "a": int(q.get("a", 0)),
                        "why": _clean(q.get("why")),
                        "sec": sec,
                        "goalRef": goal
                    })

        # 思考题：本章 kp 关联的引导题
        questions = []
        for k in all_kp:
            questions.extend(ts_by_kp.get(k, []))

        # 案例：任一 kp 带 case 文本
        case = None
        for k in all_kp:
            item = kp.get(k, {})
            if item.get("case"):
                c = item["case"]
                case = {"title": _clean(c.get("title", ch.get("title") + "案例")),
                        "blocks": [{"type": "p", "html": _clean(c.get("text", ""))}]}
                if c.get("decision") or c.get("discuss"):
                    case["structured"] = {"decision": c.get("decision", []),
                                          "theory": [[_clean(x[0]), _clean(x[1])] for x in (c.get("theory") or [])],
                                          "discuss": c.get("discuss", [])}
                break

        # 自动补配：任何评价(sections.goalRefs / mcq / io)都未覆盖的目标 → 加一条“自检反思题”（不编造答案，交教师复核）
        covered = set()
        for s in secs:
            for g in s.get("goalRefs", []): covered.add(g)
        for m in mcq: covered.add(m.get("goalRef"))
        for s in secs:
            for b in s.get("blocks", []):
                if b.get("type") == "io": covered.add(b.get("goalRef"))
        auto_added = []
        gl = ch.get("goals", [])
        for gi in range(1, len(gl) + 1):
            if gi not in covered:
                gt = gl[gi - 1]
                gt = _clean(gt.get("text") if isinstance(gt, dict) else gt)
                questions.append(f"【自检·待复核】{gt}——请自评是否达成并给出一条证据。")
                auto_added.append(gi)

        img_val, img_warns, img_notes = _check_image(ch.get("image"), course_dir)
        for w in img_warns:
            warns.append(f"第{num}章 {w}")
        for n in img_notes:
            notes.append(f"第{num}章 {n}")
        chapters.append({
            "num": num, "id": ch.get("id", f"ch{num}"), "title": _clean(ch.get("title")),
            "autoCover": auto_added,
            "image": img_val,
            "keywords": ch.get("keywords", []) or [_clean(kp.get(k, {}).get("term", k)) for k in all_kp],
            "goals": [_clean(g.get("text") if isinstance(g, dict) else g) for g in goals],
            "goalLevels": [(g.get("bloom") if isinstance(g, dict) else "") for g in goals],
            "intro": _clean(ch.get("intro")),
            "sections": secs,
            "summary": [{"type": "p", "html": _clean(ch.get("summary", "本章小结：回到导入问题，收束要点。"))}],
            "concepts": concepts,
            "mcq": mcq,
            "questions": questions,
        })
        if case:
            chapters[-1]["case"] = case

    book = {
        "title": _clean(cfg.get("title")),
        "subtitle": _clean(cfg.get("subtitle", "")),
        "edition": _clean(cfg.get("edition", "海底数字教材")),
        "description": _clean(cfg.get("description", "")),
        "meta": {
            "subject": cfg.get("subject", ""), "audience": cfg.get("audience", ""),
            "standard": cfg.get("standard", ""), "isbn": "", "publisher": cfg.get("publisher", ""),
            "version": cfg.get("book_version", "0.1.0"), "lastUpdated": cfg.get("updated", ""),
            "license": cfg.get("license", ""), "a11y": "图含 alt；视频含字幕 track；键盘可翻章（依 theme/interactive）",
            "review": {"status": cfg.get("review_status", "初审"), "by": "", "date": ""}
        },
        "levels": [
            {"id": lv.get("id", f"lv{i+1}"), "name": _clean(lv.get("name", f"第{i+1}层")),
             "en": _clean(lv.get("en", f"Layer {i+1}")), "depth": (i + 1) / max(1, len(cfg.get("levels", [1]))),
             "desc": _clean(lv.get("desc", "")),
             "chapters": [c["num"] for c in cfg.get("chapters", []) if c.get("level") == lv.get("id")]}
            for i, lv in enumerate(cfg.get("levels", []))
        ],
        "chapters": chapters
    }
    return book, edges

def _goal_for_kp(kp_id, ch, goal_used):
    goals = ch.get("goals", [])
    for gi in range(1, len(goals) + 1):
        if goal_used[gi - 1]:
            return gi
    return 1

def align_and_qa(book, edges):
    warns, errs = [], []
    for ch in book["chapters"]:
        n = ch["num"]
        refs = set()
        for s in ch.get("sections", []):
            for g in s.get("goalRefs", []):
                refs.add(g)
        for m in ch.get("mcq", []):
            refs.add(m.get("goalRef"))
        # io 块也算评价承载（其 goalRef 指向目标）
        for s in ch.get("sections", []):
            for b in s.get("blocks", []):
                if b.get("type") == "io":
                    refs.add(b.get("goalRef"))
        for gi in range(1, len(ch.get("goals", [])) + 1):
            if gi not in refs:
                warns.append(f"第{n}章 目标#{gi} 无活动/评价承载（对齐缺口）")
        has_io = any(b.get("type") == "io" for s in ch.get("sections", []) for b in s.get("blocks", []))
        if not ch.get("mcq") and not has_io:
            warns.append(f"第{n}章 无自测(mcq)也无交互(io)（建议补 quiz）")
        # io 质检：answer/items 完整、填空可判分
        for s in ch.get("sections", []):
            for b in s.get("blocks", []):
                if b.get("type") == "io" and b.get("kind") == "order":
                    if len(b.get("answer", [])) != len(b.get("items", [])):
                        errs.append(f"第{n}章 排序题 answer 与 items 数量不等：{b.get('label','')}")
        for m in ch.get("mcq", []):
            if m["a"] >= len(m["opts"]) or m["a"] < 0:
                errs.append(f"第{n}章 自测题正确下标越界：{m['q'][:16]}")
            if len(m["opts"]) != 4:
                warns.append(f"第{n}章 自测题选项非 4 项：{m['q'][:16]}")
        for c in ch.get("concepts", []):
            if not c.get("d"):
                warns.append(f"第{n}章 概念卡缺定义：{c['t']}")
    return warns, errs

def bloom_report(book):
    """按布鲁姆认知层级统计每章/全书：目标数、有活动承载数、有评价承载数、缺口。"""
    BLOOM = ["记忆", "理解", "应用", "分析", "评价", "创造"]
    def cover(ch):
        act, ev = set(), set()
        for s in ch.get("sections", []):
            for g in s.get("goalRefs", []):
                act.add(g)
        for m in ch.get("mcq", []):
            if m.get("goalRef"): ev.add(m["goalRef"])
        for s in ch.get("sections", []):
            for b in s.get("blocks", []):
                if b.get("type") == "io" and b.get("goalRef"): ev.add(b["goalRef"])
        return act, ev
    per_ch, agg = [], {b: {"goals": 0, "act": 0, "eval": 0, "gap": 0} for b in BLOOM}
    for ch in book["chapters"]:
        act, ev = cover(ch)
        levels = ch.get("goalLevels", []) or []
        goals = ch.get("goals", [])
        rows, miss = [], []
        for gi in range(1, len(goals) + 1):
            bl = levels[gi - 1] if gi - 1 < len(levels) and levels[gi - 1] else "未标注"
            a, e = gi in act, gi in ev
            rows.append({"goal": gi, "bloom": bl, "activity": a, "eval": e})
            if bl in agg:
                agg[bl]["goals"] += 1
                agg[bl]["act"] += 1 if a else 0
                agg[bl]["eval"] += 1 if e else 0
                if not e: agg[bl]["gap"] += 1
            if not e:
                miss.append(gi)
        per_ch.append({"num": ch["num"], "title": ch["title"], "goals": len(goals),
                       "covered_eval": len(goals) - len(miss), "uncovered": miss, "rows": rows})
    return {"levels": BLOOM, "aggregate": agg, "chapters": per_ch,
            "totalGoals": sum(c["goals"] for c in per_ch),
            "totalCovered": sum(c["covered_eval"] for c in per_ch)}

def to_js(book):
    data = json.dumps(book, ensure_ascii=False, indent=2)
    return ("/* 由 course_textbook.py 生成 · 海底数字教材真源 data/book.js\n"
            "   公开包不含任何真实 file_id / token。 */\n"
            "window.BOOK_DATA = " + data + ";\n")

def build_manifest(cfg, book, report, warns, errs):
    """GB/T 41469 元数据 + T/CADPA 55 核心字段 + 三层属性/合规自评（呼应 references/digital_textbook_standards.md）。"""
    m = book.get("meta", {})
    ch = book.get("chapters", [])
    n_io = sum(1 for c in ch for s in c.get("sections", []) for b in s.get("blocks", []) if b.get("type") == "io")
    n_media = sum(1 for c in ch for s in c.get("sections", []) for b in s.get("blocks", []) if b.get("type") == "media")
    n_concept = sum(len(c.get("concepts", [])) for c in ch)
    n_goals = sum(len(c.get("goals", [])) for c in ch)
    isbn = m.get("isbn", "")
    review = m.get("review", {}) or {}
    gaps = []
    if not isbn: gaps.append("无 ISBN / 未正式出版（教材厅〔2026〕1号·出版性硬条件）")
    if not review.get("by"): gaps.append("三审三校审核人未填（凡编必审留痕）")
    gaps.append("未做封装与元数据发布（T/CADPA 57/55、GB/T 41469）——本 manifest 为字段起点")
    gaps.append("未接入出版/备案平台（T/CADPA 58 接口）")
    return {
        "standardRef": "教材厅〔2026〕1号 · GB/T 41469-2022 · T/CADPA 55-2024 · T/CAUI 039-2026",
        "dc": {
            "title": book.get("title", ""), "creator": cfg.get("author", ""),
            "subject": m.get("standard", "") or m.get("subject", ""), "description": book.get("description", ""),
            "identifier": isbn, "publisher": m.get("publisher", ""), "issued": m.get("lastUpdated", ""),
            "modified": m.get("lastUpdated", ""), "edition": m.get("version", ""), "language": "zh-CN",
            "audience": m.get("audience", "")
        },
        "attributes": {  # 三层属性（叠加，非替代）
            "新形态-组织": {"ok": bool(ch and n_goals), "chapters": len(ch), "goals": n_goals,
                          "note": "目标—活动—评价可对齐、可换任务不动全本"},
            "交互式-反馈": {"ok": (n_io + sum(len(c.get("mcq", [])) for c in ch)) > 0, "io": n_io,
                          "media": n_media, "mcq": sum(len(c.get("mcq", [])) for c in ch),
                          "note": "随做随判·可重来（io.order/fill/pair/hotspot）"},
            "AI加持-决策": {"ok": False, "note": "学情回流/苏格拉底引导为示例模块，只给提示反馈不给最终分（守实证红线）"}
        },
        "compliance": {
            "教育性": {"目标覆盖": f"{report.get('totalCovered', 0)}/{report.get('totalGoals', 0)}", "对齐错误": len([e for e in errs if "目标" in e or "对齐" in e])},
            "技术性": {"格式": "离线纯前端 HTML", "无障碍": m.get("a11y", ""), "交互块": n_io + n_media, "概念": n_concept},
            "出版性": {"ISBN": isbn or "（未填）", "出版社": m.get("publisher", "") or "（未填）",
                     "审核": review.get("status", "初审"), "审核人": review.get("by", "") or "（未填）"}
        },
        "aigcLabel": m.get("aigc", "（若有 AI 生成内容，按《生成合成内容标识办法》显式标识并留痕）"),
        "publishGaps": gaps
    }

def _apply_assessment(cfg, book, warns):
    """D5/D6 评价模板（Rubric/七维量表）配置透传：存在才写，缺省键不出现（对齐 image 投影风格）；
    壳侧纯展示不打分（C3 裁决：不做成独立硬功能）。权重校验 warn 不阻断。
    模块级导出，供 scripts/book_check.py 重生成复用（不复制逻辑）。"""
    asmt = cfg.get("assessment")
    if not asmt:
        return
    book["meta"]["assessment"] = asmt
    for t in (asmt.get("templates") or []):
        tid = t.get("id", "")
        wsum = sum((d.get("weight") or 0) for d in (t.get("dims") or []) if isinstance(d, dict))
        if wsum != 100:
            warns.append(f"评价模板 {tid} dims 权重合计 {wsum}（≠100），请核对配置")
        if t.get("kind") == "rubric":
            for d_ in (t.get("dims") or []):
                if not isinstance(d_, dict) or not d_.get("name") or d_.get("weight") is None or not d_.get("evaluator"):
                    warns.append(f"评价模板 {tid} rubric 维度缺 name/weight/evaluator（key={d_.get('key', '') if isinstance(d_, dict) else '?'}）")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--course", required=True, help="三件套所在目录")
    ap.add_argument("--out", default="", help="输出 book.js 路径")
    ap.add_argument("--shell", default="", help="若给出，则把生成的 book.js 写入 <shell>/data/book.js")
    args = ap.parse_args()

    d = args.course
    cfg = _read_json(os.path.join(d, "config.json"))
    hub = _read_json(os.path.join(d, "knowledge_hub.json"))
    try:
        testset = _extract_json_blocks(os.path.join(d, "socratic_testset.md"))
        quiz = _extract_json_blocks(os.path.join(d, "quiz_bank.md"))
    except (OSError, ValueError) as ex:
        raise SystemExit(f"[输入错误] 题集 JSON 解析失败，已停止生成：{ex}")

    route_warns = []
    route_notes = []
    book, edges = build_book(cfg, hub, testset, quiz, route_warns, course_dir=d, notes=route_notes)
    warns, errs = align_and_qa(book, edges)
    route_warns.extend(warns); warns = route_warns
    report = bloom_report(book)
    book.setdefault("meta", {})["bloomReport"] = report
    book["meta"]["manifest"] = build_manifest(cfg, book, report, warns, errs)

    # hub 关系边随产物写入 book.js（此前 build_book 返回的 edges 在 main() 丢失，
    # digital_textbook_build.md「keywords + 星图边」映射因此两端不生效；边作 kgraph 后续消费位）
    if edges:
        book["meta"]["graphEdges"] = edges

    # D5/D6 评价模板配置透传与权重校验（见 _apply_assessment）
    _apply_assessment(cfg, book, warns)

    # 安全：公开包不留真实云端定位（config 里不应有 file_id 字段；若有则丢弃）
    for key in ("hub_file_id", "usage_file_id"):
        book.get("meta", {}).pop(key, None)

    js = to_js(book)
    target = args.out or (os.path.join(args.shell, "data", "book.js") if args.shell else "")
    if target:
        os.makedirs(os.path.dirname(target) or ".", exist_ok=True)
        with open(target, "w", encoding="utf-8") as f:
            f.write(js)
        print(f"[写出] {target}")
    else:
        sys.stdout.write(js)

    for w in warns: print("[质检·提醒] " + w)
    for n in route_notes: print("[封面·提示] " + n)
    for e in errs:  print("[质检·错误] " + e)
    io_total = sum(1 for c in book["chapters"] for s in c.get("sections", [])
                   for b in s.get("blocks", []) if b.get("type") == "io")
    auto_total = sum(len(c.get("autoCover", [])) for c in book["chapters"])
    print(f"[完成] 章节 {len(book['chapters'])} · 概念 {sum(len(c['concepts']) for c in book['chapters'])} · "
          f"章级选择题 {sum(len(c['mcq']) for c in book['chapters'])} · 互动块 {io_total} · "
          f"引导/自检题 {sum(len(c['questions']) for c in book['chapters'])}（含自动补配 {auto_total}）")
    if edges:
        print(f"[星图边] 已写入 meta.graphEdges {len(edges)} 条（kp_id 全链可追溯）")
    # 布鲁姆层级目标覆盖
    print("[覆盖报告] 目标评价覆盖 " + str(report["totalCovered"]) + "/" + str(report["totalGoals"]) + "：")
    for b in report["levels"]:
        s = report["aggregate"][b]
        if s["goals"]:
            print(f"   {b}: 目标 {s['goals']} · 有评价 {s['eval']} · 缺口 {s['gap']}")
    auto = [(c["num"], c.get("autoCover", [])) for c in book["chapters"] if c.get("autoCover")]
    if auto:
        print("[自动补配] 以下目标原本无评价，已加“自检反思题”待教师复核：")
        for num, gaps in auto:
            print(f"   第{num}章 目标 {gaps}")
    mn = book["meta"]["manifest"]
    print("[元数据 manifest] " + mn["standardRef"])
    print(f"   三层属性：新形态 {'✓' if mn['attributes']['新形态-组织']['ok'] else '✗'} · 交互式 {'✓' if mn['attributes']['交互式-反馈']['ok'] else '✗'} · AI {'✓' if mn['attributes']['AI加持-决策']['ok'] else '△示例/有边界'}")
    print(f"   出版性：ISBN={mn['compliance']['出版性']['ISBN']} · 出版社={mn['compliance']['出版性']['出版社']} · 审核={mn['compliance']['出版性']['审核']}")
    print("   待补身份门槛（出版/合规流程，非纯静态壳可解）：")
    for g in mn["publishGaps"]:
        print("     - " + g)
    if errs:
        sys.exit(1)

if __name__ == "__main__":
    main()
