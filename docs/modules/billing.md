# 支付与订阅

购买渠道开关、环境配置和 devapp 激活流程。

## Payment purchase channels

`BILLING_WECHAT_ENABLED` and `BILLING_STRIPE_ENABLED` independently control the
providers returned by `/billing/config`. The billing UI displays only returned
channels. Disabled channels reject new purchase requests; configured credentials
remain available for existing payment notifications and Stripe renewal callbacks.
Existing subscribers retain their management link, including cancellation, even
when new Stripe purchases are disabled.

| Environment | BILLING_WECHAT_ENABLED | BILLING_STRIPE_ENABLED | Credentials |
| --- | --- | --- | --- |
| CN | true | false | Production WeChat; retain existing Stripe callback configuration |
| US | false | true | Production Stripe |
| devapp | true | true | Test Stripe resources and the dedicated development WeChat configuration |

Both credentials and an enabled switch are required to advertise a channel.
Unset or empty switches preserve the previous credential-based behavior for
compatibility. `true`/`1` enable a channel; `false`/`0` and invalid nonempty values
disable it. Values are trimmed and case insensitive. Both switches are read once
at API startup; persist them in the environment's deployment configuration and
recreate the API container to apply environment changes. Restarting a Docker
container alone does not replace its environment. Do not remove provider keys to
hide a purchase channel: that would also disable outstanding payment callbacks.

Do not assume a local test key proves the deployed environment is in test mode.
Verify the running credential mode, matching payment-link/webhook resources,
public channel response and service health. Retain a private configuration backup
and the exact running image identity for rollback.

## Devapp billing activation

Target: `https://devapp.boardx.us`. Run the local commands from the repository root with Node 22+, Python 3 on macOS or Linux, and an authenticated GitHub CLI. The commands below prepare and activate real provider resources when executed. Keep the source `.env.local`, generated payload and preparation state private; never print them or attach them to an issue.

### Prepare Stripe independently

The existing Stripe secret key and reference payment link in `.env.local` are inputs. Preparation reads the reference price and quantity, creates or reuses resources tagged `application=workspacex,target=devapp,config_version=1`, and stages the owned link inactive and webhook disabled. It does not repoint the reference link or webhook. Stripe preparation state includes the webhook signing secret, which Stripe returns only when creating the webhook; retain the protected state file for retries.

```bash
node scripts/billing/prepare-runtime.mjs --check --providers stripe --env .env.local
node scripts/billing/prepare-runtime.mjs --prepare-stripe --providers stripe --env .env.local --output .harness/state/.cache/billing/devapp-stripe.json
```

Preparation uses a persistent `0600` `prepare.lock` inode with an OS advisory lock held by an isolated Python 3 child. Concurrent preparation fails immediately. Normal completion closes the lifetime pipe and waits for the child; a terminated owner also closes the pipe, so the OS lock releases without deleting the file. Retain the lock file when retrying.

The first command reports readiness without creating resources. The second writes a `0600` payload and protected retry state under `.harness/state/.cache/billing/`. A Stripe-only payload can be installed independently; the root helper preserves any previously installed WeChat configuration.

Stripe's [payment link creation API](https://docs.stripe.com/api/payment-link/create) does not accept `active=false`; its [webhook creation API](https://docs.stripe.com/api/webhook_endpoints/create) does not accept `disabled=true`. New objects therefore have an unavoidable active interval between creation and the immediate staging update. Keep the new link private until configuration completes. A crash or connection loss during that interval can require an operator to inspect and disable the owned objects before retrying; staging cannot guarantee that creation is inactive atomically.

### Deliver through the protected environment

After the changes are merged, install the updated trusted scripts before configuring billing. The API deployment must also include the compatibility migration. If the API deployment stops at the trusted-copy drift check, finish the installer first and rerun that failed deployment. Use the existing GitHub environment `devapp-trusted-scripts` and store the payload as its secret through stdin:

```bash
gh secret set DEVAPP_BILLING_CONFIG_JSON --env devapp-trusted-scripts < .harness/state/.cache/billing/devapp-stripe.json
gh workflow run devapp-install-trusted-scripts.yml --ref main
```

Approve the installer in GitHub and wait for its successful completion. Confirm the matching API deployment and migration have completed before dispatching billing configuration. To find and watch the runs:

```bash
gh run list --workflow devapp-install-trusted-scripts.yml --branch main --limit 5
# Use the installer run ID shown above.
gh run watch INSTALLER_RUN_ID --exit-status
gh workflow run devapp-configure-billing.yml --ref main
gh run list --workflow devapp-configure-billing.yml --branch main --limit 5
# Use the configuration run ID shown above, and approve the protected environment.
gh run watch CONFIGURATION_RUN_ID --exit-status
```

Both workflows share the deployment mutex. The configuration workflow checks that its immutable revision is still current main and matches the installed trusted scripts; if main advances while approval is pending, dispatch again against current main. If trusted script hashes changed, run the trusted installer again first.

The privileged operation accepts only the fixed devapp JSON envelope over stdin. It writes root-owned `0600` `/etc/workspacex-billing/billing.env` and `/etc/systemd/system/workspacex-api.service.d/90-billing.conf`; it preserves `/opt/workspacex/deploy.env`. It restarts `workspacex-api.service`, verifies its new invocation and actual process environment, and requires three stable trustworthy health samples with the requested providers. Failed writes, restart, or readiness restore the previous files and restart the prior configuration. Recovery failure still requires operator inspection.

Only after runtime readiness does the workflow verify the owned Stripe resources, enable the webhook first, and activate the payment link second. If either activation call fails, it attempts both compensating updates: disable the link and disable the webhook. A failed compensating update requires operator inspection. A failure during this final provider step leaves the runtime configured; investigate the failed run and retry the workflow after resolving the cause.

Verify public availability without credentials:

```bash
curl --fail --silent --show-error https://devapp.boardx.us/api/billing/config
```

Expect `enabledProviders` to contain `stripe`. This confirms runtime availability, not a completed payment. A customer checkout and signed webhook that update the intended user's subscription are the separate end-to-end acceptance check. Stripe subscriptions do not add recharge credits.

### Add WeChat using the reference compatibility behavior

Supply these mandatory `.env.local` fields: `WECHAT_PAY_APP_ID`, `WECHAT_PAY_MCH_ID`, `WECHAT_PAY_API_V3_KEY`, `WECHAT_PAY_MCH_SERIAL_NO`, and `WECHAT_PAY_PRIVATE_KEY` (or `WECHAT_PAY_PRIVATE_KEY_PATH`). The merchant private key signs outbound requests. Paths are resolved locally; the payload contains PEM contents and never arbitrary server file paths. The tool pins the notification URL to `https://devapp.boardx.us/api/billing/webhooks/wechat`.

WeChat can be enabled when both platform verification fields are absent, matching `boardx-backend`, where callback RSA verification is commented out. This compatibility behavior requires no flag. Callback AES-GCM decryption and merchant, amount, and idempotency checks remain enforced. Without platform trust, callback RSA signatures are not verified.

To enable callback RSA verification, provide both `WECHAT_PAY_PLATFORM_PUBLIC_KEY` (or `WECHAT_PAY_PLATFORM_PUBLIC_KEY_PATH`) and its matching `WECHAT_PAY_PLATFORM_KEY_ID`. A partial or malformed pair fails validation instead of falling back to compatibility. Obtain the platform public key and matching `PUB_KEY_ID_...` from the merchant platform; the merchant signing public key cannot replace it. Omitted fields preserve any previously installed valid verification pair.

```bash
node scripts/billing/prepare-runtime.mjs --check --providers wechat --env .env.local
```

After the check passes, prepare both providers using the retained Stripe state, update the protected secret, and repeat the protected workflow sequence:

```bash
node scripts/billing/prepare-runtime.mjs --prepare-stripe --providers stripe,wechat --env .env.local --output .harness/state/.cache/billing/devapp-billing.json
gh secret set DEVAPP_BILLING_CONFIG_JSON --env devapp-trusted-scripts < .harness/state/.cache/billing/devapp-billing.json
```

Preparing both providers stages the owned Stripe resources again; finish the workflow sequence to restore their active state. Public configuration must then contain both `wechat` and `stripe`. Merchant approval and an actual payment notification that credits the intended user remain the end-to-end acceptance check.
