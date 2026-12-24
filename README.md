# ScholarLens

ScholarLens 是一款面向论文阅读的 Zotero 10 桌面插件，由个人独立维护。它把 PDF 划词翻译、公式解释、论文速读和引用笔记放在同一套阅读流程中。

**[下载 ScholarLens 3.7.1（.xpi）](https://raw.githubusercontent.com/EloimEssaim-74/ScholarLen/main/releases/ScholarLens-3.7.1.xpi)** · [查看安装包文件](releases/ScholarLens-3.7.1.xpi) · [查看源码](https://github.com/EloimEssaim-74/ScholarLen)

## 项目起源

ScholarLens 源于一套论文驱动的学习流程。先在 Obsidian 列出阅读问题和先修知识，再到 Zotero 对照原文、做批注，读完后把心得和复现计划整理回知识库。阅读机器学习论文时，译文容易丢掉公式或术语，读者还要在 PDF、翻译窗口和笔记编辑器之间来回切换。最初的插件把可配置的模型翻译接到 Zotero 划词菜单，随后增加了公式呈现、术语管理、全文研读和多段引用。

项目参考了 Translate for Zotero 的阅读器交互和 Better Notes 的笔记工作流。外部翻译和 Better Notes 打开方式都是可选项。ScholarLens 可以独立安装，保存的引用是 Zotero 原生子笔记，可按自己的流程整理到 Obsidian。

## 下载和安装

1. 下载上方的 `ScholarLens-3.7.1.xpi`，保留 `.xpi` 扩展名。
2. 打开 **Zotero 10 桌面版 → 工具 → 插件**。点击齿轮，选择 **从文件安装插件**，然后选择下载的 XPI。
3. 确认安装，按 Zotero 的提示重启。更新已有 ScholarLens 时，同样安装新版 XPI。当前版本采用手动更新。

安装入口及桌面插件权限说明见 [Zotero 官方插件文档](https://www.zotero.org/support/plugins)。当前包面向 Zotero 10，20 项离线测试使用模拟阅读器和接口。真实客户端中的研读、键盘编辑和笔记集成仍待验证。

## 配置 API 和目标语言

首次配置使用 **Zotero → 设置 → ScholarLens**。此后也可以在划词面板或研读面板点击 **设置**。

| 配置项 | 填写方法 |
| --- | --- |
| API 来源 | 选择 DeepSeek、OpenAI 或自定义。自定义服务需兼容 Bearer 鉴权和流式 Chat Completions，并填写完整的 HTTPS 请求地址 |
| 模型 ID | 填写服务商当前可用且已向你的账户开放的模型 |
| 目标语言 | 选择已有语言或输入自定义语言。译文、讲解和速读报告沿用此设置 |
| API Key | 可在设置中加密保存，也可在划词面板输入会话密钥 |

配置会跨 Zotero 重启保留。更换接口地址会关闭划词自动发送，并切换到该地址对应的密钥设置。若请求失败，先核对接口地址、模型 ID、密钥和服务商额度。

## 划词翻译与公式解释

1. 打开 PDF，选中文字，点击 **SL 直译**。根据需要选择 **发送并翻译**、**公式解释**或**论文分析**。
2. 在 **管理术语** 中按行写入 `原词=译法`，例如 `self-attention=自注意力`。术语按目标语言分别保存。
3. 使用 **查看 LaTeX** 核对公式文本。PDF 提取可能遗漏数学符号，遇到公式、数值或结论时请回到原文核对。

## 全文翻译与论文研读

1. 在 PDF 工具栏点击 **SL 研读**。扫描件需要先完成 OCR 才能提取正文。
2. 选择 **全文翻译**、**论文速读**、**结构分析**，或 **直觉讲解**、**推导讲解**、**实现讲解**。发送前会显示目标接口和文本规模，由你确认。
3. 用片段选择框对照提取文本和译文。报告中的片段编号用于定位提取文本。支持暂停任务，重新运行同一任务会复用已保存的段落和报告。

可先用速读确定优先章节，再对关键方法做推导或实现讲解。PDF 双向滚动联动和页坐标定位尚未提供。

## 将多段引用写入同一笔记

1. 在同一篇论文中划选第一段，在 **笔记与心得** 中填写心得，再点击 **收集本段引用**。
2. 对其他段落重复收集，确认待保存的引用数量。
3. 点击 **保存并打开笔记**。ScholarLens 会把已收集引用与当前段落写到同一篇 Zotero 子笔记，每段保留指向 PDF 的链接。已安装 Better Notes 时，可以勾选 **用 Better Notes 打开**。

尚未保存的引用只保留在当前 Zotero 会话内。建议在退出前保存。后续可以继续在 Zotero 中编辑笔记。

## 隐私、数据与费用

- 划词请求发送选文与命中的术语。划词自动发送需要单独开启。全文研读每次开始发送前需要确认，可向所选服务商发送整篇论文的提取文本。
- 服务商可能计费。请确认自己有权发送材料，避免将未公开论文或其他保密内容发送到外部服务。启用外部 Translate 时，使用该插件配置的服务。
- 已保存的密钥使用 Zotero 的系统密钥库加密。全文译文和研读报告作为本地 JSON 缓存保存在 Zotero 数据目录，子笔记交给 Zotero 管理，适用你的文库同步设置。

## 维护、许可与第三方项目

ScholarLens 是个人维护的第三方插件。Zotero、Translate for Zotero 和 Better Notes 各自由对应项目维护。项目公开源码供审阅和反馈，自有代码的开源许可证尚未选定。随包分发的 KaTeX 适用其自身的 MIT 许可证。

- [Translate for Zotero](https://github.com/windingwind/zotero-pdf-translate)
- [Better Notes](https://github.com/windingwind/zotero-better-notes)
- [KaTeX 许可声明](vendor/LICENSE)

反馈时可在 [GitHub Issues](https://github.com/EloimEssaim-74/ScholarLen/issues) 附上 Zotero 版本、插件版本、操作系统和复现步骤。请去掉 API Key、私人 PDF 和敏感日志。

## 测试与打包

下载或克隆仓库后，在项目根目录使用 Node.js 24 和 PowerShell 7 运行以下命令。[查看打包脚本](build.ps1)

```powershell
node --test test.cjs ui.test.cjs
./build.ps1
```

安装包生成在 `dist/`，同版本文件已存在时构建会停止。离线测试使用模拟阅读器和接口，实际显示效果需在 Zotero 中验证。
