# W029 G4 approved target provenance

W029's PRD review and pre-publication contract checks now re-read the selected target receipt and its exact S065 map. When G2 selected a concrete target, G4's review snapshot includes both source digests and the preview includes the accepted target. Older generic receipts without a concrete target keep the historical snapshot shape.

The focused component test compares the exact sources, rejects map changes before G4 sign-off and publication, rejects changes to the G2 reviewer receipt after G4 approval, and allows publication with the original reviewed sources. It exercises the actual graph against synthetic stores and an effect test double. No Chromium, formal evaluation or Sprint execution was run.
