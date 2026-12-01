# OpenClaw Memory Fragment 0.2.0

**首次部署：先读 [部署与配置.md](部署与配置.md)，配置模板见 [config.example.json](config.example.json)。**

让 OpenClaw 自己切窗，插件只负责按会话分区归档和两阶段召回。当前窗口继续使用原生上下文；到达空闲阈值后的下一条消息进入新窗口。近期归档是导航，不是长期画像。

## 安装与启用

目标宿主：OpenClaw `2026.11.10`，Node `>=24.16.0 <25 || >=26.1.0`（随该宿主要求）。其他宿主或模型运行时请先做隔离联调。发行包含已编译的 `dist/`，运行时无额外 npm 依赖，不需要 `better-sqlite3`。从源码构建：先安装目标 OpenClaw，再运行 `npm ci --ignore-scripts && npm test`。构建默认引用全局 npm 下的宿主 SDK；非标准安装可设置 `OPENCLAW_SDK_ROOT` 指向 OpenClaw 包目录。

1. 备份 `openclaw.json`。用已解压、含 `package.json` 和 `dist/` 的目录安装：`openclaw plugins install /absolute/path/to/openclaw-memory-fragment`。审核后才授予读取会话的能力；不要对陌生插件全局放行。不要在原有 0.1.0 构建目录上覆盖文件。
2. 合并下面的配置，不要覆盖你的现有 `plugins.allow` 或 `tools.alsoAllow` 列表。精确会话键可用 `openclaw sessions --json` 查询；变更 DM 分区后先发一条测试消息建立新键，再配置白名单。
3. 运行 `openclaw config validate`、`openclaw plugins inspect openclaw-memory-fragment --runtime --json` 和 `openclaw skills list`。如 Gateway 尚未加载变更，按你部署的运维流程重载。可先用新的测试私聊验证；手工验收不要把真实聊天配置成 `1` 分钟。

```json5
{
  session: {
    dmScope: "per-account-channel-peer",
    // 默认只对私聊切窗；检查已有 resetByChannel 是否覆盖此项。
    resetByType: { direct: { mode: "idle", idleMinutes: 60 } },
  },
  plugins: {
    allow: ["openclaw-memory-fragment"],
    entries: {
      "openclaw-memory-fragment": {
        enabled: true,
        hooks: { allowConversationAccess: true },
        config: {
          allowedSessionKeys: ["agent:main:telegram:default:direct:123456789"],
          recentSummariesInPrompt: 3,
          maxRetrievedSessions: 3,
          minMessagesToArchive: 2,
        },
      },
    },
  },
  tools: { alsoAllow: ["search_episodic_memory", "load_session_transcript"] },
}
```

`allowedSessionKeys` 默认 `[]`：无归档、无召回。只填你确认是单一隐私边界的私聊/专用会话键；**不要加入共用 `main`、共用 `global`、群聊、共享会话或跨身份合并键**。插件隔离的是宿主会话键，不会重新鉴定聊天用户，也不能隔离同一系统账号下的其他高权限进程。修改 `dmScope` 会影响原生路由，并不会迁移旧对话。若想只做手工召回、完全禁用提示注入，设 `recentSummariesInPrompt: 0`。

## 行为与限制

- 不拦截消息、不模拟 `/new`、不重写宿主原始转录。通过官方 `session_end` Hook 和有界的 `readTail` 读取结束的旧会话。如果宿主没有稳定源、拒绝读取或归档写失败，就跳过并记录不含原文的警告；原生历史不由插件删除。处理 `idle`、`daily`、`new`、`reset`；同一个宿主 UUID 若保留但换了上下文边界，则对稳定尾段生成单独归档 ID。
- 存档是宿主可提供的**有限尾段**，最高 240 条/512 KiB，不是完整宿主备份。只保留 user/assistant 的文本块，过滤独立工具消息、系统消息、附件和推理块；单条最多 16,000 Unicode 码点。宿主也可能施加更低上限；查看 `sourceTruncated`。摘要为本地摘录，不另调用 LLM，不自动维护画像。稳定偏好仍由用户确认后维护在 OpenClaw 的原生工作区中；共享工作区不要写入某个人的私密资料。早期决策可能不在摘要里；需要准确措辞时回读原文，不能把空搜索当成不存在。
- SQLite 一次事务写入元数据、FTS5 索引和逐条 JSON 消息，不再跨 SQLite 与 JSONL 文件双写。保存到 `<OpenClaw state dir>/memory-fragment-v2/memory.sqlite`，不碰 0.1.0 的 `state.json`、`memory.db`、`transcripts/`；新版不会自动导入旧库，因为旧库无法证明历史属于哪个会话键。
- 默认只在宿主标记为 `fresh`，或插件刚成功归档同一会话键的切窗边界时，提供近期目录；两种情况都要求最终工具策略允许 `search_episodic_memory`。边界标记最多保留 30 秒，只用于一次目录补充。其他运行时若没有授权阶段，不注入；若工具仍获准，可以用工具手工召回。若归档晚于首轮 prompt 组装，首轮可能没有目录。
- `search_episodic_memory`：`query` 传短词，按空白切分、所有词均需匹配；支持中文子串、符号字面量和包含式 Unix 秒时间范围。空查询列近期，`matchedCount` 是本页条数，`hasMore` 表示还有候选。
- `load_session_transcript`：使用搜索返回的 `sessionId`。`offset`/`nextOffset` 翻页；长消息使用消息自己的 `offset`/`nextCharOffset` 回读。相邻选项只给同分区的前后归档元数据，不能保证中间没有跳过的未归档窗口。

## 数据与卸载

如需保留独立 JSONL，通过本地运维脚本只读导出单个归档。归档 ID 来自检索结果；脚本不会查询相邻会话，也不会发送内容。下面以 POSIX shell 为例，先设置私有文件权限：

```bash
( umask 077; node scripts/export-jsonl.mjs \
  --database /path/to/state/memory-fragment-v2/memory.sqlite \
  --scope 'agent:main:telegram:default:direct:123456789' \
  --archive 'ARCHIVE_ID' > transcript.jsonl )
```

成功时第一行为归档头，后续每行是一条按原先顺序保留的消息。它无法恢复宿主或插件已截断的内容。

归档**不加密也不自动脱敏**，消息可能含隐私或凭证；默认使用独立私有目录。虽不为摘要调用外部服务，但经检索或近期索引进入 prompt 的历史会随正常模型请求发给所配置的模型。留存、备份、删除由运维人员管理；原生会话删除或卸载不会自动删除插件库。停用前先撤销工具许可，确认回滚范围；停用插件不会替你还原宿主的 `session` 策略。需备份应停写后对数据库做一致快照；运行时不要只拷贝主文件而漏掉 WAL。确保按你的留存策略单独处理旧版、新版和备份。

## 验证

- `npm test`：本机真实 SQLite，使用 SDK 形状的事件夹具，覆盖隔离、幂等、中文检索、授权和有界回读。
- `python3 tests/gateway-smoke.py`：启动真实 OpenClaw Gateway，使用全新临时状态目录和仅监听 `127.0.0.1` 的合成模型端点验证实际消息链路；需要约 1–2 分钟，不读写现有 Gateway，不需要凭证。首次运行前构建。
- [OpenClaw 会话策略](https://docs.openclaw.ai/concepts/session) · [插件 Hook](https://docs.openclaw.ai/plugins/hooks/reference)
