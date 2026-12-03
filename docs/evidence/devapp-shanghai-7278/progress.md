# Devapp Shanghai migration — verified Cloudflare ingress

Tracking: #7278. Operational checks on 2026-12-03 Asia/Shanghai. Earlier preparation evidence is preserved in Git history.

## Live routing and release

| | US source (fenced) | Shanghai target (authoritative) |
|---|---|---|
| Region | us-west-1 | cn-shanghai |
| ECS | i-rj96m8nydns2hro306o7 | i-uf6exzsj741k1awvv9n0 |
| Public IP | 43.110.50.41 | 139.224.203.83 |
| Private IP | 172.20.126.70 | 192.168.102.132 |

Final DNS is **Cloudflare-proxied A `devapp.boardx.us` -> 139.224.203.83**, TTL auto, explicitly approved by the user. Direct DNS-only Shanghai access initially passed from US but repeatedly reset from the Mac; the root cause is unproven. A brief fallback used the existing US TLS-verified reverse proxy while obtaining approval. That fallback DNS setting was superseded by Cloudflare proxy ingress.

The final console row showed Shanghai IP and proxied status. Independent source DNS (1.1.1.1) returned Cloudflare IPv4 172.66.40.75 and 172.66.43.181. Source public health returned 200, server=cloudflare and CF-Ray. A Mac request explicitly pinned to 172.66.40.75 returned HTTP/2 200 with server=cloudflare, CF-Cache-Status=DYNAMIC and CF-Ray a63e8a6b0cfd5a4c-SEA. This avoids mistaking a cached US DNS answer for Cloudflare acceptance. Response: migration `20261203090000_aidt_chat_privacy.sql`, rlsForced=true, appRoleIsOwner=false, trustworthy=true. Existing browser report refreshed successfully afterwards. No TLS verification was disabled.

Current immutable tag: `46992037909-1`; source SHA `23d5cdd520bbb0a104b05226bc14b7f2c75e6ade`. API/web/agent/sandbox image identities match the final US runtime. No upgrade was introduced by migration.

Actual deployment entry is `/usr/local/bin/workspacex-image-release`, executing the installed unified release helper. Authoritative target configuration is `/srv/workspacex/config/release.json`, with versions in `/srv/workspacex/config/versions.json`. Its `ecsAuth.ecsInstanceId` was changed to the Shanghai ID after final configuration restoration. Legacy `/etc/workspacex-image-release/devapp.json` is not the active release authority. Existing role `WorkspacexDevappImagePullRole` was bound with user approval and verified via IMDSv2; its policies were preserved.

## Frozen data and restoration evidence

Source Runner and eight source writers/services were stopped before the final snapshots: API, Agent, legacy open-deep-research, web, sandbox, sandbox-sessions, Redis and MinIO. No Runner.Worker or running Agent task was observed before the fence. PostgreSQL remained available for backups.

Final source bundle: `/root/wsx-devapp-shanghai-7278/final-cutover`; received on target under `/root/wsx-devapp-shanghai-7278/incoming/final-cutover`.

| File | Bytes | SHA-256 |
|---|---:|---|
| workspacex.dump | 70036117 | 1a4d1bad4809930094c64ca66712d2aa259b9f0de29115b038e1849165fcb4bd |
| wsx_deep_agent.dump | 660042914 | 29e882f4d54e2ab54f66b11bf928011c80c2be0be98a940743b52b54a3f9cd30 |
| persistent.tar.gz | 344371691 | e786aec9008a792e1fa87b2e9511f3e778ee8eb6a2eb8c9a8d3886afa8eaea1e |

All six manifest entries passed target byte-count and SHA-256 verification. Direct restricted rsync transferred 1,074,469,660 bytes in 94 seconds. Dumps were restored using `pg_restore --exit-on-error` into separate final staging databases. Frozen `COUNT(*)` results matched **all 450 business tables and all 7 Agent tables** before activation. This is row-count verification, not a claim of row-by-row content hashing.

Persistent archive included `/opt/workspacex/objects`, durable accounting, stopped Redis/MinIO data volumes and `/srv/workspacex/config`. Archive paths and link types were checked before staged extraction. Roles were restored privately; no credentials or backup payloads were committed or published.

Target original databases remain `workspacex_before_7278` and `wsx_deep_agent_before_7278`. Original persistent directories remain sibling `.before-7278` backups, including `/srv/workspacex/config.before-7278`. Final staged databases were renamed to their standard names. Scripts, manifests and private verification output remain under the root-only migration directory. Earlier `_migration_7278` pilot databases are retained for now.

## Deployment and application acceptance

- Target API, web, Agent, sandbox and sandbox-sessions are running; PostgreSQL is healthy; Redis/MinIO and existing browser runtime are up.
- Source `actions.runner.boardx-workspacex.devapp-x64.service` is disabled and inactive; target same identity is enabled and active. GitHub Runner ID 23 (`devapp-x64`) is online.
- Standard workflow [47003400071](https://github.com/boardx/workspacex/actions/runs/47003400071) was dispatched with environment `devapp`, existing tag `46992037909-1`, service `all`, `build_only=false`. Plan and deploy succeeded; build and manifest correctly skipped. Deploy job 143902281302 ran on Runner 23 and returned `SUCCEEDED`, `stage=complete`, `database=COMPLETE`, exit 0 in 9 seconds.
- Matching workflow receipt directory `/srv/workspacex/log/release-6dbfd207426d421d98d199463610efe2` was verified on the Shanghai ECS, along with its instance ID and active Runner. This proves actual future release routing, beyond an online Runner label.
- Existing browser login survived; `/projects` loaded recent projects. Research list loaded and the user's original report opened with 5 chapters, 35 sources and 16,858 characters.
- **PDF acceptance remains failed.** Retrying the original report produced a new failed job with `INVALID_FILE`; its Agent run `86b0b0c3-667c-4434-ac06-bdb7c4ff3e4f` succeeded. An earlier US-era attempt failed with `GENERATION_FAILED` / `MODEL_CALL_FAILED`. Do not call PDF fixed or assume both attempts share the same root cause. No report content was regenerated or overwritten. PDF diagnosis remains a separate application follow-up.

## Source fence and temporary authorization cleanup

Original restart policies are saved at source `/root/wsx-devapp-shanghai-7278/source-restart-policies.json`; the eight stopped containers now have restart policy `no`. Source Caddy temporarily forwards cached old-IP traffic over validated TLS to Shanghai, preserving Host and TLS server name. Original Caddy config is backed up at `/root/wsx-devapp-shanghai-7278/Caddyfile.before-cutover`. Source is retained as a backup and transition proxy, not decommissioned.

The source ephemeral transfer key and public key were removed. Target authorized_keys entry containing `wsx-7278-temporary-transfer` was removed, preserving other entries, and absence was verified. The exact temporary inbound TCP/22 rule (43.110.50.41/32, description `Temporary Devapp migration 7278 - remove after transfer`) was removed from `sg-uf6cafer7cd0giwefdxq`. Refreshed console retained only Workbench SSH 100.104.0.0/16, HTTP, HTTPS and ICMP entries. No permanent migration channel remains.

## Recovery boundary and remaining work

Shanghai is now accepting new writes. **Do not merely switch DNS back or restart US writers:** a rollback requires a new fence and reverse synchronization of current Shanghai data. Preserve private backups until the migration retention decision is made. Cloudflare ingress has passed acceptance. Keep the US transition proxy temporarily for cached former DNS answers; retire it after propagation and operational acceptance. Direct DNS-only Mac-to-Shanghai HTTPS remains unexplained, so do not disable Cloudflare proxy without retesting. This record does not authorize releasing the ECS instance.

Repository changes are operational evidence only. No application code, database schema or feature status was changed. `pnpm harness tick` previously failed due to unset COORD_GATEWAY_URL; this does not invalidate the live host and workflow checks above. No local Docker stack was created. PDF end-to-end acceptance is explicitly unresolved.

```mermaid
flowchart LR
 A[Final write fence] --> B[Backup and transfer]
 B --> C[Restore and all-table counts]
 C --> D[Shanghai activation and DNS]
 D --> E[Real release workflow]
 D --> H[Approved Cloudflare ingress verified]
 E --> F[Temporary access revoked]
 D --> G[PDF export INVALID_FILE]
 classDef tested fill:#e9d5ff,stroke:#9333ea,color:#111;
 classDef blocked fill:#fecaca,stroke:#dc2626,color:#111;
 class A,B,C,D,E,F,H tested;
 class G blocked;
```
