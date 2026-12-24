# ScholarLens

ScholarLens 是一款 Zotero 10 插件。在 PDF 中选中文字，即可在原生划词弹窗里翻译、解释公式、分析论文选段，并把结果和心得保存到原文条目下。

## 快速开始

1. [下载 ScholarLens 3.7.0 安装包](releases/ScholarLens-3.7.0.xpi?raw=true)。在 Zotero 10 中打开 **工具 → 插件 → 齿轮 → 从文件安装**，选择下载的 XPI。
2. 首次启动在 **设置 → ScholarLens** 选择 DeepSeek、OpenAI 或自定义服务，填写模型 ID 和目标语言，按需输入密钥并保存。自定义服务需填写完整 HTTPS 地址，支持 Bearer 鉴权和流式 Chat Completions。
3. 打开 PDF，划词后点击 **SL 直译**。点击 **设置** 可随时调整配置。在 **管理术语** 中按行填写 `attention=注意力` 等词对。展开 **笔记与心得** 可预览 LaTeX，点击 **保存并打开笔记** 生成带 PDF 回跳链接的子笔记。

可选配合 [Translate for Zotero](https://github.com/windingwind/zotero-pdf-translate) 使用其他翻译服务，或用 [Better Notes](https://github.com/windingwind/zotero-better-notes) 打开笔记。公式由内置 [KaTeX](vendor/LICENSE) 离线渲染。

## 论文研读与多段引用

- 打开 PDF 后点击工具栏的 **SL 研读**，选择全文翻译、论文速读、结构分析，或从直觉、数学推导、工程实现三个角度讲解。通过片段选择框对照提取文本和译文。输出沿用设置里的目标语言。
- 翻译和报告可以暂停。重新执行同一任务时，会复用 Zotero 数据目录中保存的结果。扫描件需要先完成 OCR。报告里的片段编号对应提取文本。
- 在同一篇论文内逐段划选，点击 **笔记与心得 → 收集本段引用**，然后点击 **保存并打开笔记**。待保存引用在会话内保留，保存后每段各有 PDF 来源链接。可以勾选 **用 Better Notes 打开**。

## 隐私与费用

服务商可能按量计费。密钥按接口地址隔离，切换地址会关闭自动发送。术语按目标语言隔离。外部 Translate 沿用其自身配置。默认点击后发送选文和匹配术语，划词自动发送需单独开启。密钥默认仅在当前会话使用，可通过 Zotero 系统密钥库加密保存。请勿提交密钥或发送保密材料。

## 测试与打包

在项目根目录使用 Node.js 24 和 PowerShell 7 运行以下命令。[下载打包脚本](build.ps1?raw=true)

```powershell
node --test test.cjs ui.test.cjs
./build.ps1
```

安装包生成在 `dist/`，同版本文件已存在时构建会停止。离线测试使用模拟阅读器和接口，实际显示效果需在 Zotero 中验证。
