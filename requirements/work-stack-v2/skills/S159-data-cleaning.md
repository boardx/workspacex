# S159 Data Cleaning

Status: candidate contract draft, pending domain review.

W058 references S159. This synthetic preview applies explicitly declared per-column text trim or exact integer unit conversion. Supported conversions are meters to millimeters, seconds to milliseconds and kilograms to grams. Each cell retains its original value, proposed result, operation and disposition. Dataset and ruleset coordinates remain in the draft as supplied synthetic references.

Null remains missing. Blank text is flagged and zero retains its value. Numeric JSON values, decimal strings, padding and exponent forms do not satisfy the canonical integer conversion rule. Duplicate IDs, conflicting rules, undeclared columns and omitted cells fail the complete preview. A declared but unavailable cell must be explicit null. The candidate neither edits source rows nor establishes the authority or freshness of the supplied coordinates. The preview requires human review.

Version 0.2.0 adds a dedicated preparation component for two distinct authorized project uploads. It verifies current source versions and actual bytes, accepts only a dataset document and a ruleset document respectively, and derives their reference coordinates on the server. The prepared script still outputs a preview. Product trial admission and final source revalidation are separate integration steps.
