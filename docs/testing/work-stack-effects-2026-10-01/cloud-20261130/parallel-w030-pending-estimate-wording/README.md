# W030 pending estimate details at review and readback

The existing review drawer and saved-plan viewer both show the plan's Markdown. The pending section now includes the approved source requirement wording beside its ID, using the exact PRD already bound at intake and keeping the item outside the capacity plan. This wording is frozen in the proposal. Historical proposals that store only IDs keep rendering those IDs without resolving new text from a later PRD.

The focused controlled graph test checks the wording in the actual review preview and in the bytes opened from temporary artifact storage after publication. Component coverage also checks the older shape. The existing authorization, Synthetic plan-only restriction and no-board decision are unchanged by the code. Browser, real team estimation and formal W030 acceptance were outside this test run.
