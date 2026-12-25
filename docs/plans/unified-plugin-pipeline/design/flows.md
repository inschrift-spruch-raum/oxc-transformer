# 执行流程与失败路径

## 正常执行

```text
[01] validate filename/sourceText/plugins[]/resolver options
[02] 由 Oxc 0.164 parser 解析 -> Program、comments、parse diagnostics
[03] parse diagnostic/fatal error -> 返回空 code 与 diagnostics，停止
[04] for i = 0 .. plugins.length - 1（仅按传入顺序）
     [04.1] resolve/instantiate plugins[i]（若 descriptor 不是已加载 adapter）
     [04.2] 以该轮 Program + comments + sourceText 转 Rust Program
     [04.3] build semantic；snapshot 仅属于 plugins[i] 输入状态
     [04.4] 执行 JS run 或调用 WASM ABI / oxc_transform_*
     [04.5] 汇总 diagnostics，接纳新 Program；进入 i+1 前重新算 semantic
[05] 将最终 ESTree 转 Rust Program；调用 Rust oxc_codegen
[06] 返回 code/map、最终 ESTree Program、comments 和 diagnostics
```

WASM official transform 可以将 [04.2]-[04.4] 融合成一次 native bridge 调用并复用同一 Rust `Scoping`，但外部可见的契约仍是在该 plugin 调用前分析当前 AST。

## 终止与诊断

| 条件 | 行为 |
|---|---|
| Parser 无法构造可继续的 Program 或 converter 输入 invalid | 收集定位诊断/错误，空 code；不调用任何 plugin。 |
| semantic 有普通诊断 | 将它们放进当前 plugin semantic snapshot；不由 dispatcher 默认吞掉或无条件终止。 |
| JS plugin 抛错或拒绝 Promise | 记录 plugin name/index，拒绝 transform；后续 plugin 不执行。 |
| WASM source resolver/load/ABI mismatch/guest trap | 返回带 plugin name/index 的 host error 或约定的 fatal diagnostic；后续 plugin 不执行。 |
| WASM plugin 返回非法 Program/超限 payload | converter/ABI 校验失败并停止；不把非法 AST 交给后续插件或 codegen。 |
| plugin 返回 Oxc diagnostics 但有可用 Program | 按统一 diagnostics 顺序累计并根据插件结果策略继续；官方 adapter 不能隐去 native transformer diagnostics。 |
| final native conversion/codegen 失败 | 返回 codegen/converter diagnostics 或 rejected error；不降级回 JS printer。 |

明确区分 parser/converter hard error、semantic diagnostics 和 plugin runtime exception；设计中不把它们混成同一个 `errors` 清单而丢失阶段与 plugin identity。

## 生命周期和资源

每项 native bridge 调用在 Rust/WASI callback 内创建或使用专属 `Allocator`；source string 活到 Program 不再被使用。将 arena-backed Program 转回 ESTree DTO 后再释放 arena。dispatcher 只在 JS/WASM ABI 之间持有普通 JS/JSON 数据，不缓存 snapshot id 供下一插件使用。

外部 WASM adapter 必须限制 input/output byte length、recursion/node count、import/capability set 和执行超时（如运行时支持）；插件列表仍串行。任意来源由 caller resolver 获取，核心 transform 没有隐式远程下载或文件读写。

## 恢复

`transform()` 是一次性序列执行；plugin i 失败时不继续 i+1，不自动重试、不回滚外部 JS 插件可能产生的 side effect。上游可捕获错误后用新输入显式重跑。

---

