---
title: "macOS 代理与企业 VPN 共存（下）：多网卡防套娃、5GHz 调优与 Tailscale 避坑"
description: "在 macOS 上让 Clash 与企业 VPN 共存。用 fallback 保留有线优先，用 url-test 在同一网卡上比较 VLESS 和 Hysteria2，并排查扩展坞未接入时的 Error、5GHz 抖动和 Tailscale 子网冲突。"
date: "2026-11-29T00:55:00+08:00"
lastmod: "2026-12-17T14:11:01+08:00"
categories: ["网络"]
tags: ["macOS 代理与 VPN 共存", "macOS", "Clash Verge Rev", "Mihomo", "VPN", "Wi-Fi", "Tailscale", "VLESS", "Hysteria2", "网络排障"]
slug: "macos-clash-feilian-multi-nic-wifi-tuning"
draft: false
---

> **系列目录：macOS 代理与企业 VPN 共存**
> - **上篇**：[Clash 规则迁移与 DNS 分流](/posts/macos-clash-vpn-split-dns/)
> - **下篇（本文）**：多网卡防套娃、5GHz 调优与 Tailscale 避坑

在[上篇](/posts/macos-clash-vpn-split-dns/)里，我把个人代理迁到了 Clash Verge Rev，关掉 TUN 模式改用系统代理，并补齐了 DNS 分流。不过后来这台 MacBook 在公司和家里来回切换办公时，网络还是出现了新的波动：远程连上企业 VPN（飞连）后再开 Clash，访问外网动不动延迟飙升甚至握手断开；到了晚上在家用 300M 电信宽带，网页和测速也总觉得发粘。趁着周末，我从 Clash 配置一路查到路由表、网卡协商速率、路由器 5GHz 信道和 Tailscale，把这一串相互叠加的问题逐层拆开了。

## 一、先查清楚：飞连和 Clash 到底在打什么架

我本机用的是 Clash Verge Rev（内核 `verge-mihomo`），之前已经按常规建议关掉了 TUN 模式，只保留系统代理（`127.0.0.1:7897`），避免和飞连抢虚拟网卡。但实际跑 `netstat -rn -f inet` 和 `route -n get <代理节点IP>` 后，还是发现了四个藏得很深的问题：

1. **代理流量被“套娃”进了企业 VPN**：飞连的虚拟网卡 `utun11` 下发了覆盖整个 IPv4 地址空间的分段路由（`1/8`、`2/7`、`4/6`、`8/5`、`16/4`、`32/3`、`64/2`、`128.0/1`），优先级高于物理网卡的 `default`。结果 Clash 连向海外代理节点的流量也被先封装进了 `utun11`，再绕公司出口出去——实测到同一个代理节点，走 `utun11` 延迟 **208~243 ms**（MTU 还被压到 1400），而直接从家里物理网卡出去只要 **157 ms**，日志里甚至出现过 `tls handshake eof`。
2. **之前写的增强覆写配置 `Merge.yaml` 根本没生效**：文件虽然改过，但没有重新触发 Clash Verge 生成运行时配置，导致 `ipv6: true` 依然开着，保活参数和前置直连规则一条没合进去。
3. **系统代理绕过列表（Bypass）与兜底策略不同步**：`system_proxy_bypass` 漏掉了飞连鉴权和部分办公业务域名及专网段（`100.64.0.0/10`、`30.100.0.0/14`），而 `漏网之鱼` 策略组默认走代理，一旦漏网域名进了 `7897` 端口就会被发去海外节点。
4. **DNS 互相牵制**：飞连在 `utun11` 注入了高优先级 `127.0.0.1:53`（状态偶发 `Not Reachable`），而 Clash 默认 `nameserver` 只配了 `[system]`，飞连一抖动，所有常规解析就跟着卡顿。

## 二、多扩展坞、多办公地点下的共存方案选择

要打破“套娃”，核心思路很明确：**保持 Clash TUN 关闭，只让代理节点的出站流量直出物理网卡，而 `DIRECT` 流量不绑网卡、继续遵循系统路由表走飞连访问公司内网。**

麻烦在于我的使用场景不止一张网卡——家里有线扩展坞是 `en10`，公司主力扩展坞是 `en14`，另一处扩展坞是 `en13`，拔掉线用 Wi-Fi 是 `en0`。如果在 Clash 全局顶层写死 `interface-name`，不仅切网卡会断网，还会把 `DIRECT` 内网流量也强行绕开飞连。

对比了几种常见做法：

| 方案 | 原理 | 优点 | 代价 |
| :--- | :--- | :--- | :--- |
| **Shadowrocket（小火箭）** | macOS 上走纯 VPN/TUN | 不开飞连时省心 | 与飞连双 `utun` 互抢路由和 DNS，无法共存 |
| **系统层自动动态路由** | `LaunchDaemon` 监听网络变更，给节点 IP 刷静态路由指到当前物理网关 | 不挑任意新扩展坞、零切换延迟、界面干净 | 需一次 `sudo`；以后若换大型机场（大量域名/动态 IP）维护复杂 |
| **Clash `Script.js` 多网卡 `fallback`** | `fallback` 按顺序选网卡，`url-test` 在网卡内选协议 | 免 `sudo`、不改系统、天然兼容未来换机场 | 策略组会多出带 `[en10]`/`[en14]`/`[en0]` 后缀的节点 |

考虑到免 `sudo` 和后续换订阅的兼容性，我最终选了 **`Script.js` 多网卡 `fallback` 方案**，并顺手把原 `Merge.yaml` 的优化统一迁入 `Script.js` 做增量合并（避免 YAML 嵌套覆写把原有的海外代理 DoH 策略冲掉）。

### 有线 219 ms，Wi-Fi 186 ms，为什么还走有线？

12 月 17 日，我在一份临时配置里让有线网卡上的 VLESS 连接失败。测速结果里，有线的 Hysteria2 要 219 ms，Wi-Fi 上的 VLESS 只要 186 ms。Clash 继续用了 219 ms 的那条连接，正合我的需要。只要有线还有一种协议能用，我就想把 Wi-Fi 留作备用。

之前只有一种协议，按网卡顺序找第一个能用的节点就够了。后来同一台服务器上有了 VLESS Reality 和 Hysteria2，两种协议都排进了原来的 `fallback`。结果只要排在前面的 VLESS 能用，哪怕 Hysteria2 快了好几毫秒，Clash 也会照旧选 VLESS。把所有节点放进同一个 `url-test` 又会碰上开头的问题，Wi-Fi 可能先被选中。

于是我把这两个判断拆开了。

- 外层用 [`fallback`](https://wiki.metacubex.one/config/proxy-groups/fallback/) 保留出口顺序。先试三张有线网卡 `en10 → en14 → en13`，再试 Wi-Fi `en0`，最后才用不绑网卡的系统默认出口。
- 每个出口各有一个 [`url-test`](https://wiki.metacubex.one/config/proxy-groups/url-test/)，只比较这张网卡上的两种协议。两者都失败，外层才会跳过这个出口。

升级到 Clash Verge Rev 2.6.0 时，旧脚本还碰到了一个启动问题。原来四个 `file` 副本和原订阅共用同一份缓存，这个版本校验时会报路径冲突。我改成从原 HTTP 订阅派生四份副本，保留原有的更新方式，每份单独写缓存。订阅每小时更新一次，节点每 15 秒测一次，两个周期各管各的。

下面是我用的简化版。例子假定已有一个叫 `original-subscription` 的 HTTP provider，里面只有这两个节点，每小时更新一次，另有「手动切换」和「自动选择」两个组。订阅本身的地址和更新代理沿用本地配置，网卡名要按各自 Mac 的 `networksetup -listallhardwareports` 输出填写。

```js
// 按常用优先级排列物理网卡，末尾保留原始未绑定节点做兜底
const PHYSICAL_IFACES = ["en10", "en14", "en13", "en0"];

function main(config) {
  // 1. 关闭 IPv6，开启连接并发与保活，减少切网后的半开死连接
  config["ipv6"] = false;
  config["tcp-concurrent"] = true;
  config["keep-alive-idle"] = 60;
  config["keep-alive-interval"] = 15;
  config["find-process-mode"] = "strict";

  // 2. DNS 增量优化：国内与默认升级 DoH + system 兜底，保留原有海外代理 DoH
  config.dns = config.dns || {};
  config.dns["ipv6"] = false;
  config.dns["cache-algorithm"] = "arc";
  config.dns["proxy-server-nameserver"] = [
    "https://223.5.5.5/dns-query",
    "https://1.12.12.12/dns-query",
  ];
  config.dns["nameserver"] = [
    "https://dns.alidns.com/dns-query",
    "https://doh.pub/dns-query",
    "system",
  ];

  // 3. 每张网卡各用一份缓存，原订阅负责最后的默认出口
  const providers = config["proxy-providers"] || {};
  const key = "original-subscription";
  const base = providers[key];
  const groups = config["proxy-groups"] || [];
  const auto = groups.find(g => g.name === "自动选择");
  const manual = groups.find(g => g.name === "手动切换");
  if (!base || base.type !== "http" || !auto || !manual) return config;

  const check = {
    url: "https://cp.cloudflare.com/generate_204",
    interval: 15, timeout: 2000, lazy: false, "expected-status": "204",
  };
  const path = base.path || `./proxy_providers/${key}.yaml`;
  base["health-check"] = { ...base["health-check"], ...check, enable: true };
  const keys = PHYSICAL_IFACES.map(iface => {
    const id = `${key}-${iface}`;
    providers[id] = {
      ...base,
      path: path.replace(/(\.[^./]+)?$/, `-${iface}$1`),
      override: {
        ...base.override,
        "interface-name": iface,
        "additional-suffix": ` [${iface}]`,
      },
    };
    return id;
  });
  keys.push(key);

  // 4. 每个测速组只引用一个出口，外层按原来的顺序选组
  const links = keys.map((id, i) => ({
    name: `协议优选 [${PHYSICAL_IFACES[i] || "默认"}]`,
    type: "url-test", use: [id], tolerance: 0, hidden: true, ...check,
  }));
  const names = links.map(g => g.name);
  delete auto.use;
  Object.assign(auto, check, { type: "fallback", proxies: names });
  Object.assign(manual, { type: "select", proxies: ["自动选择"], use: keys });
  config["proxy-groups"] = groups.filter(g => !names.includes(g.name)).concat(links);

  return config;
}
```

### 同一根网线，连测三轮

我在「手动切换」里选中「自动选择」。五个测速组都设了 `hidden: true`，平时不用逐个点。如果直接点了某个带网卡后缀的节点，这个选择就会一直生效，测完要记得切回「自动选择」。

当时有线 `en14` 和 Wi-Fi `en0` 都在线。下面是 `en14` 上相隔 15 秒的三轮记录。三次都走了同一根网线，中间换了一次协议。

| 轮次 | VLESS Reality | Hysteria2 | 刷新后选中 |
| --- | ---: | ---: | --- |
| 第一次 | 188 ms | 179 ms | Hysteria2 |
| 第二次 | 183 ms | 184 ms | VLESS Reality |
| 第三次 | 184 ms | 184 ms | VLESS Reality |

第二轮只差 1 ms 就换了协议，因为我把 `tolerance` 设成了 `0`。第三轮两边相同，这次保留了 VLESS。这里测到的是访问同一检测地址的延迟，下载速度还得另外测。延迟接近时，如果不想频繁切换，可以适当调高容差。

我还在隔离配置里分别让两种协议失效。关掉 VLESS，有线上的 Hysteria2 接手。反过来关掉 Hysteria2，VLESS 也能接手。等到有线两种协议都不可用，才轮到 `en0`。这时 Wi-Fi 上的请求仍然返回了 HTTP 204。

### 下拉列表里的四个 Error 要删吗？

当时 `ifconfig -l` 里能找到 `en14` 和 `en0`，另两只扩展坞对应的 `en10`、`en13` 都没接。每张网卡有两个协议，正好对应界面里的四个 `Error`。我把它们保留下来，换回那只扩展坞后，下一轮健康检查还会再测。

现在看到红色的 `Error`，我先看节点名末尾的网卡编号。如果同一张已接入的网卡只有一种协议报错，就单独查那条连接。两种都报错，再查这张网卡的地址和路由。

### 第一次配置多网卡时踩过的坑

最初调试时，还有两个设置影响了结果。

- **旧选中记录把 `fallback` 锁死了**：重启 Clash Verge 后，通过 Mihomo Unix Socket 查 `自动选择` 状态，发现 `"fixed"` 字段被 `profiles.yaml` 里残留的旧选中项锁死在了原来的未绑定节点上，导致 `fallback` 不会自动切换。删掉 `profiles.yaml` 里 `自动选择` 的旧选中项、并在 `verge.yaml` 开启 `auto_close_connection: true` 后才真正生效。
- **基础 `config.yaml` 会覆盖脚本里的顶层 `ipv6: false`**：需要在 Clash Verge 的基础设置里同步把 `ipv6` 设为 `false`。

当时我在家里用 Mihomo 测了三个出口，记录如下。

- 家里有线 `[en10]` 直出：**151 ms**（自动命中）
- 家里 Wi-Fi `[en0]` 直出：**152 ms**
- 未绑网卡走飞连套娃：**208 ms**（退居最后兜底）

拔掉有线切回 Wi-Fi 后再查接口状态，`自动选择` 自动无缝切到了 `[en0]`。同时我还顺手做了两项开发侧收尾：
- 在 `~/.gitconfig` 里加了 `[http "https://github.com"] proxy = http://127.0.0.1:7897`，只代理 GitHub，不影响公司内网 Git 和 Gitee；
- 在 `~/.zshrc` 里加了带完整 `NO_PROXY` 的 `proxy_on` / `proxy_off` 快捷函数，终端按需开关代理。

## 三、顺藤摸瓜：家里 300M 宽带晚上为什么还是慢？

Clash 冲突解决后，我又测了一次家里的网速，结果连续挖出四个意料之外的物理层和系统层问题：

### 1. 千兆有线网卡掉速到百兆，且服务顺序排在 Wi-Fi 下面
看 `ifconfig en10` 发现，手头这只千兆 USB 网卡（AX88179A）在家只协商成了 `100baseTX <full-duplex>`（百兆），多半是网线或光猫百兆口的问题。而且在 macOS 的「网络 → 设定服务顺序」里，Wi-Fi 原本排在所有有线网卡上面，导致插着扩展坞时系统默认流量和飞连依然在走 Wi-Fi。把几个有线网卡统一拖到 Wi-Fi 上方，并把各网卡的 IPv6 改为「仅链路本地（Link-local）」后，路由行为就干净多了。

### 2. Mac 一直粘在 2.4GHz（协商速率仅 77 Mbps）
拔掉有问题的网线切到 Wi-Fi 后，用 `system_profiler SPAirPortDataType` 一看，直接破案：
- 当前连的是小米 BE3600 的 **2.4GHz（20MHz，信道 6）**，物理协商速率只有 **77 Mbps**（实际有效吞吐仅 35~45 Mbps），底噪高达 **`-80 dBm`**，旁边还有邻居的信道 4 同频干扰。
- 而路由器后台其实早就关了双频合一，旁边的 **5GHz**（底噪 `-91 dBm`）一直空着，只是 Mac 之前连错了 2.4G 的 SSID。

切到 5GHz 并关闭旧 2.4G SSID 的自动加入后，物理协商速率立刻从 **77 Mbps 跳到了 360 Mbps**。

### 3. 5GHz 信道 48 触发 macOS AWDL 跨信道跳频尖峰
切到 5GHz 信道 48（80MHz）后，ping 小米路由器（`192.168.31.1`）依然每隔几秒出现一次 **`39~50 ms`** 的延迟尖峰。这是 macOS 的一个经典现象：苹果的隔空投送、接力和随航（`awdl0`）固定在 **5GHz 信道 149** 扫描，路由器落在信道 48 时，Mac 网卡会周期性离频去 149 扫描，造成抖动。

把小米 BE3600 的 5G 信道手动锁定到 **`149`**（频宽 `80MHz`）并保存后，效果立竿见影：

| 指标 | 信道 48（改前） | 信道 149（改后） |
| :--- | :--- | :--- |
| 底噪 | `-84 dBm` | **`-88 dBm`** |
| Ping 路由器 (`192.168.31.1`) | `3.8 ~ 50.9 ms`（抖动 **18.7 ms**） | **`3.0 ~ 6.2 ms`（抖动 0.96 ms）** |
| Clash 访问 Google (`/generate_204`) | `0.92 ~ 1.13 s` | **`0.61 s`** |

### 4. 为什么两个测速站都不高？
改完信道后，我在浏览器跑了 Cloudflare Speedtest 和 Speedtest，发现两边都不算高。抓下来分别测了一遍才看明白——**这两个测速站当时一个都没测到我家的 300M 宽带**：
- `speed.cloudflare.com` 走了 Clash 代理，测的是晚上 23 点电信普通民用宽带到美西节点的晚高峰单线程速度（仅 300~900 KB/s），属于国际出口拥堵；
- 国内直连和 `speedtest.net` 在飞连开着时全部进了 `utun11`，被公司 VPN 网关限速在了 ~3.4~4.4 MB/s（约 30~35 Mbps）。晚上在家不连公司内网时断开飞连，国内直连带宽才会真正释放出来。

## 四、最后顺手理清 Tailscale 与两地家庭组网

本机还装着 Tailscale，之前遇到过网段冲突。跑 `tailscale debug prefs` 一看，问题也很直观：
- `"RouteAll": true`（开启了接受远端子网路由）：如果两地家庭路由器都用默认网段（如 `192.168.1.0/24` 或 `192.168.31.0/24`），或者远端广播了和公司重合的 `10.x.x.x`，一开 Tailscale 就会直接撞路由；
- `"CorpDNS": true`（开启了 MagicDNS）：同时开飞连时会和 `utun11` 抢系统 DNS。

要把远程家里和当前房间的网络干净打通，步骤其实很简单：
1. **先错开网段**：当前房间保持 `192.168.31.0/24`，把远程家里主路由的 LAN 网段改成独立段（例如 `192.168.88.0/24`），避开 `192.168.1.x`、`192.168.31.x` 和公司 `10.x.x.x`；同时因为 `192.168.0.0/16` 本就在 Clash 的直连与 Bypass 里，完全不会误走代理。
2. **远程家里放一台常开设备做 Subnet Router**：开启 IP 转发并执行 `tailscale up --advertise-routes=192.168.88.0/24`，在管理台批准路由并关闭密钥过期。
3. **本机共存设置**：需要连远程家里时，Mac 上保持 `Accept Routes` 开启、关闭 `Accept DNS`（避免和飞连抢 DNS），并打开 `ExitNodeAllowLANAccess`。
4. **确认是否走中继**：用 `tailscale ping 100.x.x.x` 看回包——前 1~2 个包走 `via DERP(...)` 正常，后面切到 `via <对方公网IP:端口>` 就说明 P2P 直连打洞成功；如果一直停留在 `DERP`，再检查两端 UPnP、NAT 类型（`tailscale netcheck`）或考虑自建国内 DERP 兜底。

这一轮查下来，最大的体会是：**网络卡顿很少是单一原因造成的**。这次同时叠了“飞连路由套娃 + Clash 旧配置未生效 + 有线掉百兆 + Wi-Fi 粘在 2.4G + 5G 信道 48 触发 AWDL 跳频 + 飞连限速国内直连”六层因素。一层层用 `route`、`ifconfig`、`system_profiler` 和分路径测速把变量拆开，每个问题其实都很明确，改完之后的体验差异也一目了然。
