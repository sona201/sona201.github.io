---
title: "用 Tailscale 连回家：从手机远控 Mac 到按需使用家庭出口"
description: "从一次手机与 Mac 之间的探测超时出发，规划 RustDesk 远控、群晖访问和家庭出口，说明怎样判断直连、何时值得调整路由。"
date: "2026-11-23T00:00:00+08:00"
lastmod: "2026-11-23T00:00:00+08:00"
categories: ["网络"]
tags: ["家庭网络", "Tailscale", "RustDesk", "群晖", "VPN"]
slug: "tailscale-home-network"
draft: false
---

Jerry Xiong 在第一篇帖子里写到，他在外面用手机的联通 5G 给 MacBook Pro 开热点，连回家里电脑，测到了大约 30 ms 的往返延迟。过了两天，他又写了一篇，聊为什么有人的远程桌面会卡，还提到可以让 iPhone 直接经家里的电脑上网。两次用的都是 Tailscale，家里电脑承担的工作却很不一样。[^post1][^post2]

我手边正好有 MacBook Pro 和 iPhone 13 Pro。Mac 上已经装了 Tailscale 和 RustDesk，在 Tailscale 的设备列表里也看得到手机。第一次从 Mac 向手机发了三次 `tailscale ping`，三次都超时了。当时没确认手机端的连接状态，也就没法判断问题出在哪里。要把这套方案用起来，我的第一个目标很简单。手机关掉 Wi-Fi 后，我还能看到 Mac 的桌面，能在上面打字。

## 家里哪台设备负责什么

沿用家里的光猫、主路由和 Wi-Fi 就可以开始。Tailscale 给加入同一私人网络（tailnet）的设备分配地址，协调服务帮它们找到彼此、交换公钥。设备会尝试建立 WireGuard 加密的点对点连接。两端网络条件不允许时，也可以经过中继传输加密数据。群晖和家庭出口都可以等远控跑通以后再加。[^planes][^paths]

| 我在外面想做什么 | 流量怎么走 | 家里要准备什么 |
| --- | --- | --- |
| 用手机操作电脑 | iPhone 上的 RustDesk → Tailscale → Mac 上的 RustDesk | Mac 保持唤醒，允许远控 |
| 取群晖上的文件 | 手机或笔记本 → Tailscale → 群晖上的文件服务 | 群晖加入同一 tailnet，账号有对应文件权限 |
| 临时用家里宽带上网 | 手机 → Tailscale → 家中出口节点 → 家庭路由器 → 网站 | 有一台常开设备负责转发，手机主动选用它 |

前两项只需要连接指定设备，手机刷网页仍然可以用蜂窝网络直接出去。第三项会改变手机访问普通网站的路径。对我来说，远程取文件和让所有网页都绕回家，值得分开配置。

## 先让蜂窝网络上的 iPhone 连到 Mac

第一次测试可以人在家里做。把 Mac 留在家中 Wi-Fi，保持唤醒，iPhone 关掉 Wi-Fi、使用蜂窝数据。在两端的官方 Tailscale 客户端确认已连接，并在 Mac 的设备列表里核对手机地址。这样桌面连接确实要跨过两个网络，出问题时人又在电脑旁边。

```sh
tailscale status
tailscale ping 100.100.20.30  # 示例地址，换成设备列表里手机的 Tailscale IP
```

收到回应后，在 Mac 的 RustDesk「设置 → 安全」启用“直接 IP 访问”，默认监听 TCP `21118`。按 macOS 提示授予屏幕录制和辅助功能权限，分别用于传画面和控制键鼠。打开 iPhone 上的 RustDesk，在连接框里填 **Mac 的 Tailscale IP**，第一次在电脑旁手动接受。家里路由器无需把这个桌面端口映射到公网。[^rustdesk][^mac]

我会用手机打开一个窗口、输入几行字，再拖动窗口看画面能否跟上。这比对照帖里的 30 ms 更接近日常用途。Ping 测的是网络往返，屏幕上的反馈还要等 Mac 编码、手机解码和显示。日后把 MacBook 带出门，只要给留在家里的被控电脑做同样的设置，就可以反过来用 MacBook 连它。打算无人值守时，再配独立的远控密码，并趁人在家实测一次锁屏、重启后能否重新连入。

## 桌面不通或发卡，我会先看哪一段

第二篇帖子提到 `relay hkg`。其中 `hkg` 是那次连接用到的中继地区。Tailscale 建连初期可以先通过 DERP 中继通信，随后尝试切到 UDP 直连，地区会随网络条件变化。让两台设备实际通信，再看 `tailscale ping` 和 `tailscale status`，才看得出这一刻走的路径。[^post2][^paths]

| 观察到的现象 | 接下来查什么 |
| --- | --- |
| 设备在列表里，ping 连续超时 | 先看两端客户端是否已连接、设备是否清醒，再核对目标地址并从另一端测试。单凭超时还不能判断是 NAT 问题。 |
| 开始显示 `via DERP(...)`，随后显示 `via IP:端口` | 已经切到直连。若桌面连不上，转查 RustDesk 是否监听、系统权限和访问规则。若只是画面卡，看看家庭上行是否被占满，降低画质做一次对照。 |
| 有回应，但持续显示 `relay` | 在支持 CLI 的两端运行 `tailscale netcheck`，先看 UDP 是否可用，再换一个外部网络复测。换网后能直连，就有理由先查原来的接入网络。 |

多发几次 ping 可以观察协商过程。若两端始终无法互通 UDP，增加次数也解决不了这个条件。只有长期走中继、实际使用又卡，我才会查光猫和路由器是否做了两层 NAT，以及宽带是否处于运营商 CGNAT 后面。确认有可达的公网入口后，再考虑向**运行 Tailscale 的那台主机**放行它实际监听的 UDP 端口（通常为 `41641`）。如果 IPv4 入站被运营商 NAT 挡在外面，家里单独加一条端口映射也接不到这些包。[^ports]

## 取群晖文件时，把访问范围停在群晖

我之前在《家庭网络折腾笔记》里规划过让朋友接入游戏电脑，也考虑过把 IoT、日常设备和管理接口隔开。这次的需求更小，只有我自己的手机或笔记本要取文件。可以先在群晖安装 Tailscale，登录同一 tailnet，再用群晖的 Tailscale 地址连接需要的文件服务。DSM 和共享文件夹继续用各自的账号权限。这样出门取一个文件，只依赖群晖在线，合上 MacBook 也没关系。[《家庭网络折腾笔记》](/posts/home-network-monitoring-vlan-vpn/) · [Tailscale 群晖文档](https://tailscale.com/docs/integrations/synology)

远程访问范围还得落实到规则。比如，允许自己的手机访问群晖的文件服务，给朋友的权限只到游戏主机所需端口。可以从朋友的设备实际尝试访问 DSM，检查限制是否生效。将来遇到装不了客户端的设备，再让一台常开主机充当**子网路由器**，只宣告所需的主机路由或网段，配合 tailnet 访问规则和家庭防火墙。宣告路由解决的是“包往哪送”，谁有权访问还需要单独限定。[^subnets]

## 什么时候值得把手机的上网出口搬回家

第二篇帖子里最吸引我的用途，是 iPhone 在外面既能连家里，也能沿用家里的上网路径。iOS 上常见的个人 VPN 客户端会争用同一个 VPN 连接，小火箭和官方 Tailscale 分别启动时，后开的可能把前一个顶掉。原帖也提到了小火箭内置的 Tailscale 模块。我更愿意先试官方客户端，少一个需要排查的变量。至于哪种方式更省电、更稳定，我还没有在自己的手机上做过对照。[^post2][^vpns]

要试 **Exit Node（出口节点）**，我会选一台长期留在家里、接有线网络的设备。以已经加入 tailnet 的 Linux 主机为例，先按官方步骤启用 IPv4 和 IPv6 转发，再运行 `sudo tailscale set --advertise-exit-node`。到管理台的 Machines 页面批准该设备用作出口，最后在 iPhone 的 Tailscale 里选中它。如果已经收紧访问策略，还需要给自己的身份授予使用互联网出口的权限。平时只想远控时，在手机的 Exit Node 菜单选回 `None` 即可。[^exit]

这里我尤其容易混淆的是 **“经家里上网”和“沿用家里的代理规则”**。之前我在 Mac 上配过 Clash 系统代理和企业 VPN。手机的包被出口主机转发，只说明它回到了家里，Mac 本机应用使用的代理设置不会自动套到这些包上。要复用家庭分流，规则得配置在实际处理这批转发流量的网关或出口主机上，DNS 的查询路径也得核对。工作 Mac 连企业 VPN 时，我会另外验证公司内网域名和路由，保留单位要求的访问路径。[《macOS 企业 VPN 与 Clash 共存笔记》](/posts/macos-clash-vpn-split-dns/) · [Tailscale 与其他 VPN 共存](https://tailscale.com/docs/reference/faq/other-vpns)

我会用同一个查公网 IP 的服务做对照。先记下家里直连时的地址，再用蜂窝网络分别测手机开启和关闭家庭出口后的结果，IPv4、IPv6 分开看。如果某个服务应走指定代理，还要在家庭网关上看到对应规则命中。普通网站看到的是家宽当时的公网出口。家宽地址可能变化，走上游代理的网站看到的又是代理出口。仅凭地址相同，也推不出第三方账号会获得更高的信任度。

这个选择的代价在下载大文件时最直观。一份文件先从网站下载到家，再占用家庭**上行**发给手机。家里备份正在上传时，手机也会受影响。出口主机休眠或家里断网时，还要在手机上取消选用它，才能恢复本地出口。默认方案也依赖 Tailscale 的协调服务管理设备和公钥，中继传输的内容则始终由两端加密。[^exit][^planes]

所以我现在会把家庭出口留作按需选项。下一次我会把 Mac 留在 Wi-Fi 上，确认 iPhone 切到蜂窝网络并连上 Tailscale 后，再试一次。除了记下第一次回应走哪条路，还要看看真正操作桌面时能否保持直连。等这段链路能稳定复现，我才有依据判断家里是否值得为它常开一台出口主机。

[^post1]: [Jerry Xiong 的第一篇帖子，Tailscale 配合远程桌面](https://x.com/Jerry_Galaxy/status/2123697996894441702)
[^post2]: [Jerry Xiong 的第二篇帖子，中继、iOS 与家庭出口](https://x.com/Jerry_Galaxy/status/2124411895226777693)
[^planes]: [Tailscale 控制面与数据面](https://tailscale.com/docs/concepts/control-data-planes)
[^paths]: [Tailscale 连接类型与判断方法](https://tailscale.com/docs/reference/connection-types)
[^rustdesk]: [RustDesk 直接 IP 访问与端口设置](https://rustdesk.com/docs/en/self-host/client-configuration/advanced-settings/)
[^mac]: [RustDesk 的 macOS 权限设置](https://rustdesk.com/docs/en/client/mac/)
[^ports]: [Tailscale 防火墙与监听端口说明](https://tailscale.com/docs/reference/faq/firewall-ports)
[^subnets]: [Tailscale 子网路由与访问控制](https://tailscale.com/docs/features/subnet-routers)
[^vpns]: [Tailscale 与其他 VPN 的平台限制](https://tailscale.com/docs/reference/faq/other-vpns)
[^exit]: [Tailscale 出口节点配置、授权与客户端切换](https://tailscale.com/docs/features/exit-nodes/how-to/setup)
