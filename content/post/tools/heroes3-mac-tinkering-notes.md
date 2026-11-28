---
title: "在 Mac 上折腾《死亡阴影》：从跑起来到修好 Tab 作弊码的排障记录"
description: "在 Apple Silicon Mac 上用 Whisky/Wine 运行《英雄无敌 III：死亡阴影》的完整排障复盘：目录重建、图形与光盘校验、卡顿断音、启动器回退加固，以及反汇编定位 Tab 作弊码失效的根因。"
date: "2026-10-27T00:00:00+08:00"
lastmod: "2026-11-29T01:51:00+08:00"
categories: ["tools"]
tags: ["macOS", "英雄无敌3", "Wine", "Whisky", "cnc-ddraw", "折腾记录"]
slug: "heroes3-mac-tinkering-notes"
draft: false
toc: true
---

最开始只是想在 Mac 上玩游戏。先是看了一个叫 [MacNativeGames](https://github.com/ly05010419/MacNativeGames) 的项目，想研究怎么在 M1 Pro 上跑《王国之泪》，查完才发现需要自备游戏本体（`.xci`/`.nsp`）和 `prod.keys`，这条路就此放下。转念一想，干脆把以前留着的《英雄无敌 III：死亡阴影》找出来跑在 Mac 上。

这事原本听起来很简单——“找个能跑 Windows 程序的工具就行”，结果前前后后折腾了一个多月，从目录修复、图形兼容、光盘校验、声音断续、过度封装启动器再回退，一直挖到最后靠反汇编才定位的 `Tab` 作弊码失效问题。下面把整段过程按问题主线重新整理一遍，既留个排障备忘，也记录一下最终稳定下来的最小配置。

## 一、运行方案与目录重建

在 Mac 上玩《英雄无敌 III》通常有两条路线：用重写引擎 VCMI，或者用 Wine 类工具直接跑原版 Windows 文件。VCMI 虽然原生，但 AI 和部分细节行为与原版不同，而我想接着用旧的 Windows 完整包，因此选择了 Wine 方案。

原本打算用 Wineskin 的后继项目 Sikarugir，但安装时被 Homebrew 的第三方信任审批拦住。检查后发现机器里早就装了 Whisky 和 Rosetta 2，其自带的 Wine 7.7 包含 32 位支持组件，干脆直接复用，建了一个独立的 Wine prefix 来跑游戏。

结果遇到的第一个坑甚至还没到 Wine 这一层。打开旧压缩包展开的目录，发现 Windows 路径里的反斜杠被解压工具直接保留成了文件名的一部分：

```text
英雄无敌3死亡阴影有广告安装包\Data\H3bitmap.lod
英雄无敌3死亡阴影有广告安装包\Maps\某张地图.h3m
```

所有文件全挤在同一层里，`Data`、`Maps`、`Mp3` 根本没形成子目录。目录里除了约 300 MB 的打包安装器，还有已展开的游戏主体，于是跳过安装器，直接按反斜杠路径在副本中重建了完整目录结构：共 824 个文件，约 341 MiB，主程序是中文版《死亡阴影》3.1（32 位 Windows 程序），Miles/Bink/Smacker DLL 与中文字库都在。重建后逐一比对了文件大小和 SHA-256，确认与原文件一致，原始包则移到文稿目录留存。

## 二、画面显示与“没有地图”的光盘假象

直接用 Wine 启动 `Heroes3.exe` 后，进程虽然起来了，但日志里报 WineD3D 的 `GL_INVALID_FRAMEBUFFER_OPERATION`，画面完全出不来，换虚拟桌面模式也没用。

引入 [cnc-ddraw](https://github.com/FunkyFr3sh/cnc-ddraw) 后问题迎刃而解：把 `ddraw.dll` 放到 `Heroes3.exe` 同级目录，通过 Wine 的 DLL override 优先加载本地版本，并先用 GDI 渲染加 800×600 窗口模式，主菜单终于正常显示。

但点进新游戏时，地图列表是空的。最初沿着常规思路排查：确认了目录里确实有 669 张地图、`AppPath` 指向正确，也查了地图文件格式（大多是 gzip 压缩的 H3M，少量未压缩旧版图和 MOD 图），甚至把 Wine 前缀的西文代码页 `1252` 改成了简体中文 `936`，依然空白。

直到截图仔细看弹窗，才发现一直在查错方向：

![游戏提示未找到《死亡阴影》光盘，并说明单人场景和战役不能使用](/images/heroes3-mac-tinkering/cd-not-found.png)

所谓“没有地图”，其实是游戏检测到缺少光盘，主动禁用了单人场景、战役和建房功能。翻查前缀注册表发现，游戏写入的注册表项里少了 `CDDrive`（且因中途切换过编码，产生了两份名称略有不同的注册表键）。补上 `CDDrive=C:` 并保持正确的 `AppPath` 后，地图列表立刻恢复正常。[^gog]

![修复光盘提示后，游戏能够显示地图列表，其中也能看到“贝克街221号”](/images/heroes3-mac-tinkering/map-selection-1.png)

## 三、卡顿、断音与黑屏的取舍

能开局不代表能玩——刚进游戏时整体非常卡顿，进程采样显示 CPU 占用一度飙到 100%～170%。排查分了三步：

1. **换渲染器无效，解除单核绑定见效**：先试过把 GDI 换成 OpenGL，画面能出但依然卡；随后在 `ddraw.ini` 里关掉 `cnc-ddraw` 默认的单核绑定（`singlecpu=false`），画面立刻流畅，但声音开始断断续续。
2. **引入本地 `dsound.dll` 修复声音**：Whisky 社区里有不少 Wine 7.7 下音频异常的反馈[^whisky]。这次没跑整套 DirectX 安装器，而是参照 Winetricks 源码校验 SHA-256，从旧版 DirectX 组件包里只提取了 32 位 `dsound.dll` 放到游戏目录，并通过 `WINEDLLOVERRIDES` 强制优先加载[^winetricks]。
3. **关闭开场动画解决黑屏**：声音好了，窗口却全黑，按 `Esc` 也没反应。退回 GDI 渲染依然黑屏，最后把游戏设置里的 `Show Intro` 改为 `0` 跳过开场动画，才直接稳定进入主菜单。

![加入声音兼容组件后出现的黑色游戏窗口，按 Esc 也没有恢复画面](/images/heroes3-mac-tinkering/black-screen.png)

稳定下来的组合是：**GDI 渲染 + `singlecpu=false` + 本地 `dsound.dll` + 跳过开场动画**（后续又替换了配套的 `Mss32.dll` 与 `Mp3dec.asi`，彻底消除了背景音乐播放时的页错误崩溃）。稳定运行时 CPU 占用大约在 4%～6%。

## 四、走过的弯路：过度封装启动器与 AI 代玩

跑顺之后，又折腾了一段弯路。

一是**退出体验与启动器越做越重**。游戏内点退出偶尔黑屏或卡死，加上最初的简版启动器设成了后台应用、Dock 里看不到图标，于是往外包了一层带控制窗口和“强制退出”按钮的原生 Mac 启动器，通过 `wineboot --end-session` 尝试结束会话。结果反而把“游戏自身退出、macOS 窗口关闭、Wine 会话结束、无响应提示”搅在了一起，连原本正常的启动退出都变得不稳定。

二是**尝试让 AI 代玩三个游戏日**。普通自动化工具识别不了 Wine 窗口，为了发键鼠事件，又专门包了一层控制助手并折腾 macOS 辅助功能权限，最后不仅没推进三个游戏日，还多出一堆维护成本。

到这一步的直接感受就是“反而搞复杂了”。最后果断**回退**：撤掉控制窗口、强制退出包装和游戏控制助手，只保留整理好的游戏数据、音画修复以及直接启动的 `死亡阴影.app`。

![另一张地图选择截图，原游戏包里还带有不少其他场景](/images/heroes3-mac-tinkering/map-selection-2.png)

## 五、二次体检：启动脚本加固与 `Tab` 作弊码破案

回退到直接启动后，日常游玩已经稳定，但后来又遇到两个问题：想确认启动脚本本身有没有隐患，以及在游戏里按 `Tab` 输入作弊码一直不好使。

### 1. 启动脚本的几处隐患与加固

检查 `/Applications/死亡阴影.app/Contents/MacOS/Heroes3Launcher` 后，发现虽然脚本简洁且代码签名有效，但存在几个实用层面的小毛病：

- **报错会静默闪退**：脚本先执行了 `exec >> Heroes3-SoD.log 2>&1`，再检查 Whisky 的 `wine64` 是否存在。万一以后卸载或清理了 Whisky，双击 App 只会悄悄把报错写进日志然后退出，界面上毫无提示。
- **缺少防多开**：误双击两次会在同一个 `WINEPREFIX` 下拉起两个 `Heroes3.exe`，容易引起焦点错乱或存档冲突。
- **日志无限追加且无分隔**：每次启动直接往同一个日志文件追加，没有时间戳，排查不便。

于是顺手对启动脚本做了轻量加固（依然保持直接 `exec wine64`，不加任何常驻外壳）：
- 启动前检查 `wine64` 与 `Heroes3.exe`，缺失时用 `osascript` 弹出中文告警框；
- 用 `pgrep` 检测同前缀 `Heroes3.exe` 是否已在运行，若已运行则提示并切回已有窗口；
- 日志超过 1 MB 自动轮转为 `.log.1`，每次启动写入 `===== Launch YYYY-MM-DD HH:MM:SS =====` 分隔行；
- 修改完成后重新执行 `codesign --force --deep --sign -` 刷新签名。

### 2. `Tab` 作弊码失效：从配置排查到反汇编实锤

修完启动脚本后，重点排查了 `Tab` 作弊码问题，整个过程像剥洋葱一样分了三层：

**第一层：先排除了 `cnc-ddraw` 快捷键与 Wine IME 干扰**
- `cnc-ddraw` 默认把解锁鼠标的快捷键 `keyunlockcursor1` 设为了 `0x09`（即 `VK_TAB`），在 `ddraw.ini` 的 `[Heroes3]` 段显式设为 `keyunlockcursor1=0x00` 和 `keyunlockcursor2=0x00`，避免任何层面的拦截。
- Wine 前缀的 `user.reg` 里，`[Keyboard Layout\Preload]` 原本是 `"1"="E0010804"`（简体中文全拼 IME），日志里每次启动都在报 `IMKCFRunLoopWakeUpReliable`。游戏的中文字体显示实际依赖 `ACP=936` 和内置点阵字库，并不需要 Windows IME，将其改为 `"1"="00000804"`（简体中文 - 美式键盘）后，既保留中文显示，又去除了输入法管线干扰。

**第二层：大地图按 `Tab` 能打出 `nwcredpill`，但只变成了聊天消息**
- 首先确认了原版《死亡阴影》的机制：`nwc...` 秘籍只在**世界大地图**生效，在战斗画面里输入不会触发（只会当聊天发出）。
- 但回到单人大地图（确认存档是 `AUTOSAVE.GM1`，排除了多人/热座模式禁用作弊）再按 `Tab` 输入 `nwcredpill` 回车，左下角依然只打印出绿色的 `红色: nwcredpill`，既没有变成 `红色: 作弊者！`，也没有触发胜利。

**第三层：反汇编 `Heroes3.exe` 定位真凶**
直接用 `objdump` 和 Python 查了这个 3.1 中文版 `Heroes3.exe` 的聊天与作弊校验函数，结果一目了然：
- 程序里内置的确实是标准《死亡阴影》16 条黑客帝国秘籍，以 ROT13 密文存放在 `.rdata`（例如 `ajperqcvyy` 解码就是 `nwcredpill`，`ajpgurpbafgehpg` 就是 `nwctheconstruct`）；
- 校验函数对用户输入做 ROT13 转换后，直接用 `strcmp` 做**全字符串精确比对**，没有任何禁用条件；一旦匹配成功，就会把消息替换为 `作弊者！` 并执行效果。

既然肉眼在屏幕上看到的是完整的 `nwcredpill` 却无法通过 `strcmp`，唯一合理的解释就是：**在 macOS + Wine 下按 `Tab` 呼出输入框时，一个不可见的制表符 `\t`（`0x09`）顺带被写进了输入框开头**。游戏点阵字库把 `\t` 渲染为零宽，肉眼完全看不出来，但内存里的字符串实际是 `"\tnwcredpill"`，精确比对必然失败。

按这个判断实测了一次：**按 `Tab` 弹出输入框后，先按一两下退格键（`Delete`）清掉开头的不可见字符，再输入 `nwcredpill` 回车**——左下角立刻显示 `红色: 作弊者！` 并成功触发，彻底破案。

## 六、当前稳定保留的关键配置

以下只记录这台机器上实测稳定的配置，不作为所有版本的通用模板。

`ddraw.ini`：

```ini
[ddraw]
renderer=gdi
windowed=true
fullscreen=false
width=1374
height=901
maxfps=60

[Heroes3]
renderer=gdi
game_handles_close=true
keytogglefullscreen2=0x73
keyunlockcursor1=0x00
keyunlockcursor2=0x00
singlecpu=false
```

Wine 环境变量与前缀关键项：

```sh
WINEDLLOVERRIDES='ddraw=n,b;dsound=n,b;mscoree,mshtml='
```

- **前缀注册表**：简体中文代码页 `ACP=936`、`CDDrive=C:`、`AppPath` 指向正确目录、`Show Intro=0`（跳过开场动画），以及 `[Keyboard Layout\Preload]` 设为 `"1"="00000804"`（非 IME 键盘布局）。
- **日常使用备忘**：需要用 `Tab` 输入秘籍时，确保系统输入法在英文（ABC），在大地图界面按 `Tab` 后**先按一下退格键**再输 `nwc...` 并回车。

回头看这一整轮折腾，最有收获的其实不是某个具体参数，而是两点经验：一是排障时尽量先拿截图或二进制事实说话，少凭感觉堆封装；二是能用简单直接方案解决的问题，就别往上叠不必要的壳子。

[^gog]: [GOG 帮助：《Heroes of Might and Magic 3: Complete》](https://support.gog.com/hc/de/articles/214062465-Heroes-of-Might-and-Magic-3-Complete)，其中有“Shadow of Death-CD-ROM nicht gefunden”与 `CDDrive` 设置的说明。

[^whisky]: [Whisky 问题记录 #252](https://github.com/Whisky-App/Whisky/issues/252)、[#783](https://github.com/Whisky-App/Whisky/issues/783)。这里把它们作为排查线索；不同游戏版本和渲染组合的结果并不一致。

[^winetricks]: [Winetricks 源码](https://github.com/Winetricks/winetricks/blob/master/src/winetricks)，可查 `helper_directx_dl` 与 `load_dsound`。本次只提取游戏需要的声音 DLL，没有替换 macOS 的系统组件。
