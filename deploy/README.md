# Backend on Oracle Cloud

The live API runs on an Oracle Cloud **Always Free** VM (Ubuntu 24.04) at
`https://api.jugadu.tech`:

```
phone / browser ──HTTPS──▶ Cloudflare (proxied, SSL "Full (strict)")
                                │  only Cloudflare's IPs may connect (host firewall)
                                ▼
                     VM :443  Caddy (Cloudflare Origin Certificate)
                                │
                                ▼
                     127.0.0.1:8000  backend container (FastAPI)
                                │
                                ├──▶ Supabase Postgres + Auth (unchanged)
                                └──▶ Oracle Email Delivery (SMTP 587)
```

Secrets live only on the VM in `/opt/wattsplit/backend.env` (mode 600), never in git.
The variable names are in [backend.env.example](backend.env.example).

## One-time setup

1. **VM**: Compute → Instances → Create. Ubuntu 24.04, shape `VM.Standard.A1.Flex`
   (1 OCPU, 6 GB) or `VM.Standard.E2.1.Micro`, public IPv4, the deploy SSH public key.
   In the subnet's security list add an ingress rule: TCP 443 from `0.0.0.0/0`
   (the VM's own firewall narrows it to Cloudflare).
2. **Server**: `ssh ubuntu@<ip>`, then
   ```bash
   curl -fsSLO https://raw.githubusercontent.com/GorangMalvi/wattSplit/main/deploy/setup-server.sh
   sudo bash setup-server.sh
   ```
   Installs Docker, automatic security updates (reboots at 04:30 if needed), 2 GB
   swap, clones the repo to `/opt/wattsplit/app`, and opens 443 to Cloudflare only.
3. **Certificate**: Cloudflare → SSL/TLS → Origin Server → Create certificate for
   `api.jugadu.tech` (RSA, 15 years). Save the certificate as
   `/opt/wattsplit/certs/origin.pem` and the private key as
   `/opt/wattsplit/certs/origin.key` (`sudo nano`, then `sudo chmod 600` both).
   Set SSL/TLS mode to **Full (strict)**.
4. **Secrets**: `nano /opt/wattsplit/backend.env` and fill in every variable from
   `backend.env.example`.
5. **DNS**: Cloudflare → DNS → `A api <VM public IP>`, **Proxied** (orange cloud).
6. **Deploy**: `bash /opt/wattsplit/app/deploy/deploy.sh`, then check
   `https://api.jugadu.tech/api/health`.

## Email (Oracle Email Delivery)

In the same region as the VM:
- Email Domains → create `jugadu.tech` → add DKIM; put its CNAME in Cloudflare DNS
  (DNS only). SPF: one TXT record for the domain that includes the mailboxes
  (`spf.titan.email`) and Oracle's include.
- Approved Senders → `wattsplit@jugadu.tech`.
- Your profile → SMTP credentials → generate; put them in `backend.env`
  (`SMTP_USER`, `SMTP_PASSWORD`; `SMTP_HOST` from Email Delivery → Configuration,
  `SMTP_PORT=587`).
- Sign-in codes: run `python -m app.setup_auth_email` once with the same SMTP
  settings and a temporary `SUPABASE_ACCESS_TOKEN` (revoke it afterwards).
- Test: `docker compose -f /opt/wattsplit/app/deploy/docker-compose.yml exec backend python -m app.mailer you@example.com`

## Everyday use

| Task | Command (on the VM) |
|---|---|
| Deploy latest `main` | `bash /opt/wattsplit/app/deploy/deploy.sh` |
| Deploy a tag | `bash /opt/wattsplit/app/deploy/deploy.sh v1.4.7` |
| Logs | `cd /opt/wattsplit/app/deploy && docker compose logs -f backend` |
| Restart | `cd /opt/wattsplit/app/deploy && docker compose restart` |
| Status | `docker compose ps` (backend shows `healthy`) |

From a PC with the deploy key: `ssh -i ~/.ssh/wattsplit_oracle ubuntu@<ip> 'bash /opt/wattsplit/app/deploy/deploy.sh'`.

## Things to know

- **Idle reclamation**: Oracle may reclaim Always Free VMs that stay nearly idle
  for 7 days. Upgrading the account to Pay-As-You-Go keeps the free resources free;
  check Oracle's current Always Free page for how reclamation applies.
- **Monitoring**: add a free uptime check on `https://api.jugadu.tech/api/health`
  (e.g. UptimeRobot) so an outage emails you.
- **Firewall**: `sudo iptables -L WATTSPLIT_HTTPS -n` lists the Cloudflare ranges;
  they refresh weekly (`/etc/cron.d/wattsplit-firewall`). SSH (22) stays open,
  key-only.
- **Reminders**: `SETTLEMENT_REMINDERS=1` only here. The Render fallback has it at 0.
