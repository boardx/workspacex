# S045 Brand Review

Status: candidate contract draft, pending domain review.

S045 owns brand consistency checks. W010 consumes S045 before publication. S014 independently checks the same document version for document-review criteria. The workflow retains approval and publication.

## Candidate 0.1.0

The candidate accepts bounded synthetic en-US content with an exact UTF-8 digest, artifact version identifier, and a versioned terminology guide for the selected channel. One token has one required-or-avoid rule. Duplicate rule IDs, conflicting token rules, mismatched channel, and mismatched content digest fail the trial. Whole ASCII terminology tokens are compared case-insensitively, including hyphenated compounds. Findings retain the first verbatim match and UTF-16 offsets. Missing required terms and present prohibited terms request revision. Both aligned and revision-requested outcomes require human review.

The candidate does not verify project access or source provenance, assess tone and visuals, support international terminology rules, or authorize publication. Broader acceptance needs versioned standards, source authorization and independent qualification evidence.
