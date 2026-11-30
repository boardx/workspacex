"""Private proof-to-session typed method transport. No default graph registration."""
from __future__ import annotations

import asyncio
import base64
from hashlib import sha256
import json
import re
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx

from .native_skill_method_execution import NativeMethodDispatchResult, NativeMethodInvocation
from .native_tool_authority import ToolAuthorityError
from .sandbox_backend import HttpSessionSandbox


class HttpNativeMethodProofIssuer:
    def __init__(self, binding_id: str, callback: dict, client: httpx.AsyncClient):
        self._binding_id = str(UUID(binding_id))
        self._callback = dict(callback)
        self._client = client

    async def issue(self, invocation: NativeMethodInvocation, execution_id: str, method: dict) -> str:
        try:
            callback = self._callback
            base_url = callback["base_url"].rstrip("/")
            parsed = urlsplit(base_url)
            key = callback["key"]
            if (parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password
                    or parsed.query or parsed.fragment or not isinstance(key, str) or not key):
                raise ValueError()
            body = {"orgId": callback["org_id"], "runId": callback["run_id"], "attemptId": callback["attempt_id"],
                    "leaseEpoch": callback["lease_epoch"], "toolCallId": invocation.tool_call_id,
                    "executionId": execution_id, "method": method}
            async with asyncio.timeout(5):
                async with self._client.stream(
                    "POST", f"{base_url}/internal/native-sessions/{self._binding_id}/method-proof",
                    headers={"x-deep-agent-internal-key": key, "accept-encoding": "identity"},
                    json=body, follow_redirects=False,
                ) as response:
                    if response.status_code != 200 or response.headers.get("content-encoding", "identity") != "identity":
                        raise ValueError()
                    data = bytearray()
                    async for chunk in response.aiter_raw():
                        if len(data) + len(chunk) > 8192:
                            raise ValueError()
                        data.extend(chunk)
            receipt = json.loads(data)
            proof = receipt["proof"]
            if (set(receipt) != {"proof", "sessionId", "executionId"} or receipt["sessionId"] != invocation.session_id
                    or receipt["executionId"] != execution_id or not isinstance(proof, str) or len(proof) > 4096
                    or re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}", proof) is None):
                raise ValueError()
            return proof
        except (KeyError, TypeError, ValueError, TimeoutError, httpx.HTTPError):
            raise ToolAuthorityError("Native method proof unavailable") from None


class HttpNativeMethodDispatcher:
    def __init__(self, sandbox: HttpSessionSandbox, issuer: HttpNativeMethodProofIssuer):
        self._sandbox = sandbox
        self._issuer = issuer

    async def dispatch(self, invocation: NativeMethodInvocation) -> NativeMethodDispatchResult:
        if invocation.session_id != self._sandbox.id or not 0 < len(invocation.input_bytes) <= 64 * 1024:
            raise ToolAuthorityError("Native method session or input unavailable")
        method = {
            "stableName": invocation.method.stable_name, "versionId": invocation.method.version_id,
            "methodId": invocation.method.method_id, "packageSha256": invocation.method.package_sha256,
            "scriptSha256": invocation.method.script_sha256,
        }
        input_digest = sha256(invocation.input_bytes).hexdigest()
        execution_id = str(uuid4())
        proof = await self._issuer.issue(invocation, execution_id, {**method, "inputSha256": input_digest})
        result = await asyncio.to_thread(self._sandbox.execute_bound_method, {
            **method, "executionId": execution_id, "inputBase64": base64.b64encode(invocation.input_bytes).decode("ascii"),
            "admissionProof": proof,
        })
        if (result.get("executionId") != execution_id
                or result.get("method") != {**method, "executionId": execution_id, "inputSha256": input_digest}
                or any(type(result.get(flag)) is not bool for flag in ("truncated", "timedOut", "cancelled"))
                or (result.get("exitCode") is not None and type(result["exitCode"]) is not int)
                or "exitCode" not in result):
            raise ToolAuthorityError("Native method response does not match its exact invocation")
        output = result["output"].encode("utf-8")
        complete = not any(result[flag] for flag in ("truncated", "timedOut", "cancelled"))
        return NativeMethodDispatchResult(execution_id, invocation, output, result["exitCode"], complete, proof)
