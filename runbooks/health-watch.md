# Health Watch (hourly, read-only)

Goal: detect problems early. Output NOTHING (`NO_REPLY`) when everything is normal. Alert only on anomalies.

Checks (use `exec`, read-only):
1. `df -h /` : alert if usage >85% (urgent >90%). `free -m` : alert if available <10% of total.
2. `systemctl --failed --no-legend` : alert on any failed unit. `systemctl is-active x-ui ssh ufw` and `pgrep -x xray-linux-amd6`: alert if down.
3. `systemctl --user is-active openclaw-gateway` is implied by this job running; also check `openclaw cron list` for jobs in `error` status.
4. `ss -ltnu` : list public listeners (not 127.*, ::1). Compare with the firewall intent in AGENTS.md Local notes; alert on unexpected ports.
5. `ufw status numbered`: alert if inactive or if a rule changed vs the intent list.
6. SSH: `journalctl -u ssh --since "-1h" | grep -c -E "Failed password|Invalid user"` : alert if >200 in an hour; note any `Accepted` login from an unfamiliar source.
7. Certificate: `~/.acme.sh` cert expiry <14 days (if openssl available).
8. Load: `uptime` load average >8 sustained.

Alert format (Telegram, short):
- 🚨 一行结论
- 现象(命令+关键输出,不超过 5 行)
- 已做的处理 / 建议动作
Safe remediation you may do without asking: restart a failed non-critical user service, clear /tmp older than 7 days, `apt clean`. Never touch ufw/SSH/3x-ui config without approval.
