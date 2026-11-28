# Weekly Security Review (Sunday 10:00 Asia/Shanghai, read-only + report)

Report findings, do NOT change firewall/SSH/auth settings (ask first).
1. Security updates pending: `apt list --upgradable` filtered for `-security`; recommend `apt upgrade` and ask for approval.
2. SSH: failed-login count last 7 days, top source IPs (`journalctl -u ssh`), PasswordAuthentication status, authorized_keys count. Recommend fail2ban / key-only auth if still open.
3. Listening ports vs ufw rules vs 3x-ui inbounds (read `/etc/x-ui/x-ui.db` read-only). Flag drift.
4. `openclaw security audit` and `openclaw doctor --lint` summaries; flag new critical items.
5. File hygiene: world-readable secret files (e.g. key lists in the desktop folder), unexpected SUID files, new files in /tmp that are executable.
6. Backups: confirm `/root/.openclaw` state is intact (`openclaw config validate`).
Output: ≤20 lines, ranked by severity, each with a recommended action and whether it needs approval.
