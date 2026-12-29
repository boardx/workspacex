type Cover = { src: string; position: string };

// Cropping follows the illustration's focal point, including the wider landscape layout.
const themes: (Cover & { matches: RegExp })[] = [
  { src: "/research/citrus.webp", position: "85% 50%", matches: /脐橙|柑橘|柑桔|橙子|\b(?:navel oranges?|citrus|oranges)\b/i },
  { src: "/research/ev.webp", position: "50% 95%", matches: /汽车|电动车|购车|\b(?:electric (?:cars?|vehicles?)|EVs?|automotive)\b/i },
  { src: "/research/southeast-asia.webp", position: "50% 35%", matches: /东南亚|泰国|曼谷|\b(?:south[ -]?east asian?|thailand|bangkok|asean)\b/i },
  { src: "/research/energy.webp", position: "50% 31%", matches: /储能|风电|风力发电|可再生能源|\b(?:energy storage|wind (?:energy|power)|renewable energy)\b/i },
  { src: "/research/finance.webp", position: "50% 18%", matches: /金融|银行|证券|\b(?:finance|financial|fintech|banking|banks?)\b/i },
  { src: "/research/camping.webp", position: "50% 79%", matches: /露营|野营|帐篷|\b(?:camping|campsites?|glamping|tents?)\b/i },
];

const landscapes = ["/research/ranges.svg", "/research/tides.svg", "/research/dunes.svg"] as const;

export function researchCover(title: string, tags: readonly string[], sessionId: string): Cover {
  // A title takes precedence over a related tag. Never build a URL from research data.
  for (const text of [title, ...tags]) {
    const theme = themes.find(({ matches }) => matches.test(text));
    if (theme) return { src: theme.src, position: theme.position };
  }

  // Keep untitled and unclassified studies recognisable after sorting or renaming.
  let index = 0;
  for (const char of sessionId) index = (index + char.charCodeAt(0)) % landscapes.length;
  return { src: landscapes[index] ?? landscapes[0], position: "center" };
}
