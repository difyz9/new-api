# 新增模型与定价配置

面向管理员：如何把一个上游模型接入网关、给它定价、用倍率调整售价，并验证扣费正确。

本文所有路径与命令都以本仓库当前版本为准；界面文案为中文，接口为英文键名。

## 1. 计费链路

```mermaid
flowchart LR
  A[客户端请求] --> B[按模型选渠道]
  B --> C{渠道类型}
  C -->|普通渠道| D[按 ratio / 按次计价]
  C -->|任务插件渠道| E[插件取用量事实]
  E --> F[billing_setting.billing_expr]
  F --> G[USD 金额]
  G --> H[quota = USD x QuotaPerUnit x 分组倍率]
```

三个单位要分清：

| 名称 | 含义 | 默认值 / 位置 |
| --- | --- | --- |
| 表达式输出 | 一次请求的美元金额（USD） | 模型定价里填写 |
| `QuotaPerUnit` | 1 美元等于多少 quota（改动会影响所有模型的扣费倍数） | 500000，系统设置 → 计费 → 货币与展示 |
| 分组倍率 | 整组用户的价格系数 | 1，系统设置 → 计费 → 分组定价 |

最终扣费：`quota = 表达式输出(USD) × QuotaPerUnit × 分组倍率`。

## 2. 新增模型

### 2.1 普通 API 渠道

适用于 OpenAI、Claude、Gemini、Azure 等已有渠道类型：

1. 渠道 → 编辑（或新建）→ 类型选对应厂商。
2. API 地址、密钥按厂商文档填写。
3. 在「模型」里追加模型名，多个用英文逗号分隔，例如 `gpt-4.1,o3`。
4. 上游模型名与本地区不同时，填「模型映射」：`{"本地名":"上游名"}`。
5. 保存后模型会出现在「模型」页，可继续配置定价（见第 3 节）。

### 2.2 任务插件渠道（类型：任务插件，type 61）

插件渠道能用哪些模型由插件声明，不是随便填的。以 KIE 为例：

- 声明位置：`plugins/tasks/kie/plugin.js` 的 `meta.models`。
- 当前声明：`gpt-image-2-text-to-image`、`gpt-image-2-image-to-image`。
- 渠道能不能路由由插件决定：渠道「模型」里填了未声明的名字也不会被插件接走。渠道 `setting` 里 `task_plugin_key` 指向插件 key（`kie`）。
- 插件通过 `plugins/embed.go` 编进二进制，改插件要重新 `go build`，重启后生效。

只接入已经声明的模型（最常见）：

1. 渠道 → 编辑 KIE 渠道 → 模型里加上插件已声明的名字。
2. 保存 → 模型页给该模型配价格（第 3 节）。
3. 发一条真实请求核对扣费。

接入插件还没声明的模型：

1. 编辑 `plugins/tasks/<key>/plugin.js`：
   - 把模型加入 `meta.models`；
   - 若请求参数不同（例如新增 `quality`、`seconds`），补充 `usageSchema`（决定能写出哪些价格表达式），并在 `protocols.<proto>.decodeRequest` 里映射参数；
   - 若计费单位不同（例如从按张变按 token），用 `meta.usageProfiles` 按模型单独声明 schema；
   - 提升 `meta.version`。
2. 重新构建并重启：`go build -o new-api .`，替换二进制后重启进程。
3. 渠道模型列表加名字 → 配价格 → 验证。

示例：接入 KIE 的 `gpt-image-2-5-flare-text-to-image`（与 gpt-image-2 同为 createTask + 按张计费）时，只需把它加进 `meta.models`；它的分辨率定价与 gpt-image-2 相同，表达式可直接复用。

注意：`decodeRequest` 决定客户端能传什么。比如 KIE 插件只接受 `n=1`，请求两张会在插件里报错，与价格无关。

### 2.3 Sora / OpenAI 视频渠道（type 55）

`sora` 插件（`plugins/tasks/sora/plugin.js`）声明 `sora-2`、`sora-2-pro`，`channelTypes: [55, 1]`，路径固定为 `{base_url}/v1/videos`。

接入秘塔 H3 的写法：

| 项 | 值 |
| --- | --- |
| 类型 | Sora |
| API 地址 | `https://metaso.cn/api/openai` |
| 密钥 | 秘塔 H3 API Key |
| 模型 | `sora-2` |
| 模型映射 | `{"sora-2":"MiniMax-H3"}` |

上游请求体里的 `model` 会被映射成 `MiniMax-H3`，客户端始终用 `sora-2`。

限制来自插件 schema：`size` 只接受 `720x1280`、`1280x720`、`1792x1024`、`1024x1792`，`seconds` 上限 3600（上游实际限制更严）。要用 480p 或 1080p，必须扩展 `meta.usageSchema.size.enum` 并重新构建，否则插件会拒绝该尺寸。

### 2.4 模型映射的边界

映射只改发给上游的模型名，不改路由、不改计费。计费按客户端请求的模型名选价格，因此：

- 同一个渠道可以用映射把多个本地名指向同一个上游模型（分别定价）。
- 映射不能绕开插件声明的模型列表：任务插件渠道里，本地名必须在 `meta.models` 中。

## 3. 配置价格

入口有两个，效果相同：

- 模型（`/models`）→ 目标模型行 → 编辑 → 定价区；
- 系统设置 → 计费 → 模型定价（可批量改，也能筛出未配置的模型）。

只有超级管理员能保存。

### 3.1 三种计费模式

| 模式 | 适用 | 表达式形态 |
| --- | --- | --- |
| 按 token（ratio） | 对话模型 | 模型倍率 / 补全倍率，非表达式 |
| 按次计费（fixed） | 固定单价的模型 | `tier("request", fixed(0.01))` |
| 计费表达式（`tiered_expr`） | 图片/视频等按用量计费 | `u(...) × 单价`，可带条件和分档 |

任务插件模型要在表达式模式下定价：按用量就写 `u(...)`，固定单价就写 `tier("request", fixed(...))`。两者都没有时，这个模型就没有价格。

### 3.2 表达式规则

- 返回 USD，`tier(name, cost)` 必须包住计费部分，`name` 会写进消费日志的 `matched_tier`。
- 数字用量字段写成 `u("<字段>") * <单价>`：
  - `count`/`second`/`credit` 直接乘单价；
  - `token` 单位写成 `u("tokens") * <每百万美元价> / 1000000`。
- 枚举字段（如 `resolution`、`size`）用条件分档：
  ```
  u("resolution") == "4K" ? tier("4K", u("image_count") * 0.08) : tier("1K", u("image_count") * 0.03)
  ```
- 可用字段只能来自插件的 `usageSchema`；写不存在的字段保存会被拒绝。
- 同一表达式不能同时使用 `u()` 和对话类数量（token 数、图像数量等）。
- 保存时会编译并对 schema 做冒烟测试；定价页的 `compatible` 变 `true` 才算配置成功。

### 3.3 换算模板

上游以美元计价（KIE）：

```
u("<数量字段>") * <真实美元单价> * <倍率>
```

上游以人民币计价（秘塔）：

```
u("<数量字段>") * <真实元单价> * <汇率> * <倍率>
```

`汇率` 是「1 元人民币折合多少美元」。2026-12-04 取 0.149848（可用 `https://open.er-api.com/v6/latest/CNY` 复查），换汇率时改这一个数。

分档示例（秘塔 H3，真实价 0.09/0.15 元每秒，16–30 秒 0.18/0.30）：

```
u("seconds") > 15
  ? (u("size") == "1792x1024" ? tier("2K_long", u("seconds") * 0.30 * 0.149848 * 1)
   : u("size") == "1024x1792" ? tier("2K_long", u("seconds") * 0.30 * 0.149848 * 1)
   : tier("768P_long", u("seconds") * 0.18 * 0.149848 * 1))
  : (u("size") == "1792x1024" ? tier("2K", u("seconds") * 0.15 * 0.149848 * 1)
   : u("size") == "1024x1792" ? tier("2K", u("seconds") * 0.15 * 0.149848 * 1)
   : tier("768P", u("seconds") * 0.09 * 0.149848 * 1))
```

### 3.4 倍率放在哪

两种倍率，作用范围不同：

| 方式 | 位置 | 范围 | 适用 |
| --- | --- | --- | --- |
| 表达式末尾因子 | 每个模型的定价表达式 | 单模型 | 不同模型不同加价 |
| 分组倍率（Group Ratio） | 系统设置 → 计费 → 分组定价 | 使用该组的所有模型 | 全站统一加价 |

两者是相乘关系。常见做法：表达式只写成本价（倍率 1），用分组倍率统一加价；需要单模型特殊加价时再改表达式末尾数字。两边都设非 1 就是重复加价。

在表达式里加价，就是把末尾的 `1` 替换掉：

```
u("image_count") * 0.03 * 1.2      # 1K 图：成本 $0.03，售价 $0.036
```

多个分档时要逐个替换，因为每档都是一个独立因子。

### 3.5 多个插件提供同名模型

当同一模型名可由多个插件或普通渠道提供时，模型级表达式可能不适用于所有提供方。此时给具体插件单独定价，键为 `<插件key>::<模型名>`：

```
billing_setting.plugin_billing_expr = {"kie::gpt-image-2-text-to-image": "..."}
```

未配置插件级表达式时继承模型级表达式。插件级覆盖不参与模型价格同步。

### 3.6 接口方式（可选）

界面等价接口：

```bash
# 读当前配置和版本号
GET /api/option/model_pricing?model=<模型名>

# 保存（expected_version 必须与读取值一致，防止并发覆盖）
PATCH /api/option/model_pricing
{
  "changes": [{
    "model_name": "<模型名>",
    "expected_version": "<GET 返回的 version>",
    "pricing": {
      "billing_setting.billing_mode": "tiered_expr",
      "billing_setting.billing_expr": "<表达式>"
    }
  }]
}
```

保存成功后 `GET` 里 `plugin_variants[].compatible` 应为 `true`。返回 409 表示版本冲突，重新读取后再提交。

注意：`pricing` 会整体替换该模型的已存配置，提交前先带上原有字段（界面会自动合并，脚本要自己处理）。

## 4. 验证扣费

1. 用真实 API Key 发一次最小请求（图片用 1K，视频用 4 秒 768P）。
2. 查消费日志：日志页，或 `GET /api/log/?p=1&page_size=1`。
3. 核对三个字段：

| 字段 | 含义 | 期望 |
| --- | --- | --- |
| `billing_mode` | 计费模式 | `tiered_expr` |
| `other.matched_tier` | 命中的分档 | 与请求参数一致 |
| `other.content_parts` | 计费参数 | 例如 `seconds: 4, size: 1280x720` |
| `quota` | 实扣额度 | 表达式结果 × 500000 × 分组倍率 |

4. 手算比对。例：秘塔 4 秒 768P = `4 × 0.09 × 0.149848 × 1 × 500000 = 26972.64`，四舍五入 26973。

## 5. 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 模型页看不到新模型 | 没有渠道在服务它 | 在渠道「模型」里加上并保存 |
| 请求报 `model_price_error` | 没有可用价格，或表达式与插件 schema 不兼容 | 检查 `billing_mode` 与 `compatible` |
| 价格明显偏高 | 未配表达式，回退到 `model_ratio` 比例计费 | 立即配置表达式；回退价与真实成本无关 |
| 保存报 undeclared key | 表达式用了 schema 里不存在的字段 | 以插件 `usageSchema` 为准 |
| 保存报 mixed quantities | `u()` 与对话数量混用 | 拆成不同表达式 |
| 任务插件渠道报 plugin 未声明模型 | 渠道模型不在 `meta.models` | 改插件并重新构建，或换模型 |
| 上游报模型不存在 | 缺少模型映射 | 加 `{"本地名":"上游模型名"}` |
| 扣费是预期的 N 倍 | 表达式倍率与分组倍率叠加 | 只保留一处非 1 |

## 6. 本环境现状

| 模型 | 渠道 | 表达式要点 | 验证结果 |
| --- | --- | --- | --- |
| `gpt-image-2-text-to-image` | KIE（type 61） | 0.03 / 0.05 / 0.08 USD × 倍率，按 `resolution` 分档 | 1K 扣 15000 quota |
| `gpt-image-2-image-to-image` | KIE（type 61） | 同上 | 已配置，`compatible=true` |
| `sora-2` | 秘塔 H3（type 55，映射 MiniMax-H3） | 元/秒 × 0.149848 × 倍率，按 `size` 与 `seconds>15` 分档 | 4 秒 768P 扣 26973 quota |

新增模型时的最小检查清单：

- [ ] 渠道模型列表包含该模型，插件渠道还要在 `meta.models` 中
- [ ] 需要改名的填了模型映射
- [ ] 定价模式为表达式，`compatible` 为 `true`
- [ ] 成本价、汇率、倍率三者没有算错或重复相乘
- [ ] 发过一条真实请求，日志 `quota` 与手算一致
