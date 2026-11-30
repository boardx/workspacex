"""Validate typed handoffs against the consumer's server-pinned Work Skill manifest."""
from __future__ import annotations

from calendar import monthrange
from hashlib import sha256
import json
import re

from jsonschema import Draft7Validator, FormatChecker
from referencing import Registry

from .native_skill_activity import canonical_package_manifest

_MAX_SCHEMA_BYTES = 16 * 1024
_DRAFT7 = frozenset({"http://json-schema.org/draft-07/schema#", "https://json-schema.org/draft-07/schema#"})
_SCALAR_FIELDS = frozenset({
    "type", "required", "minProperties", "maxProperties", "minLength", "maxLength", "minItems", "maxItems",
    "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "const", "enum", "title", "description",
})
_SCHEMA_FIELDS = frozenset({"additionalProperties", "additionalItems", "not"})
_ALTERNATIVES = frozenset({"allOf", "anyOf", "oneOf"})
# One anchored character class and one bounded repeat. Avoid nested regexes and backreferences.
_LINEAR_PATTERN = re.compile(r"\^\[[A-Za-z0-9_+.:@ /\-]{1,80}\]\{[0-9]{1,3}(?:,[0-9]{1,3})?\}\$")


_FORMAT_CHECKER = FormatChecker()
_ISO_CALENDAR_DATE = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")


@_FORMAT_CHECKER.checks("date")
def _valid_iso_calendar_date(value: object) -> bool:
    # Match the API Work Skill validator, including proleptic year 0000.
    # Schema type validation separately handles values that are not strings.
    if not isinstance(value, str):
        return True
    parsed = _ISO_CALENDAR_DATE.fullmatch(value)
    if not parsed:
        return False
    year, month, day = map(int, parsed.groups())
    return 1 <= month <= 12 and 1 <= day <= monthrange(year, month)[1]


def _supported_inline_schema(schema: dict) -> bool:
    remaining = [(schema, 0)]
    visited = 0
    while remaining:
        node, depth = remaining.pop()
        visited += 1
        if depth > 16 or visited > 256:
            return False
        if isinstance(node, bool):
            continue
        if not isinstance(node, dict):
            return False
        for key, value in node.items():
            if key in _SCALAR_FIELDS:
                continue
            if key in _SCHEMA_FIELDS:
                remaining.append((value, depth + 1))
            elif key == "properties" and isinstance(value, dict):
                remaining.extend((child, depth + 1) for child in value.values())
            elif key in _ALTERNATIVES or key == "items":
                if isinstance(value, list) and len(value) <= 8:
                    remaining.extend((child, depth + 1) for child in value)
                elif key == "items" and isinstance(value, (dict, bool)):
                    remaining.append((value, depth + 1))
                else:
                    return False
            elif key == "$schema" and depth == 0 and isinstance(value, str) and value in _DRAFT7:
                continue
            elif key == "pattern" and isinstance(value, str) and _LINEAR_PATTERN.fullmatch(value):
                re.compile(value)
            elif key == "format" and value in ("date-time", "date", "uuid") and value in _FORMAT_CHECKER.checkers:
                continue
            else:
                return False
    return True


def read_handoff_input_contract(skill: dict) -> tuple[bool, dict | None, str | None]:
    """Resolve the same exact mounted contract for discovery and execution."""
    if "handoff_input_contract" not in skill:
        return "package" not in skill, None, None
    try:
        contract = skill["handoff_input_contract"]
        package = skill["package"]
        files = package["files"]
        if (package["versionId"] != skill["version_id"] or contract["version_id"] != skill["version_id"]
                or not package["skillId"] or contract["skill_id"] != package["skillId"]
                or not all(re.fullmatch(r"[a-f0-9]{64}", file["digest"]) for file in files)
                or contract["package_sha256"] != sha256(canonical_package_manifest(files).encode("utf-8")).hexdigest()):
            return False, None, None
        markdown = [file for file in files if file["path"] == "SKILL.md"]
        markdown_hash = sha256(skill["content"].encode("utf-8")).hexdigest()
        if len(markdown) != 1 or markdown[0]["digest"] != markdown_hash:
            return False, None, None
        if contract.get("status") == "undeclared":
            return True, None, None
        if contract.get("status") != "declared" or contract["markdown_sha256"] != markdown_hash:
            return False, None, None
        schema_bytes = contract["schema_json"].encode("utf-8")
        schema_digest = sha256(schema_bytes).hexdigest()
        if len(schema_bytes) > _MAX_SCHEMA_BYTES or schema_digest != contract["schema_sha256"]:
            return False, None, None
        schema = json.loads(schema_bytes)
        if not isinstance(schema, dict) or schema.get("type") != "object" or not _supported_inline_schema(schema):
            return False, None, None
        Draft7Validator.check_schema(schema)
        return True, schema, schema_digest
    except Exception:
        return False, None, None


def validate_handoff_input(skill: dict, data: dict | None) -> tuple[bool, str | None]:
    allowed, schema, digest = read_handoff_input_contract(skill)
    if schema is None:
        return allowed, None
    if not Draft7Validator(schema, format_checker=_FORMAT_CHECKER, registry=Registry()).is_valid(data):
        return False, None
    return True, digest


def describe_handoff_shape(schema: dict | bool) -> dict | bool:
    """Project structural fields for planning, excluding authored prose and example values."""
    if not isinstance(schema, dict):
        return schema
    shape = {key: schema[key] for key in ("type", "required") if key in schema}
    if "properties" in schema:
        shape["properties"] = {name: describe_handoff_shape(child) for name, child in schema["properties"].items()}
    for key in ("oneOf", "anyOf", "allOf", "items"):
        if key in schema:
            value = schema[key]
            shape[key] = [describe_handoff_shape(child) for child in value] if isinstance(value, list) else describe_handoff_shape(value)
    if isinstance(schema.get("additionalProperties"), bool):
        shape["additionalProperties"] = schema["additionalProperties"]
    return shape
