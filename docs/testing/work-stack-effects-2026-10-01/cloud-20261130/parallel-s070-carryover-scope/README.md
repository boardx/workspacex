# S070 1.1.0 synthetic carryover preflight

A new immutable starter pack implements the carryover portion of S070 P5 / E6. It computes load using active remaining person-days, reports deprioritized carryover separately, flags repeated underestimation for splitting, and refuses carryover without a reason. The limit comparison only covers carryover. It makes no assertion about total Sprint load, team estimates or commitment.

The exact starter pack ran through the local Skill script engine for boundary, overflow and refusal cases. The current S070 1.0.1 project-source and worker path was also checked. Browser, official W030 runtime, isolated deployment, team authority and formal qualification remain outside the run.
