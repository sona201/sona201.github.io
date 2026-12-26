---
title: "把博客排版重做了一遍：一份面向中文阅读的 Web 字体排版设计方案"
description: "参考 Cuvii 的《字体排版》笔记，记录将个人 Hugo 博客从字号体系、40ic 行宽、层级亲密性、去分隔线降噪、中英混排到沉浸阅读版心重做一遍的完整 Web 设计方案与踩坑复盘。"
date: "2026-12-26T14:20:00+08:00"
lastmod: "2026-12-26T14:20:00+08:00"
slug: "blog-typography-web-design"
categories: ["tools"]
tags: ["typography", "css", "web-design", "hugo", "blog"]
draft: false
---

在 X 上看到 Cuvii 写的《[字体排版 / Notes by Cuvii](https://cuvii.dev/notes/zh/typography/)》，从「同样是 16px，为什么有的字体看起来大一号」一路讲到层级与亲密性、行宽行高、去分隔线、中英混排、字号体系和字体加载，案例非常克制也很落地。

前两天刚把博客彻底剥离 `hugo-theme-stack`，收拢成一套独立的 SCSS 样式表。对照这份笔记逐项审视自己的页面后，发现不少平时习以为常、但细看确实影响阅读节奏的毛病，于是顺手把整套 Web 排版方案重做了一遍。这里把完整的设计思路、具体 CSS 参数以及中途踩到的一个大屏留白坑记录下来，留作后续维护的基线。

## 一、字号体系与光学字距：收拢零散字号

之前 `design-tokens.scss` 里只定义了粗粒度的几档字号，结果各组件里散落着 `1.1rem`、`1.2rem`、`1.25rem`、`1.48rem`、`1.5rem` 等一堆硬编码数值；而且 `h3`（`18.5px`）和正文（`16px`）只差 `2.5px`，层级感偏弱。

参考笔记里提到的 Craft Agents 和 Linear 思路——信息偏密的 UI 小字号需要分得更细，大标题则按层级拉开差距——把全站字号收拢成「UI 微阶梯 + 阅读标题阶梯」两套明确的 Token：

| Token | 字号 | 用途 | 行高 / 字距 |
| --- | --- | --- | --- |
| `--font-xs` | `12px` | 快捷键 `kbd`、统计标签、时间戳、阅读进度、标签胶囊 | `1.5` |
| `--font-small` | `13px` | 文章元信息、图注、目录、阅读工具栏按钮 | `1.5` |
| `--font-ui` | `14px` | 导航菜单、侧栏条目、按钮、表格内容 | `1.5` |
| `--font-code` | `14px` | 代码块正文（与 16px 正文视觉大小对齐） | `1.65` |
| `--font-summary` | `15px` | 首页文章摘要、相邻文章导航 | `1.68` |
| `--font-body` | `16px` | 文章正文、`h4–h6` | `1.8` / `0.01em` |
| `--font-entry` | `17.5px` | 归档与列表标题、站点名 | `1.36` |
| `--font-subsection` | `19px` | 正文 `h3` | `1.36` / `-0.014em` |
| `--font-card-title` | `20.5px` | 首页文章标题 | `1.36` / `-0.018em` |
| `--font-section` | `23px` | 正文 `h2`、归档年份标题 | `1.32` / `-0.018em` |
| `--font-page-title` | `30px` | 文章与页面 `h1` 主标题 | `1.28` / `-0.026em` |

字号越大的标题，字母和汉字之间的视觉空隙越显眼，用和正文一样的 `1.5` 以上行高会显得松散。因此把 `h1` 行高收到 `1.28`、字距收到 `-0.026em`，`h2` 收到 `1.32` / `-0.018em`，同时把顶部搜索框的 `line-height` 从 `1` 放宽到 `1.25`，避免西文字母降部（`g`、`y`、`p`、`q`、`j`）在容器边缘被裁切。

## 二、行宽、版心与大屏留白错配

### 1. 用 `40ic` 锚定中文正文行宽

中文正文一行太宽，视线从行尾折回下一行开头时容易串行。Tailwind Typography 给英文设的是 `65ch`，中文则可以直接用 CSS 的 `ic` 单位（一个标准全角汉字「水」的宽度）：

```scss
:root {
    --measure-prose: 40ic;
}

.article-content {
    > p, > ul, > ol, > h1, > h2, > h3, > h4, > h5, > h6 {
        max-width: 42em;
        max-width: var(--measure-prose);
    }
}
```

`16px` 字号下 `40ic` 约等于 `640px`，每行正好排 40 个汉字左右；`42em` 放在前面作为旧浏览器兜底。更重要的是，这个限制只加在文字段落、列表和标题上，代码块、表格、引用块和图片依然可以撑满整个阅读容器——正文保持克制的阅读宽度，图表和代码可以更舒展。

### 2. 踩坑复盘：宽屏白卡片里的「右侧大洞」

刚把 `40ic` 推上线，在大屏显示器上打开文章立刻发现一个明显违和的地方：白色主卡片内部右侧空出了一整条 `200px+` 的空白区域。

原因很直接——前几天改版时，在 `design-tokens.scss` 里写了 `>= 1400px`（`--site-width: 1280px`）和 `>= 1680px`（`--site-width: 1380px`）两档宽屏断点，主卡片在大屏上被撑到 `850px–980px` 宽；而正文被 `40ic` 锁在 `640px` 且靠左排列，于是多余的宽度全部堆在了白卡片内部右侧。

修正方案是反过来让外层容器贴合阅读版心，而不是让白卡片无限拉宽：

- 移除 `1400px` 和 `1680px` 两档拉宽断点，把 `--site-width` 统一收紧到 `1080px`；
- 扣除左右页边距 `48px`、右侧栏 `272px`、栏间距 `28px` 后，主卡片外宽固定在 `732px`，扣除左右内边距 `80px` 和 `2px` 边框，**卡片内宽正好约 `650px`**。

这样卡片内宽几乎严丝合缝地贴合 `640px` 的正文，大屏上多余的空间自然落在页面左右两侧，变成书籍版式里对称的「页边距」，而不是白卡片里尴尬的空洞。

### 3. 无卡片的「沉浸阅读」与字号联动版心

顺手检查原有的「沉浸阅读」模式时，也发现了类似的问题：之前给沉浸容器写死了 `--focus-width: 660px`，但 `main.main` 依然带着白卡片的 `80px` 左右内边距，导致正文实际宽度被压到只剩 `578px`；在 `17.6px` 字号下每行只能排 32 个汉字，用户点 `A+` 放大字号后更挤，只剩不到 28 个字。

调整后：

1. 进入沉浸阅读时去掉 `main.main` 的边框、背景和水平内边距，变成无卡片的全屏纸面（配合「暖纸」和深色模式观感干净很多）；
2. 版心宽度按三档字号同比联动，保证放大字号时依然维持约 40 字/行：
   - 标准（`17.6px`）→ `--focus-width: 704px`（`line-height: 1.85`）
   - 稍大（`19px`）→ `--focus-width: 760px`（`line-height: 1.88`）
   - 大号（`20.4px`）→ `--focus-width: 816px`（`line-height: 1.9`）
3. 行高从原先略显松散的 `1.95` 收敛到 `1.85`，让整段文字的版面灰度更均匀。

## 三、层级亲密性与去分隔线降噪

Cuvii 在笔记里吐槽过一点：现在很多页面习惯处处加 `1px` 分隔线，其实是典型的视觉偷懒；靠「内紧外松」的间距比例，不用画线也能让读者一眼分辨归属关系。

回头看我自己的博客，确实画了太多线：每条 `h2` 下面有一条横线，阅读工具栏上下夹着两条横线，首页分类栏下面一条、每篇文章下面一条，侧栏「精选长文」里每两篇之间还有一条，版权卡片里也夹着横线。

这轮清理的原则是**能用间距区分的，一律删线**：

- **正文标题改用不对称上下间距**：删掉 `h1` / `h2` 的 `border-bottom`，拉大标题上方留白、收紧标题与下方第一段的距离——`h2` 用 `44px / 12px`，`h3` 用 `32px / 10px`，`h4–h6` 即便与正文同为 `16px`，靠 `24px / 6px` 的间距差和 `650` 字重也能一眼认出是小标题；
- **清理结构冗余线**：去掉普通模式 `.reading-tools` 的上下双边框、侧栏 `.sidebar-posts` 的条目分隔线（改用标题与日期 `2px` 紧贴、条目之间 `14px` 留白）、首页 `.home-categories` 与 `.editorial-article` 之间的横线（改用 `32px` 篇间距）、`.collection-header` 底部横线以及版权卡片 `<dl>` 上方横线。

去掉这些线之后，整个页面的视觉噪点降了一大截，注意力重新回到标题与正文块面本身。

## 四、中英混排、行内代码与断行细节

### 1. 系统字体零 FOUT 与宋体栈西文修正

中文字体包动辄几 MB，强行引入 Web Font 容易带来首屏闪烁（FOUT）和布局偏移（CLS），所以继续坚持全站零外链的本地系统字体方案——macOS / iOS 下 `-apple-system` 搭配 `PingFang SC` 本身就做过中西文视觉大小校准，加载开销为零。

不过在检查沉浸模式的「宋体」字体栈时发现，原先把 `Georgia` 排在了 `Songti SC` 后面，导致宋体模式下的英文全部走了宋体自带的西文字形，偏窄偏糙。把 `Georgia` 提前到 `Songti SC` 之前后，英文和数字会优先用 Georgia 渲染，汉字仍走宋体，混排观感顺眼很多：

```scss
--serif-font-family: Georgia, "Songti SC", "Source Han Serif SC",
    "Noto Serif CJK SC", "STSong", "SimSun", "Times New Roman", serif;
```

### 2. 全局 `text-autospace` 与代码隔离

之前只在 `.article-content` 里开启了 `text-autospace: normal`，文章标题、首页列表、归档和侧栏里并没有生效。这次把它连同 `font-kerning: normal` 和连字特性 `font-feature-settings: "kern" 1, "liga" 1, "calt" 1` 一起提到 `body` 上全局生效，同时给 `code, kbd, samp, pre` 显式关闭 `text-autospace: no-autospace`，避免浏览器误改动代码和快捷键里的字符间距；正文补充 `hanging-punctuation: first allow-end last`，让行首尾的全角标点在支持的浏览器里自然悬挂。

### 3. 行内代码：补齐等宽字体并去掉边框盒

用浏览器检查一篇包含 144 处行内代码的技术长文时，意外挖出两个细节问题：

1. `code-blocks.scss` 只给 `.code-block` 设了 `font-family: var(--code-font-family)`，正文里的行内 `:not(pre) > code` 根本没有声明等宽字体，直接回退到了浏览器默认 `monospace`；
2. 原先行内代码带了一圈 `1px solid var(--border-subtle)` 边框，在一篇密集出现命令和参数的技术文章里，满屏小方框非常抢眼。

修正为全局给 `code, kbd, samp, pre` 统一 `--code-font-family`，行内代码字号定为 `0.875em`（`16px` 正文下正好 `14px`，和正文视觉重量接近），去掉 `1px` 边框，只保留柔和的底色胶囊（`--surface-code-inline`）。

### 4. 断行与等宽数字

- 全站标题（`h1–h6`、首页文章标题、归档年份、侧栏标题）统一加 `text-wrap: balance`，让两行标题长度更匀称；
- 正文段落、列表项、引用段落、首页与搜索摘要统一加 `text-wrap: pretty`，减少末尾孤字；
- 正文表格单元格与代码块行号补齐 `font-variant-numeric: tabular-nums`，数字列纵向对齐。

## 五、涉及文件与验证

本次改动全部集中在 5 个独立的 SCSS 文件里，没有新增任何外部脚本或字体请求：

- `assets/scss/design-tokens.scss`：字号阶梯、行高与光学字距 Token、`40ic` 版心变量、统一 `1080px` 站点宽度、宋体栈顺序调整
- `assets/scss/custom.scss`：全局 `text-autospace` / `font-kerning`、行内代码等宽与去边框、正文 `40ic` 限制、标题亲密性间距与去底线、`text-wrap` 与表格等宽数字
- `assets/scss/site-layout.scss`：首页列表、分类栏、侧栏和集合页去冗余分隔线，收紧元信息与标题的分组距离
- `assets/scss/reading-theme.scss`：阅读工具栏去双线、无卡片沉浸阅读及三档字号联动版心
- `assets/scss/code-blocks.scss`：代码块行号补齐 `tabular-nums`

改动后通过 `hugo --minify` 本地构建、离线链接与隐私检查脚本以及单元测试验证，并在桌面端浅/深色模式、长技术文章与沉浸阅读三档字号下逐项核对了实际渲染宽度与对比度。

## 参考资料

- [字体排版 / Notes by Cuvii](https://cuvii.dev/notes/zh/typography/)
- [Practical Typography — Summary of key rules](https://practicaltypography.com/summary-of-key-rules.html)
- [W3C 中文排版需求（CLREQ）](https://w3c.github.io/clreq/)
- [Better typography with text-wrap pretty — WebKit](https://webkit.org/blog/16547/better-typography-with-text-wrap-pretty/)
