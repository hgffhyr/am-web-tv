# module_scroll_contract.md

> **文档优先级**：同一行为在不同段落或版本记录里说法冲突时，**以时间最新的那条为准**；历史条目只作沿革，不再代表现状。


## 1. 模块名称 / 分支 / 负责对话
- 模块：滚动引擎（ScrollEngine）—— TV 焦点列表的纵向/横向滚动动画
- 所属分支：`feature/scroll-spring`
- 负责对话：TV for windows 主对话（Aerial 风格 TV web，`am-web-tv`）

## 2. 职责范围
- 负责文件：`public/scroll-engine.js`（本模块唯一文件）
- 只读不可修改：`public/app.js`（调用方）、`public/style.css`、`public/index.html`、`server.js`
- 本模块不持有焦点逻辑、不读业务 DOM，只管"把某个元素的 transform 平滑移到目标值"

## 3. 对外暴露
挂载在 `window.ScrollEngine`：

| 接口 | 入参 | 返回 | 说明 |
|---|---|---|---|
| `create(opts)` | `{axis:'x'|'y', response:number, damping:number, eps:number, epsV:number}` | scroller 对象 | 新建一个独立滚动器（不绑定元素） |
| `forEl(el, opts)` | DOM 元素 + 同上 | scroller 对象 | 按元素取滚动器，同一元素返回同一实例（内部 registry） |
| `registry` | — | `Map<Element, scroller>` | 已创建的滚动器，调试用 |

scroller 对象：

| 方法 | 入参 | 返回 | 说明 |
|---|---|---|---|
| `setEl(el)` | DOM 元素 | — | 绑定要写 transform 的元素 |
| `setTarget(v)` | number(px) | — | **只改目标**；位置连续，中途改目标不会重新起跑 |
| `pos()` | — | number(px) | 当前渲染位置（动画中间态也是真实值） |
| `target()` | — | number(px) | 目标位置 |
| `moving()` | — | boolean | 是否还在收敛 |
| `sync()` | — | — | 从 computed transform 读回当前位置，速度清零 |
| `jumpTo(v)` | number(px) | — | 无动画直接落位（回主页/复位用） |
| `stop()` | — | — | 停止 rAF 并清速度 |

调用示例：
```js
var sy = ScrollEngine.forEl(document.getElementById("inner"), { axis: "y", response: 0.42, damping: 1 });
sy.setTarget(-1200);                 // 平滑滚过去
var row = ScrollEngine.forEl(rowEl, { axis: "x", response: 0.42, damping: 1 });
row.setTarget(-560);                 // 行内横向平移
```

动画模型：Apple `UISpringTimingParameters`，`k = (2π/response)²`、`c = 2·dampingFraction·ω`，半隐式欧拉积分，子步长 1/240s，`damping = 1` 即临界阻尼（**不过冲、不弹回**）。rAF 只在未收敛时运行，收敛即退出。

## 4. 全局变量
- `window.ScrollEngine`：只读引用（模块自注册）
- 不读写任何业务全局（`state`、`FSM`、`DATA` 均不触碰）

## 5. 依赖清单
- 依赖：无（原生 DOM + requestAnimationFrame）
- 被依赖：`public/app.js`（`keepVisible` / `layoutPos` / `resetGridScroll` / `buildRows`）
- 契约：`module_music_contract.md`（音乐页网格交互）、`module_focus_contract.md`（焦点状态机）

## 6. 修改范围与风险
- 改动 `public/index.html`：在 `app.js` 之前引入 `<script src="/scroll-engine.js">`
- 改动 `public/style.css`：移除 `#inner`、`.row` 上的 `transition:transform`（必须移除，否则 CSS 过渡会和 rAF 每帧写 transform 打架，产生滞后）
- 风险点：
  - transform 由引擎独占，其他代码不得再对同一元素写 `style.transform`（`resetGridScroll` 除外，用 `jumpTo`）
  - 元素重建（`inner.innerHTML`）后必须 `jumpTo(0)` 与 `rowScrolls.clear()`，否则滚动器指向旧节点
  - `response` 调大 = 更慢更软，调小 = 更跟手；`damping` 必须为 1，小于 1 会出现回弹
- 边界条件：最大位移由调用方 clamp（`maxUp`），引擎本身不限制范围

## 7. 版本记录
- 2026-12-04 02:30 新建：Apple 弹簧滚动引擎，替代 CSS transition 方案；纵向 `#inner`、每行横向各一个实例，统一 `response=0.42 / damping=1`

- 2026-12-04 18:05
  - 契约用例 `test-script/e2e_contracts.py` 覆盖：模块注册、`forEl` 同实例、`registry`、`setTarget` 收敛到 target（moving=false）、`jumpTo` 落位、`style.css` 无 `#inner/.row` transform 过渡——全过
  - `sync()/stop()` 无调用点，未单测；"不过冲"只按终点判等
