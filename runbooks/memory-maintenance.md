# Memory Maintenance (every 3 days, 04:00 Asia/Shanghai, main session only)

1. Read recent `memory/YYYY-MM-DD.md` notes (last 3-7 days).
2. Fold stable user preferences into `USER.md` as imperative directives (keep under 4,000 chars, no contradictions, replace in place).
3. Fold durable facts and decisions into `MEMORY.md` (curated summary, not raw logs). Remove outdated entries.
4. Never store secrets. Commit workspace changes: `git -C /root/.openclaw/workspace add -A && git commit -m "memory maintenance"`.
5. Stay silent (`NO_REPLY`) unless something important changed; then send one line.
