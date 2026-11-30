"""Private descriptors for exact installed methods. An index never grants execution."""
from __future__ import annotations

import base64
from dataclasses import dataclass
import hashlib
import json
import re
from types import MappingProxyType
from typing import Any

from .native_skill_activity import canonical_package_manifest

_MANIFEST = "references/native-methods.json"
_METHOD_ID = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*")
_SCRIPT_PATH = re.compile(r"scripts/[a-z][a-z0-9_-]{0,79}\.(?:py|mjs)")
_DIGEST = re.compile(r"[a-f0-9]{64}")


@dataclass(frozen=True)
class MountedSkillMethod:
    stable_name: str
    skill_id: str
    version_id: str
    package_sha256: str
    method_id: str
    script_path: str
    script_sha256: str


def _unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate method index property")
    return result


def _matches(pattern: re.Pattern[str], value: Any, maximum: int) -> bool:
    return isinstance(value, str) and len(value) <= maximum and pattern.fullmatch(value) is not None


def _verified_bytes(file: dict) -> bytes:
    encoded = file["contentBase64"]
    data = base64.b64decode(encoded, validate=True)
    if base64.b64encode(data).decode("ascii") != encoded or hashlib.sha256(data).hexdigest() != file["digest"]:
        raise ValueError("native method file digest mismatch")
    return data


class NativeSkillMethodIndex:
    """Index optional declarations in graph-verified mounts by exact stable name, version and method ID."""

    def __init__(self, mounted_skills: list[dict]):
        methods: dict[tuple[str, str, str], MountedSkillMethod] = {}
        for skill in mounted_skills:
            package = skill["package"]
            files = {file["path"]: file for file in package["files"]}
            if _MANIFEST not in files:
                continue
            try:
                for method in self._read(skill, files):
                    key = (method.stable_name, method.version_id, method.method_id)
                    if key in methods:
                        raise ValueError("duplicate exact native skill method")
                    methods[key] = method
            except (KeyError, TypeError, ValueError) as error:
                raise ValueError("Invalid mounted native skill method index") from error
        self._methods = MappingProxyType(methods)

    def resolve(self, stable_name: str, version_id: str, method_id: str) -> MountedSkillMethod | None:
        return self._methods.get((stable_name, version_id, method_id))

    @staticmethod
    def _read(skill: dict, files: dict[str, dict]):
        package = skill["package"]
        name, version = skill["stable_name"], package["versionId"]
        if skill.get("version_id") != version:
            raise ValueError("native method pin version mismatch")
        raw = _verified_bytes(files[_MANIFEST])
        if len(raw) > 32 * 1024:
            raise ValueError("native method index exceeds byte limit")
        manifest = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique_object)
        if (not isinstance(manifest, dict) or set(manifest) != {"version", "methods"}
                or type(manifest["version"]) is not int or manifest["version"] != 1
                or not isinstance(manifest["methods"], list) or not 1 <= len(manifest["methods"]) <= 32):
            raise ValueError("invalid native method index structure")
        package_digest = hashlib.sha256(canonical_package_manifest(package["files"]).encode()).hexdigest()
        for entry in manifest["methods"]:
            if not isinstance(entry, dict) or set(entry) != {"methodId", "scriptPath", "scriptSha256"}:
                raise ValueError("invalid native method entry structure")
            method_id, path, digest = entry["methodId"], entry["scriptPath"], entry["scriptSha256"]
            if (not _matches(_METHOD_ID, method_id, 64) or not _matches(_SCRIPT_PATH, path, 96)
                    or not _matches(_DIGEST, digest, 64) or path not in files
                    or files[path]["digest"] != digest or not _verified_bytes(files[path])):
                raise ValueError("native method script is not bound to a nonempty exact mounted file")
            yield MountedSkillMethod(name, package["skillId"], version, package_digest, method_id,
                                     f"/skills/{name}/{path}", digest)
