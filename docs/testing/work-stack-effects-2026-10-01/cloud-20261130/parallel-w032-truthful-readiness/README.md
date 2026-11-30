# W032 unconfigured runtime must fail before scope approval

The W032 graph was registered with correct stage and frozen Skill metadata, but all of its generic stages returned metadata as their successful work. That allowed an unavailable roadmap review to reach a success-shaped output. The existing roadmap graph now reports content unavailable before soliciting scope approval and refuses each unconfigured stage. Workflow definitions and allowlists retain their historical contract.

The component run exercises the actual graph, the real runner's failure event/status with in-memory ports, and adjacent product definitions and W030 guard. It checks that no gate opens, no output is saved, the lease is released and the scope failure is classified as `content_not_configured`. Independent formal work still requires a real current approved roadmap and linked S068 evidence, the S069 replan executor and original owner/publish checks. No browser or remote dependency was exercised.
