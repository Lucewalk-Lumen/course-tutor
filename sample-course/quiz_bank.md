# 测评题库（组织学习理论 · 带答案）

> 生成器按 `type` 分类：默认→`mcq`；`"type":"order"`→排序交互、`"type":"fill"`→填空交互、`"type":"pair"`→连线配对交互。
> `a`＝正确项下标（0 起）；`answer`(order)＝正确下标序列；`answer`(pair)＝{左下标:右下标}；`goal`＝本章学习目标序号（1 起）。

```json
[
  { "kp_id": "KP-1.2-double", "q": "既纠正行动、又质疑行动背后的规范与假设，属于？", "opts": ["单环学习", "双环学习", "再训练", "维持现状"], "a": 1, "why": "改变治理变量/假设＝双环学习。", "sec": 1, "goal": 1 },
  { "kp_id": "KP-1.3-espoused", "type": "fill", "label": "关键概念（填空）", "q": "填出术语", "items": [{ "q": "我们行动时真正遵循、却未必说出口的，叫____理论", "a": ["使用", "使用理论", "theory-in-use"] }], "sec": 2, "goal": 2, "retry": true },
  { "kp_id": "KP-2.2-safety", "q": "Edmondson 所说“心理安全”最准确地指？", "opts": ["成员关系融洽不吵架", "敢提问认错而不怕被羞辱惩罚", "薪酬福利令人安心", "领导性格温和"], "a": 1, "why": "心理安全＝人际风险上的安全感，不是“和气”。", "sec": 2, "goal": 1 },
  { "kp_id": "KP-2.1-dialogue", "type": "pair", "label": "概念配对（连线）", "q": "把概念与含义连起来", "left": ["深度汇谈", "心理安全", "使用理论"], "right": ["把假设悬挂起来共同观察", "敢暴露问题而不怕羞辱", "行动时真正遵循的理论"], "answer": { "0": 0, "1": 1, "2": 2 }, "sec": 1, "goal": 2, "retry": true },
  { "kp_id": "KP-3.1-socialization", "type": "order", "label": "SECI 顺序（排序）", "q": "把知识转化的四个阶段按 SECI 顺序排好", "items": ["社会化", "外化", "组合", "内化"], "answer": [0, 1, 2, 3], "sec": 1, "goal": 1, "retry": true },
  { "kp_id": "KP-3.2-externalization", "q": "把老师傅“只可意会”的手感写成操作手册，属于哪种转化？", "opts": ["社会化", "外化", "组合", "内化"], "a": 1, "why": "隐性→显性＝外化。", "sec": 2, "goal": 2 },
  { "kp_id": "KP-4.1-systems", "q": "系统思考在《第五项修炼》中的定位是？", "opts": ["可有可无的补充", "整合其余修炼的第五项", "仅限财务建模", "替代愿景"], "a": 1, "why": "系统思考把其他修炼融为一体。", "sec": 1, "goal": 1 },
  { "kp_id": "KP-4.2-leverage", "type": "fill", "label": "关键概念（填空）", "q": "填出术语", "items": [{ "q": "结构中小小改变即可引发持续改善的高位势点叫____", "a": ["杠杆点", "杠杆", "leverage point"] }], "sec": 2, "goal": 2, "retry": true },
  { "kp_id": "KP-1.1-single", "type": "hotspot", "label": "热区标注（操作型·示例）", "q": "在示意图上点出下列要素（示例坐标，真实课程请替换为设计图与坐标）", "image": "${CODEBUDDY_PLUGIN_ROOT}/shell/assets/img/coral.jpg", "alt": "示例生态图", "targets": [{ "x": 35, "y": 45, "r": 14, "label": "主体" }, { "x": 70, "y": 62, "r": 14, "label": "背景" }], "sec": 1, "goal": 1, "retry": true }
]
```
