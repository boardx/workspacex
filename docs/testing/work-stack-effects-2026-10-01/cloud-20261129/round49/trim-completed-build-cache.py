"""Only this round's disposable webpack cache, after full build and Web Ready."""
from pathlib import Path
import json,shutil
root=Path('/workspace/workspacex');log=Path('/tmp/workspacex-r49-browser.log')
assert 'Ready in' in log.read_text(),'Web not ready; cache retained'
cache=(root/'apps/web/.next-work-stack-browser/cache').resolve();allowed=Path('/workspace/.tooling/cache/workspacex-r49-next-cache').resolve()
assert cache.is_relative_to(allowed) and (root/'apps/web/.next-work-stack-browser/BUILD_ID').is_file(),'ownership/build completion unproven'
target=cache/'webpack';assert not target.is_symlink()
files=[p for p in target.rglob('*')if p.is_file()]if target.exists()else[];size=sum(p.stat().st_size for p in files)
if target.exists():shutil.rmtree(target)
out={'stage':'full build and own Web Ready','target':str(target),'filesRemoved':len(files),'bytesRemoved':size,'scope':'own completed disposable webpack cache only; runtime files/PG/evidence retained'}
(root/'docs/testing/work-stack-effects-2026-10-01/cloud-20261129/round49/cache-trim.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out))
