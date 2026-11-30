#!/usr/bin/env bash
set -euo pipefail
python - <<'PY'
import hashlib, json, urllib.request
sources = [
    ('wshobson/agents', 'c96b5f6552dba32e4492307493ee613581430715', 'plugins/review-agent-governance/README.md'),
    ('wshobson/agents', 'c96b5f6552dba32e4492307493ee613581430715', 'plugins/review-agent-governance/.claude-plugin/plugin.json'),
    ('wshobson/agents', 'c96b5f6552dba32e4492307493ee613581430715', 'LICENSE'),
    ('anthropics/skills', 'e4bb5d960d87126ff3b3a8af1a104b7db67560ba', 'skills/skill-creator/SKILL.md'),
    ('anthropics/skills', 'e4bb5d960d87126ff3b3a8af1a104b7db67560ba', 'skills/skill-creator/LICENSE.txt'),
]
rows=[]
for repo, rev, path in sources:
    url=f'https://raw.githubusercontent.com/{repo}/{rev}/{path}'
    with urllib.request.urlopen(url,timeout=12) as response:
        data=response.read(256 * 1024 + 1)
        if len(data)>256*1024: raise ValueError('content exceeds source verification limit')
        result={'repo':repo,'commit':rev,'path':path,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'httpStatus':response.status}
    if path.endswith('plugin.json'): result['declaredLicense']=json.loads(data)['license']
    if path.endswith(('LICENSE','LICENSE.txt')): result['licenseHeading']=next(line.strip() for line in data.decode().splitlines() if line.strip())
    rows.append(result)
print(json.dumps(rows, indent=2))
PY
