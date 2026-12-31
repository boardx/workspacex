"""Issue 8967. Fixed, separately reviewed Devapp-only dry runs and maintenance."""
import importlib.util
import json
import os
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
API = HERE.parents[2] / 'apps' / 'api'
spec = importlib.util.spec_from_file_location('probe', HERE / 'devapp-runtime-check.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)
STAGES = ('ok', 'preflight', 'reader', 'catalog', 'snapshot', 'grant', 'writer', 'provider',
          'empty', 'activation', 'audit', 'verification')
CODES = ('INVALID_CATALOG_LOGIN', 'UNSAFE_CATALOG_ROLE', 'UNSAFE_CATALOG_POLICY', 'UNSAFE_CATALOG_SESSION',
         'INVALID_CATALOG_GRANT', 'MISSING_CATALOG_EXECUTE', 'UNSAFE_CATALOG_VISIBILITY',
         'CATALOG_QUERY_FAILED', 'CATALOG_ROLLBACK_FAILED')


def inputs(env):
    action, expected = env['RUNTIME_ACTION'], env.get('RUNTIME_EXPECTED', '')
    actor, run, head = env['GITHUB_ACTOR'], env['GITHUB_RUN_ID'], env['GITHUB_SHA']
    if (env['RUNNER_NAME'] != 'devapp-x64' or env['GITHUB_REPOSITORY'] != 'boardx/workspacex' or env['GITHUB_EVENT_NAME'] != 'workflow_dispatch'
            or actor != env['GITHUB_TRIGGERING_ACTOR'] or not re.fullmatch('[a-zA-Z0-9-]{1,39}', actor)
            or not re.fullmatch('[0-9]+', run) or not re.fullmatch('[0-9a-f]{40}', head)
            or not re.fullmatch('(catalog|prices)-(dry-run|apply)', action)
            or not re.fullmatch('[0-9a-f]{64}' if action.endswith('-apply') else '', expected)):
        raise ValueError('invalid_dispatch')
    return dict(action=action, expected=expected, actor=actor, run=run, codeSha=head)


def receipt(data):
    if (not isinstance(data, dict) or data.get('status') not in STAGES
            or type(data.get('committed')) is not bool):
        raise ValueError('unexpected_result')
    for key, value in data.items():
        if key in ('committed', 'directoryReadable', 'priceVerified', 'auditVerified', 'permissionDenied'):
            if type(value) is bool:
                continue
        elif key == 'snapshot' and re.fullmatch('[0-9a-f]{64}', value):
            continue
        elif key == 'catalogError' and value in CODES:
            continue
        elif key == 'status':
            continue
        raise ValueError('unrecognized_output')
    return data


def run():
    global phase
    phase = 'dispatch'
    args = inputs(os.environ)
    phase = 'api-container'
    cid = probe.api_id()
    phase = 'source-label'
    revision = probe.call(['docker', 'inspect', '--format',
                           '{{index .Config.Labels "org.opencontainers.image.revision"}}', cid])
    phase = 'marker'
    url = 'https://devapp.boardx.us/.well-known/workspacex-deployment'
    # Follow the deployment host's canonical public marker check. No redirect or proxy.
    marker = probe.call(['/usr/bin/curl', '--disable', '--noproxy', '*', '--fail', '--silent',
                         '--max-time', '10', '--max-filesize', '65536', '--write-out', '\n%{http_code}', url])
    body, _, status = marker.rpartition('\n')
    if status != '200' or not re.fullmatch('[0-9a-f]{40}', revision) or json.loads(body).get('deploymentMarker') != revision:
        raise ValueError('deployment_mismatch')
    phase = 'checkout'
    args.update(source=revision, container=cid, sql=(API / 'provisioning/platform-org-catalog.sql').read_text())
    script = ('const maintenanceInput = ' + json.dumps(args) + ';\n' +
              (API / 'scripts/provision-platform-org-catalog.mjs').read_text() + '\n' +
              (HERE / 'devapp-runtime-maintenance.mjs').read_text())
    command = ['docker', 'exec', '-i', cid, 'node', '--import', 'tsx', '--input-type=module']
    phase = 'run'
    result = probe.subprocess.run(command, input=script, text=True, capture_output=True, timeout=80)
    phase = 'receipt'
    if not result.stdout.strip():
        phase = 'node'
        for message in ('SyntaxError', 'ReferenceError', 'ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED',
                        'TypeError', 'ERR_UNSUPPORTED', 'does not provide an export named', 'ERR_UNKNOWN_FILE_EXTENSION'):
            if message in result.stderr:
                phase = 'node-' + message
                break
    data = receipt(json.loads(result.stdout))
    print('DEVAPP_RUNTIME_RECEIPT', json.dumps(data, sort_keys=True))
    if (result.returncode or data['status'] != 'ok' or cid != probe.api_id()
            or data['committed'] != args['action'].endswith('-apply') or 'snapshot' not in data):
        raise SystemExit(1)


if __name__ == '__main__':
    try:
        run()
    except Exception:
        raise SystemExit('Devapp maintenance unavailable at ' + phase)
