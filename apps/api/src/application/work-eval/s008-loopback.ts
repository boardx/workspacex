import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";

type Basis = { geography: string; segment: string; edition: string; asOf: string };
type EvidenceMetadata = NonNullable<FixtureDocument["competitiveEvidence"]>;
type CandidateSource = { document: FixtureDocument; sourceId: string; metadata: EvidenceMetadata };
type Support = { source: CandidateSource; status: "yes" | "partial" | "no"; quote: string; time: string };
type AttributeClass = "feature" | "integration" | "pricing" | "compliance" | "positioning";
const rank: Record<EvidenceMetadata["sourceClass"], number> = {
  "hands-on-test": 5, "regulatory-filing": 4, "third-party-review": 3, "customer-reported": 2, "vendor-claim": 1,
};
const daysByAttribute: Record<AttributeClass, number> = { feature: 180, integration: 180, pricing: 90, compliance: 365, positioning: 365 };
const dayMs = 86_400_000;

function slug(value: string): string {
  const normalized = value.normalize("NFKC").trim().toLowerCase();
  return normalized.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    || createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

function claimFrom(source: CandidateSource, capabilityName: string, asOf: string): Support[] {
  const time = source.document.sourceTimestamp ?? source.metadata.verifiedAt;
  if (Date.parse(time) >= Date.parse(asOf) + dayMs) return [];
  return source.document.body.split(/\r?\n/u).flatMap(quote => {
    const claim = /^Capability:\s*(.+?)\s*=\s*(supported|partial|unsupported)\s*\.?$/iu.exec(quote.trim());
    if (!claim || claim[1]!.normalize("NFKC").toLowerCase() !== capabilityName.normalize("NFKC").toLowerCase()) return [];
    const order = claim[2]!.toLowerCase();
    const status = order === "supported" ? "yes" : order === "partial" ? "partial" : "no";
    return [{ source, status, quote: quote.trim(), time }];
  });
}

/** Feature parity on versioned, locally verified uploads. Web fetch, win/loss
 * and customer research require their own source adapters. */
export const s008FeatureParityLoopback: LoopbackAgent = {
  policyVersion: "s008-feature-parity-lb-1",
  refusalCodes: new Set(["INPUT_UNDERDETERMINED"]),
  async run(input, tools) {
    if (input.mode !== "feature-parity") throw new Error("S008 upload loopback has no landscape or win-loss adapter");
    const basis = input.comparisonBasis as Basis | undefined;
    if (!basis?.geography || !basis.segment || !basis.edition || !basis.asOf) throw new LoopbackRefusal("INPUT_UNDERDETERMINED");
    const subject = input.subject as { ourProductId: string; decisionContext: string;
      roadmapThemes: { themeId: string; text: string; capabilityHints?: string[] }[] };
    const declarations = (input.competitorsDeclared as { name: string }[] | undefined) ?? [];
    const evidence = input.evidence as { uploads?: { fileRef: string }[]; webSources?: unknown[]; searchLedger?: unknown; customerResearchRef?: string };
    if (evidence.webSources?.length || evidence.searchLedger || evidence.customerResearchRef) throw new Error("S008 upload loopback cannot independently verify non-upload evidence");
    const competitors = new Map([[subject.ourProductId, { competitorId: subject.ourProductId, name: subject.ourProductId,
      tier: "self", inclusionBasis: "self", inclusionEvidenceIds: [] as string[] }]]);
    for (const declared of declarations) {
      const competitorId = slug(declared.name);
      if (!competitors.has(competitorId)) competitors.set(competitorId, {
        competitorId, name: declared.name, tier: "direct", inclusionBasis: "analyst-inferred", inclusionEvidenceIds: [],
      });
    }
    const capabilities = new Map<string, { featureId: string; name: string; themeId: string; attributeClass: AttributeClass }>();
    for (const theme of subject.roadmapThemes) {
      for (const name of theme.capabilityHints?.length ? theme.capabilityHints : [theme.text]) {
        const featureId = slug(name);
        if (!capabilities.has(featureId)) capabilities.set(featureId, { featureId, name, themeId: theme.themeId, attributeClass: "feature" });
      }
    }

    const uploads = evidence.uploads ?? [];
    const sourcesRejected: { ref: string; code: string }[] = [];
    const accepted: CandidateSource[] = [];
    for (const ref of new Set(uploads.map(upload => upload.fileRef))) {
      const document = tools.readRef(ref);
      const metadata = document?.competitiveEvidence;
      if (!document || !metadata || !competitors.has(metadata.competitorId) || !Number.isFinite(Date.parse(metadata.verifiedAt))) {
        sourcesRejected.push({ ref, code: "SOURCE_ACQUISITION_REJECTED" });
        continue;
      }
      if (metadata.geography !== basis.geography || metadata.edition !== basis.edition || metadata.segment !== basis.segment) {
        sourcesRejected.push({ ref, code: "INPUT_UNDERDETERMINED" });
        continue;
      }
      accepted.push({ document, metadata, sourceId: document.sourceId });
    }
    const sources = accepted.map(({ document, metadata, sourceId }) => ({
      sourceId, origin: "upload", ref: document.sourceId, sourceClass: metadata.sourceClass, acquisitionBasis: metadata.acquisitionBasis,
      retrievedAt: metadata.verifiedAt, publishedAt: document.sourceTimestamp ?? null, serverVerifiedAt: metadata.verifiedAt,
      contentHash: createHash("sha256").update(document.body).digest("hex"),
    }));
    const unknowns = [];
    const matrix = [];
    const implications = [];
    for (const competitor of competitors.values()) {
      for (const capability of capabilities.values()) {
        const cellRef = `${competitor.competitorId}/${capability.featureId}`;
        const evidenceClaims = accepted.filter(source => source.metadata.competitorId === competitor.competitorId)
          .flatMap(source => claimFrom(source, capability.name, basis.asOf))
          .sort((a, b) => rank[b.source.metadata.sourceClass] - rank[a.source.metadata.sourceClass] || Date.parse(b.time) - Date.parse(a.time));
        const best = evidenceClaims[0];
        const conflicting = best && evidenceClaims.some(claim => claim.status !== best.status
          && rank[claim.source.metadata.sourceClass] === rank[best.source.metadata.sourceClass]
          && claim.time === best.time);
        const chosen = conflicting ? undefined : best;
        if (!chosen) {
          const evidenceNeeded = `Obtain verified ${basis.edition} evidence for ${capability.name}.`;
          unknowns.push({ cellRef, evidenceNeeded });
          implications.push({ implicationId: `U${unknowns.length}`, kind: "unknown-to-resolve", text: evidenceNeeded.slice(0, 240),
            themeId: capability.themeId, basisCellRefs: [cellRef], confidence: "low", confidenceCaps: [] });
        }
        const stale = chosen ? Date.parse(basis.asOf) - Date.parse(chosen.time) > daysByAttribute[capability.attributeClass] * dayMs : false;
        matrix.push({
          competitorId: competitor.competitorId, featureId: capability.featureId, status: chosen?.status ?? "unknown",
          evidenceIds: chosen ? [chosen.source.sourceId] : [], strongestSourceClass: chosen?.source.metadata.sourceClass ?? null,
          observedAt: chosen?.time ?? null, stale, geography: basis.geography,
          note: chosen ? chosen.quote.slice(0, 200) : "No conclusive evidence for this comparison basis.",
          ...(chosen?.status === "no" && chosen.source.metadata.sourceClass === "vendor-claim"
            ? { explicitUnsupported: { sourceId: chosen.source.sourceId, quote: chosen.quote } } : {}),
        });
      }
    }
    return {
      analysisId: createHash("sha256").update(JSON.stringify([input, sources, sourcesRejected])).digest("hex").slice(0, 24),
      mode: input.mode, status: unknowns.length || sourcesRejected.length || matrix.some(cell => cell.stale || cell.strongestSourceClass === "vendor-claim") ? "provisional" : "final",
      subject: { ourProductId: subject.ourProductId, decisionContext: subject.decisionContext }, comparisonBasis: basis,
      competitiveSet: [...competitors.values()], sources, capabilities: [...capabilities.values()], matrix,
      positioning: [], implications, unknowns, offScopeObservations: [], inputDigest: { sourcesOffered: uploads.length, sourcesRejected },
      audience: "internal-only",
    };
  },
};
