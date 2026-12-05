# 前端技术模式

## 1. 舞台状态机（核心，必须最先写）

全页唯一状态 + 单一渲染函数。任何控件 = 改状态 → 调 `apply()`。

```js
const wx = { type: 'sunny', dir: '北', force: 2 };      // 唯一状态
const SCENE = {                                          // 状态 → 场景配置
  sunny:  { cls: 'w-sunny' },
  rain2:  { cls: 'w-rain', drops: 46 },
  snow2:  { cls: 'w-snow', flakes: 46 },
  storm:  { cls: 'w-storm', drops: 58 },                 // 闪电用 CSS 动画挂 cls
  fog:    { cls: 'w-fog' },
};
function apply() {
  const sc = SCENE[wx.type] || SCENE.sunny;
  skyEl.className = 'sky ' + sc.cls;                     // 换天空=换class，过渡交给 CSS transition
  spawnParticles(precipEl, sc.drops, 'drop');            // 雨/雪/雹粒子
  spawnParticles(precipEl, sc.flakes, 'flake');
  renderWind();                                          // 风车转速/树摆幅/旗拍频/风线
  readout.innerHTML = `<span class="lab">当前</span>${...}`;
  syncDock();                                            // 双向同步（见 §3）
}
```

要点：天空场景变化全部用 `.sky.w-xxx` class 切换 + CSS `transition 1s`，JS 不做逐帧动画；粒子在 `apply()` 里重建，`--dx` CSS 变量携带风向让雨雪倾斜。

## 2. SVG 符号工厂

本课视觉词汇表做成 dict，网格、dock、题干、数据卡全部复用，不重复画：

```js
const SYMS = { sunny: { name: '晴', svg: '<svg viewBox="0 0 100 100">…</svg>' }, … };
const SYM_ORDER = ['sunny', 'cloudy', /* 16 个，顺序=课本图4.4 */];
// 出题/嵌卡片时缩放：SYMS[k].svg.replace('viewBox', 'width="52" height="52" viewBox')
```

## 3. 顶部控制台 dock + 全页双向同步

dock 是舞台内嵌的主控台（天气符号按钮组、方位按钮组、等级滑杆、读数条）。同步规则：**任何路径改状态后，所有"状态反射器"统一由 `syncDock()` 刷新**，控件间互不直连：

```js
function syncDock() {
  toggle('#dockWx .wbtn', b => b.dataset.k === wx.type);       // dock 自身
  toggle('.symcell',      c => c.dataset.k === wx.type);       // 下方符号网格
  toggle('#talk .bubble', b => b.dataset.wx === wx.type);      // 导入气泡
  dockForce.value = forceRange.value = wx.force;               // 两个滑杆
  dockFval.textContent = wx.force + '级';
}
```

布局纪律（遮挡事故教训，必须遵守）：
- dock 绝对定位在舞台底部；场景物体（旗/风车/树等）用 `bottom: 66%` 抬到小山上部，**不得**与 dock 重叠；
- ≤720px：dock 改 `flex-wrap:nowrap; overflow-x:auto` 单行横滑，隐藏分组标签（.glab），场景物体复查截图。

## 4. 出题引擎

```js
const QUIZ = [{ t:'题干', symA:'storm', symB:null, opts:[...], ans:1, exp:'讲解' }];
// 渲染循环：按钮点击→锁定该题(dataset.done)→标 right/wrong→reveal .qexp→计分
// 决策游戏额外做：答完自动把舞台切成该题场景，2.6s 后下一题
```

## 5. 数据卡生成器（播报员类活动）

```js
const CITIES = [{ n:'北京', em:'🏙️', a:'sunny', b:'cloudy', lo:-4, hi:3 }, …];
// 弹出式符号选择菜单（fixed 定位、点外部关闭、第二槽位带"清除"项）
// 生成器把数据拼成连贯讲稿文本；"随机来一组"按钮供课堂反复演练
```

## 6. 可访问性与性能

- `@media (prefers-reduced-motion: reduce)` 下停用全部循环/粒子动画。
- 字体只用系统自带栈（如 'PingFang SC','Microsoft YaHei' 回退），不引用任何外部字体。
- 单文件无外部 JS/CSS 依赖；教室电脑断网也能用。

## 7. 在线分享

保持单个网页文件即可分享：需要在线版时，直接把这份自包含文件交给平台的网页发布能力，不改写结构、不引入外部依赖，断网时本地打开同样可用。

## 8. 验证清单（每课必跑）

```text
校验页面脚本无语法错误
浏览器冒烟（加载后逐项确认）：
#  1) 控制台无报错
#  2) dock 点符号 → 舞台变化 + 读数更新 + 下方同名控件同步
#  3) dock 调等级 → 下方滑杆/口诀同步（反向亦然）
#  4) 生成器输出含全部数据卡
#  5) 1440×900 与 390×844 截图：dock 不遮场景、无横向溢出
```
