// Adapted from boardx/aidt, web/academyData.ts
const HISTORY_MILESTONES = [
  {
    id: "era-1969",
    year: "1969",
    title: {
      zh: "\u4EBA\u5DE5\u79D1\u5B66\uFF1A\u8BBE\u8BA1\u4F5C\u4E3A\u4E00\u79CD\u601D\u7EF4\u65B9\u5F0F",
      en: "The Sciences of the Artificial"
    },
    figure: {
      zh: "\u8D6B\u4F2F\u7279\xB7\u897F\u8499 (Herbert A. Simon)",
      en: "Herbert A. Simon (Nobel Laureate)"
    },
    summary: {
      zh: "\u8BFA\u8D1D\u5C14\u7ECF\u6D4E\u5B66\u5956\u5F97\u4E3B\u8D6B\u4F2F\u7279\xB7\u897F\u8499\u5728\u300A\u4EBA\u5DE5\u79D1\u5B66\u300B\u4E2D\u9996\u6B21\u63D0\u51FA\uFF1A\u201C\u51E1\u662F\u5C06\u73B0\u6709\u60C5\u5883\u8F6C\u5316\u4E3A\u7406\u60F3\u60C5\u5883\u7684\u884C\u52A8\u65B9\u6848\uFF0C\u7686\u4E3A\u8BBE\u8BA1\u3002\u201D\u4ED6\u5C06\u8BBE\u8BA1\u4ECE\u5355\u7EAF\u7684\u9020\u578B\u5DE5\u827A\u63D0\u5347\u4E3A\u4E00\u79CD\u666E\u9002\u7684\u8BA4\u77E5\u4E0E\u95EE\u9898\u6C42\u89E3\u8303\u5F0F\u3002",
      en: "In The Sciences of the Artificial, Nobel laureate Herbert Simon declared that everyone designs who devises courses of action aimed at changing existing situations into preferred ones\u2014elevating design from craft into a universal mode of inquiry."
    },
    impact: {
      zh: "\u786E\u7ACB\u4E86\u201C\u5FEB\u901F\u539F\u578B + \u8FED\u4EE3\u89C2\u5BDF\u201D\u7684\u79D1\u5B66\u65B9\u6CD5\u8BBA\u96CF\u5F62\uFF0C\u4E3A\u8DE8\u5B66\u79D1\u8BBE\u8BA1\u7814\u7A76\u5960\u57FA\u3002",
      en: "Established rapid prototyping and iterative observation as rigorous problem-solving methods across disciplines."
    },
    quote: {
      zh: "\u201C\u51E1\u662F\u5C06\u73B0\u6709\u60C5\u5883\u8F6C\u5316\u4E3A\u7406\u60F3\u60C5\u5883\u7684\u884C\u52A8\u65B9\u6848\uFF0C\u7686\u4E3A\u8BBE\u8BA1\u3002\u201D\u2014\u2014\u8D6B\u4F2F\u7279\xB7\u897F\u8499\u300A\u4EBA\u5DE5\u79D1\u5B66\u300B",
      en: "\u201CEveryone designs who devises courses of action aimed at changing existing situations into preferred ones.\u201D \u2014 Herbert A. Simon"
    },
    whyNow: {
      zh: "\u5728\u4ECA\u5929\u7684\u5DE5\u4F5C\u574A\u91CC\uFF0C\u5B83\u63D0\u9192\u6BCF\u4E2A\u975E\u8BBE\u8BA1\u4E13\u4E1A\u7684\u53C2\u4E0E\u8005\uFF1A\u4F60\u4E0D\u5FC5\u4F1A\u753B\u753B\uFF0C\u53EA\u8981\u4F60\u5728\u6539\u5199\u4E00\u6BB5\u7CDF\u7CD5\u7684\u4F53\u9A8C\uFF0C\u4F60\u5C31\u5728\u505A\u8BBE\u8BA1\u3002",
      en: "In today\u2019s studio, Simon\u2019s insight liberates non-designers: you do not need to sketch like an artist\u2014whenever you reshape a broken experience, you are designing."
    },
    accent: "#475569"
  },
  {
    id: "era-1987",
    year: "1987",
    title: {
      zh: "\u300A\u8BBE\u8BA1\u601D\u7EF4\u300B\u4E13\u8457\u4E0E\u201C\u68D8\u624B\u95EE\u9898\u201D\u7814\u7A76",
      en: "First Systematic Book: Design Thinking"
    },
    figure: {
      zh: "\u5F7C\u5F97\xB7\u7F57 (Peter G. Rowe) \xB7 \u54C8\u4F5B\u8BBE\u8BA1\u5B66\u9662",
      en: "Peter G. Rowe \xB7 Harvard GSD"
    },
    summary: {
      zh: "\u54C8\u4F5B\u5927\u5B66\u8BBE\u8BA1\u7814\u7A76\u751F\u9662\u524D\u9662\u957F\u5F7C\u5F97\xB7\u7F57\u51FA\u7248\u540C\u540D\u8457\u4F5C\u300ADesign Thinking\u300B\uFF0C\u7CFB\u7EDF\u8BB0\u5F55\u4E86\u5EFA\u7B51\u5E08\u4E0E\u57CE\u5E02\u89C4\u5212\u5E08\u5982\u4F55\u9762\u5BF9\u6CA1\u6709\u6807\u51C6\u7B54\u6848\u7684\u201C\u68D8\u624B\u95EE\u9898\u201D\uFF08Wicked Problems\uFF09\uFF0C\u5E76\u5728\u7EA6\u675F\u6761\u4EF6\u4E0B\u53CD\u590D\u63A8\u6F14\u65B9\u6848\u3002",
      en: "Harvard GSD dean Peter Rowe published Design Thinking, systematically documenting how architects and urban planners navigate ill-defined \u201Cwicked problems\u201D through iterative framing, sketching, and hypothesis testing."
    },
    impact: {
      zh: "\u201CDesign Thinking\u201D\u4E00\u8BCD\u6B63\u5F0F\u8FDB\u5165\u5B66\u672F\u4E0E\u4E13\u4E1A\u8BCD\u5178\uFF0C\u6210\u4E3A\u53EF\u88AB\u6559\u6388\u3001\u62C6\u89E3\u4E0E\u7814\u7A76\u7684\u601D\u7EF4\u8FC7\u7A0B\u3002",
      en: "Brought the term \u201CDesign Thinking\u201D into academic canon as a teachable, structured cognitive process."
    },
    quote: {
      zh: "\u201C\u9762\u5BF9\u6CA1\u6709\u6807\u51C6\u7B54\u6848\u7684\u68D8\u624B\u95EE\u9898\uFF0C\u8BBE\u8BA1\u662F\u4E00\u573A\u5728\u7EA6\u675F\u4E2D\u4E0D\u65AD\u8BD5\u63A2\u4E0E\u91CD\u6784\u7684\u5BF9\u8BDD\u3002\u201D\u2014\u2014\u5F7C\u5F97\xB7\u7F57",
      en: "\u201CWith wicked problems, design is an episodic dialogue of framing, sketching, and testing against real-world constraints.\u201D \u2014 Peter G. Rowe"
    },
    whyNow: {
      zh: "\u5F53\u4F60\u53D1\u73B0\u8BFE\u9898\u8D8A\u804A\u8D8A\u590D\u6742\u3001\u627E\u4E0D\u5230\u552F\u4E00\u6B63\u786E\u7B54\u6848\u65F6\u522B\u7126\u8651\u2014\u2014\u6B63\u662F\u56E0\u4E3A\u6CA1\u6709\u6807\u51C6\u7B54\u6848\uFF0C\u8BBE\u8BA1\u601D\u7EF4\u624D\u6D3E\u5F97\u4E0A\u7528\u573A\u3002",
      en: "When your workshop challenge feels tangled with no single textbook answer, do not panic\u2014that ambiguity is the exact reason Design Thinking exists."
    },
    accent: "#1d4ed8"
  },
  {
    id: "era-1991",
    year: "1991",
    title: {
      zh: "IDEO \u521B\u7ACB\uFF1A\u4EE5\u4EBA\u4E3A\u672C\u7684\u521B\u65B0\u6587\u5316",
      en: "IDEO Founded: Human-Centered Innovation"
    },
    figure: {
      zh: "\u5927\u536B\xB7\u51EF\u5229 (David Kelley) & \u8482\u59C6\xB7\u5E03\u6717 (Tim Brown)",
      en: "David Kelley & Tim Brown"
    },
    summary: {
      zh: "IDEO \u5C06\u8BBE\u8BA1\u601D\u7EF4\u4ECE\u5B66\u672F\u8C61\u7259\u5854\u63A8\u5411\u5546\u4E1A\u4E0E\u793E\u4F1A\u521B\u65B0\u4E00\u7EBF\uFF1A\u6DF1\u5165\u771F\u5B9E\u573A\u666F\u89C2\u5BDF\u7528\u6237\u3001\u7528\u4F4E\u4FDD\u771F\u7EB8\u677F\u539F\u578B\u5FEB\u901F\u9A8C\u8BC1\u3001\u5728\u8DE8\u5B66\u79D1\u56E2\u961F\u4E2D\u9F13\u52B1\u5927\u80C6\u53D1\u6563\uFF0C\u6253\u9020\u51FA\u82F9\u679C\u9996\u6B3E\u9F20\u6807\u3001Palm V \u7B49\u6807\u5FD7\u6027\u4EA7\u54C1\u3002",
      en: "IDEO brought Design Thinking from academia into commercial and social innovation\u2014pioneering deep field empathy, rapid cardboard prototyping, and multidisciplinary studios behind icons like Apple\u2019s first mouse and the Palm V."
    },
    impact: {
      zh: "\u63D0\u51FA\u521B\u65B0\u4E09\u8981\u7D20\u4EA4\u96C6\uFF1A\u7528\u6237\u6E34\u671B\u5EA6\uFF08Desirability\uFF09\u3001\u6280\u672F\u53EF\u884C\u6027\uFF08Feasibility\uFF09\u4E0E\u5546\u4E1A\u53EF\u6301\u7EED\u6027\uFF08Viability\uFF09\u3002",
      en: "Popularized the innovation sweet spot: Human Desirability, Technical Feasibility, and Business Viability."
    },
    quote: {
      zh: "\u201C\u65E9\u70B9\u5931\u8D25\uFF0C\u5C31\u80FD\u65E9\u70B9\u6210\u529F\uFF1B\u5728\u7EB8\u677F\u4E0A\u72AF\u7684\u9519\uFF0C\u6C38\u8FDC\u6BD4\u5728\u4EA7\u7EBF\u4E0A\u4FBF\u5B9C\u3002\u201D\u2014\u2014\u5927\u536B\xB7\u51EF\u5229",
      en: "\u201CFail often in order to succeed sooner\u2014a mistake made in cardboard is infinitely cheaper than one shipped in code.\u201D \u2014 David Kelley"
    },
    whyNow: {
      zh: "\u8D70\u8FDB\u5DE5\u4F5C\u5BA4\uFF0C\u62FF\u8D77\u80F6\u5E26\u3001\u5E9F\u7EB8\u548C\u4FBF\u5229\u8D34\uFF1A\u628A\u201C\u5148\u505A\u51FA\u4E00\u4E2A\u4E11\u4E1C\u897F\u6765\u6D4B\u201D\u53D8\u6210\u56E2\u961F\u7684\u808C\u8089\u8BB0\u5FC6\uFF0C\u800C\u4E0D\u662F\u5728\u4F1A\u8BAE\u5BA4\u91CC\u7A7A\u8F6C\u3002",
      en: "In modern workshops, IDEO\u2019s spirit lives whenever a team grabs tape and paper to test a rough idea in ten minutes instead of debating it for two hours."
    },
    accent: "#b4690e"
  },
  {
    id: "era-2005",
    year: "2005",
    title: {
      zh: "\u65AF\u5766\u798F d.school \u4E0E\u82F1\u56FD\u8BBE\u8BA1\u59D4\u5458\u4F1A\u53CC\u94BB\u6A21\u578B",
      en: "Stanford d.school & UK Double Diamond"
    },
    figure: {
      zh: "Stanford d.school & UK Design Council",
      en: "Stanford d.school & UK Design Council"
    },
    summary: {
      zh: "\u540C\u5E74\u4E24\u5927\u7ECF\u5178\u6846\u67B6\u8BDE\u751F\uFF1A\u65AF\u5766\u798F d.school \u5C06\u6D41\u7A0B\u51DD\u7EC3\u4E3A\u201C\u540C\u7406\u5FC3\u2014\u5B9A\u4E49\u2014\u6784\u601D\u2014\u539F\u578B\u2014\u6D4B\u8BD5\u201D\u4E94\u9636\u6BB5\u6A21\u578B\uFF1B\u82F1\u56FD\u8BBE\u8BA1\u59D4\u5458\u4F1A\u53D1\u5E03\u53CC\u94BB\u6A21\u578B\uFF08Double Diamond\uFF09\uFF0C\u4EE5\u201C\u53D1\u6563\u2014\u6536\u655B\u201D\u53CC\u8282\u594F\u7CBE\u51C6\u533A\u5206\u95EE\u9898\u7A7A\u95F4\u4E0E\u65B9\u6848\u7A7A\u95F4\u3002",
      en: "Two enduring frameworks emerged in parallel: Stanford d.school\u2019s 5-stage process (Empathize, Define, Ideate, Prototype, Test) and the UK Design Council\u2019s Double Diamond separating Problem Space from Solution Space via Diverge\u2013Converge cycles."
    },
    impact: {
      zh: "\u6210\u4E3A\u5168\u7403\u9AD8\u6821\u4E0E\u521B\u65B0\u5DE5\u4F5C\u574A\u6700\u901A\u7528\u7684\u6559\u5B66\u6807\u51C6\uFF0C\u8BA9\u975E\u8BBE\u8BA1\u80CC\u666F\u7684\u5B66\u4E60\u8005\u4E5F\u80FD\u5728\u6570\u5C0F\u65F6\u5185\u4E0A\u624B\u5171\u521B\u3002",
      en: "Became the global pedagogical standard, enabling non-designers worldwide to practice human-centered innovation."
    },
    quote: {
      zh: "\u201C\u5148\u786E\u4FDD\u6211\u4EEC\u5728\u505A\u6B63\u786E\u7684\u4E8B\uFF0C\u7136\u540E\u518D\u5168\u529B\u628A\u8FD9\u4EF6\u4E8B\u505A\u6B63\u786E\u3002\u201D\u2014\u2014\u82F1\u56FD\u8BBE\u8BA1\u59D4\u5458\u4F1A\u53CC\u94BB\u5BA3\u8A00",
      en: "\u201CFirst, design the right thing; only then, design things right.\u201D \u2014 UK Design Council Double Diamond"
    },
    whyNow: {
      zh: "\u8FD9\u4E24\u5957\u6846\u67B6\u81F3\u4ECA\u4ECD\u662F\u6BCF\u573A\u5DE5\u4F5C\u574A\u7684\u201C\u8282\u62CD\u5668\u201D\uFF1A\u63D0\u9192\u6211\u4EEC\u5728\u8BE5\u53D1\u6563\u65F6\u522B\u8E29\u5239\u8F66\uFF0C\u5728\u8BE5\u6536\u655B\u65F6\u522B\u72B9\u8C6B\u4E0D\u51B3\u3002",
      en: "These twin frameworks remain the heartbeat of every workshop\u2014telling us when to open wide without judgment and when to narrow with courage."
    },
    accent: "#b83a3a"
  },
  {
    id: "era-2010s",
    year: "2010s",
    title: {
      zh: "\u5168\u7403\u4F01\u4E1A\u89C4\u6A21\u5316\u4E0E\u9AD8\u6821\u901A\u8BC6\u6559\u80B2\u6D6A\u6F6E",
      en: "Enterprise Scale & Global University Adoption"
    },
    figure: {
      zh: "Steelcase\u3001SAP\u3001IBM Design Thinking \u4E0E\u5168\u7403\u9AD8\u6821\u8054\u76DF",
      en: "Steelcase, SAP, IBM Design Thinking & Global Universities"
    },
    summary: {
      zh: "\u4EE5 Steelcase\u3001SAP\u3001IBM\u3001Airbnb \u4E3A\u4EE3\u8868\u7684\u5236\u9020\u4E0E\u79D1\u6280\u5DE8\u5934\u5C06\u8BBE\u8BA1\u601D\u7EF4\u6DF1\u5EA6\u5D4C\u5165\u4EA7\u54C1\u7814\u53D1\u4E0E\u4F01\u4E1A\u6218\u7565\uFF1ASteelcase \u7387\u5148\u5C06\u4EBA\u672C\u89C2\u5BDF\u4E0E IDEO \u5171\u521B\u5F15\u5165\u529E\u516C\u7A7A\u95F4\u4E0E\u5DE5\u4F5C\u65B9\u5F0F\u9769\u65B0\uFF0CSAP \u4E0E IBM \u5219\u901A\u8FC7 Enterprise Design Thinking\uFF08Hills\u3001Playbacks\u3001Sponsor Users\uFF09\u5C06\u5176\u89C4\u6A21\u5316\u81F3\u5927\u578B\u8DE8\u56FD\u56E2\u961F\uFF0C\u540C\u65F6\u5168\u7403\u6570\u767E\u6240\u9AD8\u6821\u5F00\u8BBE\u8DE8\u5B66\u79D1\u5DE5\u4F5C\u574A\u3002",
      en: "Global leaders including Steelcase, SAP, IBM, and Airbnb embedded Design Thinking into R&D and corporate strategy: Steelcase pioneered human-centered workplace and spatial innovation with IDEO, while SAP and IBM scaled it across distributed teams via Enterprise Design Thinking (Hills, Playbacks, Sponsor Users) alongside hundreds of university studios."
    },
    impact: {
      zh: "\u8BBE\u8BA1\u601D\u7EF4\u4ECE\u201C\u4EA7\u54C1\u5916\u89C2\u5347\u7EA7\u201D\u6F14\u8FDB\u4E3A\u7EC4\u7EC7\u8F6C\u578B\u3001\u670D\u52A1\u8BBE\u8BA1\u4E0E\u516C\u5171\u653F\u7B56\u521B\u65B0\u7684\u6838\u5FC3\u5F15\u64CE\u3002",
      en: "Expanded beyond physical products into service design, organizational culture, healthcare, and public policy."
    },
    quote: {
      zh: "\u201C\u597D\u8BBE\u8BA1\u5C31\u662F\u597D\u751F\u610F\uFF1B\u5F53\u6574\u4E2A\u7EC4\u7EC7\u90FD\u4EE5\u7528\u6237\u7ED3\u679C\u5BF9\u9F50\uFF0C\u5899\u5C31\u4F1A\u6D88\u5931\u3002\u201D\u2014\u2014IBM Enterprise Design Thinking",
      en: "\u201CGood design is good business\u2014when an entire organization aligns around human outcomes, silos dissolve.\u201D \u2014 IBM Design Thinking"
    },
    whyNow: {
      zh: "\u5B83\u8BC1\u660E\u8BBE\u8BA1\u601D\u7EF4\u4E0D\u662F\u5C0F\u4F5C\u574A\u91CC\u7684\u5934\u8111\u98CE\u66B4\u6E38\u620F\uFF0C\u800C\u662F\u80FD\u9A71\u52A8\u8DE8\u90E8\u95E8\u534F\u4F5C\u3001\u670D\u52A1\u533B\u9662\u4E0E\u57CE\u5E02\u516C\u5171\u6CBB\u7406\u7684\u901A\u7528\u64CD\u4F5C\u7CFB\u7EDF\u3002",
      en: "This era proved Design Thinking scales beyond boutique studios\u2014serving as a shared operating language across engineering, healthcare, and public policy."
    },
    accent: "#0a7a61"
  },
  {
    id: "era-2020s",
    year: "2020s",
    title: {
      zh: "\u4E2D\u56FD\u4F20\u5A92\u5927\u5B66\u8BBE\u8BA1\u601D\u7EF4\u5B66\u9662\u4E0E\u793E\u4F1A\u521B\u65B0\u5B9E\u8DF5",
      en: "CUC School of Design Thinking & Social Innovation"
    },
    figure: {
      zh: "\u4E2D\u56FD\u4F20\u5A92\u5927\u5B66\u8BBE\u8BA1\u601D\u7EF4\u5B66\u9662 (CUC)",
      en: "Communication University of China (CUC)"
    },
    summary: {
      zh: "\u7ACB\u8DB3\u4E2D\u56FD\u672C\u571F\u8BED\u5883\uFF0C\u4E2D\u56FD\u4F20\u5A92\u5927\u5B66\u8BBE\u8BA1\u601D\u7EF4\u5B66\u9662\u5C06\u5A92\u4ECB\u4F20\u64AD\u3001\u827A\u672F\u79D1\u6280\u4E0E\u793E\u4F1A\u521B\u65B0\u6DF1\u5EA6\u878D\u5408\uFF0C\u56F4\u7ED5\u4E61\u6751\u632F\u5174\u3001\u9002\u8001\u5316\u6539\u9020\u3001\u667A\u6167\u6821\u56ED\u4E0E\u6587\u5316\u4F20\u627F\u7B49\u771F\u5B9E\u8BAE\u9898\uFF0C\u63A2\u7D22\u9AD8\u9891\u8FED\u4EE3\u7684\u9879\u76EE\u5236\u5171\u521B\u6559\u5B66\u3002",
      en: "Rooted in local social contexts, CUC\u2019s School of Design Thinking integrates media, art-tech, and social innovation\u2014tackling aging-friendly design, rural revitalization, smart campuses, and cultural heritage through studio-based co-creation."
    },
    impact: {
      zh: "\u5F62\u6210\u201C\u771F\u5B9E\u573A\u57DF\u8C03\u7814 + A1 \u89C6\u89C9\u753B\u5E03\u6C89\u6DC0 + \u8DE8\u4E13\u4E1A\u5BFC\u5E08\u5F15\u5BFC\u201D\u7684\u4E2D\u56FD\u9AD8\u6821\u8BBE\u8BA1\u601D\u7EF4\u6559\u5B66\u8303\u5F0F\u3002",
      en: "Forged a studio pedagogy uniting real-world fieldwork, A1 visual synthesis canvases, and cross-disciplinary facilitation."
    },
    quote: {
      zh: "\u201C\u8D70\u51FA\u6559\u5BA4\u7684\u56F4\u5899\uFF0C\u628A\u8BBE\u8BA1\u505A\u5728\u793E\u533A\u7684\u70DF\u706B\u6C14\u91CC\uFF0C\u8BA9\u6280\u672F\u5E26\u7740\u6E29\u5EA6\u843D\u5730\u3002\u201D\u2014\u2014\u4E2D\u4F20\u8BBE\u8BA1\u601D\u7EF4\u5B9E\u8DF5\u7406\u5FF5",
      en: "\u201CStep beyond classroom walls\u2014ground design in the warmth of real communities so technology lands with humanity.\u201D \u2014 CUC Studio Ethos"
    },
    whyNow: {
      zh: "\u5B83\u628A\u897F\u65B9\u65B9\u6CD5\u8BBA\u771F\u6B63\u624E\u6839\u8FDB\u4E2D\u56FD\u672C\u571F\u8BAE\u9898\uFF0C\u8BA9\u6211\u4EEC\u770B\u5230\u4E00\u5F20 A1 \u89C6\u89C9\u753B\u5E03\u5982\u4F55\u8FDE\u63A5\u4E61\u6751\u8001\u4EBA\u3001\u9752\u5E74\u521B\u4F5C\u8005\u4E0E\u771F\u5B9E\u793E\u4F1A\u6539\u53D8\u3002",
      en: "It rooted global methods in vivid local realities, showing how an A1 canvas can connect elders, students, and civic partners around tangible social change."
    },
    accent: "#9f1239"
  },
  {
    id: "era-2025",
    year: "2025+",
    title: {
      zh: "AI \u539F\u751F\u8BBE\u8BA1\u601D\u7EF4\u5DE5\u4F5C\u574A (AIDT)",
      en: "AI-Native Design Thinking (AIDT)"
    },
    figure: {
      zh: "\u672C\u5730\u5927\u6A21\u578B \xB7 \u5B9E\u65F6\u8BED\u97F3\u8F6C\u5F55 \xB7 \u5FEB\u901F\u89C6\u89C9\u539F\u578B",
      en: "Local LLM Facilitation \xB7 Live ASR \xB7 Rapid SD Prototyping"
    },
    summary: {
      zh: "AIDT \u5C06\u7AEF\u4FA7\u5927\u6A21\u578B\u5F15\u5BFC\u3001\u79BB\u7EBF\u5B9E\u65F6\u8BBF\u8C08\u8F6C\u5199\u3001\u81EA\u52A8\u89C2\u70B9\u63D0\u70BC\u4E0E Stable Diffusion \u6982\u5FF5\u53EF\u89C6\u5316\u65E0\u7F1D\u878D\u5165 7 \u6B65\u6807\u51C6\u5DE5\u4F5C\u574A\uFF1AAI \u8D1F\u8D23\u6D88\u9664\u8BB0\u5F55\u4E0E\u5236\u56FE\u6469\u64E6\uFF0C\u4EBA\u7C7B\u56E2\u961F\u805A\u7126\u6DF1\u5EA6\u5171\u60C5\u3001\u4EF7\u503C\u5224\u65AD\u4E0E\u521B\u9020\u6027\u98DE\u8DC3\u3002",
      en: "AIDT weaves local LLM facilitation, real-time offline interview transcription, automated insight synthesis, and rapid Stable Diffusion prototyping into a 7-step studio\u2014removing documentation friction so teams focus on empathy, judgment, and creative leaps."
    },
    impact: {
      zh: "\u5168\u6D41\u7A0B\u6570\u636E\u672C\u5730\u53EF\u63A7\u3001\u652F\u6301\u79BB\u7EBF\u6559\u5BA4\u90E8\u7F72\uFF0C\u8BA9\u6BCF\u4E2A 4 \u4EBA\u5C0F\u7EC4\u90FD\u62E5\u6709 24 \u5C0F\u65F6\u5728\u7EBF\u7684 AI \u52A9\u6559\u4E0E\u89C6\u89C9\u5236\u56FE\u5E08\u3002",
      en: "Privacy-first and offline-ready, giving every student team an always-on AI facilitator and rapid visualization partner."
    },
    quote: {
      zh: "\u201CAI \u8D1F\u8D23\u6574\u7406\u788E\u7247\u4E0E\u7ED8\u5236\u8349\u56FE\uFF0C\u4EBA\u7C7B\u8D1F\u8D23\u770B\u89C1\u773C\u6CEA\u3001\u542C\u61C2\u53F9\u6C14\uFF0C\u5E76\u51B3\u5B9A\u4EC0\u4E48\u503C\u5F97\u88AB\u521B\u9020\u3002\u201D\u2014\u2014AIDT \u5BA3\u8A00",
      en: "\u201CAI synthesizes the notes and renders the sketch; humans notice the sigh, feel the stakes, and decide what deserves to be built.\u201D \u2014 AIDT Manifesto"
    },
    whyNow: {
      zh: "\u6B64\u523B\uFF0C\u4F60\u6B63\u5728\u4EB2\u624B\u4F53\u9A8C\u8FD9\u4E2A\u65F6\u4EE3\uFF1A\u8BA9\u672C\u5730 AI \u63A5\u7BA1\u91CD\u590D\u52B3\u52A8\uFF0C\u628A\u6BCF\u4E00\u5206\u949F\u90FD\u7559\u7ED9\u66F4\u6709\u6E29\u5EA6\u7684\u5BF9\u8BDD\u4E0E\u66F4\u5927\u80C6\u7684\u60F3\u8C61\u3002",
      en: "You are stepping into this chapter right now\u2014handing clerical friction to local AI so every studio minute goes to deeper listening and bolder leaps."
    },
    accent: "#6d28d9"
  }
];
const MINDSET_ITEMS = [
  {
    id: "mindset-empathy",
    num: "01",
    title: {
      zh: "\u4EE5\u4EBA\u4E3A\u672C \xB7 \u6DF1\u5EA6\u5171\u60C5",
      en: "Human-Centered Empathy"
    },
    tagline: {
      zh: "\u4F60\u4E0D\u662F\u7528\u6237\uFF0C\u53BB\u771F\u5B9E\u573A\u57DF\u91CC\u542C\u89C1\u672A\u8BF4\u51FA\u53E3\u7684\u6E34\u671B\u3002",
      en: "You are not the user\u2014listen for unspoken needs in real contexts."
    },
    desc: {
      zh: "\u4E00\u5207\u6709\u610F\u4E49\u7684\u521B\u65B0\u90FD\u59CB\u4E8E\u5BF9\u771F\u5B9E\u4EBA\u7269\u7684\u7406\u89E3\u3002\u653E\u4E0B\u9884\u8BBE\u65B9\u6848\u4E0E\u4E13\u5BB6\u89C6\u89D2\uFF0C\u901A\u8FC7\u5F00\u653E\u5F0F\u8BBF\u8C08\u3001\u6C89\u6D78\u89C2\u5BDF\u548C\u60C5\u7EEA\u6355\u6349\uFF0C\u7406\u89E3\u7528\u6237\u884C\u4E3A\u80CC\u540E\u7684\u52A8\u673A\u3001\u77DB\u76FE\u4E0E\u73AF\u5883\u7EA6\u675F\u3002",
      en: "Meaningful innovation begins with understanding real people. Set aside assumptions and expert bias to observe behaviors, contradictions, and emotional undercurrents in the user\u2019s actual environment."
    },
    doTip: {
      zh: "\u591A\u95EE\u201C\u80FD\u8BB2\u8BB2\u6700\u8FD1\u4E00\u6B21\u53D1\u751F\u8FD9\u4EF6\u4E8B\u7684\u7ECF\u8FC7\u5417\uFF1F\u201D\u5E76\u8BB0\u5F55\u539F\u8BDD\u4E0E\u5FAE\u8868\u60C5\u3002",
      en: "Ask \u201CWalk me through the last time that happened\u201D and capture verbatim quotes and emotions."
    },
    dontTip: {
      zh: "\u4E0D\u8981\u95EE\u201C\u4F60\u89C9\u5F97\u6211\u8FD9\u4E2A App \u529F\u80FD\u597D\u4E0D\u597D\uFF1F\u201D\u8FD9\u7C7B\u5F15\u5BFC\u6027\u63A8\u9500\u95EE\u9898\u3002",
      en: "Avoid leading pitch questions like \u201CWould you use an app that does X?\u201D"
    },
    metaphor: {
      zh: "\u50CF\u7EAA\u5F55\u7247\u5BFC\u6F14\u4E00\u6837\u5148\u67B6\u8D77\u955C\u5934\u9759\u9759\u51DD\u89C6\uFF0C\u800C\u4E0D\u662F\u6025\u7740\u4E0A\u53F0\u66FF\u4E3B\u89D2\u5199\u53F0\u8BCD\u3002",
      en: "Act like a documentary filmmaker holding a quiet lens\u2014not a playwright rewriting the subject\u2019s lines."
    },
    badDialogue: {
      zh: "\u201C\u6211\u4EEC\u6253\u7B97\u505A\u4E00\u4E2A\u4E00\u952E\u6302\u53F7\u5C0F\u7A0B\u5E8F\uFF0C\u5B57\u4F53\u8D85\u5927\uFF0C\u4F60\u80AF\u5B9A\u4F1A\u6BCF\u5929\u7528\u5427\uFF1F\u201D",
      en: "\u201CWe\u2019re building a one-tap clinic app with huge buttons\u2014you\u2019d totally use it every day, right?\u201D"
    },
    goodDialogue: {
      zh: "\u201C\u963F\u59E8\uFF0C\u80FD\u8BB2\u8BB2\u60A8\u4E0A\u5468\u53BB\u533B\u9662\u6302\u53F7\u90A3\u6B21\u5417\uFF1F\u7AD9\u5728\u81EA\u52A9\u673A\u524D\u9762\u65F6\uFF0C\u60A8\u5F53\u65F6\u5FC3\u91CC\u5728\u60F3\u4EC0\u4E48\uFF1F\u201D",
      en: "\u201CWalk me through your clinic visit last week\u2014what went through your mind standing in front of that kiosk?\u201D"
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.6-9.2-9C1.6 8.3 3.7 5 7 5c2 0 3.5 1.1 5 2.8C13.5 6.1 15 5 17 5c3.3 0 5.4 3.3 4.2 6.5-1.7 4.4-9.2 9-9.2 9Z"/><circle cx="12" cy="11.5" r="2.2"/></svg>`,
    color: "#b83a3a"
  },
  {
    id: "mindset-ambiguity",
    num: "02",
    title: {
      zh: "\u62E5\u62B1\u6A21\u7CCA \xB7 \u5EF6\u540E\u7B54\u6848",
      en: "Embrace Ambiguity"
    },
    tagline: {
      zh: "\u672A\u77E5\u4E0D\u662F\u969C\u788D\uFF0C\u800C\u662F\u53D1\u73B0\u771F\u6B63\u95EE\u9898\u7684\u5FC5\u7ECF\u4E4B\u5730\u3002",
      en: "Uncertainty is not a flaw\u2014it is the space where real breakthroughs emerge."
    },
    desc: {
      zh: "\u771F\u5B9E\u4E16\u754C\u7684\u590D\u6742\u95EE\u9898\u5F88\u5C11\u4E00\u5F00\u59CB\u5C31\u6E05\u6670\u660E\u4E86\u3002\u4FDD\u6301\u63A2\u7D22\u7684\u8010\u5FC3\uFF0C\u5141\u8BB8\u56E2\u961F\u5728\u201C\u8FD8\u6CA1\u60F3\u6E05\u695A\u6700\u7EC8\u65B9\u6848\u201D\u7684\u72B6\u6001\u4E0B\u7EE7\u7EED\u6536\u96C6\u7EBF\u7D22\uFF0C\u907F\u514D\u8FC7\u65E9\u9501\u5B9A\u5E73\u5EB8\u7684\u7B2C\u4E00\u76F4\u89C9\u3002",
      en: "Wicked problems rarely arrive neatly defined. Stay comfortable navigating fog without rushing to the first familiar fix, allowing unexpected insights to reshape the problem itself."
    },
    doTip: {
      zh: "\u7528\u201C\u76EE\u524D\u6211\u4EEC\u53D1\u73B0\u4E86 3 \u4E2A\u6709\u8DA3\u7EBF\u7D22\uFF0C\u8FD8\u7F3A\u4EC0\u4E48\u8BC1\u636E\uFF1F\u201D\u6765\u4FDD\u6301\u63A2\u7D22\u5F20\u529B\u3002",
      en: "Frame discussions as \u201CWe have 3 intriguing clues\u2014what evidence are we still missing?\u201D"
    },
    dontTip: {
      zh: "\u4E0D\u8981\u5728\u8C03\u7814\u7B2C\u4E00\u5C0F\u65F6\u5C31\u6025\u7740\u753B\u6700\u7EC8\u754C\u9762\u6216\u4E89\u8BBA\u6280\u672F\u67B6\u6784\u3002",
      en: "Do not lock onto a final UI or technical stack during the first hour of discovery."
    },
    metaphor: {
      zh: "\u50CF\u5728\u6D53\u96FE\u91CC\u822A\u884C\u7684\u822A\u6D77\u5BB6\uFF0C\u5148\u770B\u7F57\u76D8\u6536\u96C6\u98CE\u5411\uFF0C\u800C\u4E0D\u662F\u4E3A\u4E86\u5B89\u5FC3\u5C31\u968F\u4FBF\u9760\u5CB8\u3002",
      en: "Sail like a navigator reading wind and currents in the mist\u2014never docking at the first shoreline just for comfort."
    },
    badDialogue: {
      zh: "\u201C\u522B\u804A\u90A3\u4E48\u865A\u4E86\uFF0C\u54B1\u4EEC\u8D76\u7D27\u5B9A\u4E0B\u6765\u5230\u5E95\u505A App \u8FD8\u662F\u786C\u4EF6\uFF0C\u4E0D\u7136\u4ECA\u5929\u505A\u4E0D\u5B8C\uFF01\u201D",
      en: "\u201CThis feels too messy\u2014let\u2019s just pick an app or a kiosk right now so we can start building!\u201D"
    },
    goodDialogue: {
      zh: "\u201C\u73B0\u5728\u8FD8\u6709\u70B9\u6A21\u7CCA\u5F88\u6B63\u5E38\u3002\u6211\u4EEC\u624B\u91CC\u6709 3 \u4E2A\u53CD\u5E38\u73B0\u8C61\uFF0C\u5148\u518D\u8BBF\u8C08\u4E24\u4F4D\u6781\u7AEF\u7528\u6237\uFF0C\u518D\u51B3\u5B9A\u5F80\u54EA\u62D0\u3002\u201D",
      en: "\u201CIt\u2019s okay that the path is foggy. We have three surprising clues\u2014let\u2019s interview two extreme users before locking a direction.\u201D"
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.4 13.4 8.5 15.5 10.6 10.6 15.5 8.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>`,
    color: "#1d4ed8"
  },
  {
    id: "mindset-show",
    num: "03",
    title: {
      zh: "\u5C55\u793A\u800C\u975E\u7A7A\u8C08",
      en: "Show, Don\u2019t Tell"
    },
    tagline: {
      zh: "\u4E00\u5F20\u8349\u56FE\u3001\u4E00\u4E2A\u7EB8\u677F\u6A21\u578B\uFF0C\u80DC\u8FC7 30 \u5206\u949F\u7684\u62BD\u8C61\u4E89\u8BBA\u3002",
      en: "One rough sketch or cardboard mockup beats 30 minutes of abstract debate."
    },
    desc: {
      zh: "\u8BED\u8A00\u5BB9\u6613\u4EA7\u751F\u5404\u81EA\u8111\u8865\u7684\u9519\u89C9\uFF0C\u800C\u53EF\u89C6\u5316\u8349\u56FE\u3001\u6545\u4E8B\u677F\u3001\u89D2\u8272\u626E\u6F14\u4E0E\u4F4E\u4FDD\u771F\u539F\u578B\u80FD\u7ACB\u523B\u5BF9\u9F50\u56E2\u961F\u8BA4\u77E5\uFF0C\u8BA9\u7528\u6237\u7528\u624B\u6307\u3001\u7528\u52A8\u4F5C\u7ED9\u51FA\u6700\u771F\u5B9E\u7684\u53CD\u9988\u3002",
      en: "Words hide divergent mental models. Visual sketches, storyboards, role-play, and tangible mockups align teams instantly and invite concrete reactions from real users."
    },
    doTip: {
      zh: "\u7528 3 \u5206\u949F\u753B\u51FA 4 \u683C\u4F7F\u7528\u573A\u666F\u5206\u955C\uFF0C\u628A\u201C\u8111\u6D77\u91CC\u7684\u60F3\u6CD5\u201D\u6446\u5230\u684C\u9762\u4E0A\u8BA8\u8BBA\u3002",
      en: "Spend 3 minutes sketching a 4-frame storyboard so everyone reacts to the same artifact."
    },
    dontTip: {
      zh: "\u4E0D\u8981\u82B1 1 \u5C0F\u65F6\u5199\u5927\u6BB5\u7EAF\u6587\u5B57\u63D0\u6848\uFF0C\u5374\u6CA1\u6709\u4EFB\u4F55\u53EF\u4F9B\u7528\u6237\u89E6\u6478\u6216\u70B9\u51FB\u7684\u539F\u578B\u3002",
      en: "Do not spend an hour writing dense text proposals with nothing users can see or try."
    },
    metaphor: {
      zh: "\u628A\u60F3\u6CD5\u4ECE\u201C\u8111\u5185\u7535\u5F71\u201D\u642C\u5230\u201C\u684C\u9762\u821E\u53F0\u201D\uFF0C\u8BA9\u6BCF\u4E2A\u4EBA\u624B\u6307\u7740\u540C\u4E00\u4E2A\u4E1C\u897F\u8BF4\u8BDD\u3002",
      en: "Move ideas out of private mental movies onto the tabletop stage so everyone can point at the same thing."
    },
    badDialogue: {
      zh: "\u201C\u6211\u7684\u610F\u601D\u662F\u4E00\u4E2A\u53BB\u4E2D\u5FC3\u5316\u7684\u3001\u5145\u6EE1\u60C5\u611F\u5316\u5FAE\u4EA4\u4E92\u7684\u667A\u80FD\u966A\u4F34\u751F\u6001\uFF0C\u4F60\u61C2\u6211\u610F\u601D\u5427\uFF1F\u201D",
      en: "\u201CPicture a seamless, emotionally intelligent ecosystem with ambient micro-interactions\u2014make sense?\u201D"
    },
    goodDialogue: {
      zh: "\u201C\u6765\uFF0C\u6211\u7528 2 \u5206\u949F\u753B\u4E86 4 \u5F20\u4FBF\u5229\u8D34\u5206\u955C\u2014\u2014\u4F60\u770B\uFF0C\u7528\u6237\u626B\u5B8C\u7801\u7B2C 2 \u79D2\u770B\u5230\u7684\u5C31\u662F\u8FD9\u5F20\u5361\u7247\uFF0C\u5BF9\u5417\uFF1F\u201D",
      en: "\u201CGive me two minutes\u2014I sketched four sticky-note frames. Here\u2019s what they see two seconds after scanning. Is this what you meant?\u201D"
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="m7 14 3-3 2.5 2.5L16 10l2 2"/><path d="M8 21h8"/><path d="M12 18v3"/></svg>`,
    color: "#0a7a61"
  },
  {
    id: "mindset-iterate",
    num: "04",
    title: {
      zh: "\u5FEB\u901F\u8BD5\u9519 \xB7 \u5C0F\u6B65\u8FED\u4EE3",
      en: "Fail Early, Learn Fast"
    },
    tagline: {
      zh: "\u7528\u6700\u4F4E\u6210\u672C\u9A8C\u8BC1\u6700\u5371\u9669\u7684\u5047\u8BBE\uFF0C\u628A\u5931\u8D25\u53D8\u6210\u5B66\u4E60\u71C3\u6599\u3002",
      en: "Test your riskiest assumption cheaply\u2014turn early misses into rapid learning."
    },
    desc: {
      zh: "\u539F\u578B\u4E0D\u662F\u7528\u6765\u5C55\u793A\u201C\u6211\u591A\u806A\u660E\u201D\uFF0C\u800C\u662F\u7528\u6765\u52A0\u901F\u53D1\u73B0\u201C\u54EA\u91CC\u884C\u4E0D\u901A\u201D\u3002\u8D8A\u65E9\u4EE5\u6700\u5C0F\u6295\u5165\u66B4\u9732\u7F3A\u9677\uFF0C\u5C31\u8D8A\u80FD\u5728\u622A\u6B62\u65F6\u95F4\u524D\u5B8C\u6210\u591A\u8F6E\u9AD8\u8D28\u91CF\u8FDB\u5316\u3002",
      en: "A prototype is a question, not a trophy. The cheaper and earlier you uncover what fails, the more iteration cycles you earn before committing real resources."
    },
    doTip: {
      zh: "\u6BCF\u6B21\u6D4B\u8BD5\u524D\u5148\u5199\u4E0B 1 \u4E2A\u6700\u60F3\u9A8C\u8BC1\u7684\u6838\u5FC3\u5047\u8BBE\uFF0C\u6D4B\u8BD5\u540E\u7ACB\u523B\u8BB0\u5F55\u8981\u6539\u52A8\u7684 1 \u5904\u8BBE\u8BA1\u3002",
      en: "Write down one critical assumption before testing, and one concrete change right after."
    },
    dontTip: {
      zh: "\u4E0D\u8981\u56E0\u4E3A\u6295\u5165\u4E86\u592A\u591A\u7CBE\u529B\u7F8E\u5316\u539F\u578B\uFF0C\u800C\u5728\u7528\u6237\u63D0\u51FA\u8D28\u7591\u65F6\u5FD9\u7740\u8FA9\u89E3\u3002",
      en: "Avoid over-polishing prototypes\u2014attachment makes teams defend flaws instead of learning."
    },
    metaphor: {
      zh: "\u539F\u578B\u4E0D\u662F\u9676\u74F7\u5C55\u54C1\uFF0C\u800C\u662F\u4E50\u9AD8\u79EF\u6728\u2014\u2014\u62C6\u5F97\u8D8A\u75DB\u5FEB\uFF0C\u62FC\u5F97\u8D8A\u60CA\u8273\u3002",
      en: "Treat prototypes like LEGO bricks, not porcelain vases\u2014the faster you pull them apart, the smarter the next build becomes."
    },
    badDialogue: {
      zh: "\u201C\u4F60\u70B9\u9519\u5730\u65B9\u4E86\uFF0C\u5176\u5B9E\u6211\u4EEC\u8FD9\u4E2A\u6309\u94AE\u85CF\u5728\u53F3\u4E0A\u89D2\uFF0C\u4F60\u4ED4\u7EC6\u770B\u8BF4\u660E\u5C31\u80FD\u660E\u767D\u5B83\u591A\u597D\u7528\u3002\u201D",
      en: "\u201COh, you tapped the wrong spot\u2014the button is actually up here; once you read the guide it\u2019s super intuitive!\u201D"
    },
    goodDialogue: {
      zh: "\u201C\u592A\u597D\u4E86\uFF01\u8FDE\u7EED\u4E24\u4F4D\u7528\u6237\u90FD\u5728\u8FD9\u91CC\u72B9\u8C6B\u4E86\u4E94\u79D2\uFF0C\u8BF4\u660E\u8FD9\u4E2A\u5165\u53E3\u4E0D\u76F4\u89C2\u2014\u2014\u6211\u4EEC\u73B0\u5728\u5C31\u7528\u767D\u7EB8\u91CD\u8D34\u4E00\u7248\u518D\u6D4B\u3002\u201D",
      en: "\u201CGold! Two users hesitated right here for five seconds\u2014that entry point isn\u2019t obvious. Let\u2019s tape a fresh paper version and test again.\u201D"
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M21 21v-5h-5"/></svg>`,
    color: "#b4690e"
  },
  {
    id: "mindset-defer",
    num: "05",
    title: {
      zh: "\u5EF6\u8FDF\u8BC4\u5224 \xB7 \u5148\u91CF\u540E\u8D28",
      en: "Defer Judgment"
    },
    tagline: {
      zh: "\u53D1\u6563\u9636\u6BB5\u53EA\u8E29\u6CB9\u95E8\u4E0D\u8E29\u5239\u8F66\uFF0C\u7528\u201C\u662F\u7684\uFF0C\u800C\u4E14\u2026\u2026\u201D\u63A5\u529B\u7075\u611F\u3002",
      en: "Hit the gas before the brakes\u2014build on wild ideas with \u201CYes, and\u2026\u201D."
    },
    desc: {
      zh: "\u6279\u5224\u6027\u601D\u7EF4\u975E\u5E38\u5B9D\u8D35\uFF0C\u4F46\u5982\u679C\u5728\u6784\u601D\u9636\u6BB5\u8FC7\u65E9\u767B\u573A\uFF0C\u5C31\u4F1A\u77AC\u95F4\u627C\u6740\u5C1A\u672A\u6210\u578B\u7684\u521B\u610F\u706B\u82B1\u3002\u5C06\u201C\u75AF\u72C2\u53D1\u6563\u201D\u4E0E\u201C\u7406\u6027\u7B5B\u9009\u201D\u4E25\u683C\u62C6\u5206\u4E3A\u4E24\u4E2A\u72EC\u7ACB\u65F6\u6BB5\u3002",
      en: "Critical evaluation is vital, yet premature critique kills fragile ideas before they evolve. Strictly separate generative divergence from analytical convergence."
    },
    doTip: {
      zh: "\u7528\u201C\u662F\u7684\uFF0C\u800C\u4E14\u5982\u679C\u52A0\u4E0A\u2026\u2026\u201D\u5EF6\u7EED\u961F\u53CB\u7684\u5947\u601D\u5999\u60F3\uFF0C\u8FFD\u6C42 8 \u5206\u949F\u4EA7\u51FA 8 \u4E2A\u4E0D\u540C\u65B9\u5411\u3002",
      en: "Use \u201CYes, and what if we also\u2026\u201D to stretch teammates\u2019 sparks toward quantity first."
    },
    dontTip: {
      zh: "\u4E0D\u8981\u5728\u5934\u8111\u98CE\u66B4\u4E2D\u9014\u8BF4\u51FA\u201C\u8FD9\u9884\u7B97\u4E0D\u591F\u201D\u201C\u6280\u672F\u505A\u4E0D\u5230\u201D\u201C\u4EE5\u524D\u6709\u4EBA\u8BD5\u8FC7\u201D\u3002",
      en: "Ban phrase-killers like \u201CNo budget,\u201D \u201CToo hard,\u201D or \u201CWe tried that before\u201D during ideation."
    },
    metaphor: {
      zh: "\u53D1\u6563\u65F6\u50CF\u70B9\u71C3\u7BDD\u706B\u4E00\u6837\u4E0D\u65AD\u6DFB\u67F4\uFF0C\u7B49\u706B\u82D7\u65FA\u4E86\u518D\u6311\u6700\u4EAE\u7684\u70AD\uFF0C\u522B\u5728\u521A\u5192\u70DF\u65F6\u6CFC\u51B7\u6C34\u3002",
      en: "Feed the campfire during divergence and pick the brightest embers later\u2014never pour cold water on the first spark."
    },
    badDialogue: {
      zh: "\u201C\u628A\u5019\u8BCA\u533A\u6539\u6210\u58F0\u97F3\u82B1\u56ED\uFF1F\u592A\u4E0D\u73B0\u5B9E\u4E86\uFF0C\u533B\u9662\u80AF\u5B9A\u4E0D\u6279\u9884\u7B97\uFF0C\u6362\u4E2A\u6B63\u5E38\u7684\u5427\u3002\u201D",
      en: "\u201CTurn the waiting room into a sound garden? Too unrealistic\u2014hospitals would never fund that. Let\u2019s be practical.\u201D"
    },
    goodDialogue: {
      zh: "\u201C\u662F\u7684\uFF0C\u800C\u4E14\u5982\u679C\u4E0D\u7528\u88C5\u4FEE\uFF0C\u53EA\u9760\u8033\u673A\u548C\u626B\u7801\u64AD\u653E\u5B9A\u5236\u81EA\u7136\u767D\u566A\u97F3\uFF0C\u662F\u4E0D\u662F\u8FDE\u96F6\u9884\u7B97\u4E5F\u80FD\u5148\u8BD5\u4E00\u628A\uFF1F\u201D",
      en: "\u201CYes, and what if we skip renovation and test it tomorrow with QR-triggered nature soundscapes on patients\u2019 own headphones?\u201D"
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 2v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/><path d="M12 6a5.5 5.5 0 0 0-3.5 9.7c.7.6 1 1.3 1 2.3h5c0-1 .3-1.7 1-2.3A5.5 5.5 0 0 0 12 6Z"/></svg>`,
    color: "#6d28d9"
  },
  {
    id: "mindset-collab",
    num: "06",
    title: {
      zh: "\u8DE8\u5B66\u79D1\u6DF1\u5EA6\u5171\u521B",
      en: "Radical Collaboration"
    },
    tagline: {
      zh: "\u7A81\u7834\u6027\u65B9\u6848\u5F80\u5F80\u8BDE\u751F\u4E8E\u4E0D\u540C\u4E13\u4E1A\u89C6\u89D2\u7684\u78B0\u649E\u8FB9\u754C\u3002",
      en: "Breakthroughs spark where diverse disciplines, lived experiences, and roles collide."
    },
    desc: {
      zh: "\u5355\u4E00\u4E13\u4E1A\u5F80\u5F80\u53EA\u770B\u89C1\u95EE\u9898\u7684\u67D0\u4E00\u4E2A\u5207\u9762\u3002\u628A\u8BBE\u8BA1\u5E08\u3001\u5DE5\u7A0B\u5E08\u3001\u4F20\u64AD\u5B66\u8005\u3001\u5546\u4E1A\u5206\u6790\u8005\u4E43\u81F3\u771F\u5B9E\u7528\u6237\u62C9\u5230\u540C\u4E00\u5F20\u753B\u5E03\u524D\uFF0C\u7528\u4FBF\u5229\u8D34\u4E0E\u5E73\u7B49\u53D1\u8A00\u6743\u6FC0\u53D1\u7FA4\u4F53\u667A\u6167\u3002",
      en: "Single disciplines see only one slice of a system. Bring designers, engineers, researchers, and end users around the same canvas with sticky notes and equal voice."
    },
    doTip: {
      zh: "\u5148\u8BA9\u6BCF\u4EBA\u9759\u9ED8\u4E66\u5199 3 \u5206\u949F\u4FBF\u5229\u8D34\uFF0C\u518D\u8F6E\u6D41\u4E0A\u5899\u8BB2\u8FF0\uFF0C\u786E\u4FDD\u5185\u5411\u6210\u5458\u7684\u6D1E\u89C1\u88AB\u770B\u89C1\u3002",
      en: "Start with 3 minutes of silent sticky-note writing before sharing so every voice lands."
    },
    dontTip: {
      zh: "\u4E0D\u8981\u8BA9\u58F0\u97F3\u6700\u5927\u6216\u8D44\u5386\u6700\u6DF1\u7684\u4EBA\u5784\u65AD\u767D\u677F\u4E0E\u6700\u7EC8\u62CD\u677F\u6743\u3002",
      en: "Never let the loudest voice or highest title hijack the whiteboard and voting."
    },
    metaphor: {
      zh: "\u50CF\u7235\u58EB\u4E50\u961F\u5373\u5174\u5408\u594F\uFF1A\u6BCF\u4E2A\u4EBA\u5E26\u7740\u4E0D\u540C\u4E50\u5668\u4E0A\u573A\uFF0C\u5F7C\u6B64\u503E\u542C\u63A5\u62CD\uFF0C\u800C\u4E0D\u662F\u4E00\u4EBA\u72EC\u594F\u5230\u5E95\u3002",
      en: "Play like a jazz ensemble\u2014each discipline brings a different instrument, listening and riffing off one another rather than soloing over the room."
    },
    badDialogue: {
      zh: "\u201C\u4EA4\u4E92\u7684\u4E8B\u542C\u5B66\u8BBE\u8BA1\u7684\uFF0C\u4EE3\u7801\u7684\u4E8B\u7B49\u5F00\u53D1\u6700\u540E\u518D\u63A5\uFF0C\u5176\u4ED6\u4EBA\u5148\u8BB0\u4E00\u4E0B\u4F1A\u8BAE\u7EAA\u8981\u5C31\u884C\u3002\u201D",
      en: "\u201CDesigners handle the UX, engineers will build it later, and everyone else can just take notes.\u201D"
    },
    goodDialogue: {
      zh: "\u201C\u5148\u9759\u9ED8 3 \u5206\u949F\uFF0C\u8BF7\u5199\u4EE3\u7801\u7684\u3001\u5B66\u4F20\u64AD\u7684\u548C\u793E\u533A\u793E\u5DE5\u90FD\u5404\u81EA\u5199\u4E0B 3 \u5F20\u4FBF\u7B7E\u2014\u2014\u6211\u4EEC\u770B\u770B\u4E0D\u540C\u89C6\u89D2\u649E\u51FA\u4E86\u4EC0\u4E48\uFF01\u201D",
      en: "\u201CThree minutes of silent stickies\u2014engineers, storytellers, and community workers all write three ideas. Let\u2019s see what collides on the wall!\u201D"
    },
    iconSvg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8.5" r="3"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.8 19.5a5.5 5.5 0 0 1 10.4 0"/><path d="M13.8 19.5a4.8 4.8 0 0 1 7.4-1.5"/><path d="M11.5 13.2h2.2"/></svg>`,
    color: "#0f766e"
  }
];
function DOUBLE_DIAMOND_SVG(en) {
  const txt = en ? {
    aria: "UK Design Council Double Diamond Model: Discover, Define, Develop, Deliver",
    probSpace: "PROBLEM SPACE \xB7 Design the Right Thing",
    solSpace: "SOLUTION SPACE \xB7 Design Things Right",
    discover: "DISCOVER",
    discoverSub: "Diverge \xB7 Research",
    define: "DEFINE",
    defineSub: "Converge \xB7 Synthesis",
    develop: "DEVELOP",
    developSub: "Diverge \xB7 Ideate",
    deliver: "DELIVER",
    deliverSub: "Converge \xB7 Test",
    start: "Challenge",
    mid: "HMW Brief",
    end: "Solution",
    diverge: "Diverge",
    converge: "Converge"
  } : {
    aria: "\u82F1\u56FD\u8BBE\u8BA1\u59D4\u5458\u4F1A\u53CC\u94BB\u6A21\u578B\uFF1A\u63A2\u7D22\u53D1\u73B0\u3001\u5B9A\u4E49\u805A\u7126\u3001\u53D1\u6563\u6784\u601D\u3001\u539F\u578B\u4EA4\u4ED8",
    probSpace: "\u95EE\u9898\u7A7A\u95F4 \xB7 \u505A\u6B63\u786E\u7684\u4E8B (Problem Space)",
    solSpace: "\u65B9\u6848\u7A7A\u95F4 \xB7 \u628A\u4E8B\u505A\u6B63\u786E (Solution Space)",
    discover: "\u63A2\u7D22 Discover",
    discoverSub: "\u53D1\u6563\u8C03\u7814 \xB7 \u6D1E\u5BDF\u75DB\u70B9",
    define: "\u5B9A\u4E49 Define",
    defineSub: "\u6536\u655B\u805A\u7126 \xB7 \u951A\u5B9A\u6838\u5FC3",
    develop: "\u6784\u601D Develop",
    developSub: "\u53D1\u6563\u521B\u610F \xB7 \u591A\u7EF4\u539F\u578B",
    deliver: "\u4EA4\u4ED8 Deliver",
    deliverSub: "\u6536\u655B\u6D4B\u8BD5 \xB7 \u8FED\u4EE3\u843D\u5730",
    start: "\u521D\u59CB\u6311\u6218",
    mid: "HMW \u95EE\u9898\u5B9A\u4E49",
    end: "\u53EF\u6D4B\u65B9\u6848",
    diverge: "\u53D1\u6563 \u2197",
    converge: "\u6536\u655B \u2198"
  };
  return `<svg viewBox="0 0 820 260" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${txt.aria}" style="display:block;font-family:'PingFang SC','Noto Sans SC',system-ui,-apple-system,sans-serif;">
  <defs>
    <linearGradient id="dd-prob-fill" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#b83a3a" stop-opacity="0.14"/>
      <stop offset="50%" stop-color="#b83a3a" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#b83a3a" stop-opacity="0.16"/>
    </linearGradient>
    <linearGradient id="dd-sol-fill" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#0a7a61" stop-opacity="0.14"/>
      <stop offset="50%" stop-color="#0a7a61" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#0a7a61" stop-opacity="0.16"/>
    </linearGradient>
    <marker id="dd-arr-red" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#b83a3a"/>
    </marker>
    <marker id="dd-arr-teal" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#0a7a61"/>
    </marker>
  </defs>

  <!-- Subtle backdrop zones -->
  <rect x="34" y="14" width="372" height="232" rx="14" fill="#fdf2f2" fill-opacity="0.45" stroke="#f0d6d6" stroke-width="1"/>
  <rect x="414" y="14" width="372" height="232" rx="14" fill="#ecf8f4" fill-opacity="0.48" stroke="#cdeae0" stroke-width="1"/>

  <!-- Space header pills -->
  <rect x="64" y="24" width="312" height="24" rx="12" fill="#b83a3a" fill-opacity="0.11"/>
  <text x="220" y="40" text-anchor="middle" font-size="11.5" font-weight="700" fill="#9e2d2d" letter-spacing="0.03em">${txt.probSpace}</text>

  <rect x="444" y="24" width="312" height="24" rx="12" fill="#0a7a61" fill-opacity="0.11"/>
  <text x="600" y="40" text-anchor="middle" font-size="11.5" font-weight="700" fill="#08634e" letter-spacing="0.03em">${txt.solSpace}</text>

  <!-- Center axis -->
  <line x1="60" y1="146" x2="760" y2="146" stroke="#d0ccc4" stroke-width="1" stroke-dasharray="4 4"/>

  <!-- Diamond 1: Problem Space -->
  <polygon points="62,146 236,64 410,146 236,228" fill="url(#dd-prob-fill)" stroke="#b83a3a" stroke-width="2.2" stroke-linejoin="round"/>
  <!-- Diamond 2: Solution Space -->
  <polygon points="410,146 584,64 758,146 584,228" fill="url(#dd-sol-fill)" stroke="#0a7a61" stroke-width="2.2" stroke-linejoin="round"/>

  <!-- Vertical quarter dividers -->
  <line x1="236" y1="64" x2="236" y2="228" stroke="#b83a3a" stroke-width="1.2" stroke-dasharray="4 4" stroke-opacity="0.55"/>
  <line x1="584" y1="64" x2="584" y2="228" stroke="#0a7a61" stroke-width="1.2" stroke-dasharray="4 4" stroke-opacity="0.55"/>

  <!-- Directional Diverge / Converge arrows along upper edges -->
  <line x1="94" y1="121" x2="206" y2="68" stroke="#b83a3a" stroke-width="2" marker-end="url(#dd-arr-red)"/>
  <line x1="266" y1="68" x2="378" y2="121" stroke="#b83a3a" stroke-width="2" marker-end="url(#dd-arr-red)"/>
  <line x1="442" y1="121" x2="554" y2="68" stroke="#0a7a61" stroke-width="2" marker-end="url(#dd-arr-teal)"/>
  <line x1="614" y1="68" x2="726" y2="121" stroke="#0a7a61" stroke-width="2" marker-end="url(#dd-arr-teal)"/>

  <!-- Diverge / Converge micro tags -->
  <text x="142" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#b83a3a">${txt.diverge}</text>
  <text x="330" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#b83a3a">${txt.converge}</text>
  <text x="490" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#0a7a61">${txt.diverge}</text>
  <text x="678" y="84" text-anchor="middle" font-size="10" font-weight="600" fill="#0a7a61">${txt.converge}</text>

  <!-- Quadrant labels -->
  <text x="166" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.discover}</text>
  <text x="166" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.discoverSub}</text>

  <text x="306" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.define}</text>
  <text x="306" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.defineSub}</text>

  <text x="514" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.develop}</text>
  <text x="514" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.developSub}</text>

  <text x="654" y="138" text-anchor="middle" font-size="13.5" font-weight="700" fill="#18181b">${txt.deliver}</text>
  <text x="654" y="157" text-anchor="middle" font-size="10.5" fill="#64615b">${txt.deliverSub}</text>

  <!-- Key milestone nodes -->
  <circle cx="62" cy="146" r="7" fill="#ffffff" stroke="#b83a3a" stroke-width="2.5"/>
  <text x="62" y="177" text-anchor="middle" font-size="10.5" font-weight="600" fill="#18181b">${txt.start}</text>

  <circle cx="410" cy="146" r="8.5" fill="#18181b" stroke="#ffffff" stroke-width="2.5"/>
  <rect x="358" y="166" width="104" height="22" rx="11" fill="#18181b"/>
  <text x="410" y="181" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ffffff">${txt.mid}</text>

  <circle cx="758" cy="146" r="7" fill="#0a7a61" stroke="#ffffff" stroke-width="2.5"/>
  <text x="758" y="177" text-anchor="middle" font-size="10.5" font-weight="600" fill="#0a7a61">${txt.end}</text>
</svg>`;
}
function FRAMEWORK_MAP_SVG(en) {
  const topLabel = en ? "STANFORD d.school \xB7 5 CLASSIC STAGES" : "\u65AF\u5766\u798F d.school \xB7 \u7ECF\u5178 5 \u9636\u6BB5\u6A21\u578B";
  const botLabel = en ? "AIDT STUDIO \xB7 7 STRUCTURED WORKSHOP STEPS" : "AIDT \u667A\u80FD\u5DE5\u4F5C\u574A \xB7 7 \u6B65\u7ED3\u6784\u5316\u5B9E\u6218\u6D41\u7A0B";
  const extTag = en ? "AI Extension" : "AIDT \u6269\u5C55";
  const dschool = [
    { x: 185, label: en ? "Empathize" : "\u540C\u7406\u5FC3", color: "#b83a3a" },
    { x: 298, label: en ? "Define" : "\u5B9A\u4E49", color: "#c2410c" },
    { x: 410, label: en ? "Ideate" : "\u6784\u601D", color: "#b4690e" },
    { x: 522, label: en ? "Prototype" : "\u539F\u578B", color: "#0a7a61" },
    { x: 635, label: en ? "Test" : "\u6D4B\u8BD5", color: "#1d4ed8" }
  ];
  const aidt = [
    { x: 72, num: "01", label: en ? "Frame" : "\u754C\u5B9A\u8BAE\u9898", color: "#475569", ext: true },
    { x: 185, num: "02", label: en ? "Empathize" : "\u540C\u7406\u8C03\u7814", color: "#b83a3a", ext: false },
    { x: 298, num: "03", label: en ? "Define" : "\u6D1E\u5BDF\u5B9A\u4E49", color: "#c2410c", ext: false },
    { x: 410, num: "04", label: en ? "Ideate" : "\u53D1\u6563\u6784\u601D", color: "#b4690e", ext: false },
    { x: 522, num: "05", label: en ? "Prototype" : "\u5FEB\u901F\u539F\u578B", color: "#0a7a61", ext: false },
    { x: 635, num: "06", label: en ? "Test" : "\u7528\u6237\u6D4B\u8BD5", color: "#1d4ed8", ext: false },
    { x: 748, num: "07", label: en ? "Report" : "\u62A5\u544A\u6C89\u6DC0", color: "#6d28d9", ext: true }
  ];
  const topNodes = dschool.map(
    (s, i) => `
    <g>
      <rect x="${s.x - 48}" y="38" width="96" height="36" rx="18" fill="${s.color}" fill-opacity="0.11" stroke="${s.color}" stroke-width="1.6"/>
      <text x="${s.x}" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="${s.color}">${i + 1}. ${s.label}</text>
    </g>`
  ).join("");
  const topArrows = [0, 1, 2, 3].map(
    (i) => `<line x1="${dschool[i].x + 50}" y1="56" x2="${dschool[i + 1].x - 50}" y2="56" stroke="#d0ccc4" stroke-width="1.5" marker-end="url(#fm-arr)"/>`
  ).join("");
  const connectors = dschool.map(
    (s) => `
    <path d="M ${s.x} 74 C ${s.x} 102, ${s.x} 112, ${s.x} 136" fill="none" stroke="${s.color}" stroke-width="1.8" stroke-opacity="0.65" marker-end="url(#fm-arr-down)"/>`
  ).join("");
  const botNodes = aidt.map(
    (s) => `
    <g>
      <rect x="${s.x - 48}" y="142" width="96" height="46" rx="10" fill="${s.ext ? "#f7f6f3" : "#ffffff"}" stroke="${s.color}" stroke-width="${s.ext ? "1.6" : "1.8"}" ${s.ext ? 'stroke-dasharray="4 3"' : ""}/>
      <text x="${s.x}" y="160" text-anchor="middle" font-size="10.5" font-weight="800" fill="${s.color}" letter-spacing="0.06em">STEP ${s.num}</text>
      <text x="${s.x}" y="177" text-anchor="middle" font-size="12" font-weight="700" fill="#18181b">${s.label}</text>
      ${s.ext ? `<rect x="${s.x - 32}" y="114" width="64" height="18" rx="9" fill="${s.color}" fill-opacity="0.12"/><text x="${s.x}" y="126.5" text-anchor="middle" font-size="9.5" font-weight="700" fill="${s.color}">${extTag}</text>` : ""}
    </g>`
  ).join("");
  const botArrows = [0, 1, 2, 3, 4, 5].map(
    (i) => `<line x1="${aidt[i].x + 50}" y1="165" x2="${aidt[i + 1].x - 50}" y2="165" stroke="#d0ccc4" stroke-width="1.4"/>`
  ).join("");
  return `<svg viewBox="0 0 820 220" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${topLabel} -> ${botLabel}" style="display:block;font-family:'PingFang SC','Noto Sans SC',system-ui,-apple-system,sans-serif;">
  <defs>
    <marker id="fm-arr" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#a8a29e"/>
    </marker>
    <marker id="fm-arr-down" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
      <path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="#64615b"/>
    </marker>
  </defs>

  <rect x="8" y="8" width="804" height="204" rx="14" fill="#faf9f7" stroke="#e5e2dc" stroke-width="1"/>

  <text x="410" y="26" text-anchor="middle" font-size="10.5" font-weight="700" fill="#64615b" letter-spacing="0.08em">${topLabel}</text>
  ${topArrows}
  ${topNodes}

  ${connectors}

  ${botArrows}
  ${botNodes}
  <text x="410" y="204" text-anchor="middle" font-size="10.5" font-weight="700" fill="#18181b" letter-spacing="0.06em">${botLabel}</text>
</svg>`;
}
const METHOD_TOOLS = [
  {
    id: "tool-framing-canvas",
    stepIndex: 0,
    stepBadge: { zh: "Step 01 \xB7 \u754C\u5B9A\u8BAE\u9898", en: "Step 01 \xB7 Frame" },
    name: {
      zh: "\u95EE\u9898\u754C\u5B9A\u753B\u5E03 (Problem Framing Canvas)",
      en: "Problem Framing Canvas"
    },
    duration: { zh: "15\u201320 \u5206\u949F", en: "15\u201320 mins" },
    difficulty: { zh: "\u5165\u95E8", en: "Beginner" },
    groupSize: { zh: "3\u20136 \u4EBA\u5C0F\u7EC4", en: "3\u20136 people" },
    scenarioTag: { zh: "\u7834\u9898\u5BF9\u9F50", en: "Kickoff Alignment" },
    goal: {
      zh: "\u628A\u6A21\u7CCA\u5BBD\u6CDB\u7684\u547D\u9898\u6536\u655B\u4E3A\u6E05\u6670\u3001\u53EF\u8C03\u7814\u3001\u6709\u8FB9\u754C\u7684\u521D\u59CB\u8BBE\u8BA1\u6311\u6218\u3002",
      en: "Align the team on a sharp, researchable design challenge with clear scope and constraints."
    },
    whenToUse: {
      zh: "\u5DE5\u4F5C\u574A\u5F00\u573A\u9636\u6BB5\uFF0C\u56E2\u961F\u5BF9\u201C\u5230\u5E95\u8981\u89E3\u51B3\u8C01\u7684\u4EC0\u4E48\u95EE\u9898\u201D\u5C1A\u6709\u5206\u6B67\u65F6\u3002",
      en: "At kickoff, whenever teammates hold different assumptions about who the user is or what success means."
    },
    steps: [
      {
        zh: "\u660E\u786E\u6838\u5FC3\u53D7\u76CA\u4EBA\u7FA4\u4E0E\u5177\u4F53\u53D1\u751F\u573A\u666F\uFF08\u4F55\u65F6\u3001\u4F55\u5730\u3001\u4F55\u4E8B\uFF09\u3002",
        en: "Identify the primary user group and the concrete moment/context where friction occurs."
      },
      {
        zh: "\u5199\u4E0B\u73B0\u72B6\u75DB\u70B9\u4E0E\u56E2\u961F\u5E0C\u671B\u64AC\u52A8\u7684\u6B63\u5411\u6539\u53D8\uFF08\u4E0D\u5199\u5177\u4F53\u4EA7\u54C1\u5F62\u6001\uFF09\u3002",
        en: "Articulate the current pain and desired outcome without prescribing a specific product."
      },
      {
        zh: "\u5217\u51FA\u5DF2\u77E5\u7EA6\u675F\uFF08\u65F6\u95F4\u3001\u9884\u7B97\u3001\u653F\u7B56\u3001\u6280\u672F\uFF09\u4E0E\u5F85\u9A8C\u8BC1\u7684\u6838\u5FC3\u5047\u8BBE\u3002",
        en: "List hard constraints (time, policy, budget) alongside key assumptions to test in fieldwork."
      }
    ],
    pitfall: {
      zh: "\u628A\u201C\u505A\u4E00\u4E2A\u5C0F\u7A0B\u5E8F/\u4E70\u4E00\u53F0\u8BBE\u5907\u201D\u8FD9\u79CD\u9884\u8BBE\u65B9\u6848\u76F4\u63A5\u5199\u8FDB\u95EE\u9898\u5B9A\u4E49\uFF0C\u9501\u6B7B\u4E86\u63A2\u7D22\u7A7A\u95F4\u3002",
      en: "Baking a pre-decided solution (\u201Cbuild an app\u201D) into the problem statement prematurely."
    }
  },
  {
    id: "tool-5-whys",
    stepIndex: 0,
    stepBadge: { zh: "Step 01 \xB7 \u754C\u5B9A\u8BAE\u9898", en: "Step 01 \xB7 Frame" },
    name: {
      zh: "\u4E94\u95EE\u6CD5\u6839\u56E0\u8FFD\u95EE (5 Whys Root-Cause Inquiry)",
      en: "5 Whys Root-Cause Inquiry"
    },
    duration: { zh: "10\u201315 \u5206\u949F", en: "10\u201315 mins" },
    difficulty: { zh: "\u5165\u95E8", en: "Beginner" },
    groupSize: { zh: "2\u20135 \u4EBA\u5C0F\u7EC4", en: "2\u20135 people" },
    scenarioTag: { zh: "\u6839\u56E0\u6DF1\u6316", en: "Root-Cause Drill" },
    goal: {
      zh: "\u7A7F\u900F\u8868\u5C42\u75C7\u72B6\uFF0C\u5C42\u5C42\u5265\u79BB\u51FA\u771F\u6B63\u503C\u5F97\u89E3\u51B3\u7684\u7CFB\u7EDF\u6027\u6839\u56E0\u3002",
      en: "Peel back surface symptoms to uncover the underlying human or systemic root cause."
    },
    whenToUse: {
      zh: "\u521D\u59CB\u75DB\u70B9\u542C\u8D77\u6765\u8FC7\u4E8E\u7B3C\u7EDF\uFF08\u5982\u201C\u7528\u6237\u4E0D\u6D3B\u8DC3\u201D\u201C\u6D41\u7A0B\u592A\u6162\u201D\uFF09\u9700\u8981\u5F80\u4E0B\u6DF1\u6316\u65F6\u3002",
      en: "When an initial complaint sounds superficial (\u201Cusers drop off\u201D or \u201Cqueues are slow\u201D)."
    },
    steps: [
      {
        zh: "\u5199\u4E0B\u89C2\u5BDF\u5230\u7684\u5177\u4F53\u73B0\u8C61\u4F5C\u4E3A\u8D77\u70B9\uFF08\u4F8B\u5982\uFF1A\u8001\u5E74\u4EBA\u5F88\u5C11\u4F7F\u7528\u793E\u533A\u81EA\u52A9\u6302\u53F7\u673A\uFF09\u3002",
        en: "State one concrete observed symptom (e.g., seniors rarely use clinic self-service kiosks)."
      },
      {
        zh: "\u8FDE\u7EED\u8FFD\u95EE 3\u20135 \u6B21\u201C\u4E3A\u4EC0\u4E48\u4F1A\u53D1\u751F\u8FD9\u79CD\u60C5\u51B5\uFF1F\u201D\uFF0C\u6BCF\u6B21\u56DE\u7B54\u5FC5\u987B\u57FA\u4E8E\u4E8B\u5B9E\u6216\u53EF\u9A8C\u8BC1\u7EBF\u7D22\u3002",
        en: "Ask \u201CWhy does this happen?\u201D 3\u20135 times in sequence, grounding each answer in observable reality."
      },
      {
        zh: "\u5C06\u6700\u5E95\u5C42\u7684\u7ED3\u6784\u6027\u6216\u60C5\u7EEA\u6839\u56E0\u6807\u6CE8\u4E3A\u4E0B\u4E00\u6B65\u540C\u7406\u5FC3\u8BBF\u8C08\u7684\u91CD\u70B9\u9A8C\u8BC1\u65B9\u5411\u3002",
        en: "Flag the deepest behavioral or systemic cause as a priority hypothesis for empathy interviews."
      }
    ],
    pitfall: {
      zh: "\u628A\u201C\u4E3A\u4EC0\u4E48\u201D\u53D8\u6210\u5BA1\u8BAF\u5F0F\u6307\u8D23\uFF08\u201C\u4E3A\u4EC0\u4E48\u7528\u6237\u8FD9\u4E48\u61D2\uFF1F\u201D\uFF09\uFF0C\u6216\u7EAF\u9760\u731C\u6D4B\u7F16\u9020\u56E0\u679C\u94FE\u3002",
      en: "Turning \u201CWhy?\u201D into blame (\u201CWhy are users lazy?\u201D) or fabricating unverified causal chains."
    }
  },
  {
    id: "tool-interview-guide",
    stepIndex: 1,
    stepBadge: { zh: "Step 02 \xB7 \u540C\u7406\u8C03\u7814", en: "Step 02 \xB7 Empathize" },
    name: {
      zh: "\u540C\u7406\u5FC3\u8BBF\u8C08\u6307\u5357 (Empathy Interview Guide)",
      en: "Empathy Interview Guide"
    },
    duration: { zh: "20\u201330 \u5206\u949F / \u4F4D", en: "20\u201330 mins / user" },
    difficulty: { zh: "\u8FDB\u9636", en: "Intermediate" },
    groupSize: { zh: "2 \u4EBA\u642D\u6863 + 1 \u53D7\u8BBF\u8005", en: "2 researchers + 1 user" },
    scenarioTag: { zh: "\u5B9E\u5730\u6DF1\u8BBF", en: "Field Interview" },
    goal: {
      zh: "\u901A\u8FC7\u6545\u4E8B\u5316\u3001\u65E0\u504F\u89C1\u7684\u6DF1\u5EA6\u5BF9\u8BDD\uFF0C\u6316\u6398\u7528\u6237\u771F\u5B9E\u884C\u4E3A\u3001\u60C5\u7EEA\u8F6C\u6298\u4E0E\u672A\u88AB\u6EE1\u8DB3\u7684\u6E34\u671B\u3002",
      en: "Uncover lived stories, emotional turning points, and unmet needs through unbiased conversation."
    },
    whenToUse: {
      zh: "\u5728\u8C03\u7814\u9636\u6BB5\u9762\u5BF9\u771F\u5B9E\u7528\u6237\u6216\u5229\u76CA\u76F8\u5173\u8005\u8FDB\u884C\u4E00\u5BF9\u4E00\u6DF1\u5EA6\u8BBF\u8C08\u65F6\u3002",
      en: "During one-on-one field or remote interviews with target users and stakeholders."
    },
    steps: [
      {
        zh: "\u7834\u51B0\u5EFA\u4FE1\uFF1A\u4ECE\u65E5\u5E38\u80CC\u666F\u804A\u8D77\uFF0C\u8BF4\u660E\u201C\u6CA1\u6709\u5BF9\u9519\u7B54\u6848\uFF0C\u4F60\u624D\u662F\u8FD9\u6BB5\u7ECF\u5386\u7684\u4E13\u5BB6\u201D\u3002",
        en: "Build rapport: open warmly and reassure them there are no right or wrong answers."
      },
      {
        zh: "\u5F15\u5BFC\u8BB2\u6545\u4E8B\uFF1A\u805A\u7126\u201C\u6700\u8FD1\u4E00\u6B21\u5177\u4F53\u7ECF\u5386\u201D\uFF0C\u591A\u7528\u201C\u5F53\u65F6\u53D1\u751F\u4E86\u4EC0\u4E48\uFF1F\u4F60\u5FC3\u91CC\u600E\u4E48\u60F3\uFF1F\u201D\u3002",
        en: "Evoke specific stories: focus on the last time it happened, probing feelings and workarounds."
      },
      {
        zh: "\u5584\u7528\u6C89\u9ED8\u4E0E\u590D\u8FF0\uFF1A\u5BF9\u65B9\u505C\u987F\u65F6\u7B49\u5F85 3 \u79D2\uFF0C\u5F80\u5F80\u80FD\u542C\u89C1\u6700\u6DF1\u5C42\u7684\u771F\u5B9E\u987E\u8651\u3002",
        en: "Embrace 3-second pauses and mirror back key words\u2014the richest insights follow the pause."
      }
    ],
    pitfall: {
      zh: "\u4E00\u53E3\u6C14\u95EE\u4E8C\u9009\u4E00\u5C01\u95ED\u95EE\u9898\uFF0C\u6216\u8005\u5728\u53D7\u8BBF\u8005\u5410\u69FD\u65F6\u6025\u7740\u89E3\u91CA\u201C\u5176\u5B9E\u6211\u4EEC\u7684\u4EA7\u54C1\u4E0D\u662F\u90A3\u6837\u7684\u201D\u3002",
      en: "Asking yes/no closed questions or interrupting to defend an idea when users voice frustration."
    },
    videoId: "vid-interview"
  },
  {
    id: "tool-empathy-map",
    stepIndex: 1,
    stepBadge: { zh: "Step 02 \xB7 \u540C\u7406\u8C03\u7814", en: "Step 02 \xB7 Empathize" },
    name: {
      zh: "\u540C\u7406\u5FC3\u5730\u56FE (Say / Think / Do / Feel)",
      en: "Empathy Map (Say / Think / Do / Feel)"
    },
    duration: { zh: "15\u201320 \u5206\u949F", en: "15\u201320 mins" },
    difficulty: { zh: "\u5165\u95E8", en: "Beginner" },
    groupSize: { zh: "3\u20135 \u4EBA\u5C0F\u7EC4", en: "3\u20135 people" },
    scenarioTag: { zh: "\u8BBF\u8C08\u590D\u76D8", en: "Interview Debrief" },
    goal: {
      zh: "\u5C06\u6742\u4E71\u7684\u8BBF\u8C08\u5F55\u97F3\u4E0E\u89C2\u5BDF\u7B14\u8BB0\u7ED3\u6784\u5316\uFF0C\u66B4\u9732\u7528\u6237\u201C\u8A00\u884C\u4E0D\u4E00\u201D\u80CC\u540E\u7684\u6838\u5FC3\u6D1E\u5BDF\u3002",
      en: "Synthesize raw interview quotes and observations to spot revealing gaps between words and actions."
    },
    whenToUse: {
      zh: "\u8BBF\u8C08\u521A\u7ED3\u675F\u3001\u8BB0\u5FC6\u6700\u9C9C\u6D3B\u65F6\uFF0C\u56E2\u961F\u4E00\u8D77\u628A\u5F55\u97F3\u8F6C\u5199\u548C\u4FBF\u7B7E\u5F52\u7C7B\u4E0A\u5899\u3002",
      en: "Immediately after interviews while quotes, tone, and body language are still vivid."
    },
    steps: [
      {
        zh: "\u5DE6\u4FA7\u586B\u5165\u5BA2\u89C2\u8BC1\u636E\uFF1ASay\uFF08\u539F\u8BDD\u5F15\u7528\uFF09\u4E0E Do\uFF08\u89C2\u5BDF\u5230\u7684\u5B9E\u9645\u52A8\u4F5C\u4E0E\u66FF\u4EE3\u505A\u6CD5\uFF09\u3002",
        en: "Fill objective evidence first: Say (verbatim quotes) and Do (observed actions and workarounds)."
      },
      {
        zh: "\u53F3\u4FA7\u63A8\u6F14\u5185\u5FC3\u4E16\u754C\uFF1AThink\uFF08\u6F5C\u53F0\u8BCD\u4E0E\u987E\u8651\uFF09\u4E0E Feel\uFF08\u7126\u8651\u3001\u671F\u5F85\u3001\u81EA\u8C6A\u7B49\u60C5\u7EEA\u8BCD\uFF09\u3002",
        en: "Infer the inner world: Think (unstated beliefs/worries) and Feel (dominant emotions)."
      },
      {
        zh: "\u5708\u51FA\u201C\u5634\u4E0A\u8BF4\u6CA1\u5173\u7CFB\uFF0C\u52A8\u4F5C\u5374\u5F88\u72B9\u8C6B\u201D\u7684\u77DB\u76FE\u70B9\uFF0C\u63D0\u70BC\u6210\u6838\u5FC3\u6D1E\u5BDF\u4FBF\u7B7E\u3002",
        en: "Circle contradictions\u2014where Say conflicts with Do\u2014as prime goldmines for design insights."
      }
    ],
    pitfall: {
      zh: "\u5728 Say \u8C61\u9650\u91CC\u5199\u56E2\u961F\u81EA\u5DF1\u7684\u6982\u62EC\u603B\u7ED3\uFF0C\u800C\u4E0D\u662F\u4FDD\u7559\u7528\u6237\u9C9C\u6D3B\u7684\u771F\u5B9E\u539F\u8BDD\u3002",
      en: "Paraphrasing summaries in the Say quadrant instead of preserving vivid verbatim quotes."
    },
    videoId: "vid-interview"
  },
  {
    id: "tool-persona",
    stepIndex: 2,
    stepBadge: { zh: "Step 03 \xB7 \u6D1E\u5BDF\u5B9A\u4E49", en: "Step 03 \xB7 Define" },
    name: {
      zh: "\u7528\u6237\u753B\u50CF (A1 \u6A2A\u7248\u6DF1\u5EA6\u4EBA\u7269\u5361)",
      en: "User Persona (A1 Landscape Canvas)"
    },
    duration: { zh: "20 \u5206\u949F", en: "20 mins" },
    difficulty: { zh: "\u5165\u95E8", en: "Beginner" },
    groupSize: { zh: "3\u20136 \u4EBA\u5C0F\u7EC4", en: "3\u20136 people" },
    scenarioTag: { zh: "\u4EBA\u7269\u51DD\u7EC3", en: "Archetype Synthesis" },
    goal: {
      zh: "\u5C06\u591A\u4EFD\u8C03\u7814\u6837\u672C\u51DD\u7EC3\u4E3A\u4E00\u4E2A\u6709\u8840\u6709\u8089\u7684\u5178\u578B\u4EBA\u7269\u539F\u578B\uFF0C\u8BA9\u540E\u7EED\u6240\u6709\u8BBE\u8BA1\u51B3\u7B56\u90FD\u6709\u5177\u4F53\u5BF9\u8C61\u3002",
      en: "Distill research patterns into a vivid, evidence-backed archetype that anchors every design choice."
    },
    whenToUse: {
      zh: "\u5B8C\u6210\u591A\u7EC4\u8BBF\u8C08\u4E0E\u540C\u7406\u5FC3\u5730\u56FE\u540E\uFF0C\u8FDB\u5165\u95EE\u9898\u805A\u7126\u4E0E\u5934\u8111\u98CE\u66B4\u524D\u3002",
      en: "After synthesizing multiple empathy maps and before framing HMW questions."
    },
    steps: [
      {
        zh: "\u8D4B\u4E88\u771F\u5B9E\u611F\u5F3A\u7684\u59D3\u540D\u3001\u751F\u6D3B/\u5DE5\u4F5C\u7247\u6BB5\u4E0E\u4E00\u53E5\u6700\u5177\u4EE3\u8868\u6027\u7684\u539F\u8BDD\u91D1\u53E5\u3002",
        en: "Give the persona a grounded name, context snapshot, and one signature verbatim quote."
      },
      {
        zh: "\u63D0\u70BC 3 \u6761\u6838\u5FC3\u76EE\u6807\uFF08\u60F3\u8981\u8FBE\u6210\u4EC0\u4E48\uFF09\u4E0E 3 \u6761\u9AD8\u9891\u53D7\u632B\u70B9\uFF08\u88AB\u4EC0\u4E48\u5361\u4F4F\uFF09\u3002",
        en: "Synthesize 3 core goals (what they strive for) and 3 recurring frustrations (what blocks them)."
      },
      {
        zh: "\u8865\u5145\u5178\u578B\u4E00\u5929\u7684\u65F6\u95F4\u7EBF\u6216\u5173\u952E\u51B3\u7B56\u4E60\u60EF\uFF0C\u8BA9\u56E2\u961F\u968F\u65F6\u80FD\u95EE\u201CTA \u4F1A\u600E\u4E48\u770B\u8FD9\u4E2A\u8BBE\u8BA1\uFF1F\u201D\u3002",
        en: "Add behavioral habits or a day-in-the-life moment so the team can test ideas against them."
      }
    ],
    pitfall: {
      zh: "\u53EA\u5806\u780C\u201C25\u5C81\u3001\u672C\u79D1\u3001\u7231\u559D\u5496\u5561\u201D\u7B49\u4EBA\u53E3\u7EDF\u8BA1\u5B66\u6807\u7B7E\uFF0C\u5374\u770B\u4E0D\u5230\u4E0E\u8BFE\u9898\u76F8\u5173\u7684\u884C\u4E3A\u52A8\u673A\u4E0E\u75DB\u70B9\u3002",
      en: "Filling the card with generic demographics (\u201C25, likes coffee\u201D) instead of real behavioral motivations."
    }
  },
  {
    id: "tool-hmw",
    stepIndex: 2,
    stepBadge: { zh: "Step 03 \xB7 \u6D1E\u5BDF\u5B9A\u4E49", en: "Step 03 \xB7 Define" },
    name: {
      zh: "HMW \u95EE\u9898\u91CD\u6784 (How Might We)",
      en: "How Might We (HMW) Reframing"
    },
    duration: { zh: "15 \u5206\u949F", en: "15 mins" },
    difficulty: { zh: "\u8FDB\u9636", en: "Intermediate" },
    groupSize: { zh: "3\u20136 \u4EBA\u5C0F\u7EC4", en: "3\u20136 people" },
    scenarioTag: { zh: "\u53CC\u94BB\u4E2D\u70B9\u805A\u7126", en: "Mid-Diamond Pivot" },
    goal: {
      zh: "\u5C06\u8C03\u7814\u6D1E\u5BDF\u8F6C\u5316\u4E3A\u5145\u6EE1\u542F\u53D1\u6027\u7684\u6B63\u5411\u53D1\u95EE\uFF0C\u67B6\u8D77\u201C\u95EE\u9898\u7A7A\u95F4\u201D\u901A\u5F80\u201C\u65B9\u6848\u7A7A\u95F4\u201D\u7684\u6865\u6881\u3002",
      en: "Transform research insights into energizing opportunity questions that bridge Problem and Solution spaces."
    },
    whenToUse: {
      zh: "\u5728\u53CC\u94BB\u6A21\u578B\u4E2D\u70B9\uFF0C\u51C6\u5907\u4ECE\u201C\u5B9A\u4E49\u6536\u655B\u201D\u5207\u6362\u5230\u201C\u6784\u601D\u53D1\u6563\u201D\u7684\u5173\u952E\u8F6C\u6298\u65F6\u523B\u3002",
      en: "At the center pivot of the Double Diamond, right before launching team ideation."
    },
    steps: [
      {
        zh: "\u5148\u5199\u51FA POV \u6D1E\u5BDF\u53E5\uFF1A[\u67D0\u7C7B\u7528\u6237] \u9700\u8981 [\u6838\u5FC3\u9700\u6C42]\uFF0C\u56E0\u4E3A [\u4EE4\u4EBA\u610F\u5916\u7684\u6D1E\u5BDF]\u3002",
        en: "Draft a Point of View (POV): [User] needs [Need] because [Surprising Insight]."
      },
      {
        zh: "\u56F4\u7ED5\u540C\u4E00\u6D1E\u5BDF\u6539\u5199\u51FA 5\u20138 \u4E2A\u4E0D\u540C\u5207\u5165\u89D2\u7684\u201C\u6211\u4EEC\u5982\u4F55\u80FD\u591F\uFF08HMW\uFF09\u2026\u2026\u201D\u95EE\u9898\u3002",
        en: "Spin 5\u20138 \u201CHow might we\u2026\u201D questions from different angles (amplify good, remove friction, flip status quo)."
      },
      {
        zh: "\u7B5B\u9009\u5BBD\u7A84\u9002\u4E2D\u7684 1\u20132 \u6761 HMW\uFF1A\u8DB3\u591F\u805A\u7126\u6709\u65B9\u5411\u611F\uFF0C\u53C8\u8DB3\u591F\u5F00\u653E\u80FD\u6FC0\u53D1 10 \u79CD\u4EE5\u4E0A\u65B9\u6848\u3002",
        en: "Select 1\u20132 Goldilocks HMWs\u2014focused enough to guide action, broad enough for 10+ distinct ideas."
      }
    ],
    pitfall: {
      zh: "HMW \u5199\u5F97\u592A\u5BBD\uFF08\u201C\u5982\u4F55\u63D0\u5347\u5E78\u798F\u611F\uFF1F\u201D\uFF09\u6216\u592A\u7A84\uFF08\u201C\u5982\u4F55\u628A\u63D0\u4EA4\u6309\u94AE\u6539\u6210\u7EFF\u8272\uFF1F\u201D\uFF09\u3002",
      en: "Writing an HMW that is too broad (\u201Cmake life better\u201D) or too narrow (\u201Cmake the button green\u201D)."
    }
  },
  {
    id: "tool-crazy8s",
    stepIndex: 3,
    stepBadge: { zh: "Step 04 \xB7 \u53D1\u6563\u6784\u601D", en: "Step 04 \xB7 Ideate" },
    name: {
      zh: "\u75AF\u72C2\u516B\u5206\u949F\u901F\u5199 (Crazy 8s Rapid Sketching)",
      en: "Crazy 8s Rapid Sketching"
    },
    duration: { zh: "8 \u5206\u949F + 10 \u5206\u949F\u5206\u4EAB", en: "8 mins + 10 min share" },
    difficulty: { zh: "\u5165\u95E8", en: "Beginner" },
    groupSize: { zh: "1 \u4EBA\u72EC\u7ACB \u2192 \u5168\u7EC4\u4E0A\u5899", en: "Solo \u2192 Full Team" },
    scenarioTag: { zh: "\u6781\u901F\u53D1\u6563", en: "Rapid Divergence" },
    goal: {
      zh: "\u501F\u52A9\u9AD8\u5F3A\u5EA6\u5012\u8BA1\u65F6\u7A81\u7834\u601D\u7EF4\u60EF\u6027\uFF0C\u5728 8 \u5206\u949F\u5185\u903C\u51FA\u524D 3 \u4E2A\u5E38\u89C4\u70B9\u5B50\u4E4B\u540E\u7684\u60CA\u559C\u521B\u610F\u3002",
      en: "Break past obvious first-thought ideas by sketching 8 distinct concepts in 8 intense minutes."
    },
    whenToUse: {
      zh: "\u9501\u5B9A\u6838\u5FC3 HMW \u540E\uFF0C\u9700\u8981\u8FC5\u901F\u4EA7\u51FA\u5927\u91CF\u5DEE\u5F02\u5316\u89C6\u89C9\u6784\u60F3\u65F6\u3002",
      en: "Right after selecting the HMW question, when the team needs rapid visual divergence."
    },
    steps: [
      {
        zh: "\u6BCF\u4EBA\u62FF\u4E00\u5F20 A4 \u7EB8\u5BF9\u6298 3 \u6B21\u5C55\u5E73\u4E3A 8 \u4E2A\u65B9\u683C\uFF0C\u8BBE\u5B9A\u6BCF\u683C 60 \u79D2\u5012\u8BA1\u65F6\u3002",
        en: "Fold an A4 sheet 3 times into 8 panels and start a 60-second timer per panel."
      },
      {
        zh: "\u6BCF\u5206\u949F\u53EA\u753B 1 \u4E2A\u6838\u5FC3\u6784\u60F3\uFF0C\u7528\u706B\u67F4\u4EBA\u3001\u65B9\u6846\u548C\u5173\u952E\u8BCD\u8868\u8FBE\u5373\u53EF\uFF0C\u7EDD\u4E0D\u505C\u7B14\u4FEE\u6539\u3002",
        en: "Sketch one distinct idea per minute using stick figures, boxes, and keywords\u2014never erase."
      },
      {
        zh: "8 \u5206\u949F\u7ED3\u675F\u540E\u6BCF\u4EBA 2 \u5206\u949F\u4E0A\u5899\u8BB2\u89E3\u6700\u6EE1\u610F\u7684 2\u20133 \u683C\uFF0C\u7981\u6B62\u8BC4\u5224\uFF0C\u9F13\u52B1\u7EC4\u5408\u5EF6\u4F38\u3002",
        en: "Pin all sheets up; each member takes 2 minutes to walk through their top 2\u20133 frames."
      }
    ],
    pitfall: {
      zh: "\u82B1 5 \u5206\u949F\u7CBE\u96D5\u7EC6\u7422\u7B2C 1 \u683C\u753B\u5DE5\uFF0C\u5BFC\u81F4\u540E\u9762 6 \u683C\u7A7A\u767D\uFF0C\u5931\u53BB\u75AF\u72C2\u53D1\u6563\u7684\u610F\u4E49\u3002",
      en: "Spending 5 minutes polishing panel #1 like fine art and leaving panels 3\u20138 blank."
    },
    videoId: "vid-proto"
  },
  {
    id: "tool-scamper-dot",
    stepIndex: 3,
    stepBadge: { zh: "Step 04 \xB7 \u53D1\u6563\u6784\u601D", en: "Step 04 \xB7 Ideate" },
    name: {
      zh: "SCAMPER \u521B\u610F\u6FC0\u53D1\u4E0E\u5706\u70B9\u6295\u7968",
      en: "SCAMPER & Dot-Voting"
    },
    duration: { zh: "15\u201320 \u5206\u949F", en: "15\u201320 mins" },
    difficulty: { zh: "\u8FDB\u9636", en: "Intermediate" },
    groupSize: { zh: "4\u20138 \u4EBA\u5C0F\u7EC4", en: "4\u20138 people" },
    scenarioTag: { zh: "\u7834\u5C40\u4E0E\u6C11\u4E3B\u6536\u655B", en: "Provoke & Converge" },
    goal: {
      zh: "\u7528 7 \u4E2A\u7ED3\u6784\u5316\u52A8\u8BCD\u64AC\u52A8\u7075\u611F\u74F6\u9888\uFF0C\u518D\u7528\u533F\u540D\u5706\u70B9\u6295\u7968\u9AD8\u6548\u6536\u655B\u51FA\u6700\u5177\u6F5C\u529B\u7684\u65B9\u6848\u3002",
      en: "Unblock ideation with 7 provocation lenses, then converge democratically via silent dot-voting."
    },
    whenToUse: {
      zh: "\u56E2\u961F\u70B9\u5B50\u8D8B\u540C\u9700\u8981\u4E8C\u6B21\u7834\u5C40\uFF0C\u6216\u4FBF\u7B7E\u6EE1\u5899\u9700\u8981\u5FEB\u901F\u6C11\u4E3B\u51B3\u7B56\u65F6\u3002",
      en: "When ideas start feeling similar and again when converging dozens of sketches into 1\u20132 winners."
    },
    steps: [
      {
        zh: "\u7528 SCAMPER \u8FFD\u95EE\u73B0\u6709\u65B9\u6848\uFF1A\u66FF\u4EE3(S)\u3001\u5408\u5E76(C)\u3001\u6539\u9020(A)\u3001\u653E\u5927/\u7F29\u5C0F(M)\u3001\u6539\u4F5C\u4ED6\u7528(P)\u3001\u6D88\u9664(E)\u3001\u9006\u8F6C(R)\u3002",
        en: "Provoke ideas with SCAMPER: Substitute, Combine, Adapt, Modify, Put to another use, Eliminate, Reverse."
      },
      {
        zh: "\u5F52\u7C7B\u5408\u5E76\u76F8\u4F3C\u521B\u610F\uFF0C\u4E3A\u6BCF\u4E2A\u5019\u9009\u65B9\u5411\u8D77\u4E00\u4E2A 6 \u5B57\u4EE5\u5185\u7684\u54CD\u4EAE\u6807\u9898\u3002",
        en: "Cluster overlapping notes and give each candidate concept a punchy, memorable title."
      },
      {
        zh: "\u6BCF\u4EBA\u53D1 3 \u679A\u5706\u70B9\u8D34\u7EB8\uFF08\u53EF\u6295\u7ED9\u540C\u4E00\u65B9\u6848\u6216\u5206\u6563\u6295\u7968\uFF09\uFF0C\u9759\u9ED8\u6295\u7968\u9009\u51FA\u8FDB\u5165\u539F\u578B\u7684 Top 1\u20132\u3002",
        en: "Give everyone 3 dot votes to place silently\u2014instantly surfacing the top 1\u20132 concepts to prototype."
      }
    ],
    pitfall: {
      zh: "\u5706\u70B9\u6295\u7968\u53D8\u6210\u201C\u8DDF\u7740\u961F\u957F\u6295\u201D\u7684\u4ECE\u4F17\u884C\u4E3A\uFF0C\u5FFD\u7565\u4E86\u6700\u5177\u60CA\u559C\u611F\u7684\u5C0F\u4F17\u9AD8\u6F5C\u529B\u521B\u610F\u3002",
      en: "Letting dot-voting become herd-following instead of silent, independent judgment."
    },
    videoId: "vid-proto"
  },
  {
    id: "tool-storyboard-proto",
    stepIndex: 4,
    stepBadge: { zh: "Step 05 \xB7 \u5FEB\u901F\u539F\u578B", en: "Step 05 \xB7 Prototype" },
    name: {
      zh: "\u6545\u4E8B\u677F\u4E0E\u4F4E\u4FDD\u771F\u5FEB\u901F\u539F\u578B",
      en: "Rapid Prototyping & Storyboard"
    },
    duration: { zh: "25\u201340 \u5206\u949F", en: "25\u201340 mins" },
    difficulty: { zh: "\u8FDB\u9636", en: "Intermediate" },
    groupSize: { zh: "3\u20135 \u4EBA\u5206\u5DE5\u5236\u4F5C", en: "3\u20135 makers" },
    scenarioTag: { zh: "\u5177\u8C61\u5316\u5448\u73B0", en: "Tangible Mockup" },
    goal: {
      zh: "\u5728\u6700\u77ED\u65F6\u95F4\u5185\u628A\u62BD\u8C61\u6982\u5FF5\u8F6C\u5316\u4E3A\u53EF\u4F53\u9A8C\u7684 6 \u683C\u4F7F\u7528\u6D41\u7A0B\u3001\u7EB8\u9762\u754C\u9762\u6216\u7269\u7406/AI \u6982\u5FF5\u6A21\u578B\u3002",
      en: "Turn an abstract concept into a tangible 6-frame storyboard, paper UI, or visual mockup users can test."
    },
    whenToUse: {
      zh: "\u786E\u5B9A\u4E3B\u653B\u65B9\u5411\u540E\uFF0C\u51C6\u5907\u62FF\u7ED9\u771F\u5B9E\u7528\u6237\u8BD5\u73A9\u4E0E\u6311\u523A\u4E4B\u524D\u3002",
      en: "Right after selecting the winning concept and before stepping into user testing."
    },
    steps: [
      {
        zh: "\u5148\u753B 6 \u683C\u6545\u4E8B\u677F\uFF1A\u89E6\u53D1\u573A\u666F \u2192 \u9996\u6B21\u63A5\u89E6 \u2192 \u6838\u5FC3\u4EA4\u4E92 \u2192 \u5173\u952E\u65F6\u523B \u2192 \u95EE\u9898\u89E3\u51B3 \u2192 \u540E\u7EED\u56DE\u8BBF\u3002",
        en: "Map a 6-frame storyboard: Trigger \u2192 First Contact \u2192 Core Action \u2192 Magic Moment \u2192 Outcome \u2192 Follow-up."
      },
      {
        zh: "\u9009\u62E9\u6700\u7701\u65F6\u7684\u539F\u578B\u4ECB\u8D28\uFF08\u7EB8\u9762\u7EBF\u6846\u3001\u7EB8\u677F\u9053\u5177\u3001\u89D2\u8272\u626E\u6F14\u5267\u672C\uFF0C\u6216 AIDT \u6982\u5FF5\u751F\u56FE\uFF09\u3002",
        en: "Pick the fastest testable medium: paper wireframes, cardboard props, role-play, or AIDT visual renders."
      },
      {
        zh: "\u5185\u90E8\u5148\u5B8C\u6574\u8D70\u67E5\u4E00\u904D\u4F53\u9A8C\u8DEF\u5F84\uFF0C\u786E\u4FDD\u53D7\u6D4B\u8005\u80FD\u72EC\u7ACB\u770B\u61C2\u5E76\u4E0A\u624B\u64CD\u4F5C\u6838\u5FC3\u73AF\u8282\u3002",
        en: "Run a 2-minute dry run internally so test users can interact without constant explanation."
      }
    ],
    pitfall: {
      zh: "\u9677\u5165\u50CF\u7D20\u7EA7 UI \u914D\u8272\u548C\u65E0\u5173\u767B\u5F55\u9875\u7EC6\u8282\uFF0C\u5374\u6F0F\u6389\u4E86\u6700\u5173\u952E\u7684\u6838\u5FC3\u4EF7\u503C\u4F53\u9A8C\u73AF\u8282\u3002",
      en: "Obsessing over login screens and pixel polish while skipping the core value moment."
    },
    videoId: "vid-proto"
  },
  {
    id: "tool-feedback-grid",
    stepIndex: 5,
    stepBadge: { zh: "Step 06 \xB7 \u7528\u6237\u6D4B\u8BD5", en: "Step 06 \xB7 Test" },
    name: {
      zh: "\u56DB\u8C61\u9650\u53CD\u9988\u6355\u83B7\u7F51\u683C (+ / \u2212 / ? / \u2726)",
      en: "4-Quadrant Feedback Grid (+ / \u2212 / ? / \u2726)"
    },
    duration: { zh: "15\u201320 \u5206\u949F", en: "15\u201320 mins" },
    difficulty: { zh: "\u5165\u95E8", en: "Beginner" },
    groupSize: { zh: "2 \u4EBA\u6D4B\u8BD5 + 3\u20135 \u4F4D\u7528\u6237", en: "2 testers + 3\u20135 users" },
    scenarioTag: { zh: "\u5B9E\u6218\u9A8C\u8BC1\u590D\u76D8", en: "Live Test Debrief" },
    goal: {
      zh: "\u5728\u7528\u6237\u6D4B\u8BD5\u4E2D\u7ED3\u6784\u5316\u8BB0\u5F55\u771F\u5B9E\u53CD\u5E94\uFF0C\u628A\u96F6\u6563\u8BC4\u4EF7\u76F4\u63A5\u8F6C\u5316\u4E3A\u4E0B\u4E00\u8F6E\u8FED\u4EE3\u6E05\u5355\u3002",
      en: "Capture live user-testing reactions cleanly so raw feedback translates directly into next-sprint edits."
    },
    whenToUse: {
      zh: "\u9080\u8BF7 3\u20135 \u4F4D\u771F\u5B9E\u7528\u6237\u8BD5\u7528\u539F\u578B\u65F6\u540C\u6B65\u8BB0\u5F55\uFF0C\u5E76\u5728\u6D4B\u8BD5\u7ED3\u675F\u540E\u7ACB\u5373\u590D\u76D8\u3002",
      en: "Live during usability tests with 3\u20135 users and immediately afterward during debrief."
    },
    steps: [
      {
        zh: "\u5C06\u767D\u677F\u6216\u753B\u5E03\u5206\u4E3A\u56DB\u683C\uFF1A+\uFF08\u7528\u6237\u559C\u6B22\u4E0E\u987A\u7545\u5904\uFF09\u3001\u2212\uFF08\u5361\u987F\u4E0E\u4E0D\u6EE1\u5904\uFF09\u3001?\uFF08\u5F15\u53D1\u7684\u65B0\u7591\u95EE\uFF09\u3001\u2726\uFF08\u73B0\u573A\u5192\u51FA\u7684\u65B0\u70B9\u5B50\uFF09\u3002",
        en: "Divide the canvas into four quadrants: + (Worked well), \u2212 (Friction/Critique), ? (Questions raised), \u2726 (New ideas)."
      },
      {
        zh: "\u6D4B\u8BD5\u65F6\u4FDD\u6301\u201C\u9012\u4E0A\u539F\u578B\u2014\u9000\u540E\u89C2\u5BDF\u2014\u9F13\u52B1\u51FA\u58F0\u601D\u8003\u201D\uFF0C\u7531\u8BB0\u5F55\u5458\u5B9E\u65F6\u5C06\u539F\u8BDD\u586B\u5165\u5BF9\u5E94\u8C61\u9650\u3002",
        en: "Hand over the prototype, step back, invite think-aloud narration, and log verbatim notes in real time."
      },
      {
        zh: "\u590D\u76D8\u65F6\u6309\u201C\u9AD8\u9891\u4E14\u81F4\u547D\u201D\u539F\u5219\u5708\u51FA Top 3 \u5FC5\u6539\u9879\uFF0C\u660E\u786E\u4E0B\u4E00\u8F6E\u539F\u578B\u8981\u8C03\u6574\u7684\u5177\u4F53\u6B65\u9AA4\u3002",
        en: "Debrief by circling the top 3 high-frequency blockers and turning them into concrete iteration tasks."
      }
    ],
    pitfall: {
      zh: "\u628A\u6D4B\u8BD5\u53D8\u6210\u201C\u4EA7\u54C1\u53D1\u5E03\u4F1A\u201D\u4E0D\u505C\u66FF\u7528\u6237\u70B9\u51FB\u548C\u89E3\u91CA\uFF0C\u7ED3\u679C\u53EA\u6536\u83B7\u4E86\u793C\u8C8C\u6027\u7684\u201C\u633A\u597D\u7684\u201D\u3002",
      en: "Pitching the prototype and over-explaining every screen, resulting only in polite compliments."
    }
  }
];
const MICRO_VIDEOS = [
  // =========================================================================
  // VIDEO 1: 55 Years of Design Thinking in 60s
  // =========================================================================
  {
    id: "vid-history",
    title: {
      zh: "60\u79D2\u770B\u61C2\u8BBE\u8BA1\u601D\u7EF4 55 \u5E74\u6F14\u8FDB\u53F2",
      en: "55 Years of Design Thinking in 60s"
    },
    durationLabel: { zh: "00:40 \xB7 4 \u5E55\u52A8\u753B", en: "00:40 \xB7 4 Scenes" },
    category: { zh: "\u5386\u53F2\u6F14\u8FDB", en: "History" },
    voice: "Ethan",
    voiceLabel: { zh: "Ethan \xB7 \u7EAA\u5F55\u7247\u7537\u58F0", en: "Ethan \xB7 Documentary Male" },
    coverBg: "linear-gradient(135deg, #1e293b 0%, #7f1d1d 100%)",
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <line x1="36" y1="108" x2="284" y2="108" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2" stroke-dasharray="4 4"/>
      <circle cx="56" cy="108" r="10" fill="#94a3b8"/>
      <circle cx="124" cy="108" r="12" fill="#f59e0b"/>
      <circle cx="196" cy="108" r="14" fill="#ef4444"/>
      <circle cx="268" cy="108" r="16" fill="#a78bfa"/>
      <text x="56" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#e2e8f0" font-family="system-ui">1969</text>
      <text x="124" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#fde68a" font-family="system-ui">1991</text>
      <text x="196" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#fecaca" font-family="system-ui">2005</text>
      <text x="268" y="138" text-anchor="middle" font-size="11" font-weight="700" fill="#ddd6fe" font-family="system-ui">2025+</text>
      <text x="160" y="54" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff" font-family="system-ui" letter-spacing="0.06em">SIMON \u2192 IDEO \u2192 d.school \u2192 AI</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: "1969\u20131987 \xB7 \u5F53\u8BBE\u8BA1\u6210\u4E3A\u4E00\u95E8\u79D1\u5B66",
          en: "1969\u20131987 \xB7 When Design Became a Science"
        },
        subtitle: {
          zh: "\u897F\u8499\u4E0E\u5F7C\u5F97\xB7\u7F57\u6253\u7834\u201C\u9020\u578B\u201D\u8FB9\u754C\uFF0C\u5C06\u8BBE\u8BA1\u5347\u534E\u4E3A\u6539\u5199\u73B0\u5B9E\u7684\u601D\u7EF4\u65B9\u5F0F\u3002",
          en: "Simon and Rowe lifted design beyond aesthetics into a universal discipline for reshaping reality."
        },
        narration: {
          zh: "1969\u5E74\uFF0C\u8BFA\u8D1D\u5C14\u5956\u5F97\u4E3B\u8D6B\u4F2F\u7279\xB7\u897F\u8499\u629B\u51FA\u4E86\u4E00\u4E2A\u6539\u5199\u4E16\u754C\u7684\u60F3\u6CD5\u2014\u2014\u51E1\u662F\u5C06\u73B0\u72B6\u53D8\u6210\u7406\u60F3\u7684\u8FC7\u7A0B\uFF0C\u90FD\u662F\u8BBE\u8BA1\u3002\u5341\u516B\u5E74\u540E\uFF0C\u54C8\u4F5B\u5B66\u8005\u5F7C\u5F97\xB7\u7F57\u6B63\u5F0F\u547D\u540D\u201C\u8BBE\u8BA1\u601D\u7EF4\u201D\uFF0C\u8BA9\u7834\u89E3\u590D\u6742\u96BE\u9898\u6709\u4E86\u6E05\u6670\u7684\u8D77\u70B9\u3002",
          en: "In 1969, Nobel laureate Herbert Simon offered a radical idea\u2014anyone changing an existing situation into a preferred one is designing. Eighteen years later, Harvard\u2019s Peter Rowe gave that craft its enduring name: Design Thinking."
        },
        bg: "linear-gradient(135deg, #1e293b 0%, #334155 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="64" width="210" height="190" rx="16" fill="#ffffff" fill-opacity="0.08" stroke="#94a3b8" stroke-width="1.5"/>
          <text x="169" y="114" text-anchor="middle" font-size="34" font-weight="800" fill="#f8fafc">1969</text>
          <text x="169" y="148" text-anchor="middle" font-size="15" font-weight="700" fill="#cbd5e1">Herbert Simon</text>
          <text x="169" y="176" text-anchor="middle" font-size="12" fill="#94a3b8">Sciences of the Artificial</text>
          <path d="M 284 160 L 354 160" stroke="#f59e0b" stroke-width="3" stroke-dasharray="6 4">
            <animate attributeName="stroke-dashoffset" from="20" to="0" dur="1.2s" repeatCount="indefinite"/>
          </path>
          <polygon points="354,153 368,160 354,167" fill="#f59e0b"/>
          <rect x="376" y="64" width="200" height="190" rx="16" fill="#3b82f6" fill-opacity="0.16" stroke="#60a5fa" stroke-width="1.5"/>
          <text x="476" y="114" text-anchor="middle" font-size="34" font-weight="800" fill="#ffffff">1987</text>
          <text x="476" y="148" text-anchor="middle" font-size="15" font-weight="700" fill="#bfdbfe">Peter Rowe</text>
          <text x="476" y="176" text-anchor="middle" font-size="12" fill="#93c5fd">Design Thinking</text>
          <circle cx="169" cy="218" r="7" fill="#f59e0b">
            <animate attributeName="r" values="6;9;6" dur="2s" repeatCount="indefinite"/>
          </circle>
          <circle cx="476" cy="218" r="7" fill="#60a5fa">
            <animate attributeName="r" values="6;9;6" dur="2s" begin="0.6s" repeatCount="indefinite"/>
          </circle>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "1991 \xB7 IDEO \u4E0E\u4EBA\u95F4\u70DF\u706B\u91CC\u7684\u4E09\u73AF\u4EA4\u96C6",
          en: "1991 \xB7 IDEO & the Human-Centered Sweet Spot"
        },
        subtitle: {
          zh: "\u8D70\u51FA\u8C61\u7259\u5854\uFF0C\u5728\u7528\u6237\u6E34\u671B\u3001\u6280\u672F\u53EF\u884C\u4E0E\u5546\u4E1A\u53EF\u6301\u7EED\u7684\u4EA4\u6C47\u5904\u70B9\u4EAE\u7A81\u7834\u3002",
          en: "Stepping into real streets to unite what people desire with what endures."
        },
        narration: {
          zh: "\u65F6\u95F4\u6765\u52301991\u5E74\uFF0CIDEO \u628A\u8BBE\u8BA1\u601D\u7EF4\u5E26\u51FA\u4E66\u658B\uFF0C\u63A8\u5411\u70DF\u706B\u6C14\u5341\u8DB3\u7684\u8857\u5934\u3002\u4ED6\u4EEC\u5148\u9759\u9759\u89C2\u5BDF\u666E\u901A\u4EBA\u7684\u56F0\u60D1\uFF0C\u518D\u7528\u80F6\u5E26\u548C\u7EB8\u677F\u642D\u51FA\u7B2C\u4E00\u7248\u539F\u578B\u2014\u2014\u56E0\u4E3A\u771F\u6B63\u7684\u521B\u65B0\uFF0C\u603B\u85CF\u5728\u6E34\u671B\u3001\u6280\u672F\u4E0E\u5546\u4E1A\u7684\u4EA4\u6C47\u5904\u3002",
          en: "In 1991, IDEO carried Design Thinking out of academia and into messy, living streets. Watching real people first and prototyping with tape and cardboard, they searched the sweet spot where desire, feasibility, and viability meet."
        },
        bg: "linear-gradient(135deg, #451a03 0%, #92400e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <g opacity="0.9">
            <circle cx="320" cy="118" r="78" fill="#ef4444" fill-opacity="0.32" stroke="#fca5a5" stroke-width="2">
              <animate attributeName="r" values="74;80;74" dur="3.2s" repeatCount="indefinite"/>
            </circle>
            <circle cx="258" cy="204" r="78" fill="#3b82f6" fill-opacity="0.32" stroke="#93c5fd" stroke-width="2">
              <animate attributeName="r" values="74;80;74" dur="3.2s" begin="0.5s" repeatCount="indefinite"/>
            </circle>
            <circle cx="382" cy="204" r="78" fill="#10b981" fill-opacity="0.32" stroke="#6ee7b7" stroke-width="2">
              <animate attributeName="r" values="74;80;74" dur="3.2s" begin="1s" repeatCount="indefinite"/>
            </circle>
          </g>
          <text x="320" y="92" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">Desirability \xB7 \u6E34\u671B\u5EA6</text>
          <text x="236" y="232" text-anchor="middle" font-size="13" font-weight="700" fill="#dbeafe">Feasibility \xB7 \u53EF\u884C\u6027</text>
          <text x="404" y="232" text-anchor="middle" font-size="13" font-weight="700" fill="#d1fae5">Viability \xB7 \u5546\u4E1A\u6027</text>
          <circle cx="320" cy="172" r="24" fill="#ffffff" fill-opacity="0.92"/>
          <text x="320" y="177" text-anchor="middle" font-size="11.5" font-weight="800" fill="#92400e">INNOVATE</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "2005 \xB7 \u4E24\u5EA7\u706F\u5854\uFF0C\u4E00\u79CD\u5168\u7403\u5171\u521B\u8BED\u8A00",
          en: "2005 \xB7 Two Landmarks, One Global Language"
        },
        subtitle: {
          zh: "\u65AF\u5766\u798F\u4E94\u6B65\u6CD5\u4E0E\u82F1\u56FD\u53CC\u94BB\u6A21\u578B\uFF0C\u8BA9\u6BCF\u4E00\u4E2A\u5B66\u79D1\u90FD\u80FD\u643A\u624B\u63A8\u5F00\u521B\u65B0\u7684\u95E8\u3002",
          en: "Stanford\u2019s five stages and the Double Diamond gave every discipline a shared map to innovate."
        },
        narration: {
          zh: "2005\u5E74\uFF0C\u4E24\u5EA7\u706F\u5854\u540C\u65F6\u70B9\u4EAE\u3002\u65AF\u5766\u798F\u8BBE\u8BA1\u5B66\u9662\u51DD\u7EC3\u51FA\u4E94\u6B65\u6CD5\uFF0C\u82F1\u56FD\u8BBE\u8BA1\u59D4\u5458\u4F1A\u7ED8\u51FA\u53CC\u94BB\u6A21\u578B\u2014\u2014\u4ECE\u6B64\uFF0C\u65E0\u8BBA\u4F60\u662F\u5DE5\u7A0B\u5E08\u3001\u533B\u751F\u8FD8\u662F\u5B66\u751F\uFF0C\u90FD\u80FD\u6CBF\u7740\u201C\u5148\u53D1\u6563\u3001\u518D\u6536\u655B\u201D\u7684\u8282\u62CD\uFF0C\u4E00\u8D77\u63A8\u5F00\u521B\u65B0\u7684\u95E8\u3002",
          en: "In 2005, two landmarks lit the map together. Stanford\u2019s d.school distilled five intuitive stages, while the UK Design Council unveiled the Double Diamond\u2014handing engineers, teachers, and students everywhere a shared rhythm to co-create."
        },
        bg: "linear-gradient(135deg, #7f1d1d 0%, #b83a3a 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <g transform="translate(46, 118)">
            <rect x="0" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="48" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">01</text>
            <text x="48" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Empathize</text>

            <rect x="112" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="160" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">02</text>
            <text x="160" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Define</text>

            <rect x="224" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="272" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">03</text>
            <text x="272" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Ideate</text>

            <rect x="336" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="384" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">04</text>
            <text x="384" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Prototype</text>

            <rect x="448" y="0" width="96" height="64" rx="14" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="1.6"/>
            <text x="496" y="28" text-anchor="middle" font-size="12" font-weight="800" fill="#fecaca">05</text>
            <text x="496" y="48" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">Test</text>

            <circle cx="48" cy="-18" r="6" fill="#fde047">
              <animate attributeName="cx" values="48;160;272;384;496;48" dur="5s" repeatCount="indefinite"/>
            </circle>
          </g>
          <text x="320" y="246" text-anchor="middle" font-size="13" font-weight="600" fill="#fee2e2" letter-spacing="0.06em">STANFORD d.school \xB7 5 STAGES + DOUBLE DIAMOND</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "2025+ \xB7 AIDT\uFF0C\u628A\u65F6\u95F4\u8FD8\u7ED9\u5171\u60C5\u4E0E\u60F3\u8C61",
          en: "2025+ \xB7 AIDT: Returning Time to Empathy"
        },
        subtitle: {
          zh: "\u672C\u5730 AI \u63A5\u7BA1\u8BB0\u5F55\u4E0E\u5236\u56FE\uFF0C\u8BA9\u4EBA\u7C7B\u4E13\u6CE8\u4E8E\u503E\u542C\u3001\u5224\u65AD\u4E0E\u521B\u9020\u6027\u98DE\u8DC3\u3002",
          en: "Local AI handles the friction so humans can focus on listening, judgment, and bold leaps."
        },
        narration: {
          zh: "\u4ECA\u5929\uFF0C\u6545\u4E8B\u5199\u5230\u4F60\u773C\u524D\u3002AIDT \u628A\u672C\u5730\u5927\u6A21\u578B\u3001\u5B9E\u65F6\u8F6C\u5199\u4E0E\u6982\u5FF5\u751F\u56FE\u878D\u5165\u4E03\u6B65\u5DE5\u4F5C\u574A\u2014\u2014\u5F53 AI \u63A5\u7BA1\u7E41\u7410\u8BB0\u5F55\uFF0C\u4EBA\u7C7B\u4FBF\u62E5\u6709\u4E86\u6700\u5962\u4F88\u7684\u793C\u7269\uFF1A\u53BB\u503E\u542C\u4E00\u58F0\u53F9\u6C14\uFF0C\u53BB\u6784\u60F3\u4E00\u4E2A\u66F4\u6E29\u67D4\u7684\u672A\u6765\u3002",
          en: "Today, the next chapter opens with you. AIDT weaves local AI, live transcription, and instant visual renders into a seven-step studio\u2014freeing humans from clerical noise to listen deeper, judge wisely, and imagine a kinder future."
        },
        bg: "linear-gradient(135deg, #312e81 0%, #6d28d9 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <circle cx="320" cy="156" r="56" fill="#ffffff" fill-opacity="0.14" stroke="#c4b5fd" stroke-width="2"/>
          <circle cx="320" cy="156" r="88" fill="none" stroke="#a78bfa" stroke-width="1.2" stroke-dasharray="6 6">
            <animateTransform attributeName="transform" type="rotate" from="0 320 156" to="360 320 156" dur="14s" repeatCount="indefinite"/>
          </circle>
          <text x="320" y="152" text-anchor="middle" font-size="22" font-weight="800" fill="#ffffff">AIDT</text>
          <text x="320" y="174" text-anchor="middle" font-size="11" font-weight="600" fill="#ddd6fe">Human + Local AI</text>

          <rect x="64" y="72" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="132" y="99" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">Local LLM \u5F15\u5BFC</text>

          <rect x="440" y="72" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="508" y="99" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">Live ASR \u8BBF\u8C08\u8F6C\u5199</text>

          <rect x="64" y="200" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="132" y="227" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">SD \u6982\u5FF5\u539F\u578B\u56FE</text>

          <rect x="440" y="200" width="136" height="44" rx="12" fill="#ffffff" fill-opacity="0.12" stroke="#ddd6fe" stroke-width="1.2"/>
          <text x="508" y="227" text-anchor="middle" font-size="12.5" font-weight="700" fill="#ffffff">A1 \u62A5\u544A\u81EA\u52A8\u751F\u6210</text>
        </svg>`
      }
    ]
  },
  // =========================================================================
  // VIDEO 2: Double Diamond — Diverge Before Converge
  // =========================================================================
  {
    id: "vid-diamond",
    title: {
      zh: "\u53CC\u94BB\u6A21\u578B\uFF1A\u4E3A\u4EC0\u4E48\u5FC5\u987B\u5148\u53D1\u6563\u518D\u6536\u655B\uFF1F",
      en: "Double Diamond: Diverge Before Converge"
    },
    durationLabel: { zh: "00:40 \xB7 4 \u5E55\u52A8\u753B", en: "00:40 \xB7 4 Scenes" },
    category: { zh: "\u6838\u5FC3\u6846\u67B6", en: "Framework" },
    voice: "Ethan",
    voiceLabel: { zh: "Ethan \xB7 \u7EAA\u5F55\u7247\u7537\u58F0", en: "Ethan \xB7 Documentary Male" },
    coverBg: "linear-gradient(135deg, #991b1b 0%, #0f766e 100%)",
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <polygon points="34,94 97,46 160,94 97,142" fill="#ffffff" fill-opacity="0.18" stroke="#fecaca" stroke-width="2.2"/>
      <polygon points="160,94 223,46 286,94 223,142" fill="#ffffff" fill-opacity="0.18" stroke="#99f6e4" stroke-width="2.2"/>
      <circle cx="160" cy="94" r="6" fill="#ffffff"/>
      <text x="97" y="98" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" font-family="system-ui">PROBLEM</text>
      <text x="223" y="98" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" font-family="system-ui">SOLUTION</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: "\u6700\u6602\u8D35\u7684\u9677\u9631\uFF1A\u628A\u9519\u9898\u7B54\u5F97\u5F88\u6F02\u4EAE",
          en: "The Costliest Trap: Perfecting the Wrong Answer"
        },
        subtitle: {
          zh: "\u8DF3\u8FC7\u95EE\u9898\u63A2\u7D22\u76F4\u5954\u65B9\u6848\uFF0C\u5F80\u5F80\u53EA\u662F\u7528 80% \u7684\u5FC3\u8840\u6253\u9020\u6CA1\u4EBA\u9700\u8981\u7684\u7CBE\u81F4\u5916\u58F3\u3002",
          en: "Rushing past discovery means spending 80% of your craft building something nobody asked for."
        },
        narration: {
          zh: "\u4F60\u4E00\u5B9A\u89C1\u8FC7\u8FD9\u4E00\u5E55\uFF1A\u521A\u62FF\u5230\u9898\u76EE\u4E0D\u5230\u4E94\u5206\u949F\uFF0C\u4F1A\u8BAE\u5BA4\u91CC\u5DF2\u7ECF\u5F00\u59CB\u4E89\u8BBA\u6309\u94AE\u8BE5\u653E\u54EA\u513F\u3002\u7ED3\u679C\u5FD9\u6D3B\u4E24\u5468\uFF0C\u624D\u53D1\u73B0\u7528\u6237\u6839\u672C\u4E0D\u9700\u8981\u5B83\u3002\u53CC\u94BB\u6A21\u578B\u7684\u7B2C\u4E00\u6761\u667A\u6167\uFF0C\u5C31\u662F\u628A\u201C\u95EE\u9898\u201D\u4E0E\u201C\u65B9\u6848\u201D\u5F7B\u5E95\u5206\u5F00\u3002",
          en: "You have seen this movie before: five minutes into a brief, the room is already debating button colors\u2014only to learn weeks later no one needed the app. The Double Diamond begins by separating problem from solution."
        },
        bg: "linear-gradient(135deg, #18181b 0%, #3f3f46 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <line x1="90" y1="160" x2="520" y2="160" stroke="#ef4444" stroke-width="3" stroke-dasharray="8 6"/>
          <circle cx="90" cy="160" r="14" fill="#f8fafc"/>
          <text x="90" y="196" text-anchor="middle" font-size="12" font-weight="700" fill="#e4e4e7">Brief \u547D\u9898</text>
          <circle cx="520" cy="160" r="16" fill="#ef4444"/>
          <path d="M512 152 L528 168 M528 152 L512 168" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>
          <text x="520" y="198" text-anchor="middle" font-size="12" font-weight="700" fill="#fca5a5">Wrong Solution</text>
          <circle cx="90" cy="160" r="7" fill="#fbbf24">
            <animate attributeName="cx" values="90;520" dur="2.6s" repeatCount="indefinite"/>
          </circle>
          <text x="305" y="136" text-anchor="middle" font-size="14" font-weight="700" fill="#fca5a5">\u8DF3\u8FC7\u8C03\u7814 \xB7 \u76F4\u5954\u9884\u8BBE\u65B9\u6848 \u2715</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u7B2C\u4E00\u9897\u94BB\u77F3\uFF1A\u5148\u655E\u5F00\u89C6\u91CE\uFF0C\u518D\u7CBE\u51C6\u843D\u951A",
          en: "Diamond 1: Explore Wide, Anchor Deep"
        },
        subtitle: {
          zh: "\u8D70\u8FDB\u771F\u5B9E\u573A\u666F\u641C\u96C6\u610F\u5916\u7EBF\u7D22\uFF0C\u518D\u5C06\u5176\u51DD\u7EC3\u4E3A\u4E00\u53E5\u76F4\u51FB\u75DB\u70B9\u7684 HMW\u3002",
          en: "Gather surprising human clues in the field, then distill them into one piercing HMW."
        },
        narration: {
          zh: "\u7B2C\u4E00\u9897\u94BB\u77F3\uFF0C\u5C5E\u4E8E\u672A\u77E5\u7684\u95EE\u9898\u7A7A\u95F4\u3002\u6211\u4EEC\u5148\u50CF\u63A2\u9669\u5BB6\u4E00\u6837\u5411\u5916\u53D1\u6563\uFF0C\u8D70\u8FDB\u73B0\u573A\u542C\u89C1\u610F\u60F3\u4E0D\u5230\u7684\u6545\u4E8B\uFF1B\u518D\u51B7\u9759\u6536\u655B\uFF0C\u628A\u6EE1\u5899\u7EBF\u7D22\u953B\u9020\u6210\u4E00\u53E5\u76F4\u51FB\u8981\u5BB3\u7684\u53D1\u95EE\u2014\u2014\u786E\u4FDD\u6211\u4EEC\u771F\u6B63\u5728\u505A\u6B63\u786E\u7684\u4E8B\u3002",
          en: "The first diamond belongs to discovery. First, diverge outward like a field explorer, collecting unexpected human truths; then converge inward into one piercing question\u2014making certain you are solving the right problem."
        },
        bg: "linear-gradient(135deg, #7f1d1d 0%, #b83a3a 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <polygon points="100,160 320,56 540,160 320,264" fill="#ffffff" fill-opacity="0.14" stroke="#ffffff" stroke-width="2.5"/>
          <line x1="320" y1="56" x2="320" y2="264" stroke="#fecaca" stroke-width="1.5" stroke-dasharray="5 5"/>
          <text x="218" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DISCOVER \u2197</text>
          <text x="218" y="180" text-anchor="middle" font-size="12" fill="#fee2e2">\u8BBF\u8C08 \xB7 \u89C2\u5BDF \xB7 \u75DB\u70B9\u7EBF\u7D22</text>
          <text x="422" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DEFINE \u2198</text>
          <text x="422" y="180" text-anchor="middle" font-size="12" fill="#fee2e2">\u753B\u50CF \xB7 \u6D1E\u5BDF \xB7 HMW</text>
          <circle cx="540" cy="160" r="10" fill="#fde047">
            <animate attributeName="r" values="8;12;8" dur="1.8s" repeatCount="indefinite"/>
          </circle>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u7B2C\u4E8C\u9897\u94BB\u77F3\uFF1A\u5148\u75AF\u72C2\u7EFD\u653E\uFF0C\u518D\u771F\u5B9E\u6DEC\u70BC",
          en: "Diamond 2: Imagine Wildly, Refine in Reality"
        },
        subtitle: {
          zh: "\u56F4\u7ED5\u597D\u95EE\u9898\u6FC0\u8361\u51FA\u591A\u5143\u89E3\u6CD5\uFF0C\u518D\u7528\u4F4E\u4FDD\u771F\u539F\u578B\u8BA9\u771F\u5B9E\u7528\u6237\u6295\u7968\u3002",
          en: "Spark competing possibilities around the challenge, then let real users shape the winner."
        },
        narration: {
          zh: "\u63E1\u7D27\u90A3\u53E5\u597D\u95EE\u9898\uFF0C\u624D\u7B97\u8E0F\u5165\u7B2C\u4E8C\u9897\u94BB\u77F3\u3002\u8FD9\u4E00\u6B21\uFF0C\u6211\u4EEC\u5148\u5927\u80C6\u53D1\u6563\uFF0C\u7528\u75AF\u72C2\u516B\u5206\u949F\u753B\u4E0B\u622A\u7136\u4E0D\u540C\u7684\u89E3\u6CD5\uFF1B\u518D\u8FC5\u901F\u505A\u6210\u7EB8\u9762\u539F\u578B\u9012\u5230\u7528\u6237\u624B\u91CC\uFF0C\u8BA9\u771F\u5B9E\u4E16\u754C\u7684\u56DE\u58F0\uFF0C\u5E2E\u6211\u4EEC\u7B5B\u51FA\u6700\u52A8\u4EBA\u7684\u7B54\u6848\u3002",
          en: "Only with that sharp question do you enter the second diamond. Diverge boldly with rough sketches and wild alternatives, then hand scrappy prototypes to real people\u2014letting lived reactions guide what survives into reality."
        },
        bg: "linear-gradient(135deg, #064e3b 0%, #0a7a61 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <polygon points="100,160 320,56 540,160 320,264" fill="#ffffff" fill-opacity="0.14" stroke="#ffffff" stroke-width="2.5"/>
          <line x1="320" y1="56" x2="320" y2="264" stroke="#a7f3d0" stroke-width="1.5" stroke-dasharray="5 5"/>
          <text x="218" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DEVELOP \u2197</text>
          <text x="218" y="180" text-anchor="middle" font-size="12" fill="#d1fae5">Crazy 8s \xB7 SCAMPER</text>
          <text x="422" y="156" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff">DELIVER \u2198</text>
          <text x="422" y="180" text-anchor="middle" font-size="12" fill="#d1fae5">\u5FEB\u901F\u539F\u578B \xB7 \u53CD\u9988\u8FED\u4EE3</text>
          <circle cx="540" cy="160" r="10" fill="#34d399">
            <animate attributeName="r" values="8;12;8" dur="1.8s" repeatCount="indefinite"/>
          </circle>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u5982\u547C\u5438\u822C\u7684\u521B\u65B0\u8282\u62CD\uFF1A\u968F\u65F6\u56DE\u6EAF\uFF0C\u6C38\u4E0D\u6B62\u6B65",
          en: "The Breathing Rhythm of Great Design"
        },
        subtitle: {
          zh: "\u5148\u505A\u6B63\u786E\u7684\u4E8B\uFF0C\u518D\u628A\u4E8B\u505A\u6B63\u786E\u2014\u2014\u6BCF\u4E00\u6B21\u56DE\u6EAF\uFF0C\u90FD\u8BA9\u4F60\u66F4\u9760\u8FD1\u771F\u76F8\u3002",
          en: "First design the right thing, then design things right\u2014looping back whenever truth calls."
        },
        narration: {
          zh: "\u628A\u53CC\u94BB\u60F3\u8C61\u6210\u4E00\u6B21\u6DF1\u547C\u5438\u2014\u2014\u5438\u6C14\u65F6\u655E\u5F00\u60F3\u8C61\uFF0C\u547C\u6C14\u65F6\u679C\u65AD\u53D6\u820D\u3002\u5B83\u66F4\u4E0D\u662F\u4E00\u6761\u5355\u884C\u9053\uFF1A\u53EA\u8981\u6D4B\u8BD5\u63ED\u5F00\u4E86\u65B0\u771F\u76F8\uFF0C\u5C31\u52C7\u6562\u8F6C\u8EAB\u518D\u8D70\u4E00\u5708\u3002\u5148\u505A\u6B63\u786E\u7684\u4E8B\uFF0C\u518D\u628A\u4E8B\u505A\u6B63\u786E\uFF0C\u521B\u65B0\u4FBF\u6709\u4E86\u65B9\u5411\u3002",
          en: "Think of the Double Diamond as breathing\u2014inhale wide without judgment, exhale with decisive clarity. And it is never a one-way street: whenever testing reveals a deeper truth, loop back freely. Design the right thing, then design it right."
        },
        bg: "linear-gradient(135deg, #1e1b4b 0%, #0f766e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <polygon points="60,160 190,82 320,160 190,238" fill="#ef4444" fill-opacity="0.24" stroke="#fca5a5" stroke-width="2.2"/>
          <polygon points="320,160 450,82 580,160 450,238" fill="#10b981" fill-opacity="0.24" stroke="#6ee7b7" stroke-width="2.2"/>
          <path d="M 480 236 C 400 290, 240 290, 170 236" fill="none" stroke="#fde047" stroke-width="2.2" stroke-dasharray="6 4">
            <animate attributeName="stroke-dashoffset" from="24" to="0" dur="1.6s" repeatCount="indefinite"/>
          </path>
          <text x="320" y="294" text-anchor="middle" font-size="12.5" font-weight="700" fill="#fde047">\u21BB Iterate Anytime \xB7 \u968F\u65F6\u56DE\u6EAF\u8FED\u4EE3</text>
          <text x="190" y="165" text-anchor="middle" font-size="13.5" font-weight="800" fill="#ffffff">\u505A\u6B63\u786E\u7684\u4E8B</text>
          <text x="450" y="165" text-anchor="middle" font-size="13.5" font-weight="800" fill="#ffffff">\u628A\u4E8B\u505A\u6B63\u786E</text>
        </svg>`
      }
    ]
  },
  // =========================================================================
  // VIDEO 3: 6 Essential Design Thinking Mindsets
  // =========================================================================
  {
    id: "vid-mindset",
    title: {
      zh: "\u65B0\u624B\u5FC5\u5B66\uFF1A\u8BBE\u8BA1\u601D\u7EF4 6 \u5927\u6838\u5FC3 Mindset",
      en: "6 Essential Design Thinking Mindsets"
    },
    durationLabel: { zh: "00:40 \xB7 4 \u5E55\u52A8\u753B", en: "00:40 \xB7 4 Scenes" },
    category: { zh: "\u601D\u7EF4\u5FC3\u667A", en: "Mindsets" },
    voice: "Cherry",
    voiceLabel: { zh: "Cherry \xB7 \u5BFC\u5E08\u5973\u58F0", en: "Cherry \xB7 Mentor Female" },
    coverBg: "linear-gradient(135deg, #1d4ed8 0%, #6d28d9 100%)",
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <g fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.5">
        <rect x="34" y="34" width="76" height="48" rx="10"/>
        <rect x="122" y="34" width="76" height="48" rx="10"/>
        <rect x="210" y="34" width="76" height="48" rx="10"/>
        <rect x="34" y="96" width="76" height="48" rx="10"/>
        <rect x="122" y="96" width="76" height="48" rx="10"/>
        <rect x="210" y="96" width="76" height="48" rx="10"/>
      </g>
      <text x="72" y="63" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">01 \u5171\u60C5</text>
      <text x="160" y="63" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">02 \u6A21\u7CCA</text>
      <text x="248" y="63" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">03 \u5C55\u793A</text>
      <text x="72" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">04 \u8BD5\u9519</text>
      <text x="160" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">05 \u5EF6\u8FDF</text>
      <text x="248" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">06 \u5171\u521B</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: "\u753B\u5E03\u662F\u821E\u53F0\uFF0C\u5FC3\u667A\u624D\u662F\u7075\u9B42",
          en: "Canvases Are the Stage; Mindsets Are the Soul"
        },
        subtitle: {
          zh: "\u6EE1\u5899\u4FBF\u5229\u8D34\u5E76\u4E0D\u7B49\u4E8E\u521B\u65B0\uFF0C\u771F\u6B63\u70B9\u4EAE\u5DE5\u4F5C\u574A\u7684\u662F 6 \u79CD\u5E95\u5C42\u601D\u7EF4\u4E60\u60EF\u3002",
          en: "Sticky notes alone never spark breakthroughs\u2014six creative mindsets bring every studio to life."
        },
        narration: {
          zh: "\u628A\u6574\u9762\u5899\u8D34\u6EE1\u4E94\u989C\u516D\u8272\u7684\u4FBF\u5229\u8D34\uFF0C\u5C31\u7B49\u4E8E\u5728\u505A\u8BBE\u8BA1\u601D\u7EF4\u4E86\u5417\uFF1F\u5176\u5B9E\uFF0C\u753B\u5E03\u548C\u5DE5\u5177\u53EA\u662F\u821E\u53F0\u2014\u2014\u771F\u6B63\u8BA9\u5DE5\u4F5C\u574A\u53D1\u5149\u7684\uFF0C\u85CF\u5728\u56E2\u961F\u7684\u516D\u79CD\u5E95\u5C42\u5FC3\u667A\u91CC\u3002",
          en: "Does covering a wall in colorful sticky notes automatically mean you are practicing Design Thinking? Not quite. Canvases are only the stage\u2014what makes a studio come alive are six quiet, transformative mindsets."
        },
        bg: "linear-gradient(135deg, #1e3a8a 0%, #3730a3 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <circle cx="320" cy="160" r="88" fill="#ffffff" fill-opacity="0.1" stroke="#93c5fd" stroke-width="2"/>
          <circle cx="320" cy="160" r="52" fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-width="2">
            <animate attributeName="r" values="48;56;48" dur="2.6s" repeatCount="indefinite"/>
          </circle>
          <text x="320" y="156" text-anchor="middle" font-size="22" font-weight="800" fill="#ffffff">6 MINDSETS</text>
          <text x="320" y="178" text-anchor="middle" font-size="11.5" fill="#dbeafe">The Operating System</text>
          <circle cx="150" cy="96" r="10" fill="#f87171"/>
          <circle cx="490" cy="96" r="10" fill="#34d399"/>
          <circle cx="130" cy="218" r="10" fill="#fbbf24"/>
          <circle cx="510" cy="218" r="10" fill="#c084fc"/>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "01 \u4EE5\u4EBA\u4E3A\u672C  &  02 \u62E5\u62B1\u6A21\u7CCA",
          en: "01 Human Empathy & 02 Embrace Ambiguity"
        },
        subtitle: {
          zh: "\u653E\u4E0B\u201C\u6211\u4EE5\u4E3A\u201D\u8D70\u8FD1\u771F\u5B9E\u4EBA\u7FA4\uFF0C\u5728\u8FF7\u96FE\u672A\u6563\u65F6\u4F9D\u7136\u4FDD\u6301\u63A2\u7D22\u7684\u4ECE\u5BB9\u3002",
          en: "Trade assumptions for curiosity, and stay calm in the mist until deeper truths appear."
        },
        narration: {
          zh: "\u524D\u4E24\u79CD\u5FC3\u667A\uFF0C\u6559\u4F60\u770B\u89C1\u771F\u76F8\u3002\u4EE5\u4EBA\u4E3A\u672C\uFF0C\u63D0\u9192\u4F60\u653E\u4E0B\u201C\u6211\u4EE5\u4E3A\u201D\uFF0C\u53BB\u542C\u89C1\u7528\u6237\u672A\u8BF4\u51FA\u53E3\u7684\u6E34\u671B\uFF1B\u62E5\u62B1\u6A21\u7CCA\uFF0C\u8BA9\u4F60\u5728\u6D53\u96FE\u91CC\u4F9D\u7136\u6C89\u5F97\u4F4F\u6C14\uFF0C\u4E0D\u6025\u7740\u6293\u8D77\u7B2C\u4E00\u4E2A\u5E73\u5EB8\u7B54\u6848\u3002",
          en: "The first two mindsets sharpen how you see. Human empathy asks you to trade assumptions for curiosity, while embracing ambiguity lets you breathe calmly in the fog instead of grabbing the first safe answer."
        },
        bg: "linear-gradient(135deg, #881337 0%, #1d4ed8 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#fda4af" stroke-width="1.8"/>
          <text x="182" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#fda4af">01</text>
          <text x="182" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">\u4EE5\u4EBA\u4E3A\u672C \xB7 Empathy</text>
          <text x="182" y="192" text-anchor="middle" font-size="12" fill="#ffe4e6">\u503E\u542C\u539F\u8BDD \xB7 \u89C2\u5BDF\u771F\u5B9E\u573A\u666F</text>

          <rect x="340" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#93c5fd" stroke-width="1.8"/>
          <text x="458" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#93c5fd">02</text>
          <text x="458" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">\u62E5\u62B1\u6A21\u7CCA \xB7 Ambiguity</text>
          <text x="458" y="192" text-anchor="middle" font-size="12" fill="#dbeafe">\u5EF6\u540E\u5B9A\u8BBA \xB7 \u4EAB\u53D7\u63A2\u7D22\u8FC7\u7A0B</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "03 \u5C55\u793A\u800C\u975E\u7A7A\u8C08  &  04 \u5FEB\u901F\u8BD5\u9519",
          en: "03 Show, Don\u2019t Tell & 04 Fail Early"
        },
        subtitle: {
          zh: "\u4E09\u5206\u949F\u8349\u56FE\u80DC\u8FC7\u534A\u5C0F\u65F6\u7A7A\u8FA9\uFF0C\u628A\u539F\u578B\u5F53\u4E50\u9AD8\u800C\u975E\u74F7\u5668\uFF0C\u8D8A\u5FEB\u8FED\u4EE3\u8D8A\u60CA\u8273\u3002",
          en: "A three-minute sketch beats endless debate\u2014treat prototypes like LEGO, not porcelain."
        },
        narration: {
          zh: "\u63A5\u4E0B\u6765\uFF0C\u662F\u628A\u7075\u611F\u843D\u5730\u7684\u53CC\u5F15\u64CE\u3002\u5C55\u793A\u800C\u975E\u7A7A\u8C08\uFF0C\u7528\u4E09\u5206\u949F\u6F66\u8349\u8349\u56FE\u7EC8\u7ED3\u534A\u5C0F\u65F6\u4E89\u6267\uFF1B\u5FEB\u901F\u8BD5\u9519\uFF0C\u628A\u539F\u578B\u5F53\u6210\u4E50\u9AD8\u800C\u975E\u74F7\u5668\u2014\u2014\u8D8A\u65E9\u53D1\u73B0\u54EA\u91CC\u884C\u4E0D\u901A\uFF0C\u5C31\u8D8A\u5FEB\u9047\u89C1\u60CA\u559C\u3002",
          en: "Next come the engines of momentum. Show, don\u2019t tell settles half-hour debates with a three-minute sketch, while failing early treats prototypes like LEGO, not porcelain\u2014turning every stumble into faster discovery."
        },
        bg: "linear-gradient(135deg, #065f46 0%, #92400e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#6ee7b7" stroke-width="1.8"/>
          <text x="182" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#6ee7b7">03</text>
          <text x="182" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">\u5C55\u793A\u800C\u975E\u7A7A\u8C08</text>
          <text x="182" y="192" text-anchor="middle" font-size="12" fill="#d1fae5">\u8349\u56FE \xB7 \u6545\u4E8B\u677F \xB7 \u4F4E\u4FDD\u771F\u6A21\u578B</text>

          <rect x="340" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#fcd34d" stroke-width="1.8"/>
          <text x="458" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#fcd34d">04</text>
          <text x="458" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">\u5FEB\u901F\u8BD5\u9519\u8FED\u4EE3</text>
          <text x="458" y="192" text-anchor="middle" font-size="12" fill="#fef3c7">\u5C0F\u6B65\u9A8C\u8BC1 \xB7 \u628A\u5931\u8D25\u53D8\u6D1E\u89C1</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "05 \u5EF6\u8FDF\u8BC4\u5224  &  06 \u8DE8\u5B66\u79D1\u5171\u521B",
          en: "05 Defer Judgment & 06 Radical Collaboration"
        },
        subtitle: {
          zh: "\u7528\u201C\u662F\u7684\uFF0C\u800C\u4E14\u2026\u2026\u201D\u5B88\u62A4\u8106\u5F31\u706B\u82B1\uFF0C\u50CF\u7235\u58EB\u4E50\u961F\u822C\u5728\u78B0\u649E\u4E2D\u5373\u5174\u5408\u594F\u3002",
          en: "Protect fragile sparks with \u201CYes, and\u2026\u201D and riff together like a jazz ensemble."
        },
        narration: {
          zh: "\u6700\u540E\u4E24\u79CD\u5FC3\u667A\uFF0C\u51B3\u5B9A\u56E2\u961F\u80FD\u8D70\u591A\u8FDC\u3002\u53D1\u6563\u65F6\u5EF6\u8FDF\u8BC4\u5224\uFF0C\u7528\u201C\u662F\u7684\uFF0C\u800C\u4E14\u2026\u2026\u201D\u62A4\u4F4F\u6BCF\u9897\u8106\u5F31\u706B\u82B1\uFF1B\u8DE8\u5B66\u79D1\u5171\u521B\uFF0C\u8BA9\u4E0D\u540C\u80CC\u666F\u50CF\u7235\u58EB\u4E50\u961F\u822C\u5373\u5174\u5408\u594F\u2014\u2014\u5F53\u5FC3\u667A\u5C31\u4F4D\uFF0C\u597D\u70B9\u5B50\u81EA\u7136\u751F\u957F\u3002",
          en: "The final two mindsets unlock the whole room. Defer judgment with \u201CYes, and\u2026\u201D to protect fragile sparks, and collaborate radically like a jazz ensemble\u2014because when the right mindsets take root, great ideas grow naturally."
        },
        bg: "linear-gradient(135deg, #4c1d95 0%, #0f766e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="64" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#ddd6fe" stroke-width="1.8"/>
          <text x="182" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#ddd6fe">05</text>
          <text x="182" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">\u5EF6\u8FDF\u8BC4\u5224 \xB7 Yes, and</text>
          <text x="182" y="192" text-anchor="middle" font-size="12" fill="#ede9fe">\u5148\u91CF\u540E\u8D28 \xB7 \u4FDD\u62A4\u8106\u5F31\u706B\u82B1</text>

          <rect x="340" y="68" width="236" height="184" rx="18" fill="#ffffff" fill-opacity="0.14" stroke="#5eead4" stroke-width="1.8"/>
          <text x="458" y="122" text-anchor="middle" font-size="30" font-weight="800" fill="#5eead4">06</text>
          <text x="458" y="160" text-anchor="middle" font-size="17" font-weight="700" fill="#ffffff">\u8DE8\u5B66\u79D1\u5171\u521B</text>
          <text x="458" y="192" text-anchor="middle" font-size="12" fill="#ccfbf1">\u9759\u9ED8\u4E66\u5199 \xB7 \u591A\u89C6\u89D2\u78B0\u649E</text>
        </svg>`
      }
    ]
  },
  // =========================================================================
  // VIDEO 4: Running an Unbiased Empathy Interview (Step 02)
  // =========================================================================
  {
    id: "vid-interview",
    title: {
      zh: "\u5982\u4F55\u505A\u597D\u4E00\u573A\u4E0D\u5E26\u504F\u89C1\u7684\u540C\u7406\u5FC3\u8BBF\u8C08",
      en: "Running an Unbiased Empathy Interview"
    },
    durationLabel: { zh: "00:40 \xB7 4 \u5E55\u52A8\u753B", en: "00:40 \xB7 4 Scenes" },
    category: { zh: "Step 02 \u5B9E\u6218", en: "Step 02 Practice" },
    voice: "Cherry",
    voiceLabel: { zh: "Cherry \xB7 \u5BFC\u5E08\u5973\u58F0", en: "Cherry \xB7 Mentor Female" },
    stepIndex: 1,
    coverBg: "linear-gradient(135deg, #9f1239 0%, #b83a3a 100%)",
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <rect x="44" y="42" width="124" height="52" rx="14" fill="#ffffff" fill-opacity="0.2" stroke="#ffffff" stroke-width="1.8"/>
      <text x="106" y="73" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="system-ui">Tell me a story...</text>
      <rect x="152" y="96" width="124" height="48" rx="14" fill="#fde047" fill-opacity="0.22" stroke="#fde047" stroke-width="1.8"/>
      <text x="214" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#fef08a" font-family="system-ui">Last week I felt...</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: "\u94C1\u5F8B\u4E00\uFF1A\u6253\u635E\u771F\u5B9E\u6545\u4E8B\uFF0C\u62D2\u7EDD\u5047\u8BBE\u63A8\u9500",
          en: "Rule 1: Gather Real Stories, Skip Hypotheticals"
        },
        subtitle: {
          zh: "\u5C11\u95EE\u201C\u4F60\u4F1A\u7528\u5417\u201D\uFF0C\u591A\u95EE\u201C\u80FD\u8BB2\u8BB2\u6700\u8FD1\u4E00\u6B21\u8BA9\u4F60\u5361\u4F4F\u7684\u7ECF\u8FC7\u5417\uFF1F\u201D",
          en: "Trade \u201CWould you use this?\u201D for \u201CWalk me through the last time you felt stuck.\u201D"
        },
        narration: {
          zh: "\u60F3\u8C61\u4F60\u8D70\u8FDB\u4E00\u5BB6\u5496\u5561\u9986\uFF0C\u5148\u522B\u6025\u7740\u63A8\u9500\u4F60\u7684\u70B9\u5B50\u2014\u2014\u95EE\u201C\u4F60\u4F1A\u7528\u8FD9\u4E2A\u529F\u80FD\u5417\u201D\uFF0C\u5F80\u5F80\u53EA\u6362\u6765\u793C\u8C8C\u7684\u70B9\u5934\u3002\u6362\u4E00\u53E5\u201C\u80FD\u8BB2\u8BB2\u4E0A\u6B21\u5361\u4F4F\u4F60\u7684\u7ECF\u8FC7\u5417\uFF1F\u201D\uFF0C\u771F\u5B9E\u7684\u6545\u4E8B\u624D\u4F1A\u5411\u4F60\u655E\u5F00\u3002",
          en: "Picture sitting across from someone at a caf\xE9. Pitching \u201CWould you use this feature?\u201D only earns polite nods. Ask instead, \u201CWalk me through the last time you felt stuck\u201D\u2014and watch real stories unfold."
        },
        bg: "linear-gradient(135deg, #881337 0%, #be123c 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="56" y="76" width="244" height="156" rx="16" fill="#000000" fill-opacity="0.25" stroke="#fda4af" stroke-width="1.5" stroke-dasharray="5 4"/>
          <text x="178" y="114" text-anchor="middle" font-size="13" font-weight="800" fill="#fda4af">\u2715 AVOID \xB7 \u907F\u514D</text>
          <text x="178" y="152" text-anchor="middle" font-size="14" font-weight="600" fill="#ffe4e6">\u201C\u4F60\u89C9\u5F97\u6211\u4EEC\u8FD9\u4E2A</text>
          <text x="178" y="176" text-anchor="middle" font-size="14" font-weight="600" fill="#ffe4e6">\u65B0\u529F\u80FD\u597D\u7528\u5417\uFF1F\u201D</text>

          <rect x="340" y="76" width="244" height="156" rx="16" fill="#ffffff" fill-opacity="0.16" stroke="#6ee7b7" stroke-width="2.2"/>
          <text x="462" y="114" text-anchor="middle" font-size="13" font-weight="800" fill="#6ee7b7">\u2713 ASK \xB7 \u63A8\u8350</text>
          <text x="462" y="152" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">\u201C\u80FD\u8BB2\u8BB2\u6700\u8FD1\u4E00\u6B21</text>
          <text x="462" y="176" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">\u8BA9\u4F60\u5361\u4F4F\u7684\u7ECF\u5386\u5417\uFF1F\u201D</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u94C1\u5F8B\u4E8C\uFF1A80% \u503E\u542C\uFF0C\u5B88\u4F4F\u9EC4\u91D1 3 \u79D2\u6C89\u9ED8",
          en: "Rule 2: Listen 80% & Trust the 3-Second Silence"
        },
        subtitle: {
          zh: "\u522B\u6025\u7740\u586B\u6EE1\u505C\u987F\u2014\u2014\u6700\u5766\u8BDA\u7684\u5FC3\u91CC\u8BDD\uFF0C\u5F80\u5F80\u8BDE\u751F\u5728\u90A3\u4E09\u79D2\u5B89\u9759\u4E4B\u540E\u3002",
          en: "Hold three quiet seconds after a pause\u2014the deepest honesty lives right inside the silence."
        },
        narration: {
          zh: "\u4E00\u573A\u52A8\u4EBA\u7684\u8BBF\u8C08\uFF0C\u4F60\u53EA\u8BF4\u4E24\u6210\uFF0C\u628A\u516B\u6210\u7684\u7A7A\u95F4\u7559\u7ED9\u5BF9\u65B9\u3002\u5F53\u53D7\u8BBF\u8005\u8BF4\u5B8C\u505C\u987F\u4E0B\u6765\uFF0C\u8BF7\u6E29\u67D4\u5730\u9ED8\u6570\u4E09\u79D2\uFF0C\u522B\u6025\u7740\u63A5\u8BDD\u2014\u2014\u6700\u6EDA\u70EB\u7684\u771F\u5FC3\u8BDD\uFF0C\u5E38\u5E38\u5C31\u85CF\u5728\u90A3\u4E09\u79D2\u5B89\u9759\u4E4B\u540E\u3002",
          en: "In a truly human interview, speak twenty percent and listen eighty. When your partner pauses, hold three quiet seconds without rushing in\u2014the most honest confession almost always blooms inside that silence."
        },
        bg: "linear-gradient(135deg, #1e293b 0%, #0f766e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="96" y="116" width="448" height="36" rx="18" fill="#ffffff" fill-opacity="0.14"/>
          <rect x="96" y="116" width="90" height="36" rx="18" fill="#f87171"/>
          <rect x="192" y="116" width="352" height="36" rx="18" fill="#10b981"/>
          <text x="141" y="139" text-anchor="middle" font-size="12" font-weight="800" fill="#ffffff">20% \u63D0\u95EE</text>
          <text x="368" y="139" text-anchor="middle" font-size="13" font-weight="800" fill="#ffffff">80% \u6DF1\u5EA6\u503E\u542C \xB7 Deep Listening</text>

          <g transform="translate(320, 218)">
            <circle cx="0" cy="0" r="28" fill="none" stroke="#5eead4" stroke-width="2" opacity="0.8">
              <animate attributeName="r" values="24;42;24" dur="3s" repeatCount="indefinite"/>
              <animate attributeName="opacity" values="0.9;0.2;0.9" dur="3s" repeatCount="indefinite"/>
            </circle>
            <text x="0" y="6" text-anchor="middle" font-size="15" font-weight="800" fill="#ffffff">3s \u505C\u987F</text>
          </g>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u94C1\u5F8B\u4E09\uFF1A\u60C5\u7EEA\u6CE2\u6F9C\u5904\uFF0C\u5C31\u662F\u6D1E\u5BDF\u7684\u6697\u95E8",
          en: "Rule 3: Follow the Sigh to Find the Insight"
        },
        subtitle: {
          zh: "\u6355\u6349\u53F9\u6C14\u3001\u76B1\u7709\u4E0E\u773C\u91CC\u7684\u5149\uFF0C\u6E29\u67D4\u8FFD\u95EE\u80CC\u540E\u7684\u611F\u53D7\u4E0E\u539F\u56E0\u3002",
          en: "Notice every sigh, frown, or spark\u2014gently ask how it felt and why it mattered."
        },
        narration: {
          zh: "\u7559\u5FC3\u5BF9\u65B9\u7A81\u7136\u7684\u76B1\u7709\u3001\u4E00\u58F0\u8F7B\u53F9\uFF0C\u6216\u773C\u91CC\u95EA\u8FC7\u7684\u4EAE\u5149\u3002\u5C31\u5728\u90A3\u4E00\u523B\u505C\u4E0B\u6765\uFF0C\u8F7B\u8F7B\u8FFD\u95EE\uFF1A\u201C\u5F53\u65F6\u4F60\u5FC3\u91CC\u662F\u4EC0\u4E48\u611F\u89C9\uFF1F\u201D\u56E0\u4E3A\u6BCF\u4E00\u4E2A\u60C5\u7EEA\u7684\u6CE2\u6F9C\uFF0C\u90FD\u662F\u901A\u5F80\u6DF1\u5C42\u6D1E\u5BDF\u7684\u6697\u95E8\u3002",
          en: "Watch closely for a subtle frown, a quiet sigh, or a sudden spark in their eyes. Pause right there and ask gently, \u201CHow did that moment feel?\u201D Every emotional ripple is a doorway into deeper insight."
        },
        bg: "linear-gradient(135deg, #431407 0%, #b4690e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <path d="M 80 210 Q 170 210, 230 160 T 380 118 T 560 175" fill="none" stroke="#fde047" stroke-width="3.5" stroke-linecap="round"/>
          <circle cx="230" cy="160" r="10" fill="#ffffff" stroke="#b4690e" stroke-width="3"/>
          <circle cx="380" cy="118" r="13" fill="#fde047">
            <animate attributeName="r" values="11;16;11" dur="1.8s" repeatCount="indefinite"/>
          </circle>
          <rect x="292" y="54" width="176" height="40" rx="12" fill="#ffffff" fill-opacity="0.18" stroke="#fde047" stroke-width="1.5"/>
          <text x="380" y="79" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">\u60C5\u7EEA\u5CF0\u503C \u2192 \u8FFD\u95EE Why?</text>
          <text x="320" y="264" text-anchor="middle" font-size="12.5" fill="#fef3c7">\u6355\u6349\u539F\u8BDD \xB7 \u52A8\u4F5C \xB7 \u60C5\u7EEA\u8F6C\u6298</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u628A\u7B14\u4EA4\u7ED9 AI\uFF0C\u628A\u773C\u795E\u7559\u7ED9\u773C\u524D\u7684\u4EBA",
          en: "Hand Notes to AI, Give Your Eyes to the Person"
        },
        subtitle: {
          zh: "AIDT \u79BB\u7EBF\u8F6C\u5199\u81EA\u52A8\u8BB0\u5F55\u539F\u8BDD\uFF0C\u52A9\u4F60\u4E13\u6CE8\u503E\u542C\u5E76\u4E00\u952E\u51DD\u7EC3\u540C\u7406\u5FC3\u5730\u56FE\u3002",
          en: "AIDT\u2019s offline transcription frees you to stay present, then maps every quote cleanly."
        },
        narration: {
          zh: "\u5728 AIDT \u7B2C\u4E8C\u6B65\u91CC\uFF0C\u6253\u5F00\u672C\u5730\u79BB\u7EBF\u8BED\u97F3\u8F6C\u5199\uFF0C\u628A\u8BB0\u7B14\u8BB0\u4EA4\u7ED9 AI\uFF0C\u628A\u773C\u795E\u548C\u6E29\u5EA6\u7559\u7ED9\u773C\u524D\u7684\u4EBA\u3002\u8BBF\u8C08\u7ED3\u675F\uFF0C\u539F\u8BDD\u77AC\u95F4\u6C47\u5165\u540C\u7406\u5FC3\u5730\u56FE\u2014\u2014\u5F53\u4F60\u771F\u6B63\u542C\u61C2\u4E86\u4EBA\uFF0C\u597D\u8BBE\u8BA1\u5DF2\u5728\u8DEF\u4E0A\u3002",
          en: "In AIDT Step 02, turn on offline live transcription\u2014let local AI capture every quote while you offer your full eye contact and warmth. When you truly hear someone, the right design is already taking shape."
        },
        bg: "linear-gradient(135deg, #1e1b4b 0%, #9f1239 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="130" y="56" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#fda4af" stroke-width="1.5"/>
          <text x="220" y="100" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">SAY</text>
          <text x="220" y="124" text-anchor="middle" font-size="11.5" fill="#ffe4e6">\u771F\u5B9E\u539F\u8BDD</text>

          <rect x="330" y="56" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#93c5fd" stroke-width="1.5"/>
          <text x="420" y="100" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">THINK</text>
          <text x="420" y="124" text-anchor="middle" font-size="11.5" fill="#dbeafe">\u6F5C\u53F0\u8BCD\u4E0E\u987E\u8651</text>

          <rect x="130" y="168" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#6ee7b7" stroke-width="1.5"/>
          <text x="220" y="212" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">DO</text>
          <text x="220" y="236" text-anchor="middle" font-size="11.5" fill="#d1fae5">\u884C\u4E3A\u4E0E\u66FF\u4EE3\u52A8\u4F5C</text>

          <rect x="330" y="168" width="180" height="96" rx="12" fill="#ffffff" fill-opacity="0.15" stroke="#fde047" stroke-width="1.5"/>
          <text x="420" y="212" text-anchor="middle" font-size="16" font-weight="800" fill="#ffffff">FEEL</text>
          <text x="420" y="236" text-anchor="middle" font-size="11.5" fill="#fef9c3">\u6838\u5FC3\u60C5\u7EEA</text>
        </svg>`
      }
    ]
  },
  // =========================================================================
  // VIDEO 5: Crazy 8s + Storyboard in 10 Mins (Step 05)
  // =========================================================================
  {
    id: "vid-proto",
    title: {
      zh: "Crazy 8s + Storyboard\uFF1A10 \u5206\u949F\u505A\u51FA\u53EF\u6D4B\u539F\u578B",
      en: "Crazy 8s + Storyboard in 10 Mins"
    },
    durationLabel: { zh: "00:40 \xB7 4 \u5E55\u52A8\u753B", en: "00:40 \xB7 4 Scenes" },
    category: { zh: "Step 04\u201305 \u5B9E\u6218", en: "Step 04\u201305 Practice" },
    voice: "Cherry",
    voiceLabel: { zh: "Cherry \xB7 \u5BFC\u5E08\u5973\u58F0", en: "Cherry \xB7 Mentor Female" },
    stepIndex: 4,
    coverBg: "linear-gradient(135deg, #065f46 0%, #1d4ed8 100%)",
    coverSvg: `<svg viewBox="0 0 320 180" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <g fill="#ffffff" fill-opacity="0.16" stroke="#ffffff" stroke-opacity="0.75" stroke-width="1.4">
        <rect x="36" y="34" width="56" height="50" rx="6"/>
        <rect x="100" y="34" width="56" height="50" rx="6"/>
        <rect x="164" y="34" width="56" height="50" rx="6"/>
        <rect x="228" y="34" width="56" height="50" rx="6"/>
        <rect x="36" y="94" width="56" height="50" rx="6"/>
        <rect x="100" y="94" width="56" height="50" rx="6"/>
        <rect x="164" y="94" width="56" height="50" rx="6"/>
        <rect x="228" y="94" width="56" height="50" rx="6"/>
      </g>
      <circle cx="192" cy="119" r="9" fill="#fde047"/>
      <text x="160" y="166" text-anchor="middle" font-size="11" font-weight="700" fill="#d1fae5" font-family="system-ui">8 MINS SKETCH \u2192 6-FRAME STORYBOARD</text>
    </svg>`,
    scenes: [
      {
        durationSec: 10,
        headline: {
          zh: "\u7B2C\u4E00\u6B65\uFF1A\u6298\u51FA 8 \u683C\uFF0C\u903C\u51FA\u7B2C 5 \u683C\u4E4B\u540E\u7684\u9B54\u6CD5",
          en: "Step 1: Fold 8 Panels, Unlock Panel-Five Magic"
        },
        subtitle: {
          zh: "\u522B\u6015\u753B\u5F97\u4E11\u2014\u2014\u7528 60 \u79D2\u5012\u8BA1\u65F6\u548C\u706B\u67F4\u4EBA\uFF0C\u628A\u60EF\u6027\u8111\u6D77\u91CC\u7684\u60CA\u559C\u903C\u51FA\u6765\u3002",
          en: "Forget neat art\u201460-second stick-figure sprints push past obvious answers into breakthroughs."
        },
        narration: {
          zh: "\u522B\u6015\u753B\u5F97\u4E11\u2014\u2014\u62FF\u8D77\u4E00\u5F20 A4 \u7EB8\u5BF9\u6298\u4E09\u6B21\uFF0C\u6211\u4EEC\u5C31\u7528\u75AF\u72C2\u516B\u5206\u949F\u6253\u7834\u5927\u8111\u60EF\u6027\u3002\u6BCF\u516D\u5341\u79D2\u753B\u4E00\u4E2A\u622A\u7136\u4E0D\u540C\u7684\u89E3\u6CD5\uFF1A\u524D\u4E24\u683C\u5F80\u5F80\u5F88\u5E73\u5EB8\uFF0C\u771F\u6B63\u7684\u9B54\u6CD5\uFF0C\u603B\u5728\u7B2C\u4E94\u5230\u7B2C\u516B\u683C\u6084\u7136\u964D\u4E34\u3002",
          en: "Forget drawing beautifully\u2014fold one sheet into eight panels and let Crazy 8s break your mental autopilot. One fresh sketch every sixty seconds: the first three feel obvious, while the real magic wakes up in panels five through eight."
        },
        bg: "linear-gradient(135deg, #064e3b 0%, #0f766e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <g transform="translate(80, 54)" fill="#ffffff" fill-opacity="0.14" stroke="#99f6e4" stroke-width="1.6">
            <rect x="0" y="0" width="110" height="96" rx="10"/>
            <rect x="124" y="0" width="110" height="96" rx="10"/>
            <rect x="248" y="0" width="110" height="96" rx="10"/>
            <rect x="372" y="0" width="110" height="96" rx="10"/>
            <rect x="0" y="112" width="110" height="96" rx="10"/>
            <rect x="124" y="112" width="110" height="96" rx="10"/>
            <rect x="248" y="112" width="110" height="96" rx="10" fill="#fde047" fill-opacity="0.28" stroke="#fde047" stroke-width="2.4"/>
            <rect x="372" y="112" width="110" height="96" rx="10"/>
          </g>
          <text x="135" y="108" text-anchor="middle" font-size="14" font-weight="800" fill="#ccfbf1">#1</text>
          <text x="259" y="108" text-anchor="middle" font-size="14" font-weight="800" fill="#ccfbf1">#2</text>
          <text x="383" y="108" text-anchor="middle" font-size="14" font-weight="800" fill="#ccfbf1">#3</text>
          <text x="507" y="108" text-anchor="middle" font-size="14" font-weight="800" fill="#ccfbf1">#4</text>
          <text x="135" y="220" text-anchor="middle" font-size="14" font-weight="800" fill="#ccfbf1">#5</text>
          <text x="259" y="220" text-anchor="middle" font-size="14" font-weight="800" fill="#ccfbf1">#6</text>
          <text x="383" y="220" text-anchor="middle" font-size="15" font-weight="800" fill="#fde047">#7 \u2605</text>
          <text x="507" y="220" text-anchor="middle" font-size="14" font-weight="800" fill="#ccfbf1">#8</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u7B2C\u4E8C\u6B65\uFF1A\u9759\u9ED8\u5706\u70B9\u6295\u7968\uFF0C30 \u79D2\u770B\u89C1\u5171\u8BC6",
          en: "Step 2: Silent Dot-Voting, Clarity in 30 Seconds"
        },
        subtitle: {
          zh: "\u8349\u56FE\u4E0A\u5899\u3001\u6BCF\u4EBA\u4E09\u7968\u9759\u9ED8\u843D\u70B9\uFF0C\u544A\u522B\u4F1A\u8BAE\u5BA4\u62C9\u952F\uFF0C\u8BA9\u597D\u70B9\u5B50\u81EA\u5DF1\u53D1\u5149\u3002",
          en: "Pin every sheet, place three quiet dots each, and let the sharpest idea rise effortlessly."
        },
        narration: {
          zh: "\u5012\u8BA1\u65F6\u4E00\u54CD\uFF0C\u7ACB\u523B\u505C\u7B14\u4E0A\u5899\uFF01\u6BCF\u4EBA\u4E24\u5206\u949F\u8BB2\u6E05\u6838\u5FC3\u5DE7\u601D\uFF0C\u63A5\u7740\u9886\u4E09\u679A\u5F69\u8272\u5706\u70B9\u9759\u9ED8\u6295\u7968\u3002\u6CA1\u6709\u65E0\u4F11\u6B62\u7684\u62C9\u952F\u4E89\u8FA9\uFF0C\u4E09\u5341\u79D2\u5185\uFF0C\u56E2\u961F\u6700\u5177\u5171\u9E23\u7684\u65B9\u5411\u5C31\u4F1A\u4ECE\u5899\u9762\u8DC3\u7136\u800C\u51FA\u3002",
          en: "When the bell rings, pens down and sheets up. After crisp two-minute walkthroughs, everyone casts three silent dot votes\u2014no endless debates, just thirty quiet seconds for the sharpest direction to rise off the wall."
        },
        bg: "linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="74" y="76" width="144" height="168" rx="14" fill="#ffffff" fill-opacity="0.14" stroke="#93c5fd" stroke-width="1.6"/>
          <rect x="248" y="64" width="144" height="192" rx="14" fill="#ffffff" fill-opacity="0.22" stroke="#fde047" stroke-width="2.6"/>
          <rect x="422" y="76" width="144" height="168" rx="14" fill="#ffffff" fill-opacity="0.14" stroke="#93c5fd" stroke-width="1.6"/>

          <text x="146" y="122" text-anchor="middle" font-size="14" font-weight="700" fill="#dbeafe">Idea A</text>
          <text x="320" y="114" text-anchor="middle" font-size="16" font-weight="800" fill="#fde047">Idea B \xB7 TOP</text>
          <text x="494" y="122" text-anchor="middle" font-size="14" font-weight="700" fill="#dbeafe">Idea C</text>

          <circle cx="146" cy="186" r="9" fill="#f87171"/>
          <circle cx="290" cy="186" r="10" fill="#fde047"/>
          <circle cx="320" cy="186" r="10" fill="#fde047"/>
          <circle cx="350" cy="186" r="10" fill="#fde047"/>
          <circle cx="305" cy="214" r="10" fill="#34d399"/>
          <circle cx="335" cy="214" r="10" fill="#34d399"/>
          <circle cx="480" cy="186" r="9" fill="#f87171"/>
          <circle cx="508" cy="186" r="9" fill="#f87171"/>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u7B2C\u4E09\u6B65\uFF1A\u50CF\u5BFC\u6F14\u4E00\u6837\uFF0C\u7528 6 \u683C\u6545\u4E8B\u677F\u62CD\u51FA\u4F53\u9A8C",
          en: "Step 3: Direct the Journey in 6 Storyboard Frames"
        },
        subtitle: {
          zh: "\u65E0\u9700\u4E00\u884C\u4EE3\u7801\uFF0C\u516D\u4E2A\u753B\u9762\u5C31\u80FD\u4E32\u8054\u8D77\u201C\u9047\u89C1\u2014\u89E6\u78B0\u2014\u60CA\u8273\u2014\u89E3\u51B3\u201D\u7684\u5B8C\u6574\u77AC\u95F4\u3002",
          en: "No code required\u2014six frames turn a concept into a vivid, end-to-end human moment."
        },
        narration: {
          zh: "\u63A5\u4E0B\u6765\uFF0C\u50CF\u7535\u5F71\u5BFC\u6F14\u4E00\u6837\u753B\u51FA\u516D\u683C\u6545\u4E8B\u677F\uFF1A\u7528\u6237\u4ECE\u54EA\u513F\u9047\u89C1\u5B83\u3001\u7B2C\u4E00\u6B65\u600E\u4E48\u89E6\u78B0\u3001\u54EA\u4E00\u79D2\u773C\u524D\u4E00\u4EAE\u3001\u70E6\u607C\u53C8\u5982\u4F55\u6D88\u6563\u3002\u65E0\u9700\u4E00\u884C\u4EE3\u7801\uFF0C\u8FD9\u516D\u683C\u753B\u9762\u672C\u8EAB\u5C31\u662F\u6700\u9C9C\u6D3B\u7684\u53EF\u6D4B\u539F\u578B\u3002",
          en: "Now think like a film director and sketch a six-frame storyboard: where the user meets it, their first touch, the spark of delight, and the problem dissolved. Without one line of code, you hold a living prototype."
        },
        bg: "linear-gradient(135deg, #312e81 0%, #0f766e 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <g transform="translate(64, 62)" fill="#ffffff" fill-opacity="0.14" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.5">
            <rect x="0" y="0" width="156" height="86" rx="10"/>
            <rect x="178" y="0" width="156" height="86" rx="10"/>
            <rect x="356" y="0" width="156" height="86" rx="10"/>
            <rect x="0" y="108" width="156" height="86" rx="10" stroke="#fde047" stroke-width="2.2"/>
            <rect x="178" y="108" width="156" height="86" rx="10"/>
            <rect x="356" y="108" width="156" height="86" rx="10" stroke="#6ee7b7" stroke-width="2.2"/>
          </g>
          <text x="142" y="110" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">1. \u89E6\u53D1\u573A\u666F</text>
          <text x="320" y="110" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">2. \u9996\u6B21\u63A5\u89E6</text>
          <text x="498" y="110" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">3. \u6838\u5FC3\u64CD\u4F5C</text>
          <text x="142" y="218" text-anchor="middle" font-size="13" font-weight="800" fill="#fde047">4. \u60CA\u8273\u77AC\u95F4 \u2605</text>
          <text x="320" y="218" text-anchor="middle" font-size="13" font-weight="700" fill="#ffffff">5. \u95EE\u9898\u89E3\u51B3</text>
          <text x="498" y="218" text-anchor="middle" font-size="13" font-weight="800" fill="#6ee7b7">6. \u6301\u7EED\u56DE\u8BBF</text>
        </svg>`
      },
      {
        durationSec: 10,
        headline: {
          zh: "\u7B2C\u56DB\u6B65\uFF1A\u9012\u5230\u771F\u5B9E\u624B\u91CC\uFF0C\u4F1F\u5927\u7684\u4EA7\u54C1\u662F\u6539\u51FA\u6765\u7684",
          en: "Step 4: Place It in Real Hands, Iterate to Brilliance"
        },
        subtitle: {
          zh: "\u7528 AIDT \u4E00\u952E\u751F\u6210\u6982\u5FF5\u56FE\uFF0C\u5728\u56DB\u8C61\u9650\u53CD\u9988\u91CC\u542C\u89C1\u6BCF\u4E00\u6B21\u8FDF\u7591\u4E0E\u60CA\u559C\u3002",
          en: "Render crisp visuals in AIDT, observe without defending, and turn live reactions into iteration."
        },
        narration: {
          zh: "\u5728 AIDT \u7B2C\u4E94\u6B65\u91CC\uFF0C\u4E00\u952E\u628A\u6545\u4E8B\u677F\u5316\u4F5C\u7CBE\u81F4\u6982\u5FF5\u56FE\uFF0C\u518D\u7ACB\u523B\u9012\u7ED9\u771F\u5B9E\u7528\u6237\u8BD5\u7528\u3002\u5C11\u8FA9\u89E3\u3001\u591A\u89C2\u5BDF\uFF0C\u628A\u6BCF\u6B21\u8FDF\u7591\u4E0E\u60CA\u559C\u6536\u8FDB\u56DB\u8C61\u9650\u2014\u2014\u4F1F\u5927\u7684\u4EA7\u54C1\uFF0C\u4ECE\u6765\u90FD\u662F\u6539\u51FA\u6765\u7684\uFF0C\u4E0D\u662F\u60F3\u51FA\u6765\u7684\u3002",
          en: "In AIDT Step 05, turn that storyboard into vivid concept visuals in one click, then place it straight into real hands. Defend less, observe more, and log every reaction\u2014great products are never guessed right; they are iterated into brilliance."
        },
        bg: "linear-gradient(135deg, #065f46 0%, #4c1d95 100%)",
        visualSvg: `<svg viewBox="0 0 640 320" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="font-family:'PingFang SC',system-ui,sans-serif;">
          <rect x="130" y="56" width="180" height="96" rx="12" fill="#10b981" fill-opacity="0.24" stroke="#6ee7b7" stroke-width="1.8"/>
          <text x="220" y="102" text-anchor="middle" font-size="26" font-weight="800" fill="#6ee7b7">+</text>
          <text x="220" y="128" text-anchor="middle" font-size="12" fill="#ffffff">\u987A\u7545\u4E0E\u4EAE\u70B9</text>

          <rect x="330" y="56" width="180" height="96" rx="12" fill="#ef4444" fill-opacity="0.24" stroke="#fca5a5" stroke-width="1.8"/>
          <text x="420" y="102" text-anchor="middle" font-size="26" font-weight="800" fill="#fca5a5">\u2212</text>
          <text x="420" y="128" text-anchor="middle" font-size="12" fill="#ffffff">\u5361\u70B9\u4E0E\u8D28\u7591</text>

          <rect x="130" y="168" width="180" height="96" rx="12" fill="#3b82f6" fill-opacity="0.24" stroke="#93c5fd" stroke-width="1.8"/>
          <text x="220" y="214" text-anchor="middle" font-size="26" font-weight="800" fill="#93c5fd">?</text>
          <text x="220" y="240" text-anchor="middle" font-size="12" fill="#ffffff">\u65B0\u4EA7\u751F\u7591\u95EE</text>

          <rect x="330" y="168" width="180" height="96" rx="12" fill="#f59e0b" fill-opacity="0.24" stroke="#fde047" stroke-width="1.8"/>
          <text x="420" y="214" text-anchor="middle" font-size="24" font-weight="800" fill="#fde047">\u2726</text>
          <text x="420" y="240" text-anchor="middle" font-size="12" fill="#ffffff">\u73B0\u573A\u65B0\u7075\u611F</text>
        </svg>`
      }
    ]
  }
];
export {
  DOUBLE_DIAMOND_SVG,
  FRAMEWORK_MAP_SVG,
  HISTORY_MILESTONES,
  METHOD_TOOLS,
  MICRO_VIDEOS,
  MINDSET_ITEMS
};
