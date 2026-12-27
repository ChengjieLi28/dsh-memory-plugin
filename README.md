# Memory

[English](README.en.md)

[![CI](https://github.com/ChengjieLi28/dsh-memory-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/ChengjieLi28/dsh-memory-plugin/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ChengjieLi28/dsh-memory-plugin)](https://github.com/ChengjieLi28/dsh-memory-plugin/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

给 DeepSeek Harness 加一份可查看、可编辑的长期记忆：写一次，之后每个会话都自动带上。

例如有一条记忆是：

> 从 Hugging Face 等外网下载权重时，走本地代理 `http://127.0.0.1:7897`。

保存后，下一个会话只要涉及这类下载，智能体就会从系统提示词里的「User memory」直接读到这条偏好，不需要你再提醒。

![Memory 设置页示意](docs/preview.svg)

## 功能

- **集中管理**：侧栏 **设置 → 记忆**，可新增、编辑、暂停（保留但不注入）、删除（二次确认），并显示存储位置；有刷新按钮。
- **自动生效**：启用中的记忆以 `## User memory` 注入每个会话的系统提示词（包括子智能体），修改从下一条消息开始生效，新会话必带。
- **对话里直接记**：说“记住……”，主对话的智能体会调用 `memory` 工具写入同一份存储；子智能体只能读、不能改，避免子任务把外部内容写进长期记忆。
- **安全落盘**：`memory.json` 原子写入（0600 请求权限）、串行变更、写失败回滚；文件损坏、记录非法或暂时不可读时保留备份并提示，不会用空列表覆盖原数据。
- **简单**：无 npm 依赖、无构建步骤；Host 是普通 ESM，浏览器半侧是纯 classic script，只使用 DSH 主题 token。

## 环境要求

- DeepSeek Harness Desktop 或 Web；Developed and verified against DSH `0.4.0-rc.1`，要求 `dsh` `^0.4.0-rc.1`。
- DSH 0.3.0-rc.1 及以上的 0.3.x 请使用 0.3.0 版本，DSH 0.2.2-rc.1 及以上的 0.2.x（如 `0.2.2-rc.5`）请使用 0.2.3 版本；插件市场索引为每个版本记录了对应的 DSH 要求，会自动选择兼容版本。
- 生产组合（Web GUI + `/api` 通道）启用后，设置页才能读写；无 Web 载体的组合里插件仍会注册 `memory` 工具与提示词注入。

## 安装

可通过 Discover 插件索引、Git 仓库、Release tarball 或本地目录安装。本地目录安装会把 checkout 链接进 profile，**请保留该目录**；Git 与 tarball 安装会把包复制进 profile 的包存储，更新时重新执行安装命令即可。

### 通过 Discover（插件索引）

本项目在 DSH 的插件索引格式 1 下发布索引：

1. **插件 → 实验性插件**，打开 **自定义插件索引**。
2. 打开 **发现** 标签页 → **添加索引源**，输入：

   ```text
   https://cdn.jsdelivr.net/gh/ChengjieLi28/dsh-memory-plugin@main/index.json
   ```

3. 搜索 **记忆 / Memory**，选择版本安装；确认框会显示该版本固定到的 Git commit。

索引文件是 [`index.json`](index.json)，每个版本都指向本仓库的一个 commit，不依赖 npm registry，也不需要构建。

### 从 GitHub 安装

GUI：**插件 → 添加插件 → 安装第三方插件**，输入 `github:ChengjieLi28/dsh-memory-plugin`。

命令行（先退出 DSH Desktop）：

```powershell
& 'D:\DSH\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add github:ChengjieLi28/dsh-memory-plugin
```

需要可复现时固定 commit：`github:ChengjieLi28/dsh-memory-plugin#<full-sha>`。

### 从 Release tarball 安装

从 [Releases](https://github.com/ChengjieLi28/dsh-memory-plugin/releases) 下载 `dsh-memory-plugin-<version>.tgz` 与 `SHA256SUMS.txt`，校验后安装：

GUI：**插件 → 添加插件**，输入下载文件的绝对路径。

命令行：

```powershell
& 'D:\DSH\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add 'C:\Users\you\Downloads\dsh-memory-plugin-<version>.tgz'
```

### 从本地目录安装

GUI：**插件 → 添加插件**，输入本仓库的绝对目录路径（例如 `D:\workspace\dsh-memory-plugin`）。

## 使用

1. 点击侧栏底部的**设置**，选择**记忆**。
2. 点**新增记忆**，填标题（可选）和内容，点**保存**。
3. 每条记忆都可以**编辑**、**暂停**、**删除**；删除需要再确认一次。
4. 也可以在对话里直接说“记住……”，智能体会调用 `memory` 工具写入同一份存储。
5. 修改从下一条消息开始生效；新会话一定带上全部启用的记忆。

`memory` 工具支持四个动作：`list`、`save`、`delete`、`setEnabled`。`list` 只返回每条记忆的 id、状态和 160 字预览（总量约 4000 字封顶），完整内容在设置页查看。

## 存储与范围

- 文件：`memory.json`，位于 DSH 主目录（默认 `~/.dsh/memory.json`），原子写入；写入时请求 0600 权限（NTFS 下由系统 ACL 决定）。
- 所有工作区、所有会话、子智能体共用同一份记忆；只有启用中的记忆进入系统提示词。
- 单条内容上限 8000 字符；进入提示词的全部记忆合计约 12000 字符，超出部分会缩短或省略，设置页会提示。
- 记忆作为系统提示词的一部分发给模型，**不要写密钥、密码等机密信息**。
- 文件暂时无法读取（权限变化、被占用等）时插件仍正常加载：设置页显示警告、拒绝覆盖写；排除问题后点“刷新”即恢复，无需重启。
- 与本机全局指令（`~/.dsh/AGENTS.md`，会话里显示为 `Instructions from: ...`）是两套独立内容：全局指令放长期规范，记忆放你希望随时增删改的个人偏好。
- 记忆是模型可写的持久文本：主对话智能体可通过 `memory` 工具修改，**子智能体只读**。

## 实现

- Host（[`index.js`](index.js)）：读取/原子写入 `memory.json`；用 `ctx.systemPrompt.section()`（order 9500、动态文本、关闭插值）注入；注册 `memory` 工具；在 `/api/memory` 上提供仅本机页面可用的读写路由。
- Client（[`client.js`](client.js)）：在“设置 → 记忆”注册页面与导航图标，调用上面的路由；纯 `React.createElement`，无构建步骤，只使用 `--dsw-alias-*` 主题 token。
- 卸载插件后记忆文件保留，重新安装即可继续使用。

## 开发与发布

```sh
node --check index.js
node --check client.js
node scripts/validate-repo.mjs
node scripts/make-market-index.mjs --version 0.4.0 --commit <40-hex-sha> --timestamp <unix-seconds>
```

发布流程与参考插件一致：`package.json` 版本号与 tag 一致后推送 `v*` tag，[Release workflow](.github/workflows/release.yml) 会校验 tag、运行检查、打包 `dsh-memory-plugin-<version>.tgz` 与 `SHA256SUMS.txt`、创建 GitHub Release，然后把固定到该 commit 的版本写进 [`index.json`](index.json) 并请求刷新 jsDelivr 缓存。不需要 npm 账号。

## 协议

MIT
