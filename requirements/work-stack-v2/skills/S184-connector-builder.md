# S184 Connector Builder

Status: candidate contract draft, pending domain review.

This bounded synthetic slice covers only static input and output contract documentation. It checks explicit field mappings and carries the source and destination evidence labels. It distinguishes missing required inputs, omitted optional fields, undeclared sources, unknown types, mismatched types and missing evidence. Duplicate field names, duplicate destination mappings and undeclared destinations reject the draft.

The candidate neither constructs nor configures a connector. The input has no endpoint, credential, access grant, executable transformation or network instruction. The output is reserved for human review.

Version 0.2.0 accepts only the exact version and digest of a current authorized synthetic static contract. The preparer verifies stored bytes and schema, and the draft preserves its project and artifact coordinates. Source documents containing endpoint, credential or execution fields are outside the accepted schema. Product trial registration and final source revalidation remain separate.
