# Handoff — Shanghai runtime live, US relay retained

Read progress.md for host identities, verified workflow, frozen backup digests and recovery boundaries. Earlier preparation-only statements are superseded by this cutover record.

Shanghai ECS i-uf6exzsj741k1awvv9n0 (139.224.203.83) is the authoritative application/database host. DNS was initially moved there, but Mac direct HTTPS repeatedly reset. A was restored to 43.110.50.41 for its existing TLS-verified reverse proxy to Shanghai; US writers remain stopped. Cloudflare proxy approval is pending. Do not claim direct ingress migration is complete or release US. Current tag 46992037909-1. Final databases and persistent files are active, all 450+7 frozen table counts matched. Public TLS/health and existing browser project/report reads passed. Standard image-release run 47003400071 deployed successfully on Shanghai, with receipt checked locally on that ECS.

US application writers and Runner are stopped/disabled; container restart policies are fenced. US Caddy is a transition proxy to Shanghai. Do not restart US writers or point DNS back without a new write fence and reverse synchronization: Shanghai now contains newer writes.

All temporary transfer keys and the exact source-only TCP22 security group rule have been revoked and verified. The existing approved image-pull role remains attached. Do not remove unrelated security rules.

Private source/target backup bundles remain under /root/wsx-devapp-shanghai-7278. Original target databases are *_before_7278; persistent directories have .before-7278 siblings. Pilot databases are retained. These contain sensitive user data/credentials; never commit their payloads or print env files. The previous local private baseline dump /tmp/wsx-7278-transfer/workspacex.dump is redundant but has not been removed in this record.

PDF is NOT fixed: original report retry failed INVALID_FILE despite Agent run 86b0b0c3-667c-4434-ac06-bdb7c4ff3e4f succeeding. Prior US attempt had MODEL_CALL_FAILED. Diagnose generated artifact validation and publication provenance separately; do not regenerate report content or treat healthy containers as successful PDF delivery.

Same worktree, branch codex/devapp-shanghai-migration; no local Docker stack. Native Chrome CUA works; browser terminal is canvas, use screenshots after commands. User activity can change focus; refresh AX before retries. Cloudflare login complete; user approval to try Cloudflare HTTPS proxy ingress is pending. CUA completion summary was submitted after the final host checks.
