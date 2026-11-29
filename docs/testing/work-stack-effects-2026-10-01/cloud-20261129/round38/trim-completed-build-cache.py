"""Local R38 capacity maintenance after a complete build; no application or isolation changes."""
from pathlib import Path
import json,shutil,sys
root=Path('/workspace/workspacex');log=Path('/tmp/workspacex-r38-browser.log')
if 'Ready in' not in log.read_text():
 print('Web not ready; cache retained');sys.exit(2)
cache=(root/'apps/web/.next-work-stack-browser/cache').resolve();allowed=Path('/workspace/.tooling/cache/workspacex-r38-next-cache').resolve()
if not cache.is_relative_to(allowed) or not (root/'apps/web/.next-work-stack-browser/BUILD_ID').is_file():raise RuntimeError('R38 build cache ownership/completion not established')
target=cache/'webpack';files=[p for p in target.rglob('*') if p.is_file()] if target.exists() else [];size=sum(p.stat().st_size for p in files)
if target.exists():shutil.rmtree(target)
out={'stage':'full build completed, Web Ready observed','target':str(target),'filesRemoved':len(files),'logicalBytesRemoved':size,'scope':'only disposable webpack cache; emitted runtime files, isolation services/data and test evidence retained'}
(root/'docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round38/cache-trim.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
