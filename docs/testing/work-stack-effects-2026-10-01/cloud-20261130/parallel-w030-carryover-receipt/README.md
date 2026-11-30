# W030 current S070 carryover pressure receipt reader

The internal reader opens an existing synthetic trial with normal caller/project context. It checks actor ownership, the exact installed version, current source permission and bytes, artifact path/size/digest, and expected S070 content. It returns only carryover-only pressure and exact source and receipt references. It does not return team authority or provide full Sprint load assurance.

The focused component test starts with bytes saved by the actual restricted trial worker from an offline S070 script, then uses in-memory ports to exercise normal readback, wrong project/actor/version/digest, changed output with matching hash, and source staleness. This is a helper available to the existing controlled graph; it does not yet inject its ports or consume the optional evidence from the W030 member UI. No board operations, independent qualification or browser were exercised.
