import base64
import copy
import hashlib
import json

import pytest

from deep_agent_service.native_skill_activity import canonical_package_manifest
from deep_agent_service.native_skill_method_index import MountedSkillMethod, NativeSkillMethodIndex

MANIFEST = "references/native-methods.json"
SCRIPT = "scripts/report.py"


def packaged_file(path, content):
    return {
        "path": path, "contentBase64": base64.b64encode(content).decode(),
        "mediaType": "text/plain", "digest": hashlib.sha256(content).hexdigest(),
    }


def pin():
    script = packaged_file(SCRIPT, b"print('synthetic result')\n")
    declaration = {"version": 1, "methods": [
        {"methodId": "make-report", "scriptPath": SCRIPT, "scriptSha256": script["digest"]},
    ]}
    markdown = packaged_file("SKILL.md", b"---\nname: report\ndescription: Synthetic reports\n---\n")
    return {"stable_name": "report", "version_id": "exact-v1", "package": {
        "skillId": "report-id", "versionId": "exact-v1",
        "files": [markdown, script, packaged_file(MANIFEST, json.dumps(declaration).encode())],
    }}


def replace_manifest(candidate, transform):
    files = candidate["package"]["files"]
    data = json.loads(base64.b64decode(files[2]["contentBase64"]))
    transform(data)
    files[2] = packaged_file(MANIFEST, json.dumps(data).encode())


def test_exact_package_descriptor_is_immutable_and_only_resolves_its_own_tuple():
    installed = pin()
    methods = NativeSkillMethodIndex([installed])
    expected_package = hashlib.sha256(canonical_package_manifest(installed["package"]["files"]).encode()).hexdigest()
    assert methods.resolve("report", "exact-v1", "make-report") == MountedSkillMethod(
        "report", "report-id", "exact-v1", expected_package, "make-report",
        "/skills/report/scripts/report.py", installed["package"]["files"][1]["digest"],
    )
    assert methods.resolve("report", "exact-v2", "make-report") is None
    assert methods.resolve("not-report", "exact-v1", "make-report") is None
    assert methods.resolve("report", "exact-v1", "make_report") is None
    assert NativeSkillMethodIndex([]).resolve("report", "exact-v1", "make-report") is None


@pytest.mark.parametrize("change", [
    lambda data: data["methods"].append(copy.deepcopy(data["methods"][0])),
    lambda data: data["methods"][0].update(methodId="Make-Report"),
    lambda data: data["methods"][0].update(scriptPath="scripts/../report.py"),
    lambda data: data["methods"][0].update(scriptSha256="0" * 64),
    lambda data: data["methods"][0].update(command="invented"),
    lambda data: data.update(version=True),
])
def test_malformed_or_ambiguous_descriptors_cannot_enter_the_index(change):
    candidate = pin()
    replace_manifest(candidate, change)
    with pytest.raises(ValueError, match="Invalid mounted native skill method index"):
        NativeSkillMethodIndex([candidate])


def test_script_and_index_bytes_are_verified_and_version_must_match():
    for index in (1, 2):
        candidate = pin()
        candidate["package"]["files"][index]["contentBase64"] = base64.b64encode(b"changed").decode()
        with pytest.raises(ValueError, match="Invalid mounted native skill method index"):
            NativeSkillMethodIndex([candidate])
    candidate = pin()
    candidate["version_id"] = "wrong-version"
    with pytest.raises(ValueError, match="Invalid mounted native skill method index"):
        NativeSkillMethodIndex([candidate])
