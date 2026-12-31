"""Devapp-only health report. No host env, records, connection strings or logs in output."""
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
BOOLEANS = {'quota', 'ownerConfigured', 'catalogGroup', 'catalogLogin', 'writerLogin',
            'catalogPolicy', 'ownerFunction', 'writerReady'}
STATES = {'not-configured', 'ok', 'permission-denied', 'login-failed', 'schema-missing', 'role-missing', 'unavailable'}
VALUES = {key: STATES for key in ('catalog', 'writer', 'application', 'pricingBasis')}
VALUES.update(provider={'bailian', 'openai', 'none'}, model={'qwen-image-3.0', 'qwen-image-3.0-pro', 'z-image-turbo', 'other'},
              imageSchedule={'empty', 'matched', 'other'})


def sanitize(row):
    if not isinstance(row, dict) or not VALUES.keys() - {'imageSchedule'} <= row.keys():
        raise ValueError('incomplete')
    for key, value in row.items():
        if key in BOOLEANS and isinstance(value, bool):
            continue
        if key not in VALUES or value not in VALUES[key]:
            raise ValueError('unexpected')
    return row


def call(args, code=None):
    return subprocess.run(args, input=code, text=True, capture_output=True,
                          timeout=50, check=True).stdout.strip()


def api_id():
    found = call(['docker', 'ps', '--no-trunc', '--filter', 'label=com.docker.compose.project=workspacex-image',
                  '--filter', 'label=com.docker.compose.service=api', '--format', '{{.ID}}'])
    if not re.fullmatch('[0-9a-f]{64}', found):
        raise ValueError('unique_running_api_required')
    return found


def check():
    cid = api_id()
    code = (HERE / 'devapp-runtime-check.mjs').read_text()
    data = call(['docker', 'exec', '-i', cid, 'node', '--import', 'tsx', '--input-type=module'], code)
    if cid != api_id():
        raise ValueError('api_changed')
    return sanitize(json.loads(data))


if __name__ == '__main__':
    try:
        print('DEVAPP_RUNTIME_CHECK', json.dumps(check(), sort_keys=True))
    except Exception:
        raise SystemExit('Devapp runtime check unavailable')
