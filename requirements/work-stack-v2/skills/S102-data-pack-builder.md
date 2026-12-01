# S102 Data Pack Builder

Status: candidate contract draft, pending domain review.

The [original specification](../../work-stack-v1/skills/S102-data-pack-builder.md) defines the professional scope. Version 0.1.0 implements this narrower synthetic path.

Build a review manifest from exact synthetic source references. Verify requested versions, byte lengths and SHA-256 digests. Leave absent optional evidence unknown. Missing required evidence or an exceeded byte budget blocks the manifest. The output contains evidence findings and omits source bytes. It does not publish or send a pack.
