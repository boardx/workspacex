# S185 Automation Design

Status: candidate contract draft, pending domain review.

D014 and D018 reference S185. The original Automation Design contract supports this bounded synthetic governance outline for proposed process steps. It records the owner-role label, explicitly distinguishes draft preparation from a proposed external effect, and identifies where a human decision reference is required. It flags missing evidence, mismatched proposal revisions and an apparent owner-reviewer role conflict.

Decision references are declared fixture material. They do not establish approval or permission. The output is an outline for human review. This candidate does not create, schedule or execute an automation, grant access, or describe authority for any real effect.

Version 0.2.0 derives the proposal digest from the stored, authorized synthetic outline. It reads separate current decision-reference documents from the same project and checks their exact bytes and versions. Unreferenced or duplicate decision documents are rejected. Missing decisions and decision references to earlier proposals remain explicit blockers. This slice verifies provenance only. It does not establish human approval or create an automation.
