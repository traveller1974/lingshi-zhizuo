# 灵感之作

六件纯本地、零依赖的小玩意 —— 收录自 ZCode 会话的创意成果。
双击任意 `index.html` 就能离线玩：没有任何 npm 包、CDN、字体外链、网络请求或统计分析。

## 六个项目

| 项目 | 一句话 | 打开方式 | 自带测试 |
|---|---|---|---|
| [炼字](炼字/) | 合二字，生一字，以笔画为薪，可炼三百字 | 双击 `炼字/index.html` | `node tools/validate.js` |
| [字宇宙 Glyphverse](zizhou-glyphverse/) | 把一句话扔进重力场，每个汉字都是一颗有质量的星 | 双击 `zizhou-glyphverse/index.html` | `node --test test/core.test.mjs` |
| [字乐](字乐/) | 字形即乐谱，让文字演奏自己 | 双击 `字乐/index.html` | 页面内「运行自检」 |
| [微尘生态](微尘生态/) | 一颗微尘没有心智，四千颗微尘没有剧本 | 双击 `微尘生态/index.html` | 打开 `index.html?selftest` |
| [言出法随 Wordiverse](言出法随-Wordiverse/) | 每一句话，都值得一整个宇宙 | 双击 `言出法随-Wordiverse/index.html` | 打开 `test.html` |
| [纹样实验室 PatternLab](pattern-lab/) | 给它一个小小的示例，它学会一种纹样，然后生成无限世界 | 双击 `pattern-lab/index.html` | `node test/run-tests.js` |

各项目的玩法、快捷键与实现细节见各自目录里的 README。

## 合集站

[`site/`](site/) 是六个项目的静态合集（主页 + 六个项目完整副本，副本仅文本文件）：

- 本地预览：`python -m http.server --directory site 8080`，打开 <http://127.0.0.1:8080/>
- 顶层检查：`node check-site.js` —— 校验六个副本文件数一致、主页六条链接齐全、无外链 URL，全过输出 `✓`

## 设计文档

[`prompts/`](prompts/) 收录七篇任务方案（P0–P6 与通用铁律 `COMMON.md`）。
每个功能都按一篇自足的实现计划做出来：方案里写明目标、锚点文件、验收命令，
以及四条铁律——零依赖纯离线、不破坏确定性（同输入恒同输出）、动手前先备份、改完必须跑自带测试。

## 确定性承诺

- 种子、哈希、映射规则原样保留：同一段文字永远得到同一个宇宙、同一首曲、同一张纹样
- 进度保存在浏览器 localStorage，可导出进度码备份，不上传任何服务器
