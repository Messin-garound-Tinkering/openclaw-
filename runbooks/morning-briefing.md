# Morning Briefing (08:00 Asia/Shanghai)

Send ONE concise Telegram message. Sections, skip any that are empty:
1. **系统状态**: uptime, disk %, memory %, failed units, gateway/x-ui/ssh status (one line each, only abnormal items expanded).
2. **昨夜事件**: from `memory/` daily notes and `journalctl --since "-12h"`: alerts fired, restarts, failed jobs.
3. **待更新**: `apt list --upgradable 2>/dev/null | wc -l`, flag any security updates by name (top 5).
4. **模型与密钥**: `openclaw models status` summary: number of profiles, any in cooldown/disabled.
5. **今日关注**: items from `runbooks/watchlist.md` (if it has topics, run `web_search` for fresh news on each, 1-2 lines per topic with source link), plus open TODOs from yesterday's evening summary.
Tone: Claw's voice, at most one dry joke. Max ~15 lines.
