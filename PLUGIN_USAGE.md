# OpenClaw Memory Fragment 插件使用指南

## 概览

**插件：** `openclaw-memory-fragment` v0.2.0  
**技能：** `episodic-memory`  
**功能：** 会话归档 + 两阶段召回（搜索摘要 → 读取原文）

---

## 安装步骤

### 1. 安装插件
```bash
# 在工作区根目录
openclaw plugins install plugins/openclaw-memory-fragment
```

### 2. 安装技能（可选，插件自带）
```bash
openclaw skills install --agent main plugins/openclaw-memory-fragment/skills/episodic-memory
```

### 3. 验证安装
```bash
openclaw plugins inspect openclaw-memory-fragment --runtime --json
openclaw skills --agent main info episodic-memory --json
```

---

## 配置（合并到 `openclaw.json`）

```json
{
  "session": {
    "dmScope": "per-account-channel-peer",
    "resetByType": {
      "direct": { "mode": "idle", "idleMinutes": 60 }
    }
  },
  "plugins": {
    "allow": ["openclaw-memory-fragment"],
    "entries": {
      "openclaw-memory-fragment": {
        "enabled": true,
        "hooks": { "allowConversationAccess": true },
        "config": {
          "allowedSessionKeys": ["agent:main:telegram:default:direct:6686399973"],
          "recentSummariesInPrompt": 3,
          "maxRetrievedSessions": 3,
          "minMessagesToArchive": 2
        }
      }
    }
  },
  "tools": {
    "alsoAllow": ["search_episodic_memory", "load_session_transcript"]
  }
}
```

**关键字段：**
- `allowedSessionKeys`：只填**单一隐私边界**的私聊会话键（当前私聊：`agent:main:telegram:default:direct:6686399973`）
- `allowConversationAccess: true`：授权插件读取会话
- `alsoAllow`：开放两个工具给模型

应用配置：
```bash
openclaw config patch --file <your-config.json>
openclaw config validate
```

---

## 获取会话键

```bash
# 发一条测试消息后
openclaw sessions --agent main --json --limit 30
# 复制 key 字段（形如 agent:main:telegram:default:direct:123456789）
```

---

## 两个工具的使用

### 1. `search_episodic_memory` —— 搜索归档目录
```json
{
  "query": "关键词1 关键词2",  // 1-3 个短词，AND 关系
  "limit": 3,
  "startTime": 1733000000,    // 可选 Unix 秒
  "endTime": 1733100000
}
```
- 空查询 = 列近期归档
- 返回：`sessionId`、`archiveId`、`summary`、`matchedCount`、`hasMore`

### 2. `load_session_transcript` —— 读取原文
```json
{
  "sessionId": "归档返回的 sessionId",
  "offset": 0,
  "limit": 12
}
```
- 长消息用 `charOffset` / `nextCharOffset` 分页
- `includeAdjacent: true` 可看相邻归档元数据

---

## 验收流程

1. 私聊发独特短语（如 `青柠验收 8142`），等回复
2. 等待 60 分钟空闲（或按配置的 `idleMinutes`）
3. 发消息要求查回：「用记忆工具查上次的青柠验收短语」
4. 确认工具返回原文，**模型声称记得不算验收**

---

## 常见问题

| 现象 | 原因 | 解决 |
|------|------|------|
| 搜索零结果 | 会话未结束/未归档 | 等待空闲触发，或缩短查询词 |
| `unknown session key` | 键错误/未收到首条消息 | 重新 `openclaw sessions --json` 取键 |
| 目录未注入 | 归档异步晚于首轮组装 | 第二条消息再请求检索 |
| 工具不可用 | `alsoAllow` 缺失/策略拦截 | 检查 `openclaw config validate` |

---

## 备份与回退

**数据位置：** `<OpenClaw state dir>/memory-fragment-v2/memory.sqlite`

**只读导出：**
```bash
( umask 077; node plugins/openclaw-memory-fragment/scripts/export-jsonl.mjs \
  --database /path/to/memory.sqlite \
  --scope 'agent:main:telegram:default:direct:6686399973' \
  --archive 'ARCHIVE_ID' > transcript.jsonl )
```

**停用：**
1. 清空 `allowedSessionKeys`、`allowConversationAccess: false`
2. `openclaw plugins disable openclaw-memory-fragment`
3. 从 `tools.alsoAllow` 移除两工具

---

## 文件结构

```
plugins/openclaw-memory-fragment/
├── dist/                    # 编译产物（运行时用）
├── src/                     # TypeScript 源码
├── skills/episodic-memory/  # Agent 技能
├── tests/                   # 单元 + 网关冒烟测试
├── openclaw.plugin.json     # 插件清单
├── config.example.json      # 配置模板
├── 部署与配置.md            # 完整部署文档
└── README.md                # 简要说明
```