import json
from collections import Counter, defaultdict
from pathlib import Path

folder = Path(__file__).resolve().parent
backlog = folder.parents[1]
def load(path):
    return json.loads(path.read_text())

schemas = load(folder / 'schemas.json')
gates = load(folder / 'gates.json')
roles = load(backlog / 'roles/baseline.generated.json')['roles']
assert len(roles) == 64 and len({r['engineeringId'] for r in roles}) == 64
assert len(schemas['rows']) == 200 and len({r['stableId'] for r in schemas['rows']}) == 200
versions = defaultdict(list)
for status, judgement in zip(gates['statuses'], gates['judgements'], strict=True):
    assert status['stableId'] == judgement['stableId'] and status['gates'] == judgement['gates']
    first = next((g for g in status['gates'] if g['outcome'] != 'pass'), None)
    versions[status['stableId']].append({
        'source': judgement['sourcePath'], 'digest': status['subjectVersionDigest'], 'firstGate': first,
        'report': status['evidenceReportPath'],
    })
skills = []
for row in schemas['rows']:
    sid = row['stableId']
    supported = versions[sid]
    first_gates = sorted({v['firstGate']['gate'] for v in supported if v['firstGate']})
    green = [v for v in supported if v['firstGate'] is None]
    if green:
        assert sid == 'S003' and len(green) == 1
        reason = 'HISTORICAL_COMPARATOR_TOOL_SCOPE_MISMATCH'
        result = 'BLOCKED'
    elif supported:
        best_gate = first_gates[-1]
        reasons = sorted({v['firstGate']['reasonCode'] for v in supported if v['firstGate']['gate'] == best_gate})
        reason = ', '.join(reasons)
        result = 'FAIL' if best_gate in ('G0', 'G1', 'G2') else 'BLOCKED'
    else:
        reason, result = 'NO_VERSION_GATE_RESULT', 'NOT_RUN'
    skills.append({'id': sid, 'result': result, 'reason': reason, 'schema': row['state'], 'versions': supported})
checked_roles = [
    {'id': r['engineeringId'], 'result': 'BLOCKED',
     'historicalTechnicalStatus': r['businessAssessment']['technicalStatus'],
     'blockers': r['blockers'], 'freshChat': 'NOT_RUN'}
    for r in roles
]
report = {'sourceCommit': schemas['sourceSHA'], 'roleBaselineCurrentCheck': 'FAIL_D004_SOURCE_COORDINATE_MISMATCH',
          'roleCoverage': 'Existing evidence and readiness only; zero fresh role Chat journeys',
          'counts': {'skills': Counter(r['result'] for r in skills), 'roles': Counter(r['result'] for r in checked_roles)},
          'skills': skills, 'roles': checked_roles}
print(json.dumps(report, ensure_ascii=False, indent=2))
