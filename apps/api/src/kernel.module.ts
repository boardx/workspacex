import { SYNTHETIC_TRIAL_PROJECT, type SyntheticTrialProject } from "./application/skill/synthetic-trial-project";
import {MedinfoCandidatesController} from './interface/controllers/medinfo-candidates.controller';
import {MEDINFO_CANDIDATES} from './application/medinfo-candidates/ports';
import {PgMedinfoCandidates} from './infrastructure/work-content/pg-medinfo-candidates';
import {DossierCandidatesController} from './interface/controllers/dossier-candidates.controller';
import {DOSSIER_CANDIDATES} from './application/dossier-candidates/ports';
import {PgDossierCandidates} from './infrastructure/work-content/pg-dossier-candidates';
import {EndpointCandidatesController} from './interface/controllers/endpoint-candidates.controller';
import {ENDPOINT_CANDIDATES} from './application/endpoint-candidates/ports';
import {PgEndpointCandidates} from './infrastructure/work-content/pg-endpoint-candidates';
import {SafetyCandidatesController} from './interface/controllers/safety-candidates.controller';
import {SAFETY_CANDIDATES} from './application/safety-candidates/ports';
import {PgSafetyCandidates} from './infrastructure/work-content/pg-safety-candidates';
import {BedflowCandidatesController} from './interface/controllers/bedflow-candidates.controller';
import {BEDFLOW_CANDIDATES} from './application/bedflow-candidates/ports';
import {PgBedflowCandidates} from './infrastructure/work-content/pg-bedflow-candidates';
import {ObligationsCandidatesController} from './interface/controllers/obligations-candidates.controller';
import {OBLIGATIONS_CANDIDATES} from './application/obligations-candidates/ports';
import {PgObligationsCandidates} from './infrastructure/work-content/pg-obligations-candidates';
import {ClaimsCandidatesController} from './interface/controllers/claims-candidates.controller';
import {CLAIMS_CANDIDATES} from './application/claims-candidates/ports';
import {PgClaimsCandidates} from './infrastructure/work-content/pg-claims-candidates';
import {TalentCandidatesController} from './interface/controllers/talent-candidates.controller';
import {TALENT_CANDIDATES} from './application/talent-candidates/ports';
import {PgTalentCandidates} from './infrastructure/work-content/pg-talent-candidates';
import {IntakeCandidatesController} from './interface/controllers/intake-candidates.controller';
import {INTAKE_CANDIDATES} from './application/intake-candidates/ports';
import {PgIntakeCandidates} from './infrastructure/work-content/pg-intake-candidates';
import {RfiCandidatesController} from './interface/controllers/rfi-candidates.controller';
import {RFI_CANDIDATES} from './application/rfi-candidates/ports';
import {PgRfiCandidates} from './infrastructure/work-content/pg-rfi-candidates';
import {LoadCandidatesController} from './interface/controllers/load-candidates.controller';
import {LOAD_CANDIDATES} from './application/load-candidates/ports';
import {PgLoadCandidates} from './infrastructure/work-content/pg-load-candidates';
import {AssessmentCandidatesController} from './interface/controllers/assessment-candidates.controller';
import {ASSESSMENT_CANDIDATES} from './application/assessment-candidates/ports';
import {PgAssessmentCandidates} from './infrastructure/work-content/pg-assessment-candidates';
import {AllocationCandidatesController} from './interface/controllers/allocation-candidates.controller';
import {ALLOCATION_CANDIDATES} from './application/allocation-candidates/ports';
import {PgAllocationCandidates} from './infrastructure/work-content/pg-allocation-candidates';
import {AvailabilityCandidatesController} from './interface/controllers/availability-candidates.controller';
import {AVAILABILITY_CANDIDATES} from './application/availability-candidates/ports';
import {PgAvailabilityCandidates} from './infrastructure/work-content/pg-availability-candidates';
import {CompatCandidatesController} from './interface/controllers/compat-candidates.controller';
import {COMPAT_CANDIDATES} from './application/compat-candidates/ports';
import {PgCompatCandidates} from './infrastructure/work-content/pg-compat-candidates';
import {RepricingCandidatesController} from './interface/controllers/repricing-candidates.controller';
import {REPRICING_CANDIDATES} from './application/repricing-candidates/ports';
import {PgRepricingCandidates} from './infrastructure/work-content/pg-repricing-candidates';
import {StatementsCandidatesController} from './interface/controllers/statements-candidates.controller';
import {STATEMENTS_CANDIDATES} from './application/statements-candidates/ports';
import {PgStatementsCandidates} from './infrastructure/work-content/pg-statements-candidates';
import {RetailCandidatesController} from './interface/controllers/retail-candidates.controller';
import {RETAIL_CANDIDATES} from './application/retail-candidates/ports';
import {PgRetailCandidates} from './infrastructure/work-content/pg-retail-candidates';
import {SourcingCandidatesController} from './interface/controllers/sourcing-candidates.controller';
import {SOURCING_CANDIDATES} from './application/sourcing-candidates/ports';
import {PgSourcingCandidates} from './infrastructure/work-content/pg-sourcing-candidates';
import {OeeCandidatesController} from './interface/controllers/oee-candidates.controller';
import {OEE_CANDIDATES} from './application/oee-candidates/ports';
import {PgOeeCandidates} from './infrastructure/work-content/pg-oee-candidates';
import {FlowCandidatesController} from './interface/controllers/flow-candidates.controller';
import {FLOW_CANDIDATES} from './application/flow-candidates/ports';
import {PgFlowCandidates} from './infrastructure/work-content/pg-flow-candidates';
import {PROJECT_CREATION_AUDIT} from './application/project/creation-audit-ports';
import {PgProjectCreationAudit} from './infrastructure/project/pg-project-creation-audit';
import {ProjectCreationAuditController} from './interface/controllers/project-creation-audit.controller';
import {AdoptionCandidatesController} from './interface/controllers/adoption-candidates.controller';
import {ADOPTION_CANDIDATES} from './application/adoption-candidates/ports';
import {PgAdoptionCandidates} from './infrastructure/work-content/pg-adoption-candidates';
import {SpcCandidatesController} from './interface/controllers/spc-candidates.controller';
import {SPC_CANDIDATES} from './application/spc-candidates/ports';
import {PgSpcCandidates} from './infrastructure/work-content/pg-spc-candidates';
import {RedesignCandidatesController} from './interface/controllers/redesign-candidates.controller';
import {REDESIGN_CANDIDATES} from './application/redesign-candidates/ports';
import {PgRedesignCandidates} from './infrastructure/work-content/pg-redesign-candidates';
import {GrowthCandidatesController} from './interface/controllers/growth-candidates.controller';
import {GROWTH_CANDIDATES} from './application/growth-candidates/ports';
import {PgGrowthCandidates} from './infrastructure/work-content/pg-growth-candidates';
import {LogisticsCandidatesController} from './interface/controllers/logistics-candidates.controller';
import {LOGISTICS_CANDIDATES} from './application/logistics-candidates/ports';
import {PgLogisticsCandidates} from './infrastructure/work-content/pg-logistics-candidates';
import {DecisionCandidatesController} from './interface/controllers/decision-candidates.controller';
import {DECISION_CANDIDATES} from './application/decision-candidates/ports';
import {PgDecisionCandidates} from './infrastructure/work-content/pg-decision-candidates';
import {LeanCandidatesController} from './interface/controllers/lean-candidates.controller';
import {LEAN_CANDIDATES} from './application/lean-candidates/ports';
import {PgLeanCandidates} from './infrastructure/work-content/pg-lean-candidates';
import {EmissionsCandidatesController} from './interface/controllers/emissions-candidates.controller';
import {EMISSIONS_CANDIDATES} from './application/emissions-candidates/ports';
import {PgEmissionsCandidates} from './infrastructure/work-content/pg-emissions-candidates';
import {IamCandidatesController} from './interface/controllers/iam-candidates.controller';
import {IAM_CANDIDATES} from './application/iam-candidates/ports';
import {PgIamCandidates} from './infrastructure/work-content/pg-iam-candidates';
import {EditorialCandidatesController} from './interface/controllers/editorial-candidates.controller';
import {EDITORIAL_CANDIDATES} from './application/editorial-candidates/ports';
import {PgEditorialCandidates} from './infrastructure/work-content/pg-editorial-candidates';
import {UsabilityCandidatesController} from './interface/controllers/usability-candidates.controller';
import {USABILITY_CANDIDATES} from './application/usability-candidates/ports';
import {PgUsabilityCandidates} from './infrastructure/work-content/pg-usability-candidates';
import {EnergyCandidatesController} from './interface/controllers/energy-candidates.controller';
import {ENERGY_CANDIDATES} from './application/energy-candidates/ports';
import {PgEnergyCandidates} from './infrastructure/work-content/pg-energy-candidates';
import {LeaseCandidatesController} from './interface/controllers/lease-candidates.controller';
import {LEASE_CANDIDATES} from './application/lease-candidates/ports';
import {PgLeaseCandidates} from './infrastructure/work-content/pg-lease-candidates';
import {ConstructionCandidatesController} from './interface/controllers/construction-candidates.controller';
import {CONSTRUCTION_CANDIDATES} from './application/construction-candidates/ports';
import {PgConstructionCandidates} from './infrastructure/work-content/pg-construction-candidates';
import {RiskquantCandidatesController} from './interface/controllers/riskquant-candidates.controller';
import {RISKQUANT_CANDIDATES} from './application/riskquant-candidates/ports';
import {PgRiskquantCandidates} from './infrastructure/work-content/pg-riskquant-candidates';
import {ValuationCandidatesController} from './interface/controllers/valuation-candidates.controller';
import {VALUATION_CANDIDATES} from './application/valuation-candidates/ports';
import {PgValuationCandidates} from './infrastructure/work-content/pg-valuation-candidates';
import {CreditCandidatesController} from './interface/controllers/credit-candidates.controller';
import {CREDIT_CANDIDATES} from './application/credit-candidates/ports';
import {PgCreditCandidates} from './infrastructure/work-content/pg-credit-candidates';
import {ProcessInputInspectionController} from './interface/controllers/process-input-inspection.controller';
import {PROCESS_INPUT_INSPECTOR,type ProcessInputInspector} from './application/work-content/process-input-inspection-port';
import {PROJECT_SOURCE_BYTES} from './application/skill/prepare-evidence-review-trial';
import type {CurrentProjectSourceBytes} from './application/work-content/project-source-reader';
import {PgProjectSourceReader} from './infrastructure/work-content/pg-project-source-reader';
import {PgProcessInputInspector} from './infrastructure/work-content/pg-process-input-inspector';
import {ProcessCandidatesController} from './interface/controllers/process-candidates.controller';
import {PROCESS_CANDIDATES} from './application/process-candidates/ports';
import {PgProcessCandidates} from './infrastructure/work-content/pg-process-candidates';
import {TraceabilityCandidatesController} from './interface/controllers/traceability-candidates.controller';
import {TRACEABILITY_CANDIDATES} from './application/traceability-candidates/ports';
import {PgTraceabilityCandidates} from './infrastructure/work-content/pg-traceability-candidates';
import {LearningCandidatesController} from './interface/controllers/learning-candidates.controller';
import {LEARNING_CANDIDATES} from './application/learning-candidates/ports';
import {PgLearningCandidates} from './infrastructure/work-content/pg-learning-candidates';
import {RevenueCandidatesController} from './interface/controllers/revenue-candidates.controller';
import {REVENUE_CANDIDATES} from './application/revenue-candidates/ports';
import {PgRevenueCandidates} from './infrastructure/work-content/pg-revenue-candidates';
import {SupplyCandidatesController} from './interface/controllers/supply-candidates.controller';
import {SupportCandidatesController} from './interface/controllers/support-candidates.controller';
import {PipelineCandidatesController} from './interface/controllers/pipeline-candidates.controller';
import {AnalyticsCandidatesController} from './interface/controllers/analytics-candidates.controller';
import {QualityCandidatesController} from './interface/controllers/quality-candidates.controller';
import {ManufacturingCandidatesController} from './interface/controllers/manufacturing-candidates.controller';
import {TreasuryCandidatesController} from './interface/controllers/treasury-candidates.controller';
import {ProcurementCandidatesController} from './interface/controllers/procurement-candidates.controller';
import {FinanceCandidatesController} from './interface/controllers/finance-candidates.controller';
import {SUPPLY_CANDIDATES} from './application/supply-candidates/ports';
import {SUPPORT_CANDIDATES} from './application/support-candidates/ports';
import {PIPELINE_CANDIDATES} from './application/pipeline-candidates/ports';
import {ANALYTICS_CANDIDATES} from './application/analytics-candidates/ports';
import {QUALITY_CANDIDATES} from './application/quality-candidates/ports';
import {MANUFACTURING_CANDIDATES} from './application/manufacturing-candidates/ports';
import {TREASURY_CANDIDATES} from './application/treasury-candidates/ports';
import {PROCUREMENT_CANDIDATES} from './application/procurement-candidates/ports';
import {FINANCE_CANDIDATES} from './application/finance-candidates/ports';
import {PgSupplyCandidates} from './infrastructure/work-content/pg-supply-candidates';
import {PgSupportCandidates} from './infrastructure/work-content/pg-support-candidates';
import {PgPipelineCandidates} from './infrastructure/work-content/pg-pipeline-candidates';
import {PgAnalyticsCandidates} from './infrastructure/work-content/pg-analytics-candidates';
import {PgQualityCandidates} from './infrastructure/work-content/pg-quality-candidates';
import {PgManufacturingCandidates} from './infrastructure/work-content/pg-manufacturing-candidates';
import {PgTreasuryCandidates} from './infrastructure/work-content/pg-treasury-candidates';
import {PgProcurementCandidates} from './infrastructure/work-content/pg-procurement-candidates';
import {PgFinanceCandidates} from './infrastructure/work-content/pg-finance-candidates';
import {ComplianceCandidatesController} from './interface/controllers/compliance-candidates.controller';
import {COMPLIANCE_CANDIDATES} from './application/compliance-candidates/ports';
import {PgComplianceCandidates} from './infrastructure/work-content/pg-compliance-candidates';
import {ReconciliationCandidatesController} from './interface/controllers/reconciliation-candidates.controller';
import {RECONCILIATION_CANDIDATES} from './application/reconciliation-candidates/ports';
import {PgReconciliationCandidates} from './infrastructure/work-content/pg-reconciliation-candidates';
import {MCP_EXECUTION_TRANSPORT} from './application/mcp/execution-transport';
import {createMcpExecutionSnapshot} from './infrastructure/mcp/create-mcp-execution-snapshot';
import type {McpExecutionCall} from './infrastructure/mcp/http-mcp-execution';
import {GrantCandidatesController} from './interface/controllers/grant-candidates.controller';
import {GRANT_CANDIDATES} from './application/grant-candidates/ports';
import {PgGrantCandidates} from './infrastructure/work-content/pg-grant-candidates';
import {GovernanceCandidatesController} from './interface/controllers/governance-candidates.controller';
import {GOVERNANCE_CANDIDATES} from './application/governance-candidates/ports';
import {PgGovernanceCandidates} from './infrastructure/work-content/pg-governance-candidates';
import {ControlDraftsController} from './interface/controllers/control-drafts.controller';
import {CONTROL_DRAFTS} from './application/control-drafts/ports';
import {PgControlDrafts} from './infrastructure/work-content/pg-control-drafts';
import {listTemplates} from "./application/canvas/list-templates";
import { PlatformSkillReviewController } from "./interface/controllers/platform-skill-review.controller";
import { AI_CATALOG_ADMIN_SERVICE, AiCatalogAdminService } from "./application/ai-catalog/admin-service";
import { AI_CATALOG_STORAGE, type AiCatalogStorage } from "./application/ai-catalog/storage-port";
import { catalogIdempotency, catalogTargetExists, catalogAudit, catalogMarkManaged, catalogMarkPublished, catalogPublications, catalogPublicationExists, catalogEnabledOrigins, catalogLockOrganization, catalogFindEnablement, catalogRecordEnablement, catalogDefinition, catalogEntries, catalogWrite, catalogPublish, catalogDisable } from "./infrastructure/ai-catalog/catalog-storage";
import { readPublishedCatalogAgent, copyPublishedCatalogAgent } from "./infrastructure/ai-catalog/agent-adapter";
import { readPublishedCatalogSkill, copyPublishedCatalogSkill } from "./infrastructure/skill/ai-catalog-skill-storage";
import { AiCatalogAdminController } from "./interface/controllers/ai-catalog-admin.controller";
import {ORG_INVITATION_DELIVERY} from "./application/auth/org-invitation-delivery";
import {OrgInvitationMailDelivery} from "./infrastructure/auth/org-invitation-mail-delivery";
import { LocalizationModule } from "./localization.module";
import {AuxiliaryModelUsageController} from './interface/controllers/auxiliary-model-usage.controller';
import {AUXILIARY_MODEL_ACCOUNTING} from './application/billing/auxiliary-model-accounting';
import {PgAuxiliaryModelAccounting} from './infrastructure/billing/pg-auxiliary-model-accounting';
import {KnowledgeEmbeddingUsageController} from "./interface/controllers/knowledge-embedding-usage.controller";
import {KNOWLEDGE_EMBEDDING_USAGE} from "./application/retrieval/knowledge-embedding-accounting";
import {PgKnowledgeEmbeddingAccounting} from "./infrastructure/knowledge-graph/pg-knowledge-embedding-accounting";
import {creditUsageMeter} from "./infrastructure/billing/credit-usage-meter";
import {PgCreditImageAdmission} from "./infrastructure/billing/pg-credit-image-admission";
import {creditModelGateway} from "./infrastructure/billing/credit-model-gateway";
import {PgReportFileJobStore} from './infrastructure/report-files/pg-job-store';
import { InterviewExpertLibraryController } from './interface/controllers/interview-expert-library.controller';
import { INTERVIEW_CUSTOM_EXPERT_LIBRARY } from './application/interview/custom-expert-library';
import { PgCustomExpertLibrary } from './infrastructure/interview/pg-custom-expert-library';
import { ORGANIZATION_CREATION_REPOSITORY } from "./application/auth/create-organization";
import { PgOrganizationCreationRepository } from "./infrastructure/auth/pg-organization-creation-repository";
import {CORE_MODEL_RUNTIME_GUARD,createCoreModelRuntimeGuard,guardCoreModelCalls,type CoreModelRuntimeGuard} from "./infrastructure/model/core-model-runtime-guard";
import {MODEL_TESTBENCH_PROVIDERS,PLATFORM_MODEL_TEST_CONFIGURATION} from "./infrastructure/model/model-testbench-providers";
import type {PlatformModelTestWiringConfig} from "./infrastructure/model/platform-test-wiring";
import {PlatformModelTestController} from "./interface/controllers/platform-model-test.controller";
import {OrgCoreModelController} from "./interface/controllers/org-core-model.controller";
import {ORG_CORE_MODEL_REPOSITORY,ORG_CORE_MODEL_AVAILABILITY,type OrgCoreModelAvailability} from "./application/model/org-core-model-ports";
import {ORG_CORE_MODEL_CANDIDATE_READER} from "./application/model/org-core-model-candidates";
import {VerifiedOrgCoreModelAvailability} from "./infrastructure/model/org-core-model-availability";
import {PgOrgCoreModelRepository} from "./infrastructure/model/pg-org-core-model-repository";
import {AI_NATIVE_POLICY_PROVIDERS} from "./application/agent-run/ai-admission-ports";
import {ArtifactEmbeddingUsageController} from "./interface/controllers/artifact-embedding-usage.controller";
import {ARTIFACT_EMBEDDING_USAGE} from "./application/retrieval/artifact-embedding-accounting";
import {PgArtifactEmbeddingAccounting} from "./infrastructure/retrieval/pg-artifact-embedding-accounting";
import {AI_QUOTA_RUNTIME_CONFIGURATION,AI_QUOTA_RUNTIME_WIRING,NATIVE_AI_QUOTA_RUNTIME_WIRING,createAiQuotaRuntimeWiring,type AiQuotaRuntimeConfiguration,type AiQuotaRuntimeWiring} from "./infrastructure/agent-run/ai-runtime-wiring";
import {createNativeQuotaWiring,type NativeQuotaWiring} from "./infrastructure/agent-run/native-quota-wiring";
import type {DynamicModule} from "@nestjs/common";
import type {ModelPoolRepository} from "./application/model/ports";
import {PgAiAdmissionRepository} from "./infrastructure/auth/pg-ai-admission-repository";
import { AiUsageController } from "./interface/controllers/ai-usage.controller";
import { AI_USAGE_REPOSITORY } from "./application/auth/ai-usage-ports";
import { PgAiUsageRepository } from "./infrastructure/auth/pg-ai-usage-repository";
import {enterpriseManagementControllers,enterpriseManagementProviders} from "./enterprise-management.wiring";
import { PlatformOrganizationController } from "./interface/controllers/platform-organization.controller";
import { PLATFORM_ORGANIZATION_REPOSITORY, type PlatformOrganizationRepository } from "./application/system/platform-organization-ports";
import { PgPlatformOrganizationRepository } from "./infrastructure/system/pg-platform-organization-repository";
import { platformOrgCatalogConfig } from "./infrastructure/db/pg-config";
import { OFFICIAL_ROLE_UPGRADE_REPOSITORY } from "./application/agent-import/upgrade-official-roles";
import { PgOfficialRoleUpgradeRepository } from "./infrastructure/agent/pg-official-role-upgrade-repository";
import { OfficialRoleUpgradeController } from "./interface/controllers/official-role-upgrade.controller";
import {PgWhiteboardOperationUndoStore} from './infrastructure/whiteboard/pg-operation-undo-store';
import {WHITEBOARD_ORGANIZE_SERVICE,WhiteboardOrganizeService} from './application/whiteboard/organize-service';
import {PgBoardOrganizeActorDirectory} from './infrastructure/whiteboard/pg-organize-actor-directory';
import { WhiteboardShareController } from './interface/controllers/whiteboard-share.controller';
import { WhiteboardAssetsController } from './interface/controllers/whiteboard-assets.controller';
import { WHITEBOARD_IMAGE_ASSETS, WhiteboardImageAssets } from './application/whiteboard/image-assets';
import { WhiteboardFilesController } from './interface/controllers/whiteboard-files.controller';
import { WHITEBOARD_FILE_ASSETS, WhiteboardFileAssets } from './application/whiteboard/file-assets';
import { PgBoardFileAssets } from './infrastructure/whiteboard/pg-file-assets';
import { boardAssetDownloadGrantSignerFromEnv } from './application/whiteboard/asset-download-grant';
import { SecureWhiteboardObjectStore, WHITEBOARD_SECURE_OBJECT_STORE, whiteboardObjectEncryptionPolicy } from './infrastructure/whiteboard/secure-object-store';
import { PgBoardImageAssets } from './infrastructure/whiteboard/pg-image-assets';
import { DecodedBoardImageVerifier } from './infrastructure/whiteboard/image-verifier';
import { PLATFORM_ORG_ID, toOrgId } from "./domain/org-id";
import { fileURLToPath } from 'node:url';
import { WHITEBOARD_COLLABORATION_STORE, WHITEBOARD_COMMENT_STORE, WHITEBOARD_RECOVERY_SERVICE, WHITEBOARD_UPDATE_VALIDATOR, type WhiteboardCollaborationStore, type WhiteboardUpdateValidator } from './application/whiteboard/collaboration-ports';
import { PgWhiteboardCollaborationStore } from './infrastructure/whiteboard/pg-collaboration-store';
import { PgWhiteboardCommentStore } from './infrastructure/whiteboard/pg-whiteboard-comment-store';
import { PgWhiteboardRecoveryAdapter } from './infrastructure/whiteboard/pg-whiteboard-recovery';
import { WorkerWhiteboardUpdateValidator } from './infrastructure/whiteboard/update-validator';
import { WhiteboardController, WhiteboardTagController } from './interface/controllers/whiteboard.controller';
import { WHITEBOARD_REPOSITORY, WHITEBOARD_TAG_REPOSITORY } from './application/whiteboard/ports';
import { DUPLICATE_BOARD_SERVICE } from './application/whiteboard/ports';
import { BOARD_CONTENT_COPY_PORT, type BoardContentCopyPort } from './application/whiteboard/board-content-copy-port';
import { DuplicateBoard } from './application/whiteboard/duplicate-board';
import { PgWhiteboardRepository } from './infrastructure/whiteboard/pg-whiteboard-repository';
import { WhiteboardPortableController } from './interface/controllers/whiteboard-portable.controller';
import { PortableBoardService,WHITEBOARD_PORTABLE_SERVICE } from './application/whiteboard/portable-board';
import { PgPortableBoard } from './infrastructure/whiteboard/pg-portable-board';
import { WhiteboardImportController } from './interface/controllers/whiteboard-import.controller';
import { WHITEBOARD_IMPORT_SERVICE, WhiteboardImportService } from './application/whiteboard/import-service';
import { BaselineWhiteboardImportScanner } from './application/whiteboard/import-upload-security';
import { WHITEBOARD_OBJECT_INVENTORY,type WhiteboardObjectInventory } from './application/whiteboard/object-retention';
import { PgWhiteboardImportRepository } from './infrastructure/whiteboard/pg-import-repository';
import { WhiteboardRecoveryService } from './application/whiteboard/recovery-service';
import { WHITEBOARD_OPERATION_SERVICE, WhiteboardOperationService } from './application/whiteboard/operation-service';
import { WhiteboardOperationController } from './interface/controllers/whiteboard-operation.controller';
import { WhiteboardServiceActorController } from './interface/controllers/whiteboard-service-actor.controller';
import { WHITEBOARD_ACTOR_SERVICE, WhiteboardActorService } from './application/whiteboard/actor-service';
import { AcceptanceWhiteboardActorRepository, boardAgentApiAcceptanceEnabled } from './infrastructure/whiteboard/acceptance-whiteboard-actor-repository';
import { PgWhiteboardOperationRepository } from './infrastructure/whiteboard/pg-operation-repository';
import { WHITEBOARD_PROPOSAL_SERVICE, WhiteboardProposalService } from './application/whiteboard/proposal-service';
import { PgWhiteboardProposalRepository } from './infrastructure/whiteboard/pg-proposal-repository';
import { WHITEBOARD_PRESENTATION_SERVICE, WhiteboardPresentationService } from './application/whiteboard/presentation-service';
import { PgWhiteboardPresentationRepository } from './infrastructure/whiteboard/pg-presentation-repository';
import { PgWhiteboardExportRepository } from './infrastructure/whiteboard/pg-export-repository';
import { WHITEBOARD_GC_RUNTIME,WhiteboardGcRuntime } from './infrastructure/whiteboard/object-gc-runtime';
import { PgWhiteboardProjectAccess } from './infrastructure/whiteboard/pg-whiteboard-project-access';
import { PgWhiteboardTagRepository } from './infrastructure/whiteboard/pg-whiteboard-tag-repository';
import { PgBoardContentCopyStore } from './infrastructure/whiteboard/pg-board-content-copy-store';
import { SurveyAttachmentRateLimitGuard, SURVEY_ATTACHMENT_RATE_LIMITER, SURVEY_ATTACHMENT_REQUESTS_PER_MINUTE } from "./interface/guards/survey-attachment-rate-limit.guard";
import { SurveyUploadCapabilityGuard, SurveyAttachmentController } from "./interface/controllers/survey-attachment.controller";
import { PgSurveyAttachmentRepository } from "./infrastructure/survey/pg-survey-attachment-repository";
import { SURVEY_ATTACHMENT_SERVICE, SurveyAttachmentService } from "./application/survey/survey-attachment-service";
import { PHYSICAL_PURGE_PORT, type PhysicalPurgePort } from "./application/files/physical-delete-ports";
import { SURVEY_TEMPLATE_REPOSITORY } from "./application/survey/survey-template-service";
import { SurveySubmissionRateLimitGuard } from "./interface/guards/survey-submission-rate-limit.guard";
import { SurveyController, PublicSurveyController } from "./interface/controllers/survey.controller";
import { SurveyMarkdownProposalController } from './interface/controllers/survey-markdown-proposal.controller';
import { SURVEY_MARKDOWN_GENERATOR,generateSurveyMarkdownProposal } from './application/survey/generate-markdown-proposal';
import { SURVEY_REPOSITORY } from "./application/survey/survey-service";
import { PgSurveyRepository } from "./infrastructure/survey/pg-survey-repository";
import type { ArtifactReadDeps } from "./application/artifacts-steering/read-artifact";
import type { DeliveryDeps } from "./application/files/deliver-artifact";
import { AGENT_ARTIFACT_DELIVERY_SOURCE, type AgentArtifactDeliverySource } from "./application/files/agent-artifact-delivery-source";
import { PgAgentArtifactDeliverySource } from "./infrastructure/files/pg-agent-artifact-delivery-source";
import { STANDARD_ENTRY_SCOPE } from "./application/agent-run/standard-entry-scope";
import { AuthorizedNativeEntryScope } from "./infrastructure/agent-run/authorized-native-entry-scope";
import { STANDARD_ARTIFACT_DOWNLOAD, StandardArtifactDownloadService } from "./application/agent-run/standard-artifact-download";
import { STANDARD_RUN_STATUS, StandardRunStatusService } from "./application/agent-run/standard-run-status";
import { STANDARD_RUN_CANCEL, StandardRunCancelService } from "./application/agent-run/standard-run-cancel";
import { PgRunArtifactRefsReader } from "./infrastructure/agent-run/pg-run-artifact-refs-reader";
import { StandardArtifactDownloadController } from "./interface/controllers/standard-artifact-download.controller";
import { StandardRunStatusController } from "./interface/controllers/standard-run-status.controller";
import { StandardRunCancelController } from "./interface/controllers/standard-run-cancel.controller";
import { OrganizationHybridRetrieval } from "./infrastructure/retrieval/organization-hybrid-retrieval";
import { PgSegmentRetriever } from "./infrastructure/retrieval/pg-segment-retriever";
import { langChainRerankClientFromEnv } from "./infrastructure/retrieval/langchain-rerank-client";
import { EmbeddingCosineRerank } from "./infrastructure/retrieval/embedding-cosine-rerank";
import { EMBEDDING_PORT, RERANK_PORT, type RerankPort, type EmbeddingPort } from "./application/retrieval/ports";
import { ARTIFACT_INDEX_PRODUCER, type ArtifactIndexProducer } from "./application/retrieval/index-artifact-version";
import { ARTIFACT_INDEXING_SERVICE } from "./application/retrieval/request-artifact-index";
import { langChainEmbeddingClientFromEnv } from "./infrastructure/retrieval/langchain-embedding-client";
import { createArtifactIndexProducer } from "./infrastructure/retrieval/artifact-index-producer";
import { createArtifactIndexingService } from "./infrastructure/retrieval/artifact-indexing-service";
import { ArtifactIndexingController } from "./interface/controllers/artifact-indexing.controller";
import { NATIVE_FILE_DELEGATION } from "./application/agent-run/native-file-delegation";
import { NativeFileDelegationProof } from "./infrastructure/agent-run/native-file-delegation-proof";
import { NativeFileDelegationController } from "./interface/controllers/native-file-delegation.controller";
import { OrganizationContextSource } from "./infrastructure/agent-run/organization-context-source";
import { PgOrganizationKnowledgeIndex } from "./infrastructure/retrieval/pg-organization-knowledge-index";
import { SCHEDULE_NOTIFICATIONS } from "./application/agent-run/schedule-notifications";
import { PgScheduleNotifications } from "./infrastructure/agent-run/pg-schedule-notifications";
import { ScheduleNotificationsController } from "./interface/controllers/schedule-notifications.controller";
import { STANDARD_AUDIO_SERVICE } from "./application/agent-run/standard-audio-tools";
import { DefaultStandardAudioService } from "./infrastructure/agent-run/standard-audio-service";
import { StandardAudioController } from "./interface/controllers/standard-audio.controller";
import { McpCredentialExecutionBroker, mcpCredentialBrokerFromEnv } from "./infrastructure/mcp/mcp-credential-execution-broker";
import { STANDARD_IMAGE_SERVICE } from "./application/agent-run/standard-image-tools";
import {PgImageRequestAccounting} from "./infrastructure/auth/pg-image-request-accounting";
import { DefaultStandardImageService } from "./infrastructure/agent-run/standard-image-service";
import { StandardImageController } from "./interface/controllers/standard-image.controller";
import { createGeneratedImageDownloader } from "./infrastructure/agent-run/generated-image-downloader";
import { DurableImageModelProvider } from "./infrastructure/agent-run/durable-image-model-provider";
import { selectImageProvider } from "./infrastructure/agent-run/select-image-provider";
import { STANDARD_SCHEDULE, SCHEDULED_RUN_NOTIFIER, type ScheduledRunNotifier } from "./application/agent-run/standard-schedule";
import { PgBossScheduler, type ScheduleWake } from "./infrastructure/agent-run/pg-boss-scheduler";
import { PgStandardSchedule } from "./infrastructure/agent-run/pg-standard-schedule";
import { ScheduledChatRunGateway } from "./infrastructure/agent-run/scheduled-chat-run-gateway";
import { StandardScheduleRuntime } from "./infrastructure/agent-run/standard-schedule-runtime";
import { StandardScheduleController } from "./interface/controllers/standard-schedule.controller";
import { SKILL_DRAFT_SERVICE, DefaultSkillDraftService } from "./application/agent-run/skill-draft";
import { createNativeDraftSession } from "./infrastructure/agent-run/native-draft-session";
import { SkillDraftController } from "./interface/controllers/skill-draft.controller";
import { SkillArtifactImportController } from "./interface/controllers/skill-artifact-import.controller";
import { SKILL_ARTIFACT_IMPORT_DEPS } from "./application/skill-import/import-skill-artifact";
import { MCP_EXECUTION_SNAPSHOT, type McpExecutionSnapshot } from "./application/agent-run/mcp-execution-snapshot";
import { createHttpMcpExecution } from "./infrastructure/mcp/http-mcp-execution";
import { McpExecutionSnapshotController } from "./interface/controllers/mcp-execution-snapshot.controller";
import { STANDARD_SUBTASK_SERVICE, SUBTASK_CONTEXT_RESOLVER, StandardSubtaskContextResolver, DefaultStandardSubtaskService } from "./application/agent-run/standard-subtask-tools";
import { StandardSubtaskToolsController } from "./interface/controllers/standard-subtask-tools.controller";
import { STANDARD_DOCUMENT_SERVICE } from "./application/agent-run/standard-document-tools";
import { DefaultStandardDocumentService } from "./infrastructure/agent-run/standard-document-service";
import { createNativeDocumentSession } from "./infrastructure/agent-run/native-document-session";
import { StandardDocumentToolsController } from "./interface/controllers/standard-document-tools.controller";
import { STANDARD_SQL_SOURCE } from "./application/agent-run/standard-sql-source";
import { PgStandardSqlSource } from "./infrastructure/agent-run/pg-standard-sql-source";
import { StandardSqlSourceController } from "./interface/controllers/standard-sql-source.controller";
import { STANDARD_CANVAS_SERVICE, StandardCanvasService } from "./application/agent-run/standard-canvas-tools";
import { StandardCanvasToolsController } from "./interface/controllers/standard-canvas-tools.controller";
import { STANDARD_CONTEXT_SERVICE, StandardContextService } from "./application/agent-run/standard-context-tools";
import { StandardContextSource } from "./infrastructure/agent-run/standard-context-source";
import { StandardContextToolsController } from "./interface/controllers/standard-context-tools.controller";
import type { BindingDeps } from "./application/artifact/binding-ports";
import type { ProjectListRepository, ProjectOverviewRepository } from "./application/project/ports";
import { STANDARD_WEB_SERVICE } from "./application/agent-run/standard-web-tools";
import { STANDARD_BROWSER_SERVICE } from "./application/agent-run/standard-browser-tools";
import { PlaywrightMcpBrowserAdapter, PublicBrowserNetworkPolicy, RemotePlaywrightMcpSessionFactory } from "./infrastructure/agent-run/playwright-mcp-browser-adapter";
import { PgBrowserExecutionReceipts } from "./infrastructure/agent-run/pg-browser-execution-receipts";
import { StandardBrowserToolsController } from "./interface/controllers/standard-browser-tools.controller";
import { STANDARD_MEMORY_PROOF } from "./application/agent-run/standard-memory-proof";
import { PgStandardMemoryProof } from "./infrastructure/agent-run/pg-standard-memory-proof";
import { StandardMemoryProofController } from "./interface/controllers/standard-memory-proof.controller";
import { STANDARD_REMEMBER } from "./application/agent-run/standard-remember";
import { PgStandardRemember } from "./infrastructure/agent-run/pg-standard-remember";
import { StandardRememberController } from "./interface/controllers/standard-remember.controller";
import { createStandardWebService } from "./infrastructure/agent-run/standard-web-service";
import { StandardWebToolsController } from "./interface/controllers/standard-web-tools.controller";
import { NATIVE_OUTPUT_STAGING, type NativeOutputStaging } from "./application/agent-run/native-output-staging";
import { NativeOutputStagingController } from "./interface/controllers/native-output-staging.controller";
import { PgNativeOutputStaging } from "./infrastructure/agent-run/pg-native-output-staging";
import { createNativeSessionFiles } from "./infrastructure/agent-run/native-session-files";
import { NativeSessionController } from "./interface/controllers/native-session.controller";
import { NATIVE_SESSION_OWNER, type NativeSessionOwner } from "./application/agent-run/native-session-owner";
import { PgNativeRunInputs } from "./infrastructure/agent-run/pg-native-run-inputs";
import { PgNativeSessionOwner } from "./infrastructure/agent-run/pg-native-session-owner";
import { createNativeSessionTransport } from "./infrastructure/agent-run/native-session-transport";
import { PgChildRunCanceller } from "./infrastructure/agent-run/pg-child-run-canceller";
import { PARENT_RUN_CONTROL, ParentRunControl, CHILD_RUN_CANCELLER, type ChildRunCanceller } from "./application/agent-run/parent-run-control";
import { TOOL_EXECUTION_AUTHORITY, ToolExecutionAuthority } from "./application/agent-run/tool-execution-authority";
import { PgParentRunControlReader } from "./infrastructure/agent-run/pg-parent-run-control";
import { ModelGuidedResearchCheckpointGenerator } from "./application/research/model-guided-checkpoint-generator";
import { GUIDED_RUNTIME_STORE, GUIDED_SEARCH_PORT, GUIDED_RUNTIME_SERVICE, type GuidedRuntimeStore, type GuidedSearchPort } from "./application/research/guided-runtime-ports";
import { GuidedRuntimeService } from "./application/research/guided-runtime-service";
import { PgGuidedRuntimeStore } from "./infrastructure/research/pg-guided-runtime-store";
import { PgGuidedInternalSourceAccess } from "./infrastructure/research/pg-guided-internal-source-access";
import { GoogleGuidedSearch } from "./infrastructure/research/google-guided-search";
/**
 * Composition root -- deliberately NOT part of any layer.
 *
 * The onion rule is "dependencies point inward", but something has to wire ports to
 * implementations. That is the composition root. Importing both `infrastructure` and
 * `interface` here is legitimate, because this is not business code -- it is assembly
 * instructions.
 *
 * This is the only exemption from the layering rule, which is why it is EXPLICITLY
 * registered in the `COMPOSITION_ROOT` allowlist in `lint-arch-deps.mjs`, and that
 * allowlist holds exactly two files. Without registration, `src/` root would become a
 * backdoor around the layering check: "put the code in a directory with no layer name"
 * would evade the gate, and nothing would report it.
 */
import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import { BillingModule } from "./billing.module";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";

import { DATABASE_PORT, DIAGNOSTICS_READER_DB_PORT } from "./application/ports/database.port";
import { LOGGER_PORT, structuredErrorLog, type LoggerPort } from "./application/ports/logger.port";
import { PRINCIPAL_RESOLVER_PORT } from "./application/ports/principal-resolver.port";

import { appConfig, diagnosticsReaderConfig } from "./infrastructure/db/pg-config";
import { PgDatabase, pgHealthProbe } from "./infrastructure/db/pg-database";
import { ConsoleLogger } from "./infrastructure/logging/console-logger";
import { ERROR_LOG_PORT } from "./application/ports/error-log.port";
import { DEBUG_TRACE_PORT, type DebugTracePort } from "./application/ports/debug-trace.port";
import { DebugRecorder, debugRecorderOptionsFromEnv } from "./application/diagnostics/debug-recorder";
import { PgDebugEventStore } from "./infrastructure/diagnostics/pg-debug-event-store";
import { DEBUG_REQUEST_RECORDER, DebugRequestRecorder } from "./interface/middleware/debug-request-recorder";
import { SystemDebugTraceController } from "./interface/controllers/system-debug-trace.controller";
import { PgErrorLogWriter, errorLogAiDepsForEdition } from "./infrastructure/logging/pg-error-log-writer";
import { capabilityAvailability } from "@repo/contracts/deployment";
import { readDeploymentEdition } from "./infrastructure/deployment/edition";
import { ERROR_LOG_SUMMARY_MODEL_CONFIG, type ErrorLogSummaryModelConfig } from "./application/system/summarize-error-log";
import { readErrorLogSummaryModelConfig } from "./infrastructure/logging/error-log-summary-model-config";
import { RATE_LIMITER_PORT } from "./application/ports/rate-limiter.port";
import { InMemoryRateLimiter } from "./infrastructure/system/in-memory-rate-limiter";
import { PlatformSuperuserGuard } from "./interface/guards/platform-superuser.guard";
import { PlatformOperatorGuard } from "./interface/guards/platform-operator.guard";
import { ClientErrorReportRateLimitGuard } from "./interface/guards/client-error-report-rate-limit.guard";

// F20/F21 auth. `HeaderPrincipalResolver` is no longer wired: it was the test-injection
// PLACEHOLDER F18 shipped while the credential format was undecided (UC-0.6 A-3), and the
// format is now decided (opaque token + Redis). The file stays -- its injection path lives
// on inside `SessionTokenPrincipalResolver`, which sixteen existing kernel test files
// depend on -- but the composition root now names the real resolver.
import {
  CLOCK, CREDENTIAL_REPOSITORY, LOGIN_ATTEMPT_REPOSITORY, MAILER, PASSWORD_HASHER,
  RESET_TOKEN_REPOSITORY, SESSION_TOKEN_STORE, TOKEN_FACTORY,
  type CredentialRepository, type SessionTokenStore,
} from "./application/auth/ports";
import { BcryptPasswordHasher } from "./infrastructure/auth/bcrypt-password-hasher";
import {
  PgLoginAttemptRepository, PgResetTokenRepository,
} from "./infrastructure/auth/pg-credential-repository";
import { RedisSessionTokenStore, redisConfig } from "./infrastructure/auth/redis-session-token-store";
import { fileSessionStoreFromEnv, sessionStoreKindFromEnv } from "./infrastructure/auth/file-session-token-store";
import { SessionTokenPrincipalResolver } from "./infrastructure/auth/session-token-principal-resolver";
import { SystemClock, UuidTokenFactory } from "./infrastructure/auth/system-clock";
import { DeliveringPasswordMailer } from "./infrastructure/auth/delivering-password-mailer";
import { AuthController } from "./interface/controllers/auth.controller";
import type { Clock } from "./application/auth/ports";

import { AllExceptionsFilter } from "./interface/filters/all-exceptions.filter";
import { PrincipalGuard } from "./interface/guards/principal.guard";
import { HealthController } from "./interface/controllers/health.controller";
import { KernelProbeController } from "./interface/controllers/kernel-probe.controller";
import { HEALTH_PROBE_FACTORY } from "./interface/ports.di";

import {
  AUTHORIZATION_CACHE,
  DECISION_ID_FACTORY,
  IDENTITY_REPOSITORY,
  SESSION_STORE,
  type DecisionIdFactory,
  type IdentityRepository,
} from "./application/identity/ports";
import { IdentityPersistenceModule } from "./infrastructure/identity/identity-persistence.module";
import { PgIdentityRepository } from "./infrastructure/identity/pg-identity-repository";
import {
  InMemoryAuthorizationCache,
  InMemorySessionStore,
  UuidDecisionIdFactory,
} from "./infrastructure/identity/in-memory-session-store";
import { IdentityController } from "./interface/controllers/identity.controller";
// F16: the personal-local organization. The egress guard is wired here rather than imported
// by a use case, because it patches `net.Socket.prototype.connect` for the whole process --
// that is a deployment decision, and the composition root is where deployment decisions live.
import { LocalOrgController } from "./interface/controllers/local-org.controller";
import { EGRESS_GUARD, EGRESS_LEDGER, EXPORT_TRANSPORT, LOCAL_MODEL_RUNTIME } from "./application/identity/local-org-ports";
import { ProcessEgressGuard, ProcessEgressLedger } from "./infrastructure/egress/local-egress-guard";
import {PgLocalRequestAccounting} from "./infrastructure/auth/pg-local-request-accounting";
import { HttpLocalModelRuntime,localRuntimeEndpoint,localRuntimeModelId } from "./infrastructure/identity/http-local-model-runtime";
// F17: 隐私承诺的唯一豁口。
import { LocalExportController } from "./interface/controllers/local-export.controller";
import { LOCAL_EXPORT_REPOSITORY } from "./application/identity/local-export-ports";
import { PgLocalExportRepository } from "./infrastructure/identity/pg-local-export-repository";
import { ObjectStoreExportTransport } from "./infrastructure/identity/object-store-export-transport";
import { OBJECT_STORE, type ObjectStore } from "./application/artifact/ports";
import { storageProviders } from "./infrastructure/storage/storage.providers";
import { CapabilityController } from "./interface/controllers/capability.controller";
import {
  CAPABILITY_REPOSITORY,
  IN_FLIGHT_CALLS,
} from "./application/identity/capability-ports";
import { PgCapabilityRepository } from "./infrastructure/identity/pg-capability-repository";
import { InMemoryInFlightCalls } from "./infrastructure/identity/in-memory-in-flight-calls";
import {
  SKILL_STARTER_IMPORT_REPOSITORY,
  SKILL_STARTER_PACK_SOURCE,
  STARTER_PACK_GATE_JUDGE,
  STARTER_PACK_IMPORT_FOLLOW_UP,
} from "./application/skill-import/ports";
import { FileSkillStarterPackSource, resolveSkillStarterPackRoot } from "./infrastructure/skill/file-skill-starter-pack-source";
import { FsStarterPackGateJudge } from "./infrastructure/work-eval/fs-starter-pack-gate-judge";
import { PublishBuiltInWorkflowsAfterImport } from "./infrastructure/workflow/publish-built-ins-after-import";
import { PgSkillStarterImportRepository } from "./infrastructure/skill/pg-skill-starter-import-repository";
import { SkillStarterImportController } from "./interface/controllers/skill-starter-import.controller";
import { WorkSkillCatalogController } from "./interface/controllers/work-skill-catalog.controller";
import { WorkGateStatusController } from "./interface/controllers/work-gate-status.controller";
import { PgWorkGateStatusRepository } from "./infrastructure/work-eval/pg-work-gate-status-repository";
import { WORK_GATE_OFFICIAL_ORG, WORK_GATE_STATUS_REPOSITORY, type WorkGateOfficialOrg } from "./application/work-eval/work-gate-status";
import { PgWorkSkillCatalogRepository } from "./infrastructure/skill/pg-work-skill-catalog-repository";
import { WORK_SKILL_CATALOG_REPOSITORY } from "./application/skill/work-skill-catalog";
import { TOOL_GRANT_READER } from "./application/skill/work-skill-readiness";
import { PgToolGrantReader } from "./infrastructure/skill/pg-tool-grant-reader";
import { SkillUrlImportController } from "./interface/controllers/skill-url-import.controller";
import {
  composeImportSkillFromUrlDeps,
  composeDiscoverSkillsFromUrlDeps,
} from "./infrastructure/skill/url-import-composition";
import { IMPORT_SKILL_FROM_URL_DEPS_FACTORY } from "./application/skill-import/import-skill-from-url";
import { DISCOVER_SKILLS_FROM_URL_DEPS_FACTORY } from "./application/skill-import/discover-skills-from-url";
import { AgentUrlImportController } from "./interface/controllers/agent-url-import.controller";
import { composeImportAgentFromUrlDeps } from "./infrastructure/agent-import/import-agent-from-url-composition";
import { IMPORT_AGENT_FROM_URL_DEPS_FACTORY } from "./application/agent-import/import-agent-from-url";
import { McpRemoteDiscoveryController } from "./interface/controllers/mcp-remote-discovery.controller";
import { AgentToolBindingsController } from "./interface/controllers/agent-tool-bindings.controller";
import { AGENT_TOOL_BINDINGS } from "./application/agent-tool-bindings/ports";
import { PgAgentToolBindings } from "./infrastructure/agent/pg-agent-tool-bindings";
import { McpServersController } from "./interface/controllers/mcp-servers.controller";
import { composeDiscoverRemoteMcpToolsDeps } from "./infrastructure/mcp/discover-remote-mcp-tools-composition";
import { createInMemoryMcpToolStore } from "./infrastructure/mcp/in-memory-mcp-tool-store";
import { DISCOVER_REMOTE_MCP_TOOLS_DEPS_FACTORY } from "./application/mcp/discover-remote-server";
import { MCP_TOOL_STORE, MCP_SERVER_STORE, type CredentialCipher } from "./application/mcp/ports";
import { createPgMcpServerStore } from "./infrastructure/mcp/pg-mcp-server-store";
import {
  AGENT_STARTER_IMPORT_REPOSITORY,
  AGENT_STARTER_PACK_SOURCE,
  OFFICIAL_AGENT_ROLE_PACK_IMPORT_REPOSITORY,
  WORKFLOW_DEFINITION_STORE,
} from "./application/agent-import/ports";
import { FileAgentStarterPackSource } from "./infrastructure/agent/file-agent-starter-pack-source";
import { PgAgentStarterImportRepository } from "./infrastructure/agent/pg-agent-starter-import-repository";
import { FileWorkflowDefinitionStore, resolveWorkflowDefinitionsRoot } from "./infrastructure/agent/file-workflow-definition-store";
import { PgOfficialAgentRolePackImportRepository } from "./infrastructure/agent/pg-official-agent-role-pack-import-repository";
import { AgentStarterImportController } from "./interface/controllers/agent-starter-import.controller";
import { AGENT_SKILL_PINS_REPOSITORY } from "./application/agent-skill-pins/set-agent-skill-pins";
import { PgAgentSkillPinsRepository } from "./infrastructure/agent/pg-agent-skill-pins-repository";
import { AgentSkillPinsController } from "./interface/controllers/agent-skill-pins.controller";
import { SKILL_VERSION_EDIT_REPOSITORY } from "./application/skill/edit-skill-version-content";
import { PgSkillVersionEditRepository } from "./infrastructure/skill/pg-skill-version-edit-repository";
import { SkillVersionEditController } from "./interface/controllers/skill-version-edit.controller";
import { SKILL_FILE_EDIT_REPOSITORY } from "./application/skill/edit-skill-files";
import { PgSkillFileEditRepository } from "./infrastructure/skill/pg-skill-file-edit-repository";
import { SkillFileEditController } from "./interface/controllers/skill-file-edit.controller";
import { ProvenanceController } from "./interface/controllers/provenance.controller";
import { ArtifactBindingController } from "./interface/controllers/artifact-binding.controller";
import { ArtifactReferenceController } from "./interface/controllers/artifact-reference.controller";
import { ARTIFACT_REPOSITORY, ID_FACTORY, type ArtifactRepository, type IdFactory } from "./application/artifact/ports";
import { BINDING_REPOSITORY } from "./application/artifact/binding-ports";
import { DOWNSTREAM_REFERENCE_REPOSITORY } from "./application/artifact/reference-ports";
import { PgArtifactRepository } from "./infrastructure/artifact/pg-artifact-repository";
import { PgBindingRepository } from "./infrastructure/artifact/pg-binding-repository";
import { PgDownstreamReferenceRepository } from "./infrastructure/artifact/pg-downstream-reference-repository";
import { UuidIdFactory } from "./infrastructure/artifact/uuid-id-factory";
import { CONTENT_REPOSITORY } from "./application/identity/content-ports";
import {
  PROVENANCE_READER,
  PROVENANCE_WRITER,
  REVIEW_NOTIFIER,
  type ProvenanceReader,
  type ProvenanceWriter,
} from "./application/provenance/ports";
import { EvidenceWithdrawalController } from "./interface/controllers/evidence-withdrawal.controller";
import { PgContentRepository } from "./infrastructure/content/pg-content-repository";
import { PgProvenanceRepository } from "./infrastructure/provenance/pg-provenance-repository";
import type { DatabasePort } from "./application/ports/database.port";
// F973 (plan-control 契约束).
import {
  PLAN_LEDGER_REPOSITORY, PLAN_RUN_STATUS_READER,
  type PlanLedgerRepository, type PlanRunStatusReader,
} from "./application/plan-control/ports";
import { PgPlanLedgerRepository } from "./infrastructure/plan-control/pg-plan-ledger-repository";
// F975/F976 (plan-control 契约束) —— UC-7/UC-9/UC-10/UC-13 的两个横切端口。两个 infra 实现
// （AcceptMessagePlanRunCreator / DeepAgentEngineRunController）在合入时就已写好，只是从未
// 被绑进这个容器——issue（本 PR 描述）：接线 copilotkit-v2-panel 时发现除 UC-1 外的全部
// plan-control 写操作在真实 app 里没有 HTTP 面，只在测试里手工 new 过依赖。
import { PLAN_RUN_CREATOR } from "./application/plan-control/plan-run-creator-port";
import { ENGINE_RUN_CONTROLLER, type EngineRunController } from "./application/plan-control/engine-run-controller-port";
import { AcceptMessagePlanRunCreator } from "./infrastructure/plan-control/accept-message-plan-run-creator";
import { DeepAgentEngineRunController } from "./infrastructure/plan-control/deep-agent-engine-run-controller";
// F19 (auth bundle). Kept as one contiguous block so the parallel auth features can add
// their providers next to it without three-way merges in the middle of an existing list.
import { REGISTRATION_REPOSITORY } from "./application/auth/ports";
import { PgRegistrationRepository } from "./infrastructure/auth/pg-registration-repository";
import { AuthRegistrationController } from "./interface/controllers/auth-registration.controller";
import {
  EMAIL_VERIFICATION_REPOSITORY,
  EMAIL_VERIFICATION_TOKEN_CODEC,
  VERIFICATION_MAIL_TRANSPORT,
  type EmailVerificationRepository,
} from "./application/auth/email-verification-ports";
import { PgEmailVerificationRepository } from "./infrastructure/auth/pg-email-verification-repository";
import {
  CloudflareEmailTransport,
  cloudflareEmailConfig,
  lazyCloudflareEmailConfig,
  type CloudflareEmailConfig,
} from "./infrastructure/auth/cloudflare-email-transport";
import {
  CLOUDFLARE_EMAIL_CONFIG,
  MailOutboxWorker,
} from "./infrastructure/auth/mail-outbox-worker";
import {
  HmacEmailVerificationTokenCodec,
  emailVerificationSecret,
} from "./infrastructure/auth/email-verification-token-codec";
import { EmailVerificationController } from "./interface/controllers/email-verification.controller";
// F22 (auth bundle, continued): 多组织归属 + 组织停用只读降级。
// ⚠ 冻结本身**不在这里**——它是迁移 0012 的 RESTRICTIVE 策略。这个 repository 只打标记。
import { ORG_LIFECYCLE_REPOSITORY } from "./application/auth/ports";
import { PgOrgLifecycleRepository } from "./infrastructure/auth/pg-org-lifecycle-repository";
import { AuthOrgController } from "./interface/controllers/auth-org.controller";
// phase-01 F07 (org-admin bundle): 资源可见性范围过滤。
// ⚠ 没有新的 provider —— 它复用 phase-00 的 IDENTITY_REPOSITORY / CAPABILITY_REPOSITORY /
//   DECISION_ID_FACTORY。新加一个 provider 会是「第二个判定实现」的第一步，而 usecases.md
//   逐字写着这一条是 identity 的调用契约，不是第二个实现。
import { OrgAdminScopeController } from "./interface/controllers/org-admin-scope.controller";
// F80 (phase-01 · 06-itv): 访谈范围模型。project_id 可空 + 两种权限投影 + 服务端过滤。
import { INTERVIEW_SCOPE_REPOSITORY } from "./application/interview/ports";
import { INTERVIEW_ATTACHMENT_REPOSITORY } from "./application/interview/attachment-ports";
import { PgInterviewScopeRepository } from "./infrastructure/interview/pg-interview-scope-repository";
import { PgInterviewAttachmentRepository } from "./infrastructure/interview/pg-interview-attachment-repository";
import { InterviewScopeController } from "./interface/controllers/interview-scope.controller";
import { DigitalInterviewController } from "./interface/controllers/digital-interview.controller";
import { ExpertAvatarPreferenceController } from "./interface/controllers/expert-avatar-preference.controller";
import { InterviewMarkdownReportReviewController } from "./interface/controllers/interview-markdown-report-review.controller";
import { InterviewMarkdownAttachmentController } from "./interface/controllers/interview-markdown-attachment.controller";
import { INTERVIEW_MARKDOWN_ATTACHMENTS } from "./application/interview/interview-markdown-attachment.port";
import { PgInterviewMarkdownAttachmentRepository } from "./infrastructure/interview/pg-interview-markdown-attachment-repository";
import { INTERVIEW_MARKDOWN_REPORT_REVIEW_REPOSITORY } from "./application/interview/interview-markdown-report-review.port";
import { PgInterviewMarkdownReportReviewRepository } from "./infrastructure/interview/pg-interview-markdown-report-review-repository";
import { EXPERT_AVATAR_PREFERENCE_REPOSITORY } from "./application/interview/expert-avatar-preference.port";
import { PgExpertAvatarPreferenceRepository } from "./infrastructure/interview/pg-expert-avatar-preference-repository";
// F01 (phase-06 · 06-itv insight sub-bundle): 洞察写路径持久化——extractQuotes /
// generateCandidateInsights / confirmInsight 三个算子真正接线到 Postgres。
import { InterviewInsightController } from "./interface/controllers/interview-insight.controller";
import {
  CANDIDATE_INSIGHT_GENERATOR,
  CONSENT_DECLINE_READER,
  INSIGHT_CANDIDATE_STORE,
  INSIGHT_CONTEXT_API,
  INSIGHT_REPOSITORY,
  QUOTE_REPOSITORY,
  SEGMENT_READER,
} from "./application/interview/insight-ports";
import { PgInterviewQuoteRepository } from "./infrastructure/interview/pg-interview-quote-repository";
import { PgInterviewInsightRepository } from "./infrastructure/interview/pg-interview-insight-repository";
import { PgSegmentReader } from "./infrastructure/interview/pg-segment-reader";
import { PgConsentDeclineReader } from "./infrastructure/interview/pg-consent-decline-reader";
import { ContextApiInsightMaterialReader } from "./infrastructure/interview/context-api-insight-material-reader";
import { InMemoryInsightCandidateStore } from "./infrastructure/interview/in-memory-insight-candidate-store";
import { HeuristicCandidateInsightGenerator } from "./infrastructure/interview/heuristic-candidate-insight-generator";
import { ReportFilesController } from "./interface/controllers/report-files.controller";
import { reportFileProviders } from "./infrastructure/report-files/report-file.providers";
import { GuidedResearchController } from "./interface/controllers/guided-research.controller";
import { GUIDED_RESEARCH_SESSION_REPOSITORY } from "./application/research/guided-session-ports";
import { GUIDED_RESEARCH_WORKFLOW_SERVICE, GuidedResearchWorkflowService } from "./application/research/guided-workflow-service";
import { GUIDED_RESEARCH_NODE_RECEIPT_REPOSITORY, type GuidedResearchNodeReceiptRepository } from "./application/research/guided-workflow-receipt-ports";
import { PgGuidedResearchWorkflowReceipts } from "./infrastructure/research/pg-guided-research-workflow-receipts";
import { createWorkflowCheckpointerFactory } from "./infrastructure/workflow/workflow-checkpointer-factory";
import { GUIDED_RESEARCH_GRAPH_REF } from "./application/research/guided-research-workflow-graph";
import {
  GUIDED_RESEARCH_DIRECTION_GENERATOR,
  ModelGuidedResearchDirectionGenerator,
  type GuidedResearchDirectionGenerator,
} from "./application/research/guided-direction-generator";
import {
  GUIDED_RESEARCH_OUTLINE_GENERATOR,
  ModelGuidedResearchOutlineGenerator,
  type GuidedResearchOutlineGenerator,
} from "./application/research/guided-outline-generator";
import { GUIDED_RESEARCH_SKILL, ModelGuidedResearchSkill } from "./application/research/guided-research-skill";
import { PgGuidedResearchSessionRepository } from "./infrastructure/research/pg-guided-research-session-repository";
import { GUIDED_RESEARCH_CHECKPOINT_GENERATOR } from "./domain/research/guided-research-checkpoint-generator";
import { DIGITAL_EXPERT_CONTEXT_API, DIGITAL_INTERVIEW_REPOSITORY } from "./application/interview/digital-interview-ports";
import {
  DIGITAL_INTERVIEW_EFFECTS,
  type DigitalInterviewEffects,
} from "./application/interview/workflow/digital-interview-effects.port";
import {
  DIGITAL_INTERVIEW_RUNTIME,
} from "./application/interview/workflow/digital-interview-runtime.port";
import { PgDigitalInterviewRepository } from "./infrastructure/interview/pg-digital-interview-repository";
import { PgInterviewMarkdownReader } from "./infrastructure/interview/pg-interview-markdown-reader";
import { INTERVIEW_MARKDOWN_READER } from "./application/interview/read-interview-markdown";
import { generateProfessionalInterviewReport } from "./application/interview/generate-professional-interview-report";
import { loadInterviewReportSkill } from "./infrastructure/skill/interview-report-skill";
import { INTERVIEW_MARKDOWN_GENERATOR, generateInterviewMarkdown, previewVirtualExpertMarkdown } from "./application/interview/generate-interview-markdown";
import { INTERVIEW_MARKDOWN_EXECUTION, type MarkdownExecutionInput } from "./application/interview/interview-markdown-execution.port";
import { executeInterviewMarkdown } from "./application/interview/execute-interview-markdown";
import { PgInterviewMarkdownExecutionStore } from "./infrastructure/interview/pg-interview-markdown-execution-store";
import { PgDigitalInterviewEffects } from "./infrastructure/interview/workflow/pg-digital-interview-effects";
import { readDigitalInterviewModelConfig } from "./infrastructure/interview/workflow/digital-interview-model-config";
import {
  createDigitalInterviewCheckpointer,
  LangGraphDigitalInterviewRuntime,
} from "./infrastructure/interview/workflow/langgraph-digital-interview-runtime";
import { ContextApiDigitalExpertMaterialReader } from "./infrastructure/interview/context-api-digital-expert-material-reader";
// F86 (#356): consent-token 真实持久化——替换原 in-memory-consent-token-repository.ts。
// ⚠ 尚无 controller 调用这三个仓储背后的用例（issue-signing-token 等）：见该文件顶部
// 与迁移文件头，F86 五个用例目前没有任何 interface 层入口，绑好 provider 只是把
// 「持久化层」这一半从内存换成真实数据库，不代表这条能力端到端可达。
import {
  CONSENT_SNAPSHOT_REPOSITORY,
  PORTAL_TOKEN_REPOSITORY,
  SIGNING_TOKEN_REPOSITORY,
} from "./application/interview/consent-token-ports";
import {
  PgConsentSnapshotRepository,
  PgPortalTokenRepository,
  PgSigningTokenRepository,
} from "./infrastructure/interview/pg-consent-token-repository";
// F108（phase-01 chat 束）：对话可见性。⚠ 只有**读**端口——线程的新建/改名/删除属 F109，
// 这里没有它们的 provider，是因为给一个不存在的能力留绑定，会让下一个人以为它已经在跑了。
import { CHAT_PRESET_REPOSITORY, CHAT_REPOSITORY, type ChatRepository } from "./application/chat/ports";
import { ARTIFACT_LANDING_REPOSITORY } from "./application/chat/artifact-landing-ports";
import { PgChatRepository } from "./infrastructure/chat/pg-chat-repository";
import {
  CHAT_MESSAGE_COMMAND_REPOSITORY,
  DEFAULT_AGENT_RESOLVER,
  ENABLED_SKILL_VERSION_READER,
  PUBLISHED_AGENT_READER,
  THREAD_MOUNTED_SKILL_READER,
  type ChatMessageCommandRepository,
  type EnabledSkillVersionReader,
  type PublishedAgentReader,
  type ThreadMountedSkillReader,
} from "./application/chat/message-command-ports";
import {
  PgChatMessageCommandRepository,
  PgPublishedAgentReader,
} from "./infrastructure/chat/pg-chat-message-command-repository";
import { PgThreadMountedSkillReader } from "./infrastructure/chat/pg-thread-mounted-skill-reader";
import { PgEnabledSkillVersionReader } from "./infrastructure/skill/pg-enabled-skill-version-reader";
import { PgChatPresetRepository } from "./infrastructure/chat/pg-chat-preset-repository";
import { PgArtifactLandingRepository } from "./infrastructure/chat/pg-artifact-landing-repository";
// #946 · V9-a F150：对话附件上传——独立仓储 + 独立控制器（不塞进 1130 行的 ChatController）。
import { CHAT_ATTACHMENT_COMMAND_REPOSITORY, type AttachmentCommandRepository } from "./application/chat/upload-attachment";
import { PgChatAttachmentRepository } from "./infrastructure/chat/pg-chat-attachment-repository";
import {
  ATTACHMENT_TO_MARKDOWN, type AttachmentToMarkdownPort,
} from "./application/chat/attachment-to-markdown.port";
import {
  ATTACHMENT_VISION, type AttachmentVisionPort,
} from "./application/chat/attachment-vision.port";
import {
  ATTACHMENT_EXTRACTION_STORE, type AttachmentExtractionStore,
} from "./application/chat/attachment-extraction-store";
import { ATTACHMENT_EXTRACTION_EXECUTOR } from "./application/chat/attachment-extraction-executor.port";
import { AnydocAttachmentToMarkdown } from "./infrastructure/chat/anydoc-attachment-to-markdown";
import { BailianVisionExtractor } from "./infrastructure/chat/bailian-vision-extractor";
import { PgAttachmentExtractionRepository } from "./infrastructure/chat/pg-attachment-extraction-repository";
import { AttachmentExtractionExecutor } from "./infrastructure/chat/attachment-extraction-executor";
import { ChatAttachmentController } from "./interface/controllers/chat-attachment.controller";
// F112：批准闸门的 model registry 读口——见该文件头，窄读 F48 的 `models` 表，
// 不是 agent-runtime 束 `ModelPoolRepository` 的第二份实现。
import { APPROVAL_MODEL_REGISTRY_READER } from "./application/chat/approval-model-registry";
import { PgApprovalModelRegistryReader } from "./infrastructure/chat/pg-approval-model-registry";
import { ChatShareController } from "./interface/controllers/chat-share.controller";
import { CHAT_SHARE_PROVIDERS } from "./infrastructure/chat/chat-share-providers";
import { ChatController } from "./interface/controllers/chat.controller";
// #414（Wave 2 delta §5）：最小无工具 AgentRun 的执行与轮询读。
// 快照来自 #415 在受理时写下的 run 行；本束不解析 Agent head，也不做 provider fallback。
import {
  AGENT_RUN_EXECUTOR, AGENT_RUN_STORE, MODEL_CALL_PORT, RUN_EVENT_BUS, TOKEN_USAGE_METER,
  type AgentRunExecutorPort, type AgentRunStore, type ModelCallPort, type TokenUsageMeterPort,
} from "./application/agent-run/ports";
import type { RunEventBusPort } from "./application/agent-run/run-event-bus";
import { InMemoryRunEventBus } from "./infrastructure/agent-run/in-memory-run-event-bus";
// Phase 14 F11 (`artifacts-steering` 契约束 R3') -- 中途插话暂存端口，见其自己的文档。
import { INTERJECTION_STORE, type InterjectionStore } from "./application/agent-run/interjection-store";
import { PgAgentRunRepository } from "./infrastructure/agent-run/pg-agent-run-repository";
import { transcriptContentCipherFromEnv } from "./infrastructure/agent-run/transcript-content-cipher";
import { AGENT_RUN_CONTEXT_SNAPSHOT } from "./application/agent-run/context-snapshot";
import { PgFileRetrieval } from "./infrastructure/agent-run/pg-file-retrieval";
import { PgAgentRunContextSnapshot } from "./infrastructure/agent-run/pg-agent-run-context-snapshot";
import { PgRunImageInput } from "./infrastructure/agent-run/pg-run-image-input";
import { PgToolTraceContext } from "./infrastructure/agent-run/pg-tool-trace-context";
import { createCanvasTemplateGuidancePort } from "./application/agent-run/canvas-template-guidance";
import { PgToolPermissionGrantRepository } from "./infrastructure/agent-run/pg-tool-permission-grant-repository";
import { TOOL_PERMISSION_GRANT_STORE, type ToolPermissionGrantStore } from "./application/agent-run/tool-permission-grants";
import {
  ConfiguredModelProvider, readModelProviderConfig,
} from "./infrastructure/agent-run/configured-model-provider";
import {
  DEEP_RESEARCH_PROVIDER_NAME, DeepResearchModelProvider, readDeepResearchProviderConfig,
} from "./infrastructure/agent-run/deep-research-model-provider";
import {
  DEEP_AGENT_PROVIDER_NAME, DeepAgentModelProvider, readDeepAgentProviderConfig,
} from "./infrastructure/agent-run/deep-agent-model-provider";
import {
  BAILIAN_IMAGE_PROVIDER_NAME, BailianImageProvider, readBailianImageProviderConfig,
} from "./infrastructure/agent-run/bailian-image-provider";
import { RoutingModelCallPort } from "./infrastructure/agent-run/routing-model-call-port";
import { kernelServedProviders, readLoopbackProviderAliases, withLoopbackProviderAliases } from "./infrastructure/agent-run/loopback-provider-aliases";
import { AgentRunExecutor } from "./infrastructure/agent-run/agent-run-executor";
import { AcceptMessageCarryOverDelivery } from "./infrastructure/agent-run/accept-message-carry-over-delivery";
import { INTERJECTION_CARRY_OVER_DELIVERY, type InterjectionCarryOverDelivery } from "./application/agent-run/interjection-carry-over";
import { ARTIFACT_CONTINUATION_READER, type ArtifactContinuationReader } from "./application/artifacts-steering/artifact-execution";
import { ARTIFACT_STORE, ARTIFACT_RUN_LAUNCHER } from "./application/artifacts-steering/ports";
import { PgArtifactStore } from "./infrastructure/artifacts-steering/pg-artifact-store";
import { PgArtifactContinuationReader } from "./infrastructure/artifacts-steering/pg-artifact-continuation-reader";
import { AcceptMessageArtifactRunLauncher } from "./infrastructure/artifacts-steering/accept-message-artifact-run-launcher";
import { THREAD_MESSAGE_QUEUE, ThreadMessageQueue } from "./infrastructure/chat-queue/thread-message-queue";
import { ThreadMessageQueueController } from "./interface/controllers/thread-message-queue.controller";
import { NotificationsController } from "./interface/controllers/notifications.controller";
import { NOTIFICATION_CENTER, type NotificationPublisher } from "./application/notifications/notification-center";
import { PgNotificationCenter } from "./infrastructure/notifications/pg-notification-center";
import { NotifyingRunEventBus } from "./infrastructure/notifications/notifying-run-event-bus";
import { NotifyingMailTransport } from "./infrastructure/notifications/notifying-mail-transport";
import { RUN_RECOVERY } from "./application/agent-run/run-recovery";
import { PgRunRecovery } from "./infrastructure/agent-run/pg-run-recovery";
import type { DefaultAgentResolver } from "./application/chat/message-command-ports";
import { AgentArtifactController } from "./interface/controllers/agent-artifact.controller";
import { PgInterjectionStore } from "./infrastructure/agent-run/pg-interjection-store";
import {RUNTIME_MODEL_USAGE,type RuntimeModelUsagePort} from "./application/agent-run/runtime-model-usage";
import {PgRuntimeModelUsageRepository} from "./infrastructure/auth/pg-runtime-model-usage-repository";
import {RuntimeModelUsageController} from "./interface/controllers/runtime-model-usage.controller";
import { RunInterjectionController } from "./interface/controllers/run-interjection.controller";
// issue #3068 —— 「以后都允许」的查看/撤销（组织 admin 面），见该文件头注。
import { ToolPermissionGrantController } from "./interface/controllers/tool-permission-grant.controller";
import { WorkflowCapabilityGrantController, WORKFLOW_CAPABILITY_GRANT_SERVICE } from "./interface/controllers/workflow-capability-grant.controller";
import { WorkflowCapabilityGrantService } from "./application/workflow/workflow-capability-grants";
import { PgWorkflowCapabilityGrantStore } from "./infrastructure/workflow/pg-effect-capability-authority";
import { DocumentGenerationAutoApproveController } from "./interface/controllers/document-generation-auto-approve.controller";
import { AgentRunController } from "./interface/controllers/agent-run.controller";
import { SubtaskRunController } from "./interface/controllers/subtask-run.controller";
import { SUBTASK_RUN_STORE, SUBTASK_RUN_EXECUTOR } from "./application/agent-run/subtask-run-queue";
import { PgSubtaskRunStore } from "./infrastructure/agent-run/pg-subtask-run-store";
import { SubtaskRunExecutor } from "./infrastructure/agent-run/subtask-run-executor";
import { CopilotkitAguiController } from "./interface/controllers/copilotkit-agui.controller";
import { PlanControlController } from "./interface/controllers/plan-control.controller";
import { BoardController } from "./interface/controllers/board.controller";
import { TASK_REPOSITORY, TASK_STATUS_AUDIT_WRITER, type TaskRepository } from "./application/board/ports";
import { PgTaskRepository, PgTaskStatusAuditWriter } from "./infrastructure/board/pg-task-repository";
import { AgentTrialRunController } from "./interface/controllers/agent-trial-run.controller";
import { ChatFollowUpSuggestionsController } from "./interface/controllers/chat-followup-suggestions.controller";
import { FOLLOWUP_MODEL_CONFIG } from "./application/chat/generate-followup-suggestions";
import { readFollowUpSuggestionsModelConfig } from "./infrastructure/chat/followup-suggestions-model-config";
import { THREAD_TITLE_MODEL_CONFIG, type ThreadTitleModelConfig } from "./application/chat/generate-thread-title";
import { readThreadTitleModelConfig } from "./infrastructure/chat/thread-title-model-config";
import { SkillTrialRunController, SKILL_TRIALRUN_MODEL_ID } from "./interface/controllers/skill-trial-run.controller";
import { ORG_AGENT_MODEL_READER } from "./application/skill/trial-run-skill";
import type { OrgAgentModelReader } from "./application/skill/trial-run-skill";
// F962（design-delta `skill-sandbox-execution`）：端口在 application，实现在 infrastructure，
// controller 只认端口 —— 与 ORG_AGENT_MODEL_READER 同一条洋葱先例（lint-arch-deps 机械门控）。
import { SKILL_SANDBOX_PORT, type SkillSandboxPort } from "./application/skill/skill-sandbox-port";
import {
  SKILL_TRIAL_RUN_EXECUTOR,
  SKILL_TRIAL_RUN_STORE,
  type SkillTrialRunStore,
} from "./application/skill/trial-run-async-ports";
import {
  HttpSkillSandbox, configuredSkillSandboxAddress,
} from "./infrastructure/skill/http-skill-sandbox";
import { PgSkillTrialRunStore } from "./infrastructure/skill/pg-skill-trial-run-store";
import { SkillTrialRunExecutor } from "./infrastructure/skill/skill-trial-run-executor";
import { PgOrgAgentModelReader } from "./infrastructure/skill/pg-org-agent-model-reader";
import { readSkillTrialRunModelConfig } from "./infrastructure/skill/trial-run-model-config";
// #617：`createAgent`（POST /agents）——F55 领域模型的第一条真实 HTTP 写入口。
import { CREATE_AGENT_REPOSITORY } from "./application/agent/create-agent";
import { AGENT_PUBLISH_REPOSITORY, AGENT_REVIEWER_FUNCTION_PORT } from "./application/agent/agent-publish";
import { PgAgentPublishRepository, PgAgentReviewerFunctionPort } from "./infrastructure/agent/pg-agent-publish-repository";
import { SELF_PUBLISH_AGENT_REPOSITORY } from "./application/agent/self-publish-toolless-agent";
import { SET_AGENT_INSTRUCTIONS_REPOSITORY } from "./application/agent/set-agent-instructions";
import { SET_AGENT_ROLE_LABEL_REPOSITORY } from "./application/agent/set-agent-role-label";
import { ENSURE_DEFAULT_AGENT_REPOSITORY } from "./application/agent/ensure-default-agent";
import { ENSURE_DEEP_RESEARCH_AGENT_REPOSITORY } from "./application/agent/ensure-deep-research-agent";
import { ENSURE_IMAGE_GEN_AGENT_REPOSITORY } from "./application/agent/ensure-image-gen-agent";
import { SAMPLE_PROJECT_SEEDER } from "./application/project/sample-project/ensure-sample-project";
import { createSampleProjectSeeder } from "./infrastructure/project/sample-project-seeder";
import { PgDefaultAgentRepository } from "./infrastructure/agent/pg-default-agent-repository";
import { PgDeepResearchAgentRepository } from "./infrastructure/agent/pg-deep-research-agent-repository";
import { PgImageGenAgentRepository } from "./infrastructure/agent/pg-image-gen-agent-repository";
import { PgSelfPublishAgentRepository } from "./infrastructure/agent/pg-self-publish-agent-repository";
import { PgSetAgentInstructionsRepository } from "./infrastructure/agent/pg-create-agent-repository";
import { PgCreateAgentRepository } from "./infrastructure/agent/pg-create-agent-repository";
import { PgSetAgentRoleLabelRepository } from "./infrastructure/agent/pg-set-agent-role-label-repository";
import { AgentController } from "./interface/controllers/agent.controller";
import { AgentRoleController } from "./interface/controllers/agent-role.controller";
import { EscalationDecisionController } from "./interface/controllers/escalation-decision.controller";
import { AgentHandoffController } from "./interface/controllers/agent-handoff.controller";
import { AGENT_HANDOFF_STORE, SOURCE_READ_PERMISSION_CHECK } from "./application/agent/agent-handoff";
import { ArtifactSourceReadPermissionCheck } from "./application/agent/artifact-source-read-check";
import { PgAgentHandoffStore } from "./infrastructure/agent/pg-agent-handoff-store";
import { ESCALATION_STORE } from "./application/agent-interrupts/decide-escalation";
import { PgEscalationStore } from "./infrastructure/agent-interrupts/pg-escalation-store";
import { AGENT_ROLE_DRAFT_REPOSITORY } from "./application/agent/update-agent-role-draft";
import { PgAgentRoleDraftRepository } from "./infrastructure/agent/pg-agent-role-draft-repository";
import { AgentDirectoryController } from "./interface/controllers/agent-directory.controller";
import { AGENT_DIRECTORY_REPOSITORY, LAUNCHABLE_WORKFLOWS } from "./application/agent/list-agent-directory";
import { PgAgentDirectoryRepository } from "./infrastructure/agent/pg-agent-directory-repository";
import { PgLaunchableWorkflows } from "./infrastructure/workflow/pg-launchable-workflows";
import { AgentPublishController } from "./interface/controllers/agent-publish.controller";
// #459：声明式契约 skill 的存储与 HTTP 边界（建草稿 / 列表 / 详情 / 停用被拒）。
// ⚠ 没有「启用」路由——`SKILLS_FORBIDDEN_ROUTES` 逐字禁止它，见 controller 文件头。
import {
  MESSAGE_RATING_REPOSITORY,
  SKILL_CONTRACT_REPOSITORY, SKILL_SECURITY_AUDIT, SKILL_SUBMITTER_GRANTS, THREAD_MOUNT_STORE,
} from "./application/skill/ports";
// F176：消息级评价的落库面与 HTTP 边界——给 F68 那条已签核契约补地基。
// ⚠ 归因由 `MessageAttributionPort` 从 agent_runs 查出来，路由不接受任何外部归因输入。
import { PgMessageRatingRepository } from "./infrastructure/skill/pg-message-rating-repository";
import { MessageRatingController } from "./interface/controllers/message-rating.controller";
import { PgProductFeedbackRepository } from "./infrastructure/feedback/pg-product-feedback-repository";
import { PRODUCT_FEEDBACK_REPOSITORY } from "./application/feedback/ports";
import { FeedbackController } from "./interface/controllers/feedback.controller";
import { SystemErrorLogController } from "./interface/controllers/system-error-log.controller";
import { InboxController } from "./interface/controllers/inbox.controller";
import { INBOX_ORDER_REPOSITORY } from "./application/inbox/inbox-order.port";
import { PgInboxOrderRepository } from "./infrastructure/inbox/pg-inbox-order-repository";
import { INBOX_TAG_REPOSITORY } from "./application/inbox/inbox-tags.port";
import { PgInboxTagRepository } from "./infrastructure/inbox/pg-inbox-tag-repository";
import { DesignWorkbenchController, PublicDesignShareController } from "./interface/controllers/design-workbench.controller";
import { DESIGN_PROJECT_REPOSITORY } from "./application/design-workbench/project-ports";
import { PgDesignProjectRepository } from "./infrastructure/design-workbench/pg-design-project-repository";
import { DESIGN_REF_IMAGE_REPOSITORY } from "./application/design-workbench/ref-image-ports";
import { DESIGN_COMMENT_REPOSITORY } from "./application/design-workbench/design-comments";
import { SystemMailController } from "./interface/controllers/system-mail.controller";
// issue #2645：运营状态屏的服务中断时长/可用性可视化。
import { SystemUptimeController } from "./interface/controllers/system-uptime.controller";
import { SERVICE_UPTIME_PROBE, SERVICE_UPTIME_REPOSITORY, SERVICE_UPTIME_TARGET } from "./application/system/uptime-ports";
import { HttpServiceUptimeProbe } from "./infrastructure/system/http-service-uptime-probe";
import { PgServiceUptimeRepository } from "./infrastructure/system/pg-service-uptime-repository";
import { ConfiguredServiceUptimeTarget, SERVICE_UPTIME_CONFIG, serviceUptimeConfig, type ServiceUptimeConfig } from "./infrastructure/system/service-uptime-config";
import { ServiceUptimePollWorker } from "./infrastructure/system/service-uptime-poll-worker";
import { SystemTelemetryController } from "./interface/controllers/system-telemetry.controller";
import { CrmContactController } from "./interface/controllers/crm-contact.controller";
import { CRM_CONTACT_REPOSITORY } from "./application/crm/crm-contact-ports";
import { PgCrmContactRepository } from "./infrastructure/crm/pg-crm-contact-repository";
import { TELEMETRY_FACTS_SOURCE, TELEMETRY_STATE_REPOSITORY, TELEMETRY_TRANSPORT } from "./application/telemetry/telemetry-ports";
import { TELEMETRY_CONFIG, readTelemetryConfig } from "./infrastructure/telemetry/telemetry-config";
import { PgTelemetryStateRepository } from "./infrastructure/telemetry/pg-telemetry-state-repository";
import { PgTelemetryFacts } from "./infrastructure/telemetry/pg-telemetry-facts";
import { HttpTelemetryTransport } from "./infrastructure/telemetry/http-telemetry-transport";
import { TelemetryReportWorker } from "./infrastructure/telemetry/telemetry-report-worker";
import {
  DEV_PROJECTION_SYNC_CONFIG, DEV_PROJECTION_SYNC_RUNNER, DevProcessProjectionSyncWorker,
  readDevProjectionSyncConfig, scriptProjectionSyncRunner,
} from "./infrastructure/retrieval/dev-process-projection-sync-worker";
import {
  FIRST_VALUE_FACT_STORE, FIRST_VALUE_RECORDER, FirstValueRecorder, type FirstValueFactStore,
} from "./application/first-value/first-value-recorder";
import { PgFirstValueFacts } from "./infrastructure/first-value/pg-first-value-facts";
import { FirstValueController } from "./interface/controllers/first-value.controller";
import { GRAPH_PROJECTION_PORT, KG_AUTO_COPY_PORT, KG_EMBEDDING_QUEUE_PORT, KG_CONFLICT_PORT, KG_DEPLOYMENT_EXTRACTION_SETTINGS_PORT, KG_EXTRACTION_QUEUE_PORT, KG_EXTRACTION_SOURCE_PORT, KG_ORG_EXTRACTION_SETTINGS_PORT, KG_PROJECT_INGESTION_PORT, KG_REINDEX_PORT, HUMAN_ACTION_PORT, KNOWLEDGE_EXTRACTOR_PORT, KNOWLEDGE_READ_PORT, MEMORY_CARD_PORT, type MemoryCardPort, ONTOLOGY_STORE_PORT, PROMOTION_PORT } from "./application/knowledge-graph/ports";
import { PgPromotion } from "./infrastructure/knowledge-graph/pg-promotion";
import { PgHumanAction } from "./infrastructure/knowledge-graph/pg-human-action";
import { KnowledgeGraphController } from "./interface/controllers/knowledge-graph.controller";
import { PgKgReindex } from "./infrastructure/knowledge-graph/pg-kg-reindex";
import { KnowledgeShareController } from "./interface/controllers/knowledge-share.controller";
import { PROJECT_SHARE_PORT } from "./application/knowledge-graph/share-to-project";
import { PgProjectShare } from "./infrastructure/knowledge-graph/pg-project-share";
import { PlatformExtractionSettingController } from "./interface/controllers/platform-extraction-setting.controller";
// S8（#4365）：记忆整合 + 「值得记」门控 + 抽取 SLO。
import { PlatformMemoryOpsController } from "./interface/controllers/platform-memory-ops.controller";
import { KnowledgeConsolidationController } from "./interface/controllers/knowledge-consolidation.controller";
import { ExtractionSloRecorder, KG_EXTRACTION_SLO_RECORDER } from "./application/knowledge-graph/extraction-slo-recorder";
import {
  KG_CONSOLIDATION_PORT, KG_EXTRACTION_GATE_MODEL, KG_EXTRACTION_SLO_COUNTS_PORT, KG_EXTRACTION_SLO_THRESHOLDS,
} from "./application/knowledge-graph/s8-ports";
import { readExtractionSloThresholds } from "./domain/knowledge-graph/extraction-slo";
import { PgKgConsolidation, PgKgExtractionSloCounts } from "./infrastructure/knowledge-graph/pg-kg-consolidation";
import { KgConsolidationWorker } from "./infrastructure/knowledge-graph/kg-consolidation-worker";
import { ModelWorthinessCheck, readKgExtractionGateModelEnabled } from "./infrastructure/knowledge-graph/model-worthiness-check";
import { PgKnowledgeRead } from "./infrastructure/knowledge-graph/pg-knowledge-read";
import { PgKgOrgExtractionSettings } from "./infrastructure/knowledge-graph/pg-kg-org-extraction-settings";
import { PgKgDeploymentExtractionSettings } from "./infrastructure/knowledge-graph/pg-kg-deployment-extraction-settings";
import { KgExtractionWorker } from "./infrastructure/knowledge-graph/kg-extraction-worker";
import { KG_EXTRACTION_MODEL_CONFIG, readKgExtractionModelConfig, type KgExtractionModelConfig } from "./infrastructure/knowledge-graph/kg-extraction-model-config";
import { ModelKnowledgeExtractor } from "./infrastructure/knowledge-graph/model-knowledge-extractor";
import { PgKgExtraction } from "./infrastructure/knowledge-graph/pg-kg-extraction";
import { PgKgProjectIngestion } from "./infrastructure/knowledge-graph/pg-kg-project-ingestion";
import { newKgId } from "./application/knowledge-graph/ids";
import { PgKgConflict } from "./infrastructure/knowledge-graph/pg-kg-conflict";
import { PgKgAutoCopy } from "./infrastructure/knowledge-graph/pg-kg-auto-copy";
import { PgKgProfile } from "./infrastructure/knowledge-graph/pg-kg-profile";
import { PgSessionBriefing } from "./infrastructure/knowledge-graph/pg-session-briefing";
import { ModelGoalLinker } from "./infrastructure/knowledge-graph/model-goal-linker";
import { KG_GOAL_LINK_PORT, KG_GOAL_LINK_PROPOSER_PORT, KG_SESSION_BRIEFING_PORT } from "./application/knowledge-graph/profile-ports";
import { PgMemoryCard } from "./infrastructure/knowledge-graph/pg-memory-card";
import { PgCitationCorrection } from "./infrastructure/knowledge-graph/pg-citation-correction";
import { CITATION_CORRECTION_PORT, CLAIM_EXPIRY_PORT } from "./application/knowledge-graph/citation-ports";
import { KgProjectionWorker } from "./infrastructure/knowledge-graph/kg-projection-worker";
import { KgEmbeddingWorker } from "./infrastructure/knowledge-graph/kg-embedding-worker";
import { PgKgEmbeddingQueue } from "./infrastructure/knowledge-graph/pg-kg-embedding";
import { PgGraphProjection } from "./infrastructure/knowledge-graph/pg-graph-projection";
import { PgOntologyStore } from "./infrastructure/knowledge-graph/pg-ontology-store";
import { PgKnowledgeRecall } from "./infrastructure/knowledge-graph/pg-knowledge-recall";
// 2026-08-30：反馈"转开发"建 GitHub issue + 任意分诊转移发状态变更邮件的两个 egress seam。
// 见 `application/feedback/notification-ports.ts` 与
// `application/notifications/transactional-mail-ports.ts` 头注（ADR-108）。
import {
  FEEDBACK_SUBMITTER_DIRECTORY,
  GITHUB_ISSUE_CREATOR,
  GITHUB_ISSUE_IMAGE_UPLOADER,
} from "./application/feedback/notification-ports";
import { PgFeedbackSubmitterDirectory } from "./infrastructure/feedback/pg-feedback-submitter-directory";
import {
  FetchGithubIssueCreator,
  GITHUB_ISSUE_CONFIG,
  lazyGithubIssueConfig,
  type GithubIssueConfig,
} from "./infrastructure/feedback/github-issue-creator";
import { TRANSACTIONAL_MAIL_TRANSPORT, type TransactionalMailTransport } from "./application/notifications/transactional-mail-ports";
import {
  CloudflareTransactionalEmailTransport,
  TRANSACTIONAL_MAIL_CONFIG,
  lazyTransactionalMailConfig,
  type TransactionalMailConfig,
} from "./infrastructure/notifications/cloudflare-transactional-email-transport";
// 2026-09-03：反馈闭环的反向对账——定时把 GitHub issue 的关闭态拉回反馈状态并
// 通知提交人测试验收（issue #2500 登记的自愈缺口的落地）。见
// `application/feedback/github-issue-poll-ports.ts` 与
// `infrastructure/feedback/feedback-github-issue-poll-worker.ts` 头注。
import { FEEDBACK_GITHUB_ISSUE_SCANNER } from "./application/feedback/github-issue-poll-ports";
import { PgFeedbackGithubIssueScanner } from "./infrastructure/feedback/pg-feedback-github-issue-scanner";
import { FeedbackGithubIssuePollWorker } from "./infrastructure/feedback/feedback-github-issue-poll-worker";
// FB-5（2026-09-02）：图片附件仓储 + 语音转录整理的固定模型配置。见两个用例的头注
// （`upload-feedback-attachment.ts` / `structure-feedback-draft.ts`）与
// `pg-feedback-attachment-repository.ts`。
import { FEEDBACK_ATTACHMENT_REPOSITORY } from "./application/feedback/attachment-ports";
import { PgFeedbackAttachmentRepository } from "./infrastructure/feedback/pg-feedback-attachment-repository";
import { FEEDBACK_STRUCTURE_MODEL_CONFIG } from "./application/feedback/structure-feedback-draft";
import { readFeedbackStructureModelConfig } from "./infrastructure/feedback/feedback-structure-model-config";
// UC-17.8 B1：反馈草稿（提交人私有）。见 `application/feedback/draft-ports.ts`。
import { FEEDBACK_DRAFT_REPOSITORY } from "./application/feedback/draft-ports";
import { PgFeedbackDraftRepository } from "./infrastructure/feedback/pg-feedback-draft-repository";
import { PgSkillContractRepository } from "./infrastructure/skill/pg-skill-contract-repository";
import {
  FailClosedSubmitterGrants, LoggingSkillSecurityAudit,
} from "./infrastructure/skill/skill-gate-adapters";
import { SkillController } from "./interface/controllers/skill.controller";
// #552：双重门禁的 HTTP 边界（安全扫描 / 提交评审 / 人工审核 approve·reject）。
// ⚠ 补的是**评审**这条边界，**不是**启用路由：`SKILLS_FORBIDDEN_ROUTES` 仍然禁止
//   `POST /skills/:skillId/enable`，`已启用` 只能由 approve 分支产生。见该 controller 文件头。
import { SkillReviewController } from "./interface/controllers/skill-review.controller";
// #467 / #509：对话内临时挂载 skill 的存储与 HTTP 边界（F65）。
// ⚠ 三条路径全部来自契约的 `operations`；`resolveMountedSkills` / `listMountableSkills`
//   刻意**不接**——它们要读的蓝本编排今天没有适配器，接出来只会是恒失败的假入口。
import { PgThreadMountStore } from "./infrastructure/skill/pg-thread-mount-store";
import { SkillMountController } from "./interface/controllers/skill-mount.controller";
// F10（phase-01 / UC-1.6）：组织成员邀请与激活。
// ⚠ 建在 phase-00 的 auth 地基上，不另起一套：credentials / org_memberships / 会话端口全部复用。
import { ORG_INVITE_REPOSITORY } from "./application/auth/org-invite-ports";
import { PgOrgInviteRepository } from "./infrastructure/auth/pg-org-invite-repository";
import { OrgInviteController } from "./interface/controllers/org-invite.controller";
// shared-invite-links delta（人类 2026-08-13 三条拍板）：组织共享邀请链接。
// ⚠ 与单人邀请分端口分仓储：两套令牌语义刻意不同（一次性明文 vs 多次 hash），见端口头注。
import { ORG_INVITE_LINK_REPOSITORY } from "./application/auth/org-invite-link-ports";
import { PgOrgInviteLinkRepository } from "./infrastructure/auth/pg-org-invite-link-repository";
import { OrgInviteLinkController } from "./interface/controllers/org-invite-link.controller";
// F05（phase-10 group-checkin 束）：分组签到聚合视图的 HTTP 边界——用例/仓储早就在
// （F16 / UC-1.3 R8），只是没有路由到得了它，见 checkin-board.controller.ts 头注。
import { LIVE_SESSION_REPOSITORY } from "./application/auth/live-session-ports";
import { PgLiveSessionRepository } from "./infrastructure/auth/pg-live-session-repository";
import { newLiveSessionId } from "./domain/auth/live-session";
import { CheckinBoardController } from "./interface/controllers/checkin-board.controller";
// 项目中枢 R2：项目邀请链接（签发 / 撤销 / 被邀请者自助接受）。F15 用例与仓储早已实现，此前无路由。
import { ProjectInviteController } from "./interface/controllers/project-invite.controller";
import { INVITE_LINK_REPOSITORY } from "./application/auth/invite-link-ports";
import { PgInviteLinkRepository } from "./infrastructure/auth/pg-invite-link-repository";
// F11（phase-01 / UC-1.6 R10）：双人复核 + 配额硬阻断 + 成员移除。
// ⚠ 建在 F10 的 org_invites 之上，不重开新地基：`ORG_INVITE_REPOSITORY` 复用同一个实例
//   （`PgOrgInviteRepository` 新增了 `reviewAdminInvite` 方法，不是第二个仓储）。
// ⚠ issue #2615（组织去掉团队概念）：F11 当时同一批带的团队增删改（`TeamRepository`/
//   `PgTeamRepository`）已随本轮移除，`org_memberships.team_id` 列本身未删。
import { AVATAR_REPOSITORY } from "./application/identity/avatar-ports";
import { PgAvatarRepository } from "./infrastructure/auth/pg-avatar-repository";
import { ORG_MEMBER_REPOSITORY } from "./application/auth/org-member-ports";
import { PgOrgMemberRepository } from "./infrastructure/auth/pg-org-member-repository";
// org-profile-membership delta（#363 收拢）：成员/邀请列表读 + 组织资料编辑。
// ⚠ 复用 OBJECT_STORE（F04 既有 provider）而不是新起一套对象存储绑定——头像字节与
//   材料字节走同一个 `ObjectStore` 实例，键前缀 `org-avatars/` 区分即可。
import { ORG_PROFILE_REPOSITORY } from "./application/auth/org-profile-ports";
import { PgOrgProfileRepository } from "./infrastructure/auth/pg-org-profile-repository";
// 组织首页配置（ad-hoc feature，Refs #4634）。
import { HOME_CONFIG_REPOSITORY } from "./application/home/home-config-ports";
import { PgHomeConfigRepository } from "./infrastructure/home/pg-home-config-repository";
import { HomeConfigController } from "./interface/controllers/home-config.controller";
import { HomeProjectPreviewsController } from "./interface/controllers/home-project-previews.controller";
import { LIMIT_RULE_REPOSITORY, TOKEN_QUOTA_REPOSITORY } from "./application/auth/token-quota-ports";
import { PgLimitRuleRepository } from "./infrastructure/auth/pg-limit-rule-repository";
import { PgTokenQuotaRepository } from "./infrastructure/auth/pg-token-quota-repository";
import { OrgAdminManagementController } from "./interface/controllers/org-admin-management.controller";
// member-role-management delta：平台级成员名册与角色调整（组织级在 OrgAdminManagementController）。
import { PLATFORM_MEMBER_REPOSITORY } from "./application/system/platform-member-ports";
import { PgPlatformMemberRepository } from "./infrastructure/system/pg-platform-member-repository";
// platform-admin-role delta：落库的"平台管理员"名册。
import { PLATFORM_ADMIN_REPOSITORY } from "./application/system/platform-admin-ports";
import { PlatformAccessController } from "./interface/controllers/platform-access.controller";
import { PlatformMemberController } from "./interface/controllers/platform-member.controller";
// F31 (files bundle): the project file browser's three READ routes.
// ⚠ Its per-row permission predicate is `wsx_visible_artifacts()` in migration 0023, not
// anything wired here. The repository provided below is the only reader of it, and the
// application layer deliberately does NOT filter a second time -- see the port's header.
import {
  ARTIFACT_BROWSER_REPOSITORY,
  OBJECT_STORE_PROBE,
} from "./application/files/ports";
import { PgArtifactBrowserRepository } from "./infrastructure/files/pg-artifact-browser-repository";
import { ObjectStoreHeadProbe } from "./infrastructure/files/object-store-head-probe";
import { FilesDeletionController } from "./interface/controllers/files-deletion.controller";
import { deletionProviders } from "./infrastructure/files/deletion.providers";
import { FilesBrowserController } from "./interface/controllers/files-browser.controller";
// F32：五类预览器 + 单个下载（短时效 · 一次性 · 绑定 principal · 写审计）。
// ⚠ 它的版本查找走的是 F31 **同一个** `wsx_visible_artifacts()`，不是第二份谓词——
//   浏览器里看不见的版本必须预览不了也下载不了，而那要靠「只有一处判定」而不是靠约定。
import {
  DOWNLOAD_GRANT_REPOSITORY,
  DOWNLOAD_URL_BUILDER,
} from "./application/files/download-ports";
import { PgDownloadGrantRepository } from "./infrastructure/files/pg-download-grant-repository";
import { IsolatedDownloadUrlBuilder } from "./infrastructure/files/isolated-download-url-builder";
import { FilesDeliveryController } from "./interface/controllers/files-delivery.controller";
import { ArtifactFileVersionsController } from "./interface/controllers/artifact-file-versions.controller";
// F33 (files bundle): 批量 zip 导出。⚠ Reads through the SAME `wsx_visible_artifacts()` F31/F32
// already use (`PgExportContentRepository`, see its header) -- an export must not reach
// further than the browser already can. `EXPORT_JOB_REPOSITORY` is a separate, plain record
// store (no shared visibility predicate to protect), so it is its own provider rather than
// forced to share an instance with the content repository for no reason.
import {
  EXPORT_CONTENT_REPOSITORY,
  EXPORT_JOB_REPOSITORY,
  ZIP_BUILDER,
} from "./application/files/export-ports";
import {
  PgExportContentRepository,
  PgExportJobRepository,
} from "./infrastructure/files/pg-export-repository";
import { NodeZipBuilder } from "./infrastructure/files/zip-codec";
import { FilesExportController } from "./interface/controllers/files-export.controller";
// F34 (V8·22-1): the real byte-level SHA-256 check `issueDownloadUrl` runs before minting.
import { OBJECT_INTEGRITY_CHECKER } from "./application/files/ports";
import { ObjectStoreIntegrityChecker } from "./infrastructure/files/object-store-integrity-checker";
// F34 (N-23 / V11·22-1): renameArtifact / resolveArtifactAlias -- migration 0033's
// `artifact_aliases`. One repository behind both, same reason F31/F32 have one each: two
// providers would be the first step toward two answers to "what was this artifact called".
import { ARTIFACT_RENAME_REPOSITORY } from "./application/files/rename-ports";
import { PgArtifactRenameRepository } from "./infrastructure/files/pg-artifact-rename-repository";
import { FilesRenameController } from "./interface/controllers/files-rename.controller";
// issue #652：F46 `getRetentionPolicy` / `setRetentionPolicy` 的 HTTP 边界。⚠ 没有新
// provider —— 复用上面已经绑好的 `RETENTION_POLICY_REPOSITORY`（05-rec 的
// `retentionResolver` 也在读同一个实例），本次只是给它接第一条从浏览器可达的路。
import { FilesRetentionController } from "./interface/controllers/files-retention.controller";
// F03：设置 → 设备与会话。会话存储与 phase-00 是同一个，未新增任何 provider。
import { DeviceSessionController } from "./interface/controllers/device-session.controller";
// F117（phase-01 project 束）：createProject —— 全仓唯一一条创建项目容器的路径。
// F117：`PROJECT_REPOSITORY`，只有 `create` 一个方法。
// F122（本次新增）：`PROJECT_LIST_REPOSITORY`，独立 provider——两者的
// `lint-permission-paths` 豁免各自成立，见 `application/project/ports.ts` 的注释。
// F119：`AGENDA_SEGMENT_REPOSITORY`；F123：`PROJECT_OVERVIEW_REPOSITORY`；
// F124（本次新增）：`PROJECT_ARCHIVE_REPOSITORY`——独立 provider，见
// `application/project/ports.ts` 与各自 `pg-agenda-segment-repository.ts` /
// `pg-project-overview-repository.ts` / `pg-project-archive-repository.ts` 的注释。
import {
  AGENDA_SEGMENT_REPOSITORY,
  BLUEPRINT_REFERENCE_REPOSITORY,
  PROJECT_ARCHIVE_REPOSITORY,
  PROJECT_LIST_REPOSITORY,
  PROJECT_OVERVIEW_REPOSITORY,
  PROJECT_REPOSITORY,
  PROJECT_TAGS_REPOSITORY,
  type ProjectRepository,
  PROJECT_NAME_LOOKUP,
  type ProjectNameLookupPort,
} from "./application/project/ports";
// F125（本次新增）：`PROJECT_MEMBERSHIP_REPOSITORY` / `MEMBER_SUBJECT_RESOLVER`——
// 独立 provider，见 `application/project/member-ports.ts` 与
// `pg-project-membership-repository.ts` / `pg-invite-token-member-resolver.ts` 的注释。
import {
  MEMBER_SUBJECT_RESOLVER,
  PROJECT_MEMBERSHIP_REPOSITORY,
  PROJECT_MEMBER_ROSTER_REPOSITORY,
} from "./application/project/member-ports";
import { PgProjectRepository } from "./infrastructure/project/pg-project-repository";
import { PgProjectListRepository } from "./infrastructure/project/pg-project-list-repository";
import { PgAgendaSegmentRepository } from "./infrastructure/project/pg-agenda-segment-repository";
import { PgProjectOverviewRepository } from "./infrastructure/project/pg-project-overview-repository";
// 项目中枢 B2-S1（#4425）：项目资源关联（`project_resource_links` + 四类聚合读）。
import { PROJECT_RESOURCE_REPOSITORY } from "./application/project/project-resource-ports";
import { PgProjectResourceRepository } from "./infrastructure/project/pg-project-resource-repository";
// 项目中枢 B3-T5（#4499）：研究项目 / 用户洞察两类容器的成员表（按 `projects.kind` 分派两张表）。
import { NON_WORKSHOP_MEMBER_REPOSITORY } from "./application/project/non-workshop-member-ports";
import { PgNonWorkshopMemberRepository } from "./infrastructure/project/pg-non-workshop-member-repository";
// #4787 通用项目邀请（邮箱 / 链接）与「按姓名加人后通知被加的人」。
import { APP_PUBLIC_URL_PROVIDER, PROJECT_INVITATION_REPOSITORY, PROJECT_MEMBER_ADDED_NOTIFIER, type AppPublicUrlProvider } from "./application/project/project-invitation-ports";
import { PgProjectInvitationRepository } from "./infrastructure/project/pg-project-invitation-repository";
import { DefaultProjectMemberAddedNotifier } from "./infrastructure/project/project-member-added-notifier";
import { ProjectInvitationController } from "./interface/controllers/project-invitation.controller";
import { PROJECT_EVIDENCE_REPOSITORY } from "./application/project/project-evidence-ports";
import { PgProjectEvidenceRepository } from "./infrastructure/project/pg-project-evidence-repository";
import { EVIDENCE_SOURCE_REPOSITORY } from "./application/project/collect-evidence/ports";
import { PgEvidenceSources } from "./infrastructure/project/pg-evidence-sources";
import { PgProjectArchiveRepository } from "./infrastructure/project/pg-project-archive-repository";
// BP-08（本次新增）：`BLUEPRINT_REFERENCE_REPOSITORY`——只读，独立 provider（`createProject`
// 判 blueprintVersionId 合不合法时用）；见 `application/project/ports.ts` 与
// `pg-blueprint-reference-repository.ts` 的注释。
import { PgBlueprintReferenceRepository } from "./infrastructure/project/pg-blueprint-reference-repository";
import { PgProjectTagsRepository } from "./infrastructure/project/pg-project-tags-repository";
import { PgProjectNameLookup } from "./infrastructure/project/pg-project-name-lookup";
import { PgProjectMembershipRepository } from "./infrastructure/project/pg-project-membership-repository";
import { PgInviteTokenMemberResolver } from "./infrastructure/project/pg-invite-token-member-resolver";
// F127（本次新增）：`TEMPORARY_GRANT_REPOSITORY`——F05 交付了判定逻辑但故意不建的存储层，
// 接进 `advanceAgendaSegment` 的 `revokedTemporaryGrants`。见
// `application/identity/temporary-grant-ports.ts` / `pg-temporary-grant-repository.ts` 的注释。
import { TEMPORARY_GRANT_REPOSITORY } from "./application/identity/temporary-grant-ports";
import { PgTemporaryGrantRepository } from "./infrastructure/identity/pg-temporary-grant-repository";
import { ProjectController } from "./interface/controllers/project.controller";
import { AidtCoursesController } from "./interface/controllers/aidt-courses.controller";
import { AIDT_COURSES_SERVICE, AidtCoursesService } from "./application/aidt-courses/service";
import { PgAidtCourseRepository } from "./infrastructure/aidt-courses/pg-aidt-course-repository";
import { AidtStagesController } from "./interface/controllers/aidt-stages.controller";
import { ProjectMemberChatController } from "./interface/controllers/project-member-chat.controller";
import { AIDT_STAGES_SERVICE, AidtStagesService } from "./application/aidt-stages/service";
import { PgAidtStageRepository } from "./infrastructure/aidt-stages/pg-aidt-stage-repository";
import { isAidtModuleEnabled } from "./infrastructure/aidt/aidt-module";
import { AidtRawFilesController, AidtRawUploadGuard } from "./interface/controllers/aidt-raw-files.controller";
import { AIDT_RAW_FILES_SERVICE } from "./application/aidt-files/ports";
import { AidtRawFilesService } from "./application/aidt-files/service";
import { PgAidtRawFilesRepository } from "./infrastructure/aidt-files/pg-aidt-raw-files-repository";
import { AidtRunContextController } from "./interface/controllers/aidt-run-context.controller";
import {
  AIDT_MESSAGE_ACCEPTANCE, AIDT_RUN_CONTEXT_STORE, AIDT_RUN_CONTEXT_EXECUTION, AIDT_RUN_CONTEXT_RECEIPT,
  type AidtMessageAcceptancePort, type AidtRunContextExecutionPort, type AidtRunContextSnapshotStore,
} from "./application/aidt-run-context/ports";
import { PgAidtRunContextStore } from "./infrastructure/aidt-run-context/pg-aidt-run-context-store";
import { PgAidtRunContextProvider } from "./infrastructure/aidt-run-context/pg-aidt-run-context-provider";
import { LogSecurityAlert } from "./infrastructure/files/log-security-alert";
import { PROJECT_MEMBER_CHAT_REPOSITORY } from "./application/project-member-chat/ports";
import { PgProjectMemberChatRepository } from "./infrastructure/project-member-chat/pg-project-member-chat-repository";
// B2-S5（#4429）：设置页「AI 权限」——侧表 `project_ai_settings`，独立 provider + 独立 controller，
// 见 `application/project/project-ai-settings-ports.ts` 与 `pg-project-ai-settings-repository.ts` 文件头。
import { PROJECT_AI_SETTINGS_REPOSITORY } from "./application/project/project-ai-settings-ports";
import { PgProjectAiSettingsRepository } from "./infrastructure/project/pg-project-ai-settings-repository";
import { ProjectAiSettingsController } from "./interface/controllers/project-ai-settings.controller";
// F141 (asset-governance bundle): the asset directory's two READ routes (`GetAssetDirectory` /
// `ReadAssetFile`). Scope is 2/6 AssetKinds (skill / agent, AG4) -- see the fixture repository's
// header for why phase-1 has no persisted file store to back this yet.
import {
  ASSET_FILE_REPOSITORY,
  ASSET_GATE_STATUS_PORT,
  ASSET_GOVERNANCE_REPOSITORY,
  ASSET_OWNER_STATUS_PORT,
  ASSET_RUNTIME_LOADER_PORT,
  REVIEW_CLOCK_REPOSITORY,
  type AssetFileRepository,
} from "./application/asset/ports";
import { FixtureAssetFileRepository } from "./infrastructure/asset/fixture-asset-file-repository";
// #785: real Postgres backing for `skill`. Non-skill kinds (`agent` included, see its own
// header -- #787) still delegate to the fixture above.
import { PgAssetFileRepository } from "./infrastructure/asset/pg-asset-file-repository";
// F143: I-6's runtime-load seam -- see `application/asset/ports.ts`'s `AssetRuntimeLoaderPort`
// header for why this delegates straight to the same `AssetFileRepository`.
import { DirectoryBackedAssetRuntimeLoader } from "./infrastructure/asset/directory-backed-asset-runtime-loader";
import { AssetDirectoryController } from "./interface/controllers/asset-directory.controller";
// F134 (asset-governance bundle): the six-kind-uniform governance config screen (`uc-23-4` R3) --
// `GetAssetGovernance` / `SetAssetGovernance`. No persisted store exists yet for this shape
// across all six AssetKinds (AG1), so this is in-memory -- see the repository's header for why.
import { InMemoryAssetGovernanceRepository } from "./infrastructure/asset/in-memory-asset-governance-repository";
// F138: in-memory (no persisted store for review clocks yet) -- see the repository's class header.
import { InMemoryReviewClockRepository } from "./infrastructure/asset/in-memory-review-clock-repository";
// F137: `PublishAsset`'s `GATE_NOT_PASSED` seam -- see `application/asset/ports.ts`'s
// `AssetGateStatusPort` header for why phase-1 wires an always-"no blocking gate" stand-in.
import { AlwaysPassingAssetGateStatus } from "./infrastructure/asset/always-passing-asset-gate-status";
import { AlwaysActiveAssetOwnerStatus } from "./infrastructure/asset/always-active-asset-owner-status";
import { AssetGovernanceController } from "./interface/controllers/asset-governance.controller";
// #463 (canvas bundle): the template registry's HTTP boundary. `domain/canvas/` has existed
// since F100/F101 with 18 green test files; nothing served it, and no table stored a
// template. This is the application + interface + storage half.
// ⚠ No `CANVAS_TEMPLATE_DRAFT_*` provider: the signed contract has no create operation
//   (see `application/canvas/template-ports.ts`). A binding for a capability that does not
//   exist is how the next person concludes it merely has not been called yet.
import {
  CANVAS_TEMPLATE_REPOSITORY,
  type CanvasTemplateRepository,
} from "./application/canvas/template-ports";
import {
  CANVAS_SEGMENT_SKILL_REPOSITORY,
  type CanvasSegmentSkillRepository,
} from "./application/canvas/segment-skill-ports";
import { PgCanvasTemplateRepository } from "./infrastructure/canvas/pg-canvas-template-repository";
import { PgCanvasSegmentSkillRepository } from "./infrastructure/canvas/pg-canvas-segment-skill-repository";
import { CanvasTemplateController } from "./interface/controllers/canvas-template.controller";
import { CanvasSegmentSkillController } from "./interface/controllers/canvas-segment-skill.controller";
// #1493（UC-7.3 第一块）：画布实例源码链（instantiateForSegment / getSource / updateSource）。
import {
  CANVAS_INSTANCE_REPOSITORY,
  type CanvasInstanceRepository,
} from "./application/canvas/instance-ports";
import { PgCanvasInstanceRepository } from "./infrastructure/canvas/pg-canvas-instance-repository";
import { CanvasInstanceController } from "./interface/controllers/canvas-instance.controller";
// F173（BP-01）：templates 束**第一条**接上电的路由。此前该束是「34 个契约 operation
// + 32 个纯用例，零控制器零表零仓储」（#991 勘探），应用层写好了却没人调得到。
import { BlueprintController } from "./interface/controllers/blueprint.controller";
import {
  BLUEPRINT_PERSISTENCE_PORT,
  type BlueprintPersistencePort,
} from "./application/templates/blueprint-persistence-ports";
import { PgBlueprintRepository } from "./infrastructure/templates/pg-blueprint-repository";
// F23/F29 补实现（issue #1667）：`applyBlueprint`/`computeDeviations`/
// `submitBlueprintChangeRequest` 首次接上电——此前三个契约 operation 有完整应用层
// + 单测，零 controller、零 infra（issue #1667 勘探）。
import { ApplyBlueprintController } from "./interface/controllers/apply-blueprint.controller";
import { BlueprintChangeRequestController } from "./interface/controllers/blueprint-change-request.controller";
import {
  APPLY_BLUEPRINT_REPOSITORY,
  type ApplyBlueprintRepository,
} from "./application/templates/apply-blueprint-ports";
import {
  APPLY_BLUEPRINT_RESOLVER_PORT,
  type ApplyBlueprintResolverPort,
} from "./application/templates/apply-blueprint-resolver-ports";
import {
  COMPUTE_DEVIATIONS_REPOSITORY,
  type ComputeDeviationsRepository,
} from "./application/templates/compute-deviations-ports";
import {
  SUBMIT_CHANGE_REQUEST_REPOSITORY,
  type SubmitChangeRequestRepository,
} from "./application/templates/submit-change-request-ports";
import {
  LIST_PENDING_CHANGES_REPOSITORY,
  type ListPendingChangesRepository,
} from "./application/templates/list-pending-changes-ports";
import { PgApplyBlueprintRepository } from "./infrastructure/templates/pg-apply-blueprint-repository";
import { PgApplyBlueprintResolver } from "./infrastructure/templates/pg-apply-blueprint-resolver";
import { PgComputeDeviationsRepository } from "./infrastructure/templates/pg-compute-deviations-repository";
import { PgSubmitChangeRequestRepository } from "./infrastructure/templates/pg-submit-change-request-repository";
import { PgListPendingChangesRepository } from "./infrastructure/templates/pg-list-pending-changes-repository";
// F950（2026-08-16 delta）：定题/分组/筹备计数三条端点第一次接上真实 Postgres——
// F24/F25 签的契约此前只有内存假仓储撑单元测试，controller 从未挂过路由。
import { PROJECT_PREP_REPOSITORY, type ProjectPrepRepository } from "./application/templates/project-prep-ports";
import { PgProjectPrepRepository } from "./infrastructure/templates/pg-project-prep-repository";
import {
  PROJECT_TOPIC_REPOSITORY,
  type ProjectTopicRepository,
} from "./application/templates/save-and-sync-topic-ports";
import { PgProjectTopicRepository } from "./infrastructure/templates/pg-project-topic-repository";
import { GROUPING_REPOSITORY, type GroupingRepository } from "./application/templates/grouping-ports";
import { PgGroupingRepository } from "./infrastructure/templates/pg-grouping-repository";
import {
  INTERVIEW_SUBJECTS_REPOSITORY,
  type InterviewSubjectsRepository,
} from "./application/templates/interview-subjects-ports";
import { PgInterviewSubjectsRepository } from "./infrastructure/templates/pg-interview-subjects-repository";
// #1680 gap-fill：F26 三个用例（saveAsOrgTemplate/switchWorkflowTemplate/getWorkflowOrchestration）
// 首次接上真实 Postgres——此前只有内存 Fake 撑单测，`infrastructure/` 零实现、零路由、零 DI。
import {
  ORCHESTRATION_REPOSITORY_FACTORY,
  ORG_TEMPLATE_CREATE_PORT,
  WORKFLOW_TEMPLATE_CATALOG_FACTORY,
  type OrchestrationRepositoryFactory,
  type OrgTemplateCreatePort,
  type WorkflowTemplateCatalogFactory,
} from "./application/templates/workflow-orchestration-ports";
import {
  PgOrchestrationRepository,
  PgOrgTemplateCreateRepository,
  PgWorkflowTemplateCatalogRepository,
} from "./infrastructure/templates/pg-workflow-orchestration-repository";
// #548（模型池 A 组）：契约十条早已签核、domain + application 十四个文件都在，但
// `infrastructure` 一个实现都没有（只有 F49 的 `PgAdmissionTestRepository` 现成），
// 于是 interface 无从接线 —— 后果是**外部模型凭据没有任何合法入口**。
// 本次补齐 `registerModel` 那条链的四个实现并接出一条路由；其余九条各缺自己的端口实现，
// 理由逐条写在 `model.controller.ts` 文件头。
import {
  COMPLIANCE_VOCABULARY_READER,
  MODEL_CREDENTIAL_CIPHER,
  MODEL_POOL_CLOCK,
  MODEL_POOL_REPOSITORY,
} from "./application/model/ports";
import { PgModelPoolRepository } from "./infrastructure/model/pg-model-pool-repository";
import { OrgComplianceVocabulary } from "./infrastructure/model/org-compliance-vocabulary";
import { SystemModelPoolClock } from "./infrastructure/model/system-model-pool-clock";
import { credentialCipherFromEnv } from "./infrastructure/model/aes-credential-cipher";
import { ModelController } from "./interface/controllers/model.controller";
// #465 (recording bundle): the session lifecycle's HTTP boundary. `domain/recording/` (10
// files) and `application/recording/` (11 files) have existed since F69-F79 and NOTHING
// served them -- from outside the process the whole capability was zero. This wires the four
// routes the contract's capture lifecycle needs, plus the persistence F69 deliberately
// deferred (migration `20260805100000_i465_recording_capture_persistence.sql`).
// ⚠ `RETENTION_POLICY_REPOSITORY` (F46) is bound here for the first time: recording's
//   `RetentionResolver` reads it rather than a table of its own, because
//   `application/recording/retention-ports.ts` is explicit that a second store for "how many
//   days" defeats the one invariant the retention feature exists to keep.
import {
  RECORDING_ID_GENERATOR,
  RECORDING_UNIT_OF_WORK,
  TRANSCRIPTION_POLICY_PROVIDER,
} from "./application/recording/session-lifecycle-ports";
import {
  RETENTION_POLICY_REPOSITORY,
  type RetentionPolicyRepository,
} from "./application/files/retention-policy-ports";
import { PgRetentionPolicyRepository } from "./infrastructure/files/pg-retention-policy-repository";
import {
  PgRecordingUnitOfWork,
  UuidRecordingIdGenerator,
} from "./infrastructure/recording/pg-recording-repository";
import { EnvTranscriptionPolicyProvider } from "./infrastructure/recording/env-transcription-policy";
import { ASR_PROVIDER, type AsrProviderPort } from "./application/recording/asr-ports";
import {PgAsrRequestAccounting} from "./infrastructure/auth/pg-asr-request-accounting";
import { ConfiguredRealtimeAsrProvider } from "./infrastructure/recording/configured-realtime-asr-provider";
import { RecordingController } from "./interface/controllers/recording.controller";
import pgModule from "pg";
import { WorkflowRuntimeController } from "./interface/controllers/workflow-runtime.controller";
import { BoardRunCardsController } from "./interface/controllers/board-run-cards.controller";
import { BOARD_RUN_CARDS_DEPS, type ListBoardRunCardsDeps } from "./application/board/list-board-run-cards";
import { PgBoardRunSource } from "./infrastructure/board/pg-board-run-source";
import { WORKFLOW_RUNTIME_SERVICE, type WorkflowRuntimeService } from "./application/workflow/workflow-runtime-service";
import { ModelContentSkillRunner } from "./application/work-content/content-skill-runner";
import { PgContentSkillInstructions } from "./infrastructure/work-content/pg-content-skill-instructions";
import { PgSkillCatalogVersionResolver } from "./infrastructure/workflow/pg-skill-catalog-version-resolver";
import { PgWorkflowAccess } from "./infrastructure/workflow/pg-workflow-access";
import { createProductionWorkflowRuntime } from "./infrastructure/workflow/create-workflow-runtime";
import { createGeneralizedScheduleHandler } from "./infrastructure/workflow/workflow-scheduled-job-router";
import type { IdGenerator as RecordingIdGenerator } from "./application/recording/ports";
import { PERSONAL_TRANSCRIPTION_REPOSITORY } from "./application/recording/personal-transcription-ports";
import { PgPersonalTranscriptionRepository } from "./infrastructure/recording/pg-personal-transcription-repository";
import { ASR_USAGE_METER, REALTIME_ASR_TICKET_STORE } from "./application/recording/personal-realtime-asr";
import { configuredAsrUsageMeter, PgRealtimeAsrTicketStore } from "./infrastructure/recording/pg-realtime-asr-repository";

const BOARD_AGENT_API_ACCEPTANCE = boardAgentApiAcceptanceEnabled();
const WHITEBOARD_OPERATION_AUDIT_REPOSITORY = Symbol('WhiteboardOperationAuditRepository');

@Module({
  imports: [BillingModule, IdentityPersistenceModule, LocalizationModule],
  controllers: [
    PlatformSkillReviewController,
    AiCatalogAdminController,
    WhiteboardFilesController,
    WorkflowRuntimeController,
    BoardRunCardsController,
    KnowledgeGraphController,
    KnowledgeShareController,
    PlatformExtractionSettingController,
    PlatformMemoryOpsController,
    KnowledgeConsolidationController,
    SurveyMarkdownProposalController, SurveyController, PublicSurveyController, SurveyAttachmentController,
    HealthController,
    KernelProbeController,
    IdentityController,
    ProvenanceController,
    CapabilityController,
    SkillStarterImportController,
    WorkSkillCatalogController,
    WorkGateStatusController,
    SkillUrlImportController,
    AgentUrlImportController,
    McpRemoteDiscoveryController,
    McpServersController,
    AgentToolBindingsController,
    ControlDraftsController,
    GrantCandidatesController,
    ReconciliationCandidatesController,
    ComplianceCandidatesController,
    SupplyCandidatesController,
    RevenueCandidatesController,
    LearningCandidatesController,
    TraceabilityCandidatesController,
    ProcessCandidatesController,
    ProcessInputInspectionController,
    CreditCandidatesController,
    ValuationCandidatesController,
    UsabilityCandidatesController,
    IamCandidatesController,
    EmissionsCandidatesController,
    LeanCandidatesController,
    DecisionCandidatesController,
    LogisticsCandidatesController,
    GrowthCandidatesController,
    RedesignCandidatesController,
    SpcCandidatesController,
    AdoptionCandidatesController,
    FlowCandidatesController,
    OeeCandidatesController,
    SourcingCandidatesController,
    RetailCandidatesController,
    StatementsCandidatesController,
    RepricingCandidatesController,
    CompatCandidatesController,
    AvailabilityCandidatesController,
    AllocationCandidatesController,
    AssessmentCandidatesController,
    LoadCandidatesController,
    RfiCandidatesController,
    IntakeCandidatesController,
    TalentCandidatesController,
    ClaimsCandidatesController,
    ObligationsCandidatesController,
    BedflowCandidatesController,
    SafetyCandidatesController,
    EndpointCandidatesController,
    DossierCandidatesController,
    MedinfoCandidatesController,
    EditorialCandidatesController,
    LeaseCandidatesController,
    EnergyCandidatesController,
    RiskquantCandidatesController,
    ConstructionCandidatesController,
    SupportCandidatesController,
    PipelineCandidatesController,
    AnalyticsCandidatesController,
    QualityCandidatesController,
    ManufacturingCandidatesController,
    TreasuryCandidatesController,
    ProcurementCandidatesController,
    FinanceCandidatesController,
    GovernanceCandidatesController,
    AgentStarterImportController,
    OfficialRoleUpgradeController,
    AgentSkillPinsController,
    SkillVersionEditController,
    SkillFileEditController,
    LocalOrgController,
    LocalExportController,
    ArtifactBindingController,
    AuthRegistrationController,
    EmailVerificationController,
    AuthController,
    ArtifactReferenceController,
    EvidenceWithdrawalController,
    AuthOrgController,
    OrgAdminScopeController,
    InterviewMarkdownAttachmentController,
    InterviewExpertLibraryController,
    DigitalInterviewController,
    ExpertAvatarPreferenceController,
    InterviewMarkdownReportReviewController,
    GuidedResearchController,
    ReportFilesController,
    InterviewScopeController,
    InterviewInsightController,
    ChatController,
    ChatShareController,
    ChatFollowUpSuggestionsController,
    ChatAttachmentController,
    OrgInviteController,
    OrgInviteLinkController,
    CheckinBoardController,
    ProjectInviteController,
    ProjectInvitationController,
    OrgAdminManagementController,
    HomeConfigController,
  HomeProjectPreviewsController,
    PlatformAccessController,
    PlatformMemberController,
    PlatformOrganizationController,
    ...enterpriseManagementControllers,
    OrgCoreModelController,
    PlatformModelTestController,
    AiUsageController,
    FilesBrowserController, FilesDeletionController,
    FilesDeliveryController,
    ArtifactFileVersionsController,
    FilesExportController,
    FilesRenameController,
    FilesRetentionController,
    DeviceSessionController,
    ProjectCreationAuditController,
    ProjectController,
    AidtStagesController, AidtRawFilesController,
    AidtCoursesController, AidtRunContextController,
    ProjectMemberChatController,
    ProjectAiSettingsController,
    AssetDirectoryController,
    AssetGovernanceController,
    CanvasTemplateController,
    CanvasSegmentSkillController,
    CanvasInstanceController,
    BlueprintController,
    ApplyBlueprintController,
    BlueprintChangeRequestController,
    RecordingController,
    AgentRunController,
    RunInterjectionController,
    AuxiliaryModelUsageController, RuntimeModelUsageController, ArtifactEmbeddingUsageController, KnowledgeEmbeddingUsageController,
    ToolPermissionGrantController,
    WorkflowCapabilityGrantController,
    DocumentGenerationAutoApproveController,
    StandardArtifactDownloadController, StandardRunStatusController, StandardRunCancelController,
    ArtifactIndexingController, NativeFileDelegationController, ScheduleNotificationsController, StandardAudioController, StandardImageController, StandardScheduleController, SkillDraftController, SkillArtifactImportController, McpExecutionSnapshotController, NativeSessionController, NativeOutputStagingController, StandardWebToolsController, StandardBrowserToolsController, StandardMemoryProofController, StandardRememberController, StandardContextToolsController, StandardCanvasToolsController, StandardDocumentToolsController, StandardSubtaskToolsController, StandardSqlSourceController,
    AgentArtifactController,
    ThreadMessageQueueController,
    NotificationsController,
    // issue #3676 -- 投后财务项目评级 Agent ad-hoc MVP 的唯一 HTTP 入口（纯计算，无 DI 端口）。
    // issue #2664/#2666 -- deep-agent-service 的 spawn_async_task 回调入口 + 前端轮询查询。
    SubtaskRunController,
    CopilotkitAguiController,
    // F977 (plan-control 契约束).
    PlanControlController,
    // F02/F06 (board 契约束).
    BoardController,
    AgentTrialRunController,
    SkillTrialRunController,
    // ⚠ 必须排在 AgentController 之前：Express 按注册顺序匹配，`GET /agents/:agentId`
    // 会把静态段 `GET /agents/directory` 当成 agentId="directory" 吃掉 → 404 AGENT_NOT_FOUND。
    // 回归测试：tests/agent/agent-directory-route-order.test.ts。
    AgentDirectoryController,
    AgentController,
    AgentRoleController,
    EscalationDecisionController,
    AgentHandoffController,
    AgentPublishController,
    SkillController,
    MessageRatingController,
    FeedbackController,
    SystemErrorLogController,
    SystemDebugTraceController,
    InboxController,
    DesignWorkbenchController,
    WhiteboardController,
    WhiteboardOperationController,
    ...(BOARD_AGENT_API_ACCEPTANCE ? [WhiteboardServiceActorController] : []),
    WhiteboardImportController,
    WhiteboardPortableController,
    WhiteboardAssetsController,
    WhiteboardShareController,
    WhiteboardTagController,
    PublicDesignShareController,
    SystemMailController,
    SystemUptimeController,
    SystemTelemetryController,
    FirstValueController,
    CrmContactController,
    SkillReviewController,
    SkillMountController,
    ModelController,
  ],
  providers: [
    {provide:SUPPLY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgSupplyCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:REVENUE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgRevenueCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:LEARNING_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgLearningCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:TRACEABILITY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgTraceabilityCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:PROJECT_SOURCE_BYTES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgProjectSourceReader(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:PROCESS_INPUT_INSPECTOR,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgProcessInputInspector(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:PROCESS_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgProcessCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:CREDIT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgCreditCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:VALUATION_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgValuationCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:USABILITY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgUsabilityCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:IAM_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgIamCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:EMISSIONS_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgEmissionsCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:LEAN_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgLeanCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:DECISION_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgDecisionCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:LOGISTICS_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgLogisticsCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:GROWTH_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgGrowthCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:REDESIGN_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgRedesignCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:PROJECT_CREATION_AUDIT,useFactory:(db:DatabasePort)=>new PgProjectCreationAudit(db),inject:[DATABASE_PORT]},
    {provide:SPC_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgSpcCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:ADOPTION_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgAdoptionCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:FLOW_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgFlowCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:OEE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgOeeCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:SOURCING_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgSourcingCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:RETAIL_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgRetailCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:STATEMENTS_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgStatementsCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:REPRICING_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgRepricingCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:COMPAT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgCompatCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:AVAILABILITY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgAvailabilityCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:ALLOCATION_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgAllocationCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:ASSESSMENT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgAssessmentCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:LOAD_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgLoadCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:RFI_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgRfiCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:INTAKE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgIntakeCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:TALENT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgTalentCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:CLAIMS_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgClaimsCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:OBLIGATIONS_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgObligationsCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:BEDFLOW_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgBedflowCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:SAFETY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgSafetyCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:ENDPOINT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgEndpointCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:DOSSIER_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgDossierCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:MEDINFO_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgMedinfoCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:EDITORIAL_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgEditorialCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:LEASE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgLeaseCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:ENERGY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgEnergyCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:RISKQUANT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgRiskquantCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:CONSTRUCTION_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgConstructionCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:SUPPORT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgSupportCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:PIPELINE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgPipelineCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:ANALYTICS_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgAnalyticsCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:QUALITY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgQualityCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:MANUFACTURING_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgManufacturingCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:TREASURY_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgTreasuryCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:FINANCE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgFinanceCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:PROCUREMENT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgProcurementCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:COMPLIANCE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgComplianceCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:RECONCILIATION_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgReconciliationCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:GRANT_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgGrantCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:GOVERNANCE_CANDIDATES,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgGovernanceCandidates(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:CONTROL_DRAFTS,useFactory:(db:DatabasePort,objects:ObjectStore)=>new PgControlDrafts(db,objects),inject:[DATABASE_PORT,OBJECT_STORE]},
    {provide:AGENT_TOOL_BINDINGS,useFactory:(db:DatabasePort)=>new PgAgentToolBindings(db),inject:[DATABASE_PORT]},
    { provide: AI_CATALOG_ADMIN_SERVICE, useFactory: (storage: AiCatalogStorage, db: DatabasePort, identities: IdentityRepository, organizations: PlatformOrganizationRepository) => new AiCatalogAdminService(storage, db, identities, organizations), inject: [AI_CATALOG_STORAGE, DATABASE_PORT, IDENTITY_REPOSITORY, PLATFORM_ORGANIZATION_REPOSITORY] },
    { provide: AI_CATALOG_STORAGE, useFactory: (): AiCatalogStorage => ({ catalogIdempotency, catalogTargetExists, catalogAudit, catalogMarkManaged, catalogMarkPublished, catalogPublications, catalogPublicationExists, catalogEnabledOrigins, catalogLockOrganization, catalogFindEnablement, catalogRecordEnablement, catalogDefinition, catalogEntries, catalogWrite, catalogPublish, catalogDisable, readPublishedCatalogAgent, copyPublishedCatalogAgent, readPublishedCatalogSkill, copyPublishedCatalogSkill }) },
    ...enterpriseManagementProviders,
    ...reportFileProviders,
    {provide: INTERVIEW_CUSTOM_EXPERT_LIBRARY, useFactory:(db:DatabasePort)=>new PgCustomExpertLibrary(db),inject:[DATABASE_PORT]},
    { provide: EXPERT_AVATAR_PREFERENCE_REPOSITORY, useFactory: (db: DatabasePort) => new PgExpertAvatarPreferenceRepository(db), inject: [DATABASE_PORT] },
    { provide: INTERVIEW_MARKDOWN_REPORT_REVIEW_REPOSITORY, useFactory: (db: DatabasePort) => new PgInterviewMarkdownReportReviewRepository(db), inject: [DATABASE_PORT] },
    { provide: INTERVIEW_MARKDOWN_ATTACHMENTS, useFactory:(db:DatabasePort)=>new PgInterviewMarkdownAttachmentRepository(db),inject:[DATABASE_PORT] },
    { provide: SURVEY_TEMPLATE_REPOSITORY, useExisting: SURVEY_REPOSITORY },
    SurveySubmissionRateLimitGuard, SurveyUploadCapabilityGuard, SurveyAttachmentRateLimitGuard,
    { provide: SURVEY_ATTACHMENT_SERVICE, inject: [DATABASE_PORT, OBJECT_STORE, PHYSICAL_PURGE_PORT], useFactory: (db: DatabasePort, store: ObjectStore, purge: PhysicalPurgePort) => new SurveyAttachmentService(new PgSurveyAttachmentRepository(db), store, purge) },
    { provide: SURVEY_REPOSITORY, inject: [DATABASE_PORT], useFactory: (db: DatabasePort) => new PgSurveyRepository(db) },
    // WF03：Workflow 运行时（start/cancel/resume/SSE + 进程内 worker）；checkpoint 走唯一工厂与独立共享池。
    {
      provide: WORKFLOW_RUNTIME_SERVICE, inject: [DATABASE_PORT, LOGGER_PORT, MODEL_CALL_PORT, NOTIFICATION_CENTER, OBJECT_STORE, ARTIFACT_REPOSITORY, ID_FACTORY,
        PROJECT_SOURCE_BYTES, SKILL_TRIAL_RUN_STORE, AGENT_RUN_STORE, { token: SYNTHETIC_TRIAL_PROJECT, optional: true }],
      useFactory: (db: DatabasePort, logger: LoggerPort, model: ModelCallPort, notifications: NotificationPublisher, store: ObjectStore, repo: ArtifactRepository, ids: IdFactory,
        sources: CurrentProjectSourceBytes, trials: SkillTrialRunStore, runs: AgentRunStore, policy?: SyntheticTrialProject) => createProductionWorkflowRuntime(db, () => new pgModule.Pool({ ...appConfig(), max: 3 }), {
        // CT06：Skill 版本从本组织 Work Skill 目录解析；内容线 Skill 以发起 Agent 固定版本的模型执行，
        // PRD 经 effect-gateway 发布并通知发起人（W029）。
        skills: new PgSkillCatalogVersionResolver(db),
        content: { skills: new ModelContentSkillRunner(model, new PgWorkflowAccess(db), new PgContentSkillInstructions(db)), notifications, materialization: { store, repo, ids } },
        ...(policy ? { carryoverPressure: { policy, sources, trials, runs, objects: store } } : {}),
        onRunError: (instanceId, err) => logger.error("workflow.run_failed", { traceId: `workflow:${instanceId}`, instanceId, err }),
        // 阶段业务失败（含重试）落日志：只带 name/code/reason 与 failureKind，不带 message / 模型原文。
        onStageFailure: (f) => logger.error(f.final ? "workflow.stage_failed" : "workflow.stage_retried", {
          traceId: `workflow:${f.instanceId}`, instanceId: f.instanceId, stageId: f.stageId, attempt: f.attempt, failureKind: f.failureKind,
          err: { ...f.error, stageId: f.stageId, attempt: f.attempt, failureKind: f.failureKind },
        }),
        replayWindow: Number(process.env.KERNEL_WORKFLOW_SSE_REPLAY_WINDOW ?? "1000"),
      }),
    },
    // CT10：Board 运行卡读模型（候选运行 PG 读 + WF03 角色解析；权限过滤在应用层）。
    {
      provide: BOARD_RUN_CARDS_DEPS, inject: [DATABASE_PORT],
      useFactory: (db: DatabasePort): ListBoardRunCardsDeps => ({ runs: new PgBoardRunSource(db), access: new PgWorkflowAccess(db) }),
    },
    // `app_diag_ro` -- a genuinely separate credential from `app_rw` (see `pg-config.ts`'s
    // and `pg-error-log-writer.ts`'s headers). Only `PgErrorLogWriter.list()` ever touches
    // this pool.
    { provide: DIAGNOSTICS_READER_DB_PORT, useFactory: () => new PgDatabase(diagnosticsReaderConfig()) },
    { provide: LOGGER_PORT, useFactory: () => new ConsoleLogger() },
    // 2026-09-02：`ERROR_LOG_SUMMARY_MODEL_CONFIG` 是"系统异常 AI 摘要"这个元任务的
    // 固定模型配置，同 `FEEDBACK_STRUCTURE_MODEL_CONFIG` 既有先例。
    {
      provide: ERROR_LOG_SUMMARY_MODEL_CONFIG,
      useFactory: () => readErrorLogSummaryModelConfig(),
    },
    {
      provide: ERROR_LOG_PORT,
      useFactory: (
        db: DatabasePort,
        readDb: DatabasePort,
        summaryModel: ErrorLogSummaryModelConfig,
        logger: LoggerPort,
      ) => new PgErrorLogWriter(db, readDb,
        /*
         * 2026-09-22 —— 本地版**不注入** AI 摘要依赖，于是走 `PgErrorLogWriter` 自己
         * 早就写好的那条路：「未注入 = 不生成 AI 摘要，`record()` 行为逐字节相同」。
         *
         * 取证：用户那台机器的 `logs/api.log` 里有数十条
         * `error log summarization timed out`——一个给运维看的元任务，在只有一个模型槽的
         * 机器上每条异常都要占用 30 s，异常成串出现时（那份日志里一分钟二十多条）直接
         * 把用户正在等的回答挤到后面。上限是 5 条**并发**，也就是最坏情况下五个 4B 请求
         * 同时排在用户前面。判据来自契约的能力矩阵，不是这里自己发明的条件。
         */
        errorLogAiDepsForEdition(readDeploymentEdition(), {
          // Error reports can be anonymous. This bounded platform diagnostic
          // operation has no organization or user wallet to charge.
          model: new ConfiguredModelProvider(readModelProviderConfig()),
          summaryModel,
          log: (message, detail) => logger.info(message, { ...detail, traceId: "error-log-ai-summary" }),
        })),
      inject: [DATABASE_PORT, DIAGNOSTICS_READER_DB_PORT, ERROR_LOG_SUMMARY_MODEL_CONFIG, LOGGER_PORT],
    },
    // issue #3082 —— debug recorder：写 app_rw、读 app_diag_ro，同 ERROR_LOG_PORT 的两池分工。
    {
      provide: DEBUG_TRACE_PORT,
      useFactory: (db: DatabasePort, readDb: DatabasePort, logger: LoggerPort) =>
        new DebugRecorder(new PgDebugEventStore(db, readDb), {
          ...debugRecorderOptionsFromEnv(),
          onFlushError: (err) => logger.error("debug recorder flush failed (events stay buffered)", { traceId: "debug-recorder", err }),
        }),
      inject: [DATABASE_PORT, DIAGNOSTICS_READER_DB_PORT, LOGGER_PORT],
    },
    {
      provide: DEBUG_REQUEST_RECORDER,
      useFactory: (trace: DebugRecorder) => new DebugRequestRecorder(trace, {
        slowMs: Number(process.env.DEBUG_TRACE_SLOW_MS) || undefined,
        stallMs: Number(process.env.DEBUG_TRACE_STALL_MS) || undefined,
      }),
      inject: [DEBUG_TRACE_PORT],
    },
    {
      provide: SURVEY_ATTACHMENT_RATE_LIMITER,
      useFactory: (clock: Clock) => new InMemoryRateLimiter(clock, 60_000, SURVEY_ATTACHMENT_REQUESTS_PER_MINUTE),
      inject: [CLOCK],
    },
    {
      provide: RATE_LIMITER_PORT,
      useFactory: (clock: Clock) => new InMemoryRateLimiter(clock),
      inject: [CLOCK],
    },
    PlatformSuperuserGuard,
    PlatformOperatorGuard,
    ClientErrorReportRateLimitGuard,
    {
      provide: PRINCIPAL_RESOLVER_PORT,
      useFactory: (sessions: SessionTokenStore, clock: Clock) =>
        new SessionTokenPrincipalResolver({ sessions, clock }),
      inject: [SESSION_TOKEN_STORE, CLOCK],
    },
    { provide: HEALTH_PROBE_FACTORY, useValue: pgHealthProbe },
    // Constructing it installs the patch. Eager, not lazy: a guard that installs itself on
    // first use is a guard that is absent for everything that happened before first use.
    { provide: EGRESS_GUARD, useFactory: () => new ProcessEgressGuard() },
    // E4: what the user sees as 「本次启动出网 N 次」 -- read from the same patched chokepoint.
    { provide: EGRESS_LEDGER, useFactory: () => new ProcessEgressLedger(readDeploymentEdition()) },
    { provide: LOCAL_MODEL_RUNTIME, useFactory: (repo:IdentityRepository,meter:TokenUsageMeterPort) => new HttpLocalModelRuntime(localRuntimeEndpoint(),localRuntimeModelId(),new PgLocalRequestAccounting(repo,meter),process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1"),inject:[IDENTITY_REPOSITORY,TOKEN_USAGE_METER] },
    /* ── #548 模型池 ───────────────────────────────────────────────────────── */
    {
      provide: MODEL_POOL_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgModelPoolRepository(db),
      inject: [DATABASE_PORT],
    },
    { provide: COMPLIANCE_VOCABULARY_READER, useFactory: () => new OrgComplianceVocabulary() },
    { provide: MODEL_POOL_CLOCK, useFactory: () => new SystemModelPoolClock() },
    // ⚠ `useFactory`（惰性）而不是 `useValue`：`credentialCipherFromEnv` 在缺
    // `MODEL_CREDENTIAL_KEY` 时抛错，而 `useValue` 会在**模块被 import 时**求值——
    // 于是每一个只是 import 了 kernel.module 的测试都会在收集阶段炸掉，与本条无关。
    // 惰性之后，缺 key 只影响真正要用它的那次注入，且仍然是启动失败而不是静默降级。
    { provide: MODEL_CREDENTIAL_CIPHER, useFactory: () => credentialCipherFromEnv() },
    {
      provide: CONTENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgContentRepository(db),
      inject: [DATABASE_PORT],
    },
    // One instance behind both tokens, on purpose: the writer and the reader are two
    // views of ONE table with ONE query surface (X-2). Two providers would be the first
    // step toward two implementations, and then toward two tables.
    {
      provide: PROVENANCE_WRITER,
      useFactory: (db: DatabasePort) => new PgProvenanceRepository(db),
      inject: [DATABASE_PORT],
    },
    // F973 (plan-control 契约束) -- one instance behind both tokens: `PlanLedgerRepository`
    // and `PlanRunStatusReader` are two views of the same class, same discipline as
    // `PROVENANCE_WRITER` above.
    {
      provide: PLAN_LEDGER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPlanLedgerRepository(db),
      inject: [DATABASE_PORT],
    },
    // F02/F06 (board 契约束) -- F01 shipped these ports with no infra binding
    // ("纯 API/状态机断言，不锚 UI"); this is the first controller wiring them up.
    { provide: TASK_REPOSITORY, useClass: PgTaskRepository },
    { provide: TASK_STATUS_AUDIT_WRITER, useClass: PgTaskStatusAuditWriter },
    {
      provide: PLAN_RUN_STATUS_READER,
      useExisting: PLAN_LEDGER_REPOSITORY,
    },
    // F975/F976 (plan-control 契约束) —— 见上方 import 处的注记：这两个 infra 实现早就
    // 写好，只是从没绑进容器。`AcceptMessagePlanRunCreator` 复用既有的「人类消息入口」
    // 依赖集合（与 `ChatController.messageDeps` 同一组 token），不新造第二套。
    // issue #2250 -- 额外注入 `AGENT_RUN_STORE`/`LOGGER_PORT`：confirm/resume/retry 触发的
    // 续跑不再是纯 fire-and-forget 的 `kick`，还需要回读这条 run 自己的 steps 把
    // `write_todos` 结果喂回 `chat_plan_ledgers`（见该类文件头长注）。`runs` 的类型加宽到
    // `PlanLedgerRepository & PlanRunStatusReader`——`PLAN_RUN_STATUS_READER` 这个 token
    // 背后就是同一个 `PgPlanLedgerRepository` 实例（本文件上面 `useExisting` 那行的
    // 注记），不是新绑一个 provider。
    {
      provide: PLAN_RUN_CREATOR,
      useFactory: (
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort,
        runs: PlanLedgerRepository & PlanRunStatusReader, agentRunStore: AgentRunStore,
        model: ModelCallPort, titleModel: ThreadTitleModelConfig, logger: LoggerPort,
      ) => new AcceptMessagePlanRunCreator({
        repo, ids, chat, commands, publishedAgents, threadMounts, enabledSkills, executor, runs, agentRunStore, logger,
        model, titleModel,
        // 同 ChatController.log 的既有先例（server-side only 适配器）。
        // 单一事实源见 `structuredErrorLog` 头注：此前这段在 6 处各写一遍，
        // 且都会把结构化字段退化成消息本身，于是 stderr 原文全丢。
        log: structuredErrorLog(logger, randomUUID),
      }),
      inject: [
        IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY,
        CHAT_MESSAGE_COMMAND_REPOSITORY, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER,
        ENABLED_SKILL_VERSION_READER,
        AGENT_RUN_EXECUTOR, PLAN_RUN_STATUS_READER, AGENT_RUN_STORE,
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT,
      ],
    },
    {
      provide: ARTIFACT_RUN_LAUNCHER,
      useFactory: (
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort,
        runs: PlanLedgerRepository & PlanRunStatusReader, agentRunStore: AgentRunStore,
        model: ModelCallPort, titleModel: ThreadTitleModelConfig, logger: LoggerPort, db: DatabasePort,
      ) => new AcceptMessageArtifactRunLauncher({
        db,
        repo, ids, chat, commands, publishedAgents, threadMounts, enabledSkills, executor, runs, agentRunStore, logger,
        model, titleModel,
        // 同 ChatController.log 的既有先例（server-side only 适配器）。
        // 单一事实源见 `structuredErrorLog` 头注：此前这段在 6 处各写一遍，
        // 且都会把结构化字段退化成消息本身，于是 stderr 原文全丢。
        log: structuredErrorLog(logger, randomUUID),
      }),
      inject: [
        IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY,
        CHAT_MESSAGE_COMMAND_REPOSITORY, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER,
        ENABLED_SKILL_VERSION_READER,
        AGENT_RUN_EXECUTOR, PLAN_RUN_STATUS_READER, AGENT_RUN_STORE,
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT, DATABASE_PORT,
      ],
    },
    {
      provide: THREAD_MESSAGE_QUEUE,
      useFactory: (
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort,
        runs: PlanLedgerRepository & PlanRunStatusReader, agentRunStore: AgentRunStore,
        model: ModelCallPort, titleModel: ThreadTitleModelConfig, logger: LoggerPort, db: DatabasePort, defaultAgents: DefaultAgentResolver,
      ) => new ThreadMessageQueue({
        db, defaultAgents,
        repo, ids, chat, commands, publishedAgents, threadMounts, enabledSkills, executor, runs, agentRunStore, logger,
        model, titleModel,
        // 同 ChatController.log 的既有先例（server-side only 适配器）。
        // 单一事实源见 `structuredErrorLog` 头注：此前这段在 6 处各写一遍，
        // 且都会把结构化字段退化成消息本身，于是 stderr 原文全丢。
        log: structuredErrorLog(logger, randomUUID),
      }),
      inject: [
        IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY,
        CHAT_MESSAGE_COMMAND_REPOSITORY, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER,
        ENABLED_SKILL_VERSION_READER,
        AGENT_RUN_EXECUTOR, PLAN_RUN_STATUS_READER, AGENT_RUN_STORE,
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT, DATABASE_PORT, DEFAULT_AGENT_RESOLVER,
      ],
    },
    {
      provide: RUN_RECOVERY,
      // issue #3420 —— 与 executor / 控制器共用**同一个** `TOOL_PERMISSION_GRANT_STORE`
      // 单例：恢复流程必须能看见用户刚刚在这条 run 上落下的「本 run 内都允许」，否则它
      // 会把同一个工具再问一遍（见 `pg-run-recovery.ts` 构造函数注释）。
      useFactory: (db: DatabasePort, runs: AgentRunStore, nativeOutputs: NativeOutputStaging | null, nativeSessions: NativeSessionOwner | null, grants: ToolPermissionGrantStore) => {
        const deepAgentConfig = readDeepAgentProviderConfig();
        const chatConfig = readModelProviderConfig();
        return new PgRunRecovery(db, runs, new DeepAgentModelProvider(deepAgentConfig), nativeOutputs ?? undefined, nativeSessions ?? undefined, grants,
          kernelServedProviders(chatConfig.provider, readLoopbackProviderAliases(process.env, chatConfig), deepAgentConfig.baseUrl));
      },
      inject: [DATABASE_PORT, AGENT_RUN_STORE, NATIVE_OUTPUT_STAGING, NATIVE_SESSION_OWNER, TOOL_PERMISSION_GRANT_STORE],
    },
    {
      provide: ARTIFACT_STORE,
      useFactory: (db: DatabasePort) => new PgArtifactStore(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ARTIFACT_CONTINUATION_READER,
      useFactory: (db: DatabasePort, objects: ObjectStore) => new PgArtifactContinuationReader(db, objects),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
    {
      provide: ENGINE_RUN_CONTROLLER,
      useFactory: () => new DeepAgentEngineRunController(),
    },
    {
      provide: PROVENANCE_READER,
      useExisting: PROVENANCE_WRITER,
    },
    // Workflow 能力授权管理面：admin 判定 + 同事务审计在 service；store 与执行前重查读同一张表。
    {
      provide: WORKFLOW_CAPABILITY_GRANT_SERVICE,
      useFactory: (db: DatabasePort, identity: IdentityRepository, provenance: ProvenanceWriter & ProvenanceReader) =>
        new WorkflowCapabilityGrantService({
          identity,
          store: new PgWorkflowCapabilityGrantStore(db),
          provenanceWriter: provenance,
          provenanceReader: provenance,
        }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, PROVENANCE_WRITER],
    },
    // Third view of the same instance (F08). A notice is a pointer into the trail and its
    // FK says so; a separate provider would be the first step toward a notification store
    // that can name events which do not exist.
    {
      provide: REVIEW_NOTIFIER,
      useExisting: PROVENANCE_WRITER,
    },
    {
      provide: CAPABILITY_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgCapabilityRepository(db),
      inject: [DATABASE_PORT],
    },
    // Wave 2 #412. No default root and no embedded pack list: deployment explicitly
    // configures the verified pack source, while an unset source resolves no packs.
    {
      provide: SKILL_STARTER_PACK_SOURCE,
      useFactory: () => new FileSkillStarterPackSource(resolveSkillStarterPackRoot()),
    },
    {
      provide: SKILL_STARTER_IMPORT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillStarterImportRepository(db),
      inject: [DATABASE_PORT],
    },
    // EV04 × WS02：导入时用门脚本同一判定函数写入确定性门状态（仓库不在运行环境里则不判）。
    { provide: STARTER_PACK_GATE_JUDGE, useFactory: () => new FsStarterPackGateJudge() },
    // 导入之后发布变得可发布的内置 Workflow Definition（dev-mode 种子先于导入运行，否则它们永远未发布）。
    {
      provide: STARTER_PACK_IMPORT_FOLLOW_UP,
      useFactory: (db: DatabasePort) => new PublishBuiltInWorkflowsAfterImport(db),
      inject: [DATABASE_PORT],
    },
    // Phase 20 WS03：Work Skill 目录读写（列表/搜索/详情 + 通道/后继 + 审计）。
    {
      provide: WORK_SKILL_CATALOG_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWorkSkillCatalogRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: WORK_GATE_STATUS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWorkGateStatusRepository(db),
      inject: [DATABASE_PORT],
    },
    // Phase 20 EV04 I-10：官方平台组织目录 = PLATFORM_ORG_ID（不读环境变量）。
    { provide: WORK_GATE_OFFICIAL_ORG, useValue: { orgId: () => toOrgId(PLATFORM_ORG_ID) } satisfies WorkGateOfficialOrg },
    // Phase 20 WS04：就绪性输入——本组织工具 × 能力分类授权快照。
    {
      provide: TOOL_GRANT_READER,
      useFactory: (db: DatabasePort) => new PgToolGrantReader(db),
      inject: [DATABASE_PORT],
    },
    /**
     * #595 URL 导入的 deps 工厂 —— **生产到底把什么绑给了 controller**。
     *
     * ⚠ 这里出现 `composeImportSkillFromUrlDeps` 是**刻意的且唯一的**：装配本身仍然只在
     *   `infrastructure/skill/url-import-composition.ts` 里发生，本处只是把它接上 DI。
     *   controller 不能自己 import 它——实测 `lint-arch-deps` 会红
     *   （interface 层不许 import infrastructure 层），那条洋葱约束不绕。
     *
     * ⚠ 返回**工厂**而不是现成的 deps：`localOnlyOrg` 逐请求变化，而 provider 是单例。
     *   固化它 = 让一个组织的出站策略泄漏给另一个组织，且**不会有任何东西报错**。
     *
     * ⚠ 这一层 lambda **不破坏同一性断言**：它把 `localOnlyOrg` 透传给装配函数，
     *   装配出来的 `deps.fetch` 仍然是 `fetchImportSource` 这个函数对象本身。
     *   `url-import-binding-guard.test.ts` 会**从真实 Nest 容器里解析这个 token** 并核对，
     *   ⇒ 钉住的是「生产绑了谁」，不是「代码看起来在调用谁」（反证⑮ 的教训）。
     */
    {
      provide: IMPORT_SKILL_FROM_URL_DEPS_FACTORY,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        (input: { readonly localOnlyOrg: boolean }) =>
          composeImportSkillFromUrlDeps({ db, identities, localOnlyOrg: input.localOnlyOrg }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
    /**
     * #1865 —— 扫描用例的 deps 工厂。同一条纪律（工厂而不是现成 deps，`localOnlyOrg`
     * 逐请求推导）；这条不需要 `DATABASE_PORT`，因为扫描只读不落库。
     */
    {
      provide: DISCOVER_SKILLS_FROM_URL_DEPS_FACTORY,
      useFactory: (identities: IdentityRepository) => (input: { readonly localOnlyOrg: boolean }) =>
        composeDiscoverSkillsFromUrlDeps({ identities, localOnlyOrg: input.localOnlyOrg }),
      inject: [IDENTITY_REPOSITORY],
    },
    /**
     * #1415 —— agent 版的上一条，同一条纪律（工厂而不是现成 deps，`localOnlyOrg`
     * 逐请求推导）。装配本身只发生在 `infrastructure/agent-import/import-agent-from-url-composition.ts` 里。
     */
    {
      provide: IMPORT_AGENT_FROM_URL_DEPS_FACTORY,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        (input: { readonly localOnlyOrg: boolean }) =>
          composeImportAgentFromUrlDeps({ db, identities, localOnlyOrg: input.localOnlyOrg }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
    /**
     * issue #1852 —— `McpGateway` 的第一个真实实现接线。
     * issue #1928 —— `MCP_TOOL_STORE` 不再是进程内存单例：`composeDiscoverRemoteMcpToolsDeps`
     * 现在按 `orgId` 逐请求现造一个 `PgMcpToolStore`（见该文件头注），`MCP_TOOL_STORE` 这个
     * token 仍保留、绑给旧的内存实现，供仍需要一个不区分组织的单例 store 的调用方使用
     * （目前没有——保留是因为删掉一个公开 DI token 属于范围外的清理）。
     * `MCP_SERVER_STORE` 是新的 Postgres 实现，供 `GET /mcp-servers` 只读列表用。
     * `credentialCipher` 复用 `MODEL_CREDENTIAL_CIPHER` 那把密钥（见组合文件头注）。
     */
    {
      provide: MCP_TOOL_STORE,
      useFactory: () => createInMemoryMcpToolStore(),
    },
    {
      provide: MCP_SERVER_STORE,
      useFactory: (db: DatabasePort) => createPgMcpServerStore(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: DISCOVER_REMOTE_MCP_TOOLS_DEPS_FACTORY,
      useFactory: (db: DatabasePort, identities: IdentityRepository, credentialCipher: CredentialCipher) =>
        composeDiscoverRemoteMcpToolsDeps({ db, identities, credentialCipher }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, MODEL_CREDENTIAL_CIPHER],
    },
    {
      provide: AGENT_STARTER_PACK_SOURCE,
      useFactory: () => new FileAgentStarterPackSource(process.env.AGENT_STARTER_PACK_ROOT),
    },
    {
      provide: AGENT_STARTER_IMPORT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentStarterImportRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      // AG03：已注册 Workflow 的单一事实源见 `file-workflow-definition-store.ts` 头注。显式配置过
      // 的部署优先用它（同 `ensure-standard-skill-packs.ts` 的 `standardPackRoot()` 纪律），没配时
      // 才退回仓库相对路径。
      provide: WORKFLOW_DEFINITION_STORE,
      useFactory: () => new FileWorkflowDefinitionStore(
        resolveWorkflowDefinitionsRoot(),
      ),
    },
    {
      provide: OFFICIAL_ROLE_UPGRADE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOfficialRoleUpgradeRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: OFFICIAL_AGENT_ROLE_PACK_IMPORT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOfficialAgentRolePackImportRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: CREATE_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgCreateAgentRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: AGENT_PUBLISH_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentPublishRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: AGENT_REVIEWER_FUNCTION_PORT,
      useFactory: (db: DatabasePort) => new PgAgentReviewerFunctionPort(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SET_AGENT_INSTRUCTIONS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSetAgentInstructionsRepository(db),
      inject: [DATABASE_PORT],
    },
    { provide: ESCALATION_STORE, useFactory: (db: DatabasePort) => new PgEscalationStore(db), inject: [DATABASE_PORT] },
    // AG07：handoff 聚合存储 + 以发起人身份重读证据引用（走文件预览同一道读门）。
    { provide: AGENT_HANDOFF_STORE, useFactory: (db: DatabasePort) => new PgAgentHandoffStore(db), inject: [DATABASE_PORT] },
    {
      provide: SOURCE_READ_PERMISSION_CHECK,
      useFactory: (grants: DeliveryDeps["grants"], urls: DeliveryDeps["urls"], objectStore: DeliveryDeps["objectStore"], integrity: DeliveryDeps["integrity"], repo: DeliveryDeps["repo"], ids: DeliveryDeps["ids"], idFactory: DeliveryDeps["idFactory"], provenance: DeliveryDeps["provenance"], agentArtifacts: AgentArtifactDeliverySource) =>
        new ArtifactSourceReadPermissionCheck({ grants, urls, objectStore, integrity, repo, ids, idFactory, provenance, agentArtifacts, now: () => new Date() }),
      inject: [DOWNLOAD_GRANT_REPOSITORY, DOWNLOAD_URL_BUILDER, OBJECT_STORE_PROBE, OBJECT_INTEGRITY_CHECKER, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, ID_FACTORY, PROVENANCE_WRITER, AGENT_ARTIFACT_DELIVERY_SOURCE],
    },
    {
      provide: AGENT_ROLE_DRAFT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentRoleDraftRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: AGENT_DIRECTORY_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentDirectoryRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: LAUNCHABLE_WORKFLOWS,
      useFactory: (db: DatabasePort) => new PgLaunchableWorkflows(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SET_AGENT_ROLE_LABEL_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSetAgentRoleLabelRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SELF_PUBLISH_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSelfPublishAgentRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ENSURE_DEFAULT_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDefaultAgentRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ENSURE_DEEP_RESEARCH_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDeepResearchAgentRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ENSURE_IMAGE_GEN_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgImageGenAgentRepository(db),
      inject: [DATABASE_PORT],
    },
    // backlog E2：内置脱敏示例项目（组织创建时种一次，存量组织由 backfill-sample-projects.ts 补）。
    {
      provide: SAMPLE_PROJECT_SEEDER,
      useFactory: (db: DatabasePort, store: ObjectStore) => createSampleProjectSeeder(db, store),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
    {
      provide: AGENT_SKILL_PINS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentSkillPinsRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SKILL_FILE_EDIT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillFileEditRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SKILL_VERSION_EDIT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillVersionEditRepository(db),
      inject: [DATABASE_PORT],
    },
    // Process-local, and honestly so: nothing in phase-00 starts a model call, so every
    // count is really zero. The path exists end to end so 04-agent reports into it rather
    // than inventing a number for `affectedInFlightCalls` (see the port's note).
    { provide: IN_FLIGHT_CALLS, useClass: InMemoryInFlightCalls },
    // File byte and compliance dependencies share the configured storage backend.
    ...storageProviders, ...deletionProviders,
    {provide:WHITEBOARD_GC_RUNTIME,useFactory:(db:DatabasePort,objects:WhiteboardObjectInventory,purge:PhysicalPurgePort)=>new WhiteboardGcRuntime(db,objects,purge as PhysicalPurgePort&Required<Pick<PhysicalPurgePort,'purgeExact'>>),inject:[DATABASE_PORT,WHITEBOARD_OBJECT_INVENTORY,PHYSICAL_PURGE_PORT]},
    { provide: EMBEDDING_PORT, useFactory: langChainEmbeddingClientFromEnv },
    {
      provide: RERANK_PORT,
      // #3749 B2.1：本地版用同一个嵌入模型做余弦重排（`KERNEL_RERANK_MODE=embedding`），
      // 不再为每次检索调一遍聊天模型；未设置 ⇒ 与之前逐字节相同的 listwise 重排客户端。
      useFactory: (embeddings: EmbeddingPort | null) =>
        process.env.KERNEL_RERANK_MODE === "embedding" && embeddings ? new EmbeddingCosineRerank(embeddings) : langChainRerankClientFromEnv(),
      inject: [EMBEDDING_PORT],
    },
    {provide:KNOWLEDGE_EMBEDDING_USAGE,useFactory:(db:DatabasePort,wiring:AiQuotaRuntimeWiring|null)=>new PgKnowledgeEmbeddingAccounting(db,wiring?.inputOnly),inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_WIRING]},
    {provide:ARTIFACT_EMBEDDING_USAGE,useFactory:(db:DatabasePort,wiring:AiQuotaRuntimeWiring|null)=>new PgArtifactEmbeddingAccounting(db,wiring?.inputOnly),inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_WIRING]},
    {
      provide: ARTIFACT_INDEX_PRODUCER,
      useFactory: (db: DatabasePort, objects: ObjectStore, embeddings: EmbeddingPort | null) =>
        createArtifactIndexProducer(db, objects, embeddings ?? undefined),
      inject: [DATABASE_PORT, OBJECT_STORE, EMBEDDING_PORT],
    },
    {
      provide: ARTIFACT_INDEXING_SERVICE,
      useFactory: (db: DatabasePort, objects: ObjectStore, producer: ArtifactIndexProducer) =>
        createArtifactIndexingService(db, objects, producer),
      inject: [DATABASE_PORT, OBJECT_STORE, ARTIFACT_INDEX_PRODUCER],
    },
    // F17. Called INSIDE the aperture (see `export-to-organization.ts` step 5), so a future
    // cross-deployment transport inherits the approval check instead of having to remember it.
    {
      provide: EXPORT_TRANSPORT,
      useFactory: (store: ObjectStore) => new ObjectStoreExportTransport(store),
      inject: [OBJECT_STORE],
    },
    {
      provide: LOCAL_EXPORT_REPOSITORY,
      // Takes the provenance WRITER, not its own INSERT: `provenance_events` is one table
      // with one writer (X-2), and the export needs an append inside a transaction it owns.
      useFactory: (db: DatabasePort, prov: PgProvenanceRepository) =>
        new PgLocalExportRepository(db, prov),
      inject: [DATABASE_PORT, PROVENANCE_WRITER],
    },
    AidtRawUploadGuard,
    { provide: AIDT_RAW_FILES_SERVICE, useFactory: (db: DatabasePort, store: ObjectStore, ids: IdFactory) => new AidtRawFilesService(new PgAidtRawFilesRepository(db), store, ids, new LogSecurityAlert(), isAidtModuleEnabled), inject: [DATABASE_PORT, OBJECT_STORE, ID_FACTORY] },
    // Lazy, optional AIDT context: constructing these ports performs no queries or pack IO.
    { provide: AIDT_RUN_CONTEXT_STORE, useFactory: (db: DatabasePort) => new PgAidtRunContextStore(db), inject: [DATABASE_PORT] },
    {
      provide: PgAidtRunContextProvider,
      useFactory: (db: DatabasePort, packs: import("./application/skill-import/ports").SkillStarterPackSource, store: PgAidtRunContextStore) =>
        new PgAidtRunContextProvider(db, packs, store, isAidtModuleEnabled),
      inject: [DATABASE_PORT, SKILL_STARTER_PACK_SOURCE, AIDT_RUN_CONTEXT_STORE],
    },
    { provide: AIDT_MESSAGE_ACCEPTANCE, useExisting: PgAidtRunContextProvider },
    { provide: AIDT_RUN_CONTEXT_EXECUTION, useExisting: PgAidtRunContextProvider },
    { provide: AIDT_RUN_CONTEXT_RECEIPT, useExisting: PgAidtRunContextProvider },
    {
      provide: ARTIFACT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: BINDING_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgBindingRepository(db),
      inject: [DATABASE_PORT],
    },
    // F07. The single door every downstream citation passes through -- see 0010's header
    // and coverage gap ③: the five consumers live in other bundles, so the gate is a table
    // with a trigger rather than a check inside one use case.
    {
      provide: DOWNSTREAM_REFERENCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDownstreamReferenceRepository(db),
      inject: [DATABASE_PORT],
    },
    { provide: ID_FACTORY, useClass: UuidIdFactory },
    // F31. One repository behind the browser's list, tree and search, on purpose: three
    // providers would be the first step toward three visibility predicates, and "可见集合 ≡
    // 检索可见集合" is exactly the property that cannot survive that.
    {
      provide: ARTIFACT_BROWSER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactBrowserRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: OBJECT_STORE_PROBE,
      useFactory: (store: ObjectStore) => new ObjectStoreHeadProbe(store),
      inject: [OBJECT_STORE],
    },
    // F32. One repository behind both the version lookup and the grant, for the same reason
    // F31 has one behind list/tree/search: two providers would be the first step toward two
    // visibility predicates.
    {
      provide: DOWNLOAD_GRANT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDownloadGrantRepository(db),
      inject: [DATABASE_PORT],
    },
    // F34 (V8·22-1). Same `ObjectStore` instance as everything else that reads bytes -- not a
    // second store, just a second thing done with it.
    {
      provide: OBJECT_INTEGRITY_CHECKER,
      useFactory: (store: ObjectStore) => new ObjectStoreIntegrityChecker(store),
      inject: [OBJECT_STORE],
    },
    // F34 (N-23 / V11·22-1).
    {
      provide: ARTIFACT_RENAME_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactRenameRepository(db),
      inject: [DATABASE_PORT],
    },
    // ⚠ The isolated origin is a security boundary, not cosmetics -- an uploaded .html or a
    // scripted .svg served from the main origin runs there. See the builder's header.
    { provide: DOWNLOAD_URL_BUILDER, useClass: IsolatedDownloadUrlBuilder },
    {
      provide: STANDARD_ENTRY_SCOPE,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore) =>
        new AuthorizedNativeEntryScope(db, authority, {repo,ids,chat}, runs),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, AGENT_RUN_STORE],
    },
    {
      provide: AGENT_ARTIFACT_DELIVERY_SOURCE,
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, artifacts: ArtifactReadDeps["artifacts"], objects: ObjectStore) =>
        new PgAgentArtifactDeliverySource(db, {repo,ids,chat,artifacts}, objects),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, ARTIFACT_STORE, OBJECT_STORE],
    },
    {
      provide: STANDARD_ARTIFACT_DOWNLOAD,
      useFactory: (grants: DeliveryDeps["grants"], urls: DeliveryDeps["urls"], objectStore: DeliveryDeps["objectStore"], integrity: DeliveryDeps["integrity"], repo: DeliveryDeps["repo"], ids: DeliveryDeps["ids"], idFactory: DeliveryDeps["idFactory"], provenance: DeliveryDeps["provenance"], agentArtifacts: AgentArtifactDeliverySource) =>
        new StandardArtifactDownloadService({grants,urls,objectStore,integrity,repo,ids,idFactory,provenance,agentArtifacts,now:()=>new Date()}),
      inject: [DOWNLOAD_GRANT_REPOSITORY, DOWNLOAD_URL_BUILDER, OBJECT_STORE_PROBE, OBJECT_INTEGRITY_CHECKER, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, ID_FACTORY, PROVENANCE_WRITER, AGENT_ARTIFACT_DELIVERY_SOURCE],
    },
    {
      provide: STANDARD_RUN_STATUS,
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore, artifacts: ArtifactReadDeps["artifacts"]) =>
        new StandardRunStatusService({repo,ids,chat,runs},new PgRunArtifactRefsReader(db,{repo,ids,chat,artifacts})),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, AGENT_RUN_STORE, ARTIFACT_STORE],
    },
    {
      provide: STANDARD_RUN_CANCEL,
      useFactory: (repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore, model: ModelCallPort, children: ParentRunControl, interjections: InterjectionStore) =>
        new StandardRunCancelService({repo,ids,chat,runs,model,liveQueue:Boolean(interjections.pollForKernel)},children),
      inject: [IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, AGENT_RUN_STORE, MODEL_CALL_PORT, PARENT_RUN_CONTROL, INTERJECTION_STORE],
    },
    // F33.
    {
      provide: EXPORT_CONTENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgExportContentRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: EXPORT_JOB_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgExportJobRepository(db),
      inject: [DATABASE_PORT],
    },
    { provide: ZIP_BUILDER, useClass: NodeZipBuilder },
    // ⚠ Still process-local, and that is CORRECT -- do not "fix" it by pointing it at Redis.
    //
    // This is `identity`'s SessionStore: the per-user project-scoped CONTEXT that
    // `switchOrganization` clears (O-12). It is NOT the session-token store; that one is
    // `SESSION_TOKEN_STORE` below, and it IS Redis-backed as of F20. The two share a word
    // and nothing else. Gap A-3 ("session storage is still in-process") was about the token
    // store, and it is closed.
    { provide: SESSION_STORE, useClass: InMemorySessionStore },

    /* ── F20 / F21 auth ─────────────────────────────────────────────────────── */
    {
      provide: LOGIN_ATTEMPT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgLoginAttemptRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: RESET_TOKEN_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgResetTokenRepository(db),
      inject: [DATABASE_PORT],
    },
    // Opaque token + Redis (domain §3 ①): JWT cannot satisfy I-5 "all existing sessions
    // invalid immediately" without a blacklist, which is this with extra steps.
    // `KERNEL_SESSION_STORE=file` is the desktop/local build (issue #3716): one machine, no
    // Redis. Default stays redis -- the cloud composition is unchanged byte-for-byte.
    {
      provide: SESSION_TOKEN_STORE,
      useFactory: () =>
        sessionStoreKindFromEnv() === "file"
          ? fileSessionStoreFromEnv()
          : new RedisSessionTokenStore(redisConfig()),
    },
    { provide: PASSWORD_HASHER, useClass: BcryptPasswordHasher },
    { provide: TOKEN_FACTORY, useClass: UuidTokenFactory },
    { provide: CLOCK, useClass: SystemClock },
    // Real delivery (issue #2602): `DeliveringPasswordMailer` wraps an `OutboxMailer`
    // (recording is unchanged -- every test that reads `MAILER` back out of the
    // container still sees `.drain()`/`.clear()`) and additionally, best-effort, sends
    // through the SAME `TransactionalMailTransport` "系统异常 → 测试邮件" already uses.
    // Gap A-4 (local organization / zero-egress) is unaddressed by this and remains
    // open -- see `outbox-mailer.ts`'s head comment for the full history.
    { provide: MAILER, useClass: DeliveringPasswordMailer },
    { provide: AUTHORIZATION_CACHE, useClass: InMemoryAuthorizationCache },
    { provide: DECISION_ID_FACTORY, useClass: UuidDecisionIdFactory },
    // F19. ⚠ No `SESSION_STORE` here: F20 owns session issuance, and the identity bundle's
    // binding above is the one that exists. Two features each providing it would be two
    // session stores, which is indistinguishable from one until a user is logged out at
    // random.
    {
      provide: ORGANIZATION_CREATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrganizationCreationRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: REGISTRATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgRegistrationRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: EMAIL_VERIFICATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgEmailVerificationRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: EMAIL_VERIFICATION_TOKEN_CODEC,
      useFactory: () => new HmacEmailVerificationTokenCodec(emailVerificationSecret()),
    },
    // ⚠ lazy：配置校验推迟到**第一次真正用到**时。用 `cloudflareEmailConfig()`
    //   会让整个 API 在 DI 阶段因为一个可能用不到的子系统而起不来（见该函数注释）。
    { provide: ORG_INVITATION_DELIVERY, useClass: OrgInvitationMailDelivery },
    { provide: CLOUDFLARE_EMAIL_CONFIG, useFactory: () => lazyCloudflareEmailConfig() },
    {
      provide: VERIFICATION_MAIL_TRANSPORT,
      useFactory: (config: CloudflareEmailConfig) => new CloudflareEmailTransport(config),
      inject: [CLOUDFLARE_EMAIL_CONFIG],
    },
    MailOutboxWorker,
    // F22. ⚠ 没有 `purge` 之类的 provider：phase-00 里没有任何东西会在留存期届满后销毁数据
    // （契约 KNOWN_CONTRACT_GAPS.C13）。给一个不存在的能力留个绑定，
    // 会让下一个接管理界面的人以为它已经在跑了。
    // F108. 仓储只负责取数，可见性判定在 domain 一处——见 pg-chat-repository 头部。
    ...CHAT_SHARE_PROVIDERS,
    {
      provide: CHAT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgChatRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: CHAT_MESSAGE_COMMAND_REPOSITORY,
      useFactory: (db: DatabasePort,availability:OrgCoreModelAvailability,aidt: AidtMessageAcceptancePort) => new PgChatMessageCommandRepository(db,availability,aidt),
      inject: [DATABASE_PORT,ORG_CORE_MODEL_AVAILABILITY,AIDT_MESSAGE_ACCEPTANCE],
    },
    {
      // #946 · V9-a F150：附件 pending 计数 + 落行。复用 OBJECT_STORE / ID_FACTORY / CLOCK
      // （见 ChatAttachmentController 的注入），不新造对象存储或 id 工厂——与 land-as-artifact
      // 同一套字节落地设施。
      provide: CHAT_ATTACHMENT_COMMAND_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgChatAttachmentRepository(db),
      inject: [DATABASE_PORT],
    },
    // #946 · F153/W1（V9-b）：附件内容抽取（anydoc）。三件：转换端口实现、outbox+结果仓储、
    // 执行器（kick 排空，autostart 同 agent-run 由 env 关）。复用 OBJECT_STORE / LOGGER_PORT。
    { provide: ATTACHMENT_TO_MARKDOWN, useClass: AnydocAttachmentToMarkdown },
    // #1560 P1：图片走 VLM 视觉理解（百炼 Qwen-VL，复用 KERNEL_MODEL_API_KEY）。key 缺失时它
    // 如实回 visionNotConfigured → 附件落 failed + 该原因，不静默留空、不假装抽到内容。
    { provide: ATTACHMENT_VISION, useFactory:(usage:TokenUsageMeterPort)=>new BailianVisionExtractor(undefined,usage),inject:[TOKEN_USAGE_METER] },
    {
      provide: ATTACHMENT_EXTRACTION_STORE,
      useFactory: (db: DatabasePort) => new PgAttachmentExtractionRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ATTACHMENT_EXTRACTION_EXECUTOR,
      useFactory: (
        store: ObjectStore, extraction: AttachmentExtractionStore,
        converter: AttachmentToMarkdownPort, vision: AttachmentVisionPort, logger: LoggerPort,purge:PhysicalPurgePort,
      ) => new AttachmentExtractionExecutor(
        store, extraction, converter, vision, logger,
        process.env.KERNEL_ATTACHMENT_EXTRACTION_AUTOSTART !== "0",2,purge,
      ),
      inject: [OBJECT_STORE, ATTACHMENT_EXTRACTION_STORE, ATTACHMENT_TO_MARKDOWN, ATTACHMENT_VISION, LOGGER_PORT,PHYSICAL_PURGE_PORT],
    },
    {
      // #1559：会话内临时挂载（F65）进入 run 快照的读口。没有它，挂载被记录、被展示，
      // 却从不进入任何一次 run——那是 #1559 逐字记录的形态。
      provide: THREAD_MOUNTED_SKILL_READER,
      useFactory: (db: DatabasePort) => new PgThreadMountedSkillReader(db),
      inject: [DATABASE_PORT],
    },
    {
      // #2514：agent 默认加载全部已启用 skill（2026-09-02 裁决）进入 run 快照的读口。
      provide: ENABLED_SKILL_VERSION_READER,
      useFactory: (db: DatabasePort) => new PgEnabledSkillVersionReader(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: PUBLISHED_AGENT_READER,
      useFactory: (db: DatabasePort) => new PgPublishedAgentReader(
        db,
        process.env.KERNEL_ALLOW_TEST_PRINCIPAL === "1"
          ? process.env.KERNEL_AGENT_CATALOG_SCHEMA
          : undefined,
      ),
      inject: [DATABASE_PORT],
    },
    {
      // #2038 —— 与 PUBLISHED_AGENT_READER 同一个实例（PgPublishedAgentReader 同时
      // 实现两个接口），不开第二条 SQL 旁路；见 DefaultAgentResolver 端口文档。
      provide: DEFAULT_AGENT_RESOLVER,
      useExisting: PUBLISHED_AGENT_READER,
    },
    // #414. 三个 provider，职责各一：run 状态与 append-only 步骤的持久化、
    // **唯一**已配置 provider 的模型调用、以及受理后触发执行的执行器。
    {
      provide: AGENT_RUN_STORE,
      // Phase 14 F15 -- `transcriptContentCipherFromEnv()` returns `null` when
      // `AGENT_RUN_TRANSCRIPT_KEY` is unconfigured; `PgAgentRunRepository` degrades
      // gracefully in that case rather than failing every agent run (see that class's own
      // constructor doc and `transcript-content-cipher.ts`'s header).
      useFactory: (db: DatabasePort, aidt: AidtRunContextSnapshotStore) => new PgAgentRunRepository(db, transcriptContentCipherFromEnv(), aidt),
      inject: [DATABASE_PORT, AIDT_RUN_CONTEXT_STORE],
    },
    /**
     * Phase 14 F03 (`streaming-transport` 契约束) -- 一个进程内单例，`AGENT_RUN_EXECUTOR`
     * （publish 侧）与 `interface/ws/agent-run-events.gateway.ts`（subscribe 侧，见
     * `main.ts` 的 `attachStreamingSurfaces`）必须共享同一个实例，否则一侧发布的事件
     * 另一侧永远看不到。与 `SUBTASK_RUN_STORE` 同一条既有先例（`useValue`，同一份已知
     * 取舍：进程重启丢缓冲、多副本不共享，见 `run-event-bus.ts` 头注"为什么现在用内存"）。
     */
    /** 全局通知中心（contracts/notifications.ts）：任何模块 publish，前端 list/markRead。 */
    {
      provide: NOTIFICATION_CENTER,
      useFactory: (db: DatabasePort) => new PgNotificationCenter(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: RUN_EVENT_BUS,
      // 2026-09-08：包一层 `NotifyingRunEventBus`——run 的 status_change 除了照常广播给 WS，
      // 还推一条"任务已完成/失败/暂停"到发起人的通知中心（之前的"任务提醒"只靠浏览器本地
      // 对比列表快照，刷新/换设备就丢，人类反馈"不工作"）。仍然是进程内单例。
      useFactory: (db: DatabasePort, notifications: NotificationPublisher, logger: LoggerPort) =>
        new NotifyingRunEventBus(new InMemoryRunEventBus(), db, notifications, (message, detail) =>
          logger.error(message, { traceId: randomUUID(), err: detail.err ?? message, ...detail })),
      inject: [DATABASE_PORT, NOTIFICATION_CENTER, LOGGER_PORT],
    },
    /** WX-T042: one durable tenant queue shared across processes and restarts. */
    {
      provide: SUBTASK_RUN_STORE,
      useFactory: (db: DatabasePort) => new PgSubtaskRunStore(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SUBTASK_RUN_EXECUTOR,
      useFactory: (store: PgSubtaskRunStore, db: DatabasePort, model: ModelCallPort, logger: LoggerPort, engine: EngineRunController, contexts: StandardSubtaskContextResolver, outputs:NativeOutputStaging|null,runs:AgentRunStore,nativeSessions:NativeSessionOwner|null,usage:RuntimeModelUsagePort) => {
        const configured = readModelProviderConfig();
        const deadlines = new Map<string, number>([[DEEP_AGENT_PROVIDER_NAME, readDeepAgentProviderConfig().timeoutMs]]);
        // Reserved names resolve to their dedicated adapters, not the generic HTTP adapter.
        if (![DEEP_AGENT_PROVIDER_NAME, DEEP_RESEARCH_PROVIDER_NAME, BAILIAN_IMAGE_PROVIDER_NAME].includes(configured.provider)) {
          deadlines.set(configured.provider, configured.timeoutMs);
        }
        return new SubtaskRunExecutor(store, db, model, logger,
          process.env.KERNEL_AGENT_RUN_AUTOSTART !== "0", deadlines, engine, contexts, outputs??undefined,runs,
          // #2931: a file-producing subtask needs its OWN native session to reach
          // `wx_artifact_publish`. Absent (no sandbox socket) ⇒ `outputFiles` runs
          // fail closed rather than silently degrading to text-only.
          nativeSessions??undefined,usage,process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED === "1");
      },
      inject: [SUBTASK_RUN_STORE, DATABASE_PORT, MODEL_CALL_PORT, LOGGER_PORT, ENGINE_RUN_CONTROLLER, SUBTASK_CONTEXT_RESOLVER,NATIVE_OUTPUT_STAGING,AGENT_RUN_STORE,NATIVE_SESSION_OWNER,RUNTIME_MODEL_USAGE],
    },
    /**
     * F157 —— 独立注册一份 `PgAgentRunContextSnapshot`，供
     * `GET /agent-runs/:runId/context-snapshot`（`AgentRunController`）读用。此前这个
     * 类只在 `AGENT_RUN_EXECUTOR` 的 `useFactory` 里 `new` 过一次（写入侧），从未作为
     * 可注入的 provider 存在——F157 落地时只接了写，没接读端点，`readAgentRunContext
     * Snapshot` 这个用例因此从未被任何 controller 调用过。两处各自 `new` 同一个无状态
     * 包装类（构造参数只有 `DatabasePort`）不是"同一份状态两处持有"，同 `AGENT_RUN_STORE`
     * 与下面 `AGENT_RUN_EXECUTOR` useFactory 里各自持有仓储引用的既有形状。
     */
    {
      provide: AGENT_RUN_CONTEXT_SNAPSHOT,
      useFactory: (db: DatabasePort) => new PgAgentRunContextSnapshot(db),
      inject: [DATABASE_PORT],
    },
    {
      // ⚠ 配置在合成时读一次。运行中改环境变量不得换掉某次 run 的 provider——
      // 那会让「快照固定」这句话依赖于进程当时的环境，而不是 run 行本身。
      //
      // 四个 provider 并存（2026-08-07 加入 open-deep-research + bailian-image；
      // 2026-08-08 加入 deep-agent，#740）：`RoutingModelCallPort` 按 run 快照里 pin 的
      // `modelProvider` 字符串分派，不是"配一个、其它 fallback 过去"——见该类头注，这是
      // `ConfiguredModelProvider` "no fallback" 纪律在多 provider 场景下的延伸，不是放弃它。
      provide: MODEL_CALL_PORT,
      useFactory: (db:DatabasePort,configuration:AiQuotaRuntimeConfiguration|null,objects:ObjectStore) => {
        const chatConfig = readModelProviderConfig();
        const loopbackAliases = readLoopbackProviderAliases(process.env, chatConfig);
        const chatPort = new ConfiguredModelProvider(chatConfig, loopbackAliases);
        // 数字人能力（决策 B）：内核与 chat 共用同一个 KERNEL_MODEL_* 端点，所以它能跑的 provider 名 =
        // 配置的 chat provider + 回环别名。见 application/agent-run/capability-runtime-routing.ts。
        const deepAgentConfig = readDeepAgentProviderConfig();
        const kernelServed = kernelServedProviders(chatConfig.provider, loopbackAliases, deepAgentConfig.baseUrl);
        // 回环/开发/CI 专用别名（生产无效：需显式 env + 回环 baseUrl），见 loopback-provider-aliases.ts。
        const raw = new RoutingModelCallPort(new Map<string, ModelCallPort>(withLoopbackProviderAliases<ModelCallPort>([
          [chatConfig.provider, chatPort],
          [DEEP_RESEARCH_PROVIDER_NAME, new DeepResearchModelProvider(readDeepResearchProviderConfig())],
          [DEEP_AGENT_PROVIDER_NAME, new DeepAgentModelProvider(deepAgentConfig)],
          /*
           * 2026-09-22 —— 本地版**不注册**这一家。否则图片生成 agent 的 run 会路由到它，
           * 而它在本地版拿到的是 `KERNEL_MODEL_API_KEY="ollama-local"`（给本机 Ollama 的
           * 占位 key）+ 默认 baseUrl `https://dashscope.aliyuncs.com`：一个声明「数据不出
           * 本机」的构建会把提示词发到公网，然后 401。实测取证见
           * `select-image-provider.ts` 里那段注释。
           * 不注册 ⇒ 这条 run 以 `MODEL_PROVIDER_NOT_CONFIGURED` 诚实失败，且不出网。
           */
          ...(capabilityAvailability(readDeploymentEdition(), "image-generation") === "absent"
            ? []
            : [[BAILIAN_IMAGE_PROVIDER_NAME, new DurableImageModelProvider(new BailianImageProvider(readBailianImageProviderConfig(),new PgCreditImageAdmission(db),false),objects,createGeneratedImageDownloader())] as const]),
        ], loopbackAliases, chatPort)), kernelServed);
        return creditModelGateway(guardCoreModelCalls(raw,createCoreModelRuntimeGuard(db,new VerifiedOrgCoreModelAvailability(db,configuration,raw))),db,creditUsageMeter(db));
      },
      inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_CONFIGURATION,OBJECT_STORE],
    },
    {
      // 追问建议（`ChatFollowUpSuggestionsController`）固定走这个标准 provider，不看
      // 被选中 Agent 的 modelProvider——见 `generate-followup-suggestions.ts` 头注
      // 「用哪个 provider 调用」（deep-agent 线程追问建议仍是模板 的根因修复）。
      provide: FOLLOWUP_MODEL_CONFIG,
      useFactory: () => readFollowUpSuggestionsModelConfig(),
    },
    {
      // 线程自动命名的模型摘要（`chat.controller.ts` / `copilotkit-agui.controller.ts`
      // 都经由 `acceptHumanMessage`）固定走这个标准 provider，同上一条 FOLLOWUP_MODEL_CONFIG
      // 的理由——见 `generate-thread-title.ts` 头注「固定走 deps.titleModel」。
      provide: THREAD_TITLE_MODEL_CONFIG,
      useFactory: () => readThreadTitleModelConfig(),
    },
    {
      /**
       * 模型 A skill 试跑（`SkillTrialRunController`）要一个 modelId——skill 本身没有
       * `model_provider`/`model_id` 列（那是 agent 才有的字段），trial-run-skill.ts
       * 头注解释了为什么。provider 复用**同一个**已配置的 chat provider（不新开
       * 第二条模型接入面）。modelId 优先读专用的可选部署配置，再复用同一 provider
       * 已显式配置的通用 `KERNEL_MODEL_ID`；两处都为空才表示部署没打开这条能力，
       * `trial-run-skill.ts` 在调用时诚实报 `MODEL_UNAVAILABLE`，
       * 不在这里让整个进程启动失败（那会把「一个能力没配」变成「全组织 API 起不来」）。
       */
      provide: SKILL_TRIALRUN_MODEL_ID,
      useFactory: () => readSkillTrialRunModelConfig(),
    },
    /**
     * 人类反馈（2026-08-17，两次）：devapp 上试跑报 `MODEL_UNAVAILABLE`——见
     * `application/skill/trial-run-skill.ts` 与 `PgOrgAgentModelReader` 的头注。
     * 自愈式回退：`SkillTrialRunController` 优先用这个组织已发布 agent 正在用的模型，
     * 没有已发布 agent 才退回上面那条 `SKILL_TRIALRUN_MODEL_ID` 静态配置。
     *
     * ⚠ 第二个构造参数是"借用"的边界——只信任 `RoutingModelCallPort` 那个通用
     *   provider（与上面 `MODEL_CALL_PORT` 注册表里 `chatConfig.provider` **同一次**
     *   `readModelProviderConfig()` 调用，不重新读一次造成两次读值可能不同步），
     *   `deep-agent`/`deep-research`/`bailian-image` 都不在这条回退的借用范围内。
     */
    {
      provide: ORG_AGENT_MODEL_READER,
      useFactory: (db: DatabasePort) =>
        new PgOrgAgentModelReader(db, readModelProviderConfig().provider),
      inject: [DATABASE_PORT],
    },
    /**
     * F962（design-delta `skill-sandbox-execution`）—— 试跑接真执行的三个 provider。
     *
     * ⚠ 沙箱地址**没有内建默认值**：两个 env 都不给 ⇒ `HttpSkillSandbox` 在**调用时**
     *   抛 `SANDBOX_UNAVAILABLE`，而不是在 boot 时崩溃，也不是静默降级成"假装执行成功"。
     *   与上面 `SKILL_TRIALRUN_MODEL_ID` 空串的处理同一条纪律：一个能力没配，不该让
     *   全组织 API 起不来；但也绝不能让它看起来像配好了。
     *
     * · `KERNEL_SKILL_SANDBOX_SOCKET`   生产形态（容器 `network: none` + 共享 volume 上的 UDS）
     * · `KERNEL_SKILL_SANDBOX_BASE_URL` 本地开发与 loopback 替身（TCP 回环）
     */
    {
      provide: SKILL_SANDBOX_PORT,
      // 地址判定的唯一事实源是 `configuredSkillSandboxAddress()`（见那个函数的头注）：
      // 没配 ⇒ 传空配置，`HttpSkillSandbox` 在**调用时**如实抛 `SANDBOX_UNAVAILABLE`。
      useFactory: () => new HttpSkillSandbox(configuredSkillSandboxAddress() ?? {}),
    },
    {
      provide: SKILL_TRIAL_RUN_STORE,
      useFactory: (db: DatabasePort) => new PgSkillTrialRunStore(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SKILL_TRIAL_RUN_EXECUTOR,
      useFactory: (
        store: SkillTrialRunStore,
        runs: AgentRunStore,
        model: ModelCallPort,
        sandbox: SkillSandboxPort,
        objects: ObjectStore,
        orgAgentModel: OrgAgentModelReader,
        logger: LoggerPort,
        projectSources: CurrentProjectSourceBytes,
      ) => {
        const trialRunModel = readSkillTrialRunModelConfig();
        return new SkillTrialRunExecutor(
          {
            store,
            runs,
            model,
            sandbox,
            objects,
            orgAgentModel,
            projectSources,
            // 部署配置兜底，与 SKILL_TRIALRUN_MODEL_ID 同源同值；组织里有已发布 agent 时
            // 由 orgAgentModel 覆盖（自愈式回退，见 trial-run-skill.ts 头注）。
            modelProvider: trialRunModel.provider,
            modelId: trialRunModel.modelId,
          },
          logger,
          process.env.KERNEL_SKILL_TRIALRUN_AUTOSTART !== "0",
        );
      },
      inject: [
        SKILL_TRIAL_RUN_STORE,
        AGENT_RUN_STORE,
        MODEL_CALL_PORT,
        SKILL_SANDBOX_PORT,
        OBJECT_STORE,
        ORG_AGENT_MODEL_READER,
        LOGGER_PORT,
        PROJECT_SOURCE_BYTES,
      ],
    },
    {
      provide: AGENT_RUN_EXECUTOR,
      // #741: `KERNEL_TOOL_CALLING_ENABLED` retired along with the TS tool loop it gated
      // (see `execute-run.ts`'s own header) -- `AgentRunExecutor` no longer takes that
      // fourth argument at all.
      // F155：L3 文件式检索在这里注入——`ExecuteAgentRunDeps.files` 是可选的，所以
      // 「生产 run 到底有没有 L3」由这一行、而不是由某个运行期开关决定（同 `usage` 的先例）。
      // F157：可审计上下文快照同一条先例——生产合成必定注入 `PgAgentRunContextSnapshot`。
      // F190：工具调用轨迹跨 run 回喂上下文同一条先例——生产合成必定注入 `PgToolTraceContext`。
      // issue #1493：canvas 模板指引同一条先例——`createCanvasTemplateGuidancePort` 用与
      // `CanvasTemplateController` 完全相同的三个依赖（identity/templates/ids）组装，不新开
      // 第二条查询路径（见 `canvas-template-guidance.ts` 文件头）。没有独立缓存 provider：
      // 每次 run 都现查一次这张表，见该文件对「为什么不加缓存」的解释。
      // P2（#1561）：推理侧图像通道同一条先例——生产合成必定注入 `PgRunImageInput`，
      // 所以「这个部署的模型能不能看到用户传的图」由这一行决定，不是运行期的偶然。
      // 它复用既有的 OBJECT_STORE（附件字节本来就存在那里），不新起一套存储绑定。
      useFactory: (
        runs: AgentRunStore, model: ModelCallPort, logger: LoggerPort, usage: TokenUsageMeterPort,
        db: DatabasePort, identity: IdentityRepository, templates: CanvasTemplateRepository,
        decisions: DecisionIdFactory, store: ObjectStore, sandbox: SkillSandboxPort,
        events: RunEventBusPort, toolPermissionGrants: ToolPermissionGrantStore,
        interjections: InterjectionStore, artifactContinuations: ArtifactContinuationReader, nativeSessions: NativeSessionOwner | null, nativeOutputs: NativeOutputStaging | null,
        carryOver: InterjectionCarryOverDelivery,
        firstValue: FirstValueRecorder,
        embeddings: EmbeddingPort | null,
        workflows: WorkflowRuntimeService,
        aiWiring: AiQuotaRuntimeWiring|null,
        aidtContexts: AidtRunContextExecutionPort,
      ) =>
        new AgentRunExecutor(
          runs, model, logger, process.env.KERNEL_AGENT_RUN_AUTOSTART !== "0", usage,
          new PgFileRetrieval(db), new PgAgentRunContextSnapshot(db), new PgToolTraceContext(db),
          createCanvasTemplateGuidancePort({ identity, templates, ids: decisions }),
          new PgRunImageInput(db, store),
          // #1624：chat 里挂了 skill 之后模型写的脚本真的在沙箱里跑。同一条既有先例——
          // 「这个部署的 chat 能不能真的产出文件」由这一行决定，不是运行期的偶然。
          // 复用**同一个** SKILL_SANDBOX_PORT（试跑那条链已经在用它），不起第二套沙箱绑定；
          // 产物字节复用既有 OBJECT_STORE（附件字节本来就存在那里）。
          //
          // ⚠ #1652：**没配沙箱地址就不注入**。`SKILL_SANDBOX_PORT` 这个 provider 永远存在
          //   （试跑那条链需要它在调用时诚实报 `SANDBOX_UNAVAILABLE`），所以这里若无条件
          //   把它传下去，`execute-run.ts` 的 `deps.sandbox && ...` 就恒真——于是没接沙箱的
          //   部署里 system prompt 照旧多出执行协议、模型照旧吐 `run_script` 块、上层照旧去
          //   执行，最后给用户一条本来好好的回复追加上 `SANDBOX_UNAVAILABLE` 失败横幅。
          //   这不是推测：`tests/chat/chat-skill-sandbox-unconfigured-no-regression.test.ts`
          //   在这一行加上之前实测就是那个样子。
          configuredSkillSandboxAddress() === null ? undefined : sandbox,
          store,
          // F975 (plan-control 契约束, UC-12)：与上面每一个同一条既有先例——生产合成必定
          // 注入，"这次 run 会不会带上计划送达" 因此是合成期的选择，不是运行期的偶然。
          new PgPlanLedgerRepository(db),
          // 2026-08-30：`reclaimStaleRunning` 阈值，同上面 `KERNEL_AGENT_RUN_AUTOSTART`
          // 一样直接在合成点读 env（不新开一条 config 读法）。未设置/非法数字/非正数
          // 时落回 `AgentRunExecutor` 自己声明的默认值（其构造签名的默认参数），不是
          // 在这里再定义第二份"20 分钟"——`??`/`||` 都拿不到"这个 undefined 是不是要
          // 触发默认参数"的正确语义，所以用一个真正的三元式挑出非法值直接传 undefined。
          (() => {
            const raw = Number(process.env.KERNEL_AGENT_RUN_STALE_RUNNING_MS);
            return Number.isFinite(raw) && raw > 0 ? raw : undefined;
          })(),
          // Phase 14 F03 -- 与 WS 网关（`main.ts` `attachStreamingSurfaces`）共享的同一个
          // `RUN_EVENT_BUS` 单例，见该 provider 自己的注册注释。
          events,
          // issue #2767 -- F06 三档授权存储此前从未注入到这里（见 `AgentRunExecutor`
          // 构造函数该参数自己的完整取证）。与 `CopilotkitAguiController` 共用
          // `TOOL_PERMISSION_GRANT_STORE` 这同一个单例，不各自新开一份。
          toolPermissionGrants, interjections, artifactContinuations,
          nativeSessions ?? undefined,
          nativeOutputs ?? undefined, process.env.KERNEL_NATIVE_RUNTIME === "1",
          // issue #3405：未采纳的插话带入下一轮的投递口。同上面每一个一样是「生产合成
          // 必定注入」——「这个部署会不会把用户补的那句话真的送出去」由这一行决定，
          // 不是运行期的偶然。
          carryOver,
          // Phase 18 F08：会话知识召回（uc-18-2），同上面每一个一样由合成期决定。
          // S9（#4366）：向量通道用部署已有的 EMBEDDING_PORT（F10 检索同一个）；没配置 ⇒ null，通道未启用。
          new PgKnowledgeRecall(db, embeddings,true),
          // Phase 18 F17：对话里「记住 / 忘掉」只开确认卡（uc-18-6 A / B），同上。
          new PgMemoryCard(db),
          // E3：回答引用写进 `chat_citations`（走既有 PgChatRepository 的租户内写口）+ 价值时刻。
          { citations: new PgChatRepository(db), firstValue },
          // #4361：「我改主意了，改成 Y」这一轮确定地走 R8 的改口取代——同抽取任务用的三个端口（执行器 / 取代 / 自动记入）。
          { store: new PgOntologyStore(db), conflicts: new PgKgConflict(db), autoCopy: new PgKgAutoCopy(db), newId: newKgId },
          // AG05：Agent 经 `start_workflow` 发起 Workflow 走的就是 WF03 的同一个运行时单例（start 准入全在 runStartCore）。
          workflows,
          // AG07：Agent 经 `request_handoff` 请求转交——登记待发起人确认的 handoff 行（与 HTTP 面同一个存储实现）。
          new PgAgentHandoffStore(db),
          aiWiring?.run, aidtContexts,
        ),
      inject: [
        AGENT_RUN_STORE, MODEL_CALL_PORT, LOGGER_PORT, TOKEN_USAGE_METER, DATABASE_PORT,
        IDENTITY_REPOSITORY, CANVAS_TEMPLATE_REPOSITORY, DECISION_ID_FACTORY, OBJECT_STORE,
        SKILL_SANDBOX_PORT, RUN_EVENT_BUS, TOOL_PERMISSION_GRANT_STORE,
        INTERJECTION_STORE, ARTIFACT_CONTINUATION_READER, NATIVE_SESSION_OWNER, NATIVE_OUTPUT_STAGING,
        INTERJECTION_CARRY_OVER_DELIVERY, FIRST_VALUE_RECORDER, EMBEDDING_PORT, WORKFLOW_RUNTIME_SERVICE, AI_QUOTA_RUNTIME_WIRING, AIDT_RUN_CONTEXT_EXECUTION,
      ],
    },
    // issue #3405 —— 带入投递的唯一实现。走 chat 受理的唯一入口 `acceptHumanMessage`，
    // 不新开第二条 run 创建路径（见 `interjection-carry-over.ts` 头注）。
    { provide: INTERJECTION_CARRY_OVER_DELIVERY, useClass: AcceptMessageCarryOverDelivery },
    // F159. 计量的唯一写入实现。挂在执行器上而不是 provider 上：provider 只知道
    // 「这次返回了多少 token」，不知道这次调用属于哪个组织的哪个人——那是 run 才有的事实。
    ...MODEL_TESTBENCH_PROVIDERS,
    {provide:AI_QUOTA_RUNTIME_CONFIGURATION,useValue:null},
    {provide:ORG_CORE_MODEL_AVAILABILITY,useFactory:(db:DatabasePort,configuration:AiQuotaRuntimeConfiguration|null,model:ModelCallPort)=>new VerifiedOrgCoreModelAvailability(db,configuration,model),inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_CONFIGURATION,MODEL_CALL_PORT]},
    {provide:ORG_CORE_MODEL_CANDIDATE_READER,useExisting:ORG_CORE_MODEL_AVAILABILITY},
    {provide:CORE_MODEL_RUNTIME_GUARD,useFactory:(db:DatabasePort,availability:OrgCoreModelAvailability)=>createCoreModelRuntimeGuard(db,availability),inject:[DATABASE_PORT,ORG_CORE_MODEL_AVAILABILITY]},
    {provide:ORG_CORE_MODEL_REPOSITORY,useFactory:(db:DatabasePort,availability:OrgCoreModelAvailability)=>new PgOrgCoreModelRepository(db,availability,scoped=>new PgIdentityRepository(scoped)),inject:[DATABASE_PORT,ORG_CORE_MODEL_AVAILABILITY]},
    {provide:AI_NATIVE_POLICY_PROVIDERS,useFactory:(configuration:AiQuotaRuntimeConfiguration|null)=>
      [...new Set((configuration?.nativeBounds??[]).map(bound=>bound.modelProvider))],inject:[AI_QUOTA_RUNTIME_CONFIGURATION]},
    // Native admission owns no ModelCallPort: image/ASR providers may depend on this factory safely.
    {provide:NATIVE_AI_QUOTA_RUNTIME_WIRING,
      useFactory:(configuration:AiQuotaRuntimeConfiguration|null,db:DatabasePort,usage:TokenUsageMeterPort,policies:RetentionPolicyRepository,ids:RecordingIdGenerator)=>
        createNativeQuotaWiring(process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1",configuration?.nativeBounds?{nativeBounds:configuration.nativeBounds}:null,
          {db,usage,asrRepositories:scoped=>({identities:new PgIdentityRepository(scoped),recording:new PgRecordingUnitOfWork(scoped,policies,ids)})}),
      inject:[AI_QUOTA_RUNTIME_CONFIGURATION,DATABASE_PORT,TOKEN_USAGE_METER,RETENTION_POLICY_REPOSITORY,RECORDING_ID_GENERATOR]},
    {provide:AI_QUOTA_RUNTIME_WIRING,useFactory:(configuration:AiQuotaRuntimeConfiguration|null,db:DatabasePort,identity:IdentityRepository,pool:ModelPoolRepository,model:ModelCallPort,usage:TokenUsageMeterPort,coreModels:OrgCoreModelAvailability)=>
      createAiQuotaRuntimeWiring(process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1",configuration,{db,identity,pool,model,usage,coreModels}),
      inject:[AI_QUOTA_RUNTIME_CONFIGURATION,DATABASE_PORT,IDENTITY_REPOSITORY,MODEL_POOL_REPOSITORY,MODEL_CALL_PORT,TOKEN_USAGE_METER,ORG_CORE_MODEL_AVAILABILITY]},
    {provide:AUXILIARY_MODEL_ACCOUNTING,useFactory:(db:DatabasePort)=>new PgAuxiliaryModelAccounting(db),inject:[DATABASE_PORT]},
    {provide:RUNTIME_MODEL_USAGE,useFactory:(db:DatabasePort,usage:TokenUsageMeterPort,wiring:AiQuotaRuntimeWiring|null,guard:CoreModelRuntimeGuard)=>new PgRuntimeModelUsageRepository(db,usage,new PgAiAdmissionRepository(db),wiring?.runtime,guard),inject:[DATABASE_PORT,TOKEN_USAGE_METER,AI_QUOTA_RUNTIME_WIRING,CORE_MODEL_RUNTIME_GUARD]},
    {
      provide: TOKEN_USAGE_METER,
      useFactory: (db: DatabasePort) => creditUsageMeter(db),
      inject: [DATABASE_PORT],
    },
    // issue #2767 -- F06 三档授权存储的单一实例，`AgentRunExecutor`（执行循环的
    // `hasGrant` 查询）与 `CopilotkitAguiController`（`decideToolPermission` 的
    // once/forever 写入）共用同一个，不各自 `new` 一份。
    {
      provide: CHILD_RUN_CANCELLER,
      // 执行器可选注入：父 run 取消后立刻 kick 一次，让子任务的停远端+对账在本次请求之后
      // 就跑起来，而不是等下一次碰巧发生的 tick（见 PgChildRunCanceller 头注）。
      useFactory: (db: DatabasePort, executor: SubtaskRunExecutor | null) => new PgChildRunCanceller(db, executor ?? undefined),
      inject: [DATABASE_PORT, { token: SUBTASK_RUN_EXECUTOR, optional: true }],
    },
    {
      provide: STANDARD_WEB_SERVICE,
      useFactory: createStandardWebService,
    },
    {
      provide: STANDARD_BROWSER_SERVICE,
      useFactory: (owner: NativeSessionOwner | null, authority: ToolExecutionAuthority, db: DatabasePort) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        const endpoint = process.env.WORKSPACEX_BROWSER_MCP_ENDPOINT;
        return owner && socketPath && endpoint ? new PlaywrightMcpBrowserAdapter(
          owner, bound => createNativeDraftSession({socketPath,...bound}), authority,
          new PgBrowserExecutionReceipts(db), new PublicBrowserNetworkPolicy(),
          new RemotePlaywrightMcpSessionFactory(endpoint),
        ) : null;
      },
      inject: [NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, DATABASE_PORT],
    },
    {
      provide: SKILL_DRAFT_SERVICE,
      useFactory: (owner: NativeSessionOwner | null, authority: ToolExecutionAuthority, objects: ObjectStore) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        return owner && socketPath ? new DefaultSkillDraftService(owner,
          bound => createNativeDraftSession({socketPath,...bound}), authority, objects) : null;
      },
      inject: [NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, OBJECT_STORE],
    },
    {
      provide: SKILL_ARTIFACT_IMPORT_DEPS,
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, objects: ObjectStore) =>
        ({artifacts:new PgArtifactStore(db),repo,ids,chat,objects,identities:repo,imports:new PgSkillStarterImportRepository(db)}),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, OBJECT_STORE],
    },
    {provide:MCP_EXECUTION_TRANSPORT,useFactory:()=>createHttpMcpExecution()},
    { provide: McpCredentialExecutionBroker, useFactory: mcpCredentialBrokerFromEnv },
    {
      provide: MCP_EXECUTION_SNAPSHOT,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, broker: McpCredentialExecutionBroker | null, execute:McpExecutionCall) =>
        createMcpExecutionSnapshot(db,authority,{repo,ids,chat},execute,broker ?? undefined),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, McpCredentialExecutionBroker, MCP_EXECUTION_TRANSPORT],
    },
    {
      provide: STANDARD_AUDIO_SERVICE,
      useFactory: (db: DatabasePort, owner: NativeSessionOwner | null, authority: ToolExecutionAuthority,
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, objects: ObjectStore, provider: AsrProviderPort) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        if (!owner || !socketPath || !provider.isConfigured() || !provider.modelRef) return null;
        return new DefaultStandardAudioService(owner, new PgNativeRunInputs(db, objects, {repo, ids, chat}),
          bound => ({...createNativeDraftSession({socketPath, ...bound}), execute: createNativeDocumentSession({socketPath, ...bound}).execute}),
          authority, repo, objects, provider,true);
      },
      inject: [DATABASE_PORT, NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY,
        DECISION_ID_FACTORY, CHAT_REPOSITORY, OBJECT_STORE, ASR_PROVIDER],
    },
    {
      provide: STANDARD_IMAGE_SERVICE,
      useFactory: (db: DatabasePort, owner: NativeSessionOwner | null, authority: ToolExecutionAuthority,
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, objects: ObjectStore,nativeWiring:NativeQuotaWiring|null) => {
        const requestAccounting=true;
        const socketPath=process.env.NATIVE_SESSION_SOCKET, selected=selectImageProvider(process.env,requestAccounting?new PgImageRequestAccounting(db):undefined,nativeWiring?.image??new PgCreditImageAdmission(db));
        if (!owner || !socketPath || !selected) return null;
        return new DefaultStandardImageService(owner,new PgNativeRunInputs(db,objects,{repo,ids,chat}),
          bound => ({...createNativeDraftSession({socketPath,...bound}),execute:createNativeDocumentSession({socketPath,...bound}).execute}),
          authority,repo,objects,selected.provider,createGeneratedImageDownloader(),requestAccounting||process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1");
      },
      inject: [DATABASE_PORT,NATIVE_SESSION_OWNER,TOOL_EXECUTION_AUTHORITY,IDENTITY_REPOSITORY,
        DECISION_ID_FACTORY,CHAT_REPOSITORY,OBJECT_STORE,NATIVE_AI_QUOTA_RUNTIME_WIRING],
    },
    { provide: NATIVE_FILE_DELEGATION, useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, objects: ObjectStore, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) => new NativeFileDelegationProof(db, authority, new PgNativeRunInputs(db, objects, {repo, ids, chat})), inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, OBJECT_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY] },
    { provide: PgScheduleNotifications, useFactory: (db: DatabasePort, repo: IdentityRepository) => new PgScheduleNotifications(db, repo), inject: [DATABASE_PORT, IDENTITY_REPOSITORY] },
    { provide: SCHEDULED_RUN_NOTIFIER, useExisting: PgScheduleNotifications },
    { provide: SCHEDULE_NOTIFICATIONS, useExisting: PgScheduleNotifications },
    {
      provide: STANDARD_SCHEDULE,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository,
        ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort, model: ModelCallPort, titleModel: ThreadTitleModelConfig,
        logger: LoggerPort, workflows: WorkflowRuntimeService, notifier?: ScheduledRunNotifier) => {
        if (process.env.KERNEL_STANDARD_SCHEDULER !== "1") return null;
        const provider = new PgBossScheduler(db, code => logger.error(code, {traceId:randomUUID(),err:code}));
        const gateway = new ScheduledChatRunGateway({repo,ids,chat,commands,publishedAgents,threadMounts,enabledSkills,
          model,titleModel,log: () => logger.error("schedule_chat_failed", {traceId:randomUUID(),err:"schedule_chat_failed"})},
          orgId => executor.kick(orgId));
        const pgStandardSchedule = new PgStandardSchedule({db,authority,visibility:{repo,ids,chat,runs},provider,gateway,notifier});
        // WF06「pg-boss 泛化」：{kind:'workflow',triggerId} 唤醒 Workflow 定时触发器；其余（原
        // agent-run `{orgId,scheduleId}`）payload 原样交给既有 handler，行为不变（兼容）。
        const deliver = createGeneralizedScheduleHandler<ScheduleWake>(
          (job) => pgStandardSchedule.deliver(job),
          (job) => workflows.deliverScheduledTrigger(job),
        );
        return new StandardScheduleRuntime(provider, { invoke: (...args) => pgStandardSchedule.invoke(...args), deliver });
      },
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY,
        CHAT_REPOSITORY, AGENT_RUN_STORE, CHAT_MESSAGE_COMMAND_REPOSITORY, PUBLISHED_AGENT_READER,
        THREAD_MOUNTED_SKILL_READER, ENABLED_SKILL_VERSION_READER, AGENT_RUN_EXECUTOR,
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT, WORKFLOW_RUNTIME_SERVICE,
        {token:SCHEDULED_RUN_NOTIFIER,optional:true}],
    },
    {
      provide: STANDARD_SQL_SOURCE,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) =>
        new PgStandardSqlSource(db, authority, { repo, ids, chat }),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY],
    },
    {
      provide: SUBTASK_CONTEXT_RESOLVER,
      useFactory: (runs: AgentRunStore, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, knowledge: StandardContextService) =>
        new StandardSubtaskContextResolver(runs, { repo, ids, chat }, knowledge),
      inject: [AGENT_RUN_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, STANDARD_CONTEXT_SERVICE],
    },
    {
      provide: STANDARD_SUBTASK_SERVICE,
      useFactory: (owner: NativeSessionOwner | null, authority: ToolExecutionAuthority, sources: StandardSubtaskContextResolver, store: PgSubtaskRunStore, executor: SubtaskRunExecutor) =>
        owner ? new DefaultStandardSubtaskService(owner, authority, sources, store, executor) : null,
      inject: [NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, SUBTASK_CONTEXT_RESOLVER, SUBTASK_RUN_STORE, SUBTASK_RUN_EXECUTOR],
    },
    {
      provide: STANDARD_DOCUMENT_SERVICE,
      useFactory: (db: DatabasePort, objects: ObjectStore, owner: NativeSessionOwner | null, authority: ToolExecutionAuthority,
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        if (!owner || !socketPath) return { parse: async () => { throw new Error("document_parse_unavailable"); } };
        return new DefaultStandardDocumentService(owner, new PgNativeRunInputs(db,objects,{repo,ids,chat}),
          bound => createNativeDocumentSession({socketPath,...bound}), authority);
      },
      inject: [DATABASE_PORT, OBJECT_STORE, NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY],
    },
    {
      provide: STANDARD_CANVAS_SERVICE,
      useFactory: (instances: CanvasInstanceRepository, repo: IdentityRepository, ids: DecisionIdFactory) =>
        new StandardCanvasService({ instances, auth: { repo, ids } }),
      inject: [CANVAS_INSTANCE_REPOSITORY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY],
    },
    {
      provide: STANDARD_CONTEXT_SERVICE,
      useFactory: (db: DatabasePort, objects: ObjectStore, identity: IdentityRepository, decisions: DecisionIdFactory,
        chat: ChatRepository, lists: ProjectListRepository, overview: ProjectOverviewRepository,
        bindings: BindingDeps["bindings"], artifacts: BindingDeps["artifacts"], ids: BindingDeps["ids"], provenance: BindingDeps["provenance"], embeddings: EmbeddingPort | null, rerank: RerankPort | null, tasks: TaskRepository, processInspector: ProcessInputInspector, store: SkillTrialRunStore, runs: AgentRunStore, scenarioPolicy?: SyntheticTrialProject) => {
        const auth = { repo: identity, ids: decisions };
        const index = new PgOrganizationKnowledgeIndex(db, auth);
        const sources = new PgProjectSourceReader(db, objects);
        return new StandardContextService({ repo: lists, identity },
          { repo: overview, auth, binding: { bindings, artifacts, auth, ids, provenance } },
          new OrganizationContextSource(index, auth,
            new StandardContextSource(new PgFileRetrieval(db), objects, { ...auth, chat }),
            new OrganizationHybridRetrieval(index, auth, embeddings && rerank ? { retriever: new PgSegmentRetriever(db), embeddings, rerank } : undefined)), { db, tasks, identity }, processInspector, sources, { sources, store, runs, objects, authorityReader: new PgParentRunControlReader(db), scenarioPolicy });
      },
      inject: [DATABASE_PORT, OBJECT_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY,
        PROJECT_LIST_REPOSITORY, PROJECT_OVERVIEW_REPOSITORY, BINDING_REPOSITORY, ARTIFACT_REPOSITORY, ID_FACTORY, PROVENANCE_WRITER, EMBEDDING_PORT, RERANK_PORT, TASK_REPOSITORY, PROCESS_INPUT_INSPECTOR, SKILL_TRIAL_RUN_STORE, AGENT_RUN_STORE, { token: SYNTHETIC_TRIAL_PROJECT, optional: true }],
    },
    {
      provide: STANDARD_MEMORY_PROOF,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) =>
        new PgStandardMemoryProof(db, authority, { repo, ids, chat }),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY],
    },
    {
      // issue #4344：agent 的记忆工具 `wx_remember` = 在这一轮上开 F17 的「记住」确认卡（同一个 MEMORY_CARD_PORT）。
      provide: STANDARD_REMEMBER,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, cards: MemoryCardPort, runs: AgentRunStore) =>
        new PgStandardRemember(db, authority, { repo, ids, chat }, cards, runs),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, MEMORY_CARD_PORT, AGENT_RUN_STORE],
    },
    {
      provide: NATIVE_OUTPUT_STAGING,
      useFactory: (db: DatabasePort, owner: NativeSessionOwner | null, objects: ObjectStore, authority: ToolExecutionAuthority) => {
        if (!owner) return null;
        const socketPath = process.env.NATIVE_SESSION_SOCKET!;
        return new PgNativeOutputStaging(db, owner, objects, authority,
          resolved => createNativeSessionFiles({ socketPath, sessionId: resolved.sessionId, token: resolved.token }));
      },
      inject: [DATABASE_PORT, NATIVE_SESSION_OWNER, OBJECT_STORE, TOOL_EXECUTION_AUTHORITY],
    },
    {
      provide: NATIVE_SESSION_OWNER,
      useFactory: (db: DatabasePort, objects: ObjectStore, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, mcp: McpExecutionSnapshot, agentArtifacts: AgentArtifactDeliverySource,
        attachments: AttachmentCommandRepository, trials: SkillTrialRunStore) => {
        const socket=process.env.NATIVE_SESSION_SOCKET, key=process.env.NATIVE_SESSION_BINDING_KEY;
        if (process.env.KERNEL_NATIVE_RUNTIME === "1" && (!socket || !key)) throw new Error("native_runtime_configuration_missing");
        // #3033：native 准入开着，就必须有 API→Deep Agent 的回调地址。它在 provider 配置里
        // 是可选的（`subtaskCallbackBaseUrl?`），所以此前 5c 放行、到运行时 `runControlConfig`
        // 才发现 `supportsLiveInterjections()` 为 false——每条 chat 瞬间 MODEL_CALL_FAILED，
        // 0 秒 0 工具。在 DI 层抛，且措辞用 verify-required-env.ts 的 EXTRACTORS 认得的形状
        // （`missing env var X`），让 5c 在重启前点名它，而不是让用户在聊天框里发现。
        if (process.env.KERNEL_NATIVE_RUNTIME === "1" && !(process.env.KERNEL_SUBTASK_CALLBACK_BASE_URL ?? "").trim()) throw new Error("missing env var KERNEL_SUBTASK_CALLBACK_BASE_URL");
        return socket && key ? new PgNativeSessionOwner(db,new PgParentRunControlReader(db),createNativeSessionTransport(socket),key,new PgNativeRunInputs(db,objects,{repo,ids,chat},agentArtifacts),mcp,
          { attachments:{repo,ids,chat,attachments,store:objects},trials,objects }) : null;
      },
      inject: [DATABASE_PORT, OBJECT_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, MCP_EXECUTION_SNAPSHOT, AGENT_ARTIFACT_DELIVERY_SOURCE, CHAT_ATTACHMENT_COMMAND_REPOSITORY, SKILL_TRIAL_RUN_STORE],
    },
    {
      provide: PARENT_RUN_CONTROL,
      useFactory: (db: DatabasePort, children?: ChildRunCanceller) => new ParentRunControl(new PgParentRunControlReader(db), children),
      inject: [DATABASE_PORT, { token: CHILD_RUN_CANCELLER, optional: true }],
    },
    {
      provide: TOOL_EXECUTION_AUTHORITY,
      useFactory: (db: DatabasePort, runs: AgentRunStore, grants: ToolPermissionGrantStore) =>
        new ToolExecutionAuthority(new PgParentRunControlReader(db), runs, grants, input => new PgReportFileJobStore(db).artifactPolicyForRun(input)),
      inject: [DATABASE_PORT, AGENT_RUN_STORE, TOOL_PERMISSION_GRANT_STORE],
    },
    {
      provide: TOOL_PERMISSION_GRANT_STORE,
      useFactory: (db: DatabasePort) => new PgToolPermissionGrantRepository(db),
      inject: [DATABASE_PORT],
    },
    // F115. 独立的仓储实现，不塞进 PgChatRepository——预设/下发/实例是三张新表，
    // 与线程/消息的读写路径没有共享逻辑，合并只会让一个文件同时长两组不相关的方法。
    {
      provide: CHAT_PRESET_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgChatPresetRepository(db),
      inject: [DATABASE_PORT],
    },
    // F114. 落地记录只记指针 + 判定结果，字节与版本血缘仍全部在 phase-00 artifact——
    // 见 `chat_artifact_landings` 迁移文件头。
    {
      provide: ARTIFACT_LANDING_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactLandingRepository(db),
      inject: [DATABASE_PORT],
    },
    // F112. 批准卡的模型/单价数据窄读 F48 的 `models` 表——见该 provider 实现文件头。
    {
      provide: APPROVAL_MODEL_REGISTRY_READER,
      useFactory: (db: DatabasePort) => new PgApprovalModelRegistryReader(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ORG_LIFECYCLE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgLifecycleRepository(db),
      inject: [DATABASE_PORT],
    },
    // F80. ⚠ 没有 `INTERVIEW_WRITE_*` 之类的 provider：F80 只建范围与可见性两条读路径，
    // 新建向导是 F84。给一个还不存在的能力留个绑定，
    // 会让下一个接界面的人以为它已经在跑了。
    {
      provide: INTERVIEW_SCOPE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewScopeRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: DIGITAL_INTERVIEW_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDigitalInterviewRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: INTERVIEW_MARKDOWN_READER,
      useFactory: (db: DatabasePort) => new PgInterviewMarkdownReader(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SURVEY_MARKDOWN_GENERATOR,
      useFactory:(model:ModelCallPort)=>{
        const provider=readModelProviderConfig().provider;
        const modelId=(process.env.KERNEL_SURVEY_MODEL_ID??process.env.KERNEL_DEFAULT_AGENT_MODEL_ID??process.env.KERNEL_MODEL_ID??'').trim();
        return {generate:(input:Parameters<typeof generateSurveyMarkdownProposal>[1])=>generateSurveyMarkdownProposal({model,provider,modelId},input)};
      },
      inject:[MODEL_CALL_PORT],
    },
    {
      provide: INTERVIEW_MARKDOWN_GENERATOR,
      useFactory: (
        repo: import("./application/interview/digital-interview-ports").DigitalInterviewRepository,
        scope: import("./application/interview/ports").InterviewScopeRepository,
        decisions: import("./application/identity/ports").DecisionIdFactory,
        reader: import("./application/interview/read-interview-markdown").InterviewMarkdownReader,
        model: ModelCallPort,
        debugTrace: import("./application/ports/debug-trace.port").DebugTracePort,
        packs: import("./application/skill-import/ports").SkillStarterPackSource,
      ) => {
        const config = readDigitalInterviewModelConfig();
        const deps = { repo, scope, decisions, reader, model, debugTrace, modelProvider: config.provider, modelId: config.modelId, reportSkill: () => loadInterviewReportSkill(packs) };
        return { generate: (input: import("./application/interview/generate-interview-markdown").GenerateMarkdownInput) =>
          input.step === "report" ? generateProfessionalInterviewReport(deps, input) : generateInterviewMarkdown(deps, input),
          previewVirtualExpert: (input: Parameters<typeof previewVirtualExpertMarkdown>[1]) => previewVirtualExpertMarkdown(deps, input) };
      },
      inject: [DIGITAL_INTERVIEW_REPOSITORY, INTERVIEW_SCOPE_REPOSITORY, DECISION_ID_FACTORY, INTERVIEW_MARKDOWN_READER, MODEL_CALL_PORT, DEBUG_TRACE_PORT, SKILL_STARTER_PACK_SOURCE],
    },
    {
      provide: INTERVIEW_MARKDOWN_EXECUTION,
      useFactory: (
        db: DatabasePort,
        repo: import("./application/interview/digital-interview-ports").DigitalInterviewRepository,
        scope: import("./application/interview/ports").InterviewScopeRepository,
        decisions: import("./application/identity/ports").DecisionIdFactory,
        reader: import("./application/interview/read-interview-markdown").InterviewMarkdownReader,
        model: ModelCallPort,
      ) => {
        const config=readDigitalInterviewModelConfig();
        const store=new PgInterviewMarkdownExecutionStore(db);
        return {execute:(input:MarkdownExecutionInput)=>executeInterviewMarkdown({repo,scope,decisions,reader,store,model,modelProvider:config.provider,modelId:config.modelId},input)};
      },
      inject: [DATABASE_PORT,DIGITAL_INTERVIEW_REPOSITORY,INTERVIEW_SCOPE_REPOSITORY,DECISION_ID_FACTORY,INTERVIEW_MARKDOWN_READER,MODEL_CALL_PORT],
    },
    {
      provide: DIGITAL_INTERVIEW_EFFECTS,
      useFactory: (
        db: DatabasePort,
        ids: import("./application/artifact/ports").IdFactory,
        repo: import("./application/interview/digital-interview-ports").DigitalInterviewRepository,
        model: ModelCallPort,
      ) => {
        const config = readDigitalInterviewModelConfig();
        return new PgDigitalInterviewEffects(db, ids, repo, model, config.provider, config.modelId);
      },
      inject: [DATABASE_PORT, ID_FACTORY, DIGITAL_INTERVIEW_REPOSITORY, MODEL_CALL_PORT],
    },
    {
      provide: DIGITAL_INTERVIEW_RUNTIME,
      useFactory: (
        effects: DigitalInterviewEffects,
        repo: import("./application/interview/digital-interview-ports").DigitalInterviewRepository,
        scope: import("./application/interview/ports").InterviewScopeRepository,
        decisions: import("./application/identity/ports").DecisionIdFactory,
        ids: import("./application/artifact/ports").IdFactory,
        model: ModelCallPort,
      ) => new LangGraphDigitalInterviewRuntime({
        effects,
        checkpointer: createDigitalInterviewCheckpointer(appConfig()),
        repo,
        scope,
        decisions,
        ids,
        model,
        skillModelProvider: readDigitalInterviewModelConfig().provider,
        skillModelId: readDigitalInterviewModelConfig().modelId,
      }),
      inject: [
        DIGITAL_INTERVIEW_EFFECTS,
        DIGITAL_INTERVIEW_REPOSITORY,
        INTERVIEW_SCOPE_REPOSITORY,
        DECISION_ID_FACTORY,
        ID_FACTORY,
        MODEL_CALL_PORT,
      ],
    },
    {
      provide: DIGITAL_EXPERT_CONTEXT_API,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        new ContextApiDigitalExpertMaterialReader(db, identities),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
    // F01 (phase-06): 洞察写路径。QUOTE_REPOSITORY / INSIGHT_REPOSITORY 是真实持久化；
    // INSIGHT_CONTEXT_API 复用 Context Pack 既有授权 API（同 DIGITAL_EXPERT_CONTEXT_API
    // 一样的适配形状）；INSIGHT_CANDIDATE_STORE 进程内周转（契约「候选不直接入库」）；
    // CANDIDATE_INSIGHT_GENERATOR 是确定性启发式，非真实模型调用（见该文件文件头）。
    {
      provide: QUOTE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewQuoteRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: INSIGHT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewInsightRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SEGMENT_READER,
      useFactory: (db: DatabasePort) => new PgSegmentReader(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: CONSENT_DECLINE_READER,
      useFactory: (db: DatabasePort) => new PgConsentDeclineReader(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: INSIGHT_CONTEXT_API,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        new ContextApiInsightMaterialReader(db, identities),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
    {
      provide: INSIGHT_CANDIDATE_STORE,
      useFactory: () => new InMemoryInsightCandidateStore(),
      inject: [],
    },
    {
      provide: CANDIDATE_INSIGHT_GENERATOR,
      useFactory: () => new HeuristicCandidateInsightGenerator(),
      inject: [],
    },
    { provide: GUIDED_RUNTIME_STORE, useFactory: (db: DatabasePort) => new PgGuidedRuntimeStore(db), inject: [DATABASE_PORT] },
    { provide: GUIDED_SEARCH_PORT, useFactory: () => new GoogleGuidedSearch() },
    { provide: GUIDED_RUNTIME_SERVICE,
      useFactory: (store: GuidedRuntimeStore, model: ModelCallPort, search: GuidedSearchPort, db: DatabasePort, identities: IdentityRepository, decisions: DecisionIdFactory, debugTrace: DebugTracePort) => {
        const config = readModelProviderConfig();
        // Report streaming is a research capability, independent of chat's rollout flag.
        const configured = creditModelGateway(new ConfiguredModelProvider({ ...config, streamEnabled: true }),db,creditUsageMeter(db));
        const reportModel: ModelCallPort = {
          complete: (input) => model.complete(input),
          completeStream: (input, onDelta) => input.modelProvider === config.provider
            ? configured.completeStream!(input, onDelta)
            : model.completeStream ? model.completeStream(input, onDelta) : model.complete(input),
        };
        return new GuidedRuntimeService(store, model, search, undefined, reportModel, new PgGuidedInternalSourceAccess(db, identities, decisions), debugTrace);
      },
      inject: [GUIDED_RUNTIME_STORE, MODEL_CALL_PORT, GUIDED_SEARCH_PORT, DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, DEBUG_TRACE_PORT] },
    {
      provide: GUIDED_RESEARCH_SESSION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgGuidedResearchSessionRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: GUIDED_RESEARCH_WORKFLOW_SERVICE,
      useFactory: (
        receipts: GuidedResearchNodeReceiptRepository,
        directions: GuidedResearchDirectionGenerator,
        outlines: GuidedResearchOutlineGenerator,
      ) => {
        // WF07：引导式研究 = `guided-research:1`，checkpoint 经通用运行时唯一 checkpointer 工厂（langgraph_workflow）。
        const pool = new pgModule.Pool({ ...appConfig(), max: 5 });
        const saver = createWorkflowCheckpointerFactory(pool).saverFor(GUIDED_RESEARCH_GRAPH_REF);
        return new GuidedResearchWorkflowService(receipts, saver, directions, outlines, () => pool.end());
      },
      inject: [
        GUIDED_RESEARCH_NODE_RECEIPT_REPOSITORY,
        GUIDED_RESEARCH_DIRECTION_GENERATOR,
        GUIDED_RESEARCH_OUTLINE_GENERATOR,
      ],
    },
    {
      provide: GUIDED_RESEARCH_NODE_RECEIPT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgGuidedResearchWorkflowReceipts(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: GUIDED_RESEARCH_DIRECTION_GENERATOR,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchDirectionGenerator(model),
      inject: [MODEL_CALL_PORT],
    },
    {
      provide: GUIDED_RESEARCH_OUTLINE_GENERATOR,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchOutlineGenerator(model),
      inject: [MODEL_CALL_PORT],
    },
    {
      provide: GUIDED_RESEARCH_SKILL,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchSkill(model),
      inject: [MODEL_CALL_PORT],
    },
    {
      provide: GUIDED_RESEARCH_CHECKPOINT_GENERATOR,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchCheckpointGenerator(model),
      inject: [MODEL_CALL_PORT],
    },
    // F86 (#356)：consent-token 真实持久化，替换 in-memory 版本。
    {
      provide: SIGNING_TOKEN_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSigningTokenRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: PORTAL_TOKEN_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPortalTokenRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: CONSENT_SNAPSHOT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgConsentSnapshotRepository(db),
      inject: [DATABASE_PORT],
    },
    // F81：挂到项目环节（固定快照绑定）。
    {
      provide: INTERVIEW_ATTACHMENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewAttachmentRepository(db),
      inject: [DATABASE_PORT],
    },
    // F10：组织成员邀请与激活（UC-1.6）。
    {
      provide: ORG_INVITE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgInviteRepository(db),
      inject: [DATABASE_PORT],
    },
    // shared-invite-links delta：组织共享邀请链接（多次使用、hash 落库）。
    {
      provide: ORG_INVITE_LINK_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgInviteLinkRepository(db),
      inject: [DATABASE_PORT],
    },
    // 项目中枢 R2：F15 `InviteLinkRepository` 的生产实现（`project-invite.controller.ts` 消费）。
    {
      provide: INVITE_LINK_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInviteLinkRepository(db),
      inject: [DATABASE_PORT],
    },
    // F05（phase-10 group-checkin 束）：`LiveSessionRepository` 的生产实现——
    // `checkin-board.controller.ts` 消费的 `board()` 就是这里落的库。
    {
      provide: LIVE_SESSION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgLiveSessionRepository(db, newLiveSessionId),
      inject: [DATABASE_PORT],
    },
    // F11：成员移除（停用访问，不删产出）。issue #2615：同批的团队增删改 provider
    // （`TEAM_REPOSITORY`/`PgTeamRepository`）已随组织去掉团队概念一并移除。
    {
      provide: ORG_MEMBER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOrgMemberRepository(db),
      inject: [DATABASE_PORT],
    },
    // member-role-management delta：平台级名册只读端口；改角色复用上面的 ORG_MEMBER_REPOSITORY。
    { provide: AI_USAGE_REPOSITORY, useFactory:(db:DatabasePort)=>new PgAiUsageRepository(db), inject:[DATABASE_PORT] },
    {
      provide: PLATFORM_ORGANIZATION_REPOSITORY,
      useFactory: (db: DatabasePort) => { const cfg = platformOrgCatalogConfig(); return new PgPlatformOrganizationRepository(db, cfg ? new PgDatabase(cfg) : null); },
      inject: [DATABASE_PORT],
    },
    {
      provide: PLATFORM_MEMBER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPlatformMemberRepository(db),
      inject: [DATABASE_PORT],
    },
    // platform-admin-role delta：落库的"平台管理员"名册，PlatformOperatorGuard 与
    // grant/revokePlatformAdmin 都靠它判定/写入。
    // F160（token-quota-and-usage delta）。额度读写与计量写入分成两个仓储：
    // 后者（PgTokenUsageRepository）是账的唯一写入点，前者只读账、写额度。
    // F162 限额策略。与额度仓储分开：规则是配置，额度是数额，两者的读写路径没有共享逻辑。
    {
      provide: LIMIT_RULE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgLimitRuleRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: TOKEN_QUOTA_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgTokenQuotaRepository(db),
      inject: [DATABASE_PORT],
    },
    // org-profile-membership delta（#363）。
    {
      provide: ORG_PROFILE_REPOSITORY,
      useFactory: (db: DatabasePort, store: ObjectStore) => new PgOrgProfileRepository(db, store),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
    // 组织首页配置（ad-hoc feature，Refs #4634）。
    {
      provide: HOME_CONFIG_REPOSITORY,
      useFactory: (db: DatabasePort, store: ObjectStore) => new PgHomeConfigRepository(db, store),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
    // #638 delta，迭代 2：`uploadOwnAvatar`/`updateOwnProfile` 的头像元数据仓储。
    {
      provide: AVATAR_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAvatarRepository(db),
      inject: [DATABASE_PORT],
    },
    // F117。⚠ 复用 `ID_FACTORY` 而不是新造一个 id 工厂：容器 id 会出现在
    // `acl_bindings.object_id` 与 provenance 的 target 里，两处 id 形状不同的那一天，
    // 「按对象检索审计」会静默地少返回一半。
    {
      provide: PROJECT_REPOSITORY,
      useFactory: (db: DatabasePort, ids: UuidIdFactory) => new PgProjectRepository(db, ids),
      inject: [DATABASE_PORT, ID_FACTORY],
    },
    // BP-08：只读，独立 provider，见 `pg-blueprint-reference-repository.ts` 文件头。
    {
      provide: BLUEPRINT_REFERENCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgBlueprintReferenceRepository(db),
      inject: [DATABASE_PORT],
    },
    // F122：独立 provider，见 `pg-project-list-repository.ts` 文件头。
    {
      provide: PROJECT_LIST_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectListRepository(db),
      inject: [DATABASE_PORT],
    },
    // F119：独立 provider——见 `application/project/ports.ts` 里 `AgendaSegmentRepository`
    // 那条「故意不是 ProjectRepository 的第三个方法」的注释。
    // #627：加了 create()，仓储需要 IdFactory 生成新环节的 id——同 `PROJECT_REPOSITORY`
    // 那条「复用 ID_FACTORY 不新造一个」的理由（见其上方注释）。
    {
      provide: AGENDA_SEGMENT_REPOSITORY,
      useFactory: (db: DatabasePort, ids: UuidIdFactory) => new PgAgendaSegmentRepository(db, ids),
      inject: [DATABASE_PORT, ID_FACTORY],
    },
    // F123：独立 provider，见 `pg-project-overview-repository.ts` 文件头。
    {
      provide: PROJECT_OVERVIEW_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectOverviewRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: AIDT_COURSES_SERVICE,
      useFactory: (db: DatabasePort) => new AidtCoursesService(new PgAidtCourseRepository(db), isAidtModuleEnabled),
      inject: [DATABASE_PORT],
    },
    {
      provide: AIDT_STAGES_SERVICE,
      useFactory: (db: DatabasePort) => new AidtStagesService(new PgAidtStageRepository(db), isAidtModuleEnabled),
      inject: [DATABASE_PORT],
    },
    {
      provide: PROJECT_MEMBER_CHAT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectMemberChatRepository(db),
      inject: [DATABASE_PORT],
    },
    // 项目中枢 B2-S1（#4425）：`ProjectResourcePort` 的生产实现（`project.controller.ts` 消费）。
    {
      provide: PROJECT_RESOURCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectResourceRepository(db),
      inject: [DATABASE_PORT],
    },
    // 项目中枢 B3-T5（#4499）：`NonWorkshopMemberRepository` 的生产实现（`project.controller.ts` 消费）。
    {
      provide: NON_WORKSHOP_MEMBER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgNonWorkshopMemberRepository(db),
      inject: [DATABASE_PORT],
    },
    // #4787：通用项目邀请仓储（`project-invitation.controller.ts` 消费）。
    {
      provide: PROJECT_INVITATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectInvitationRepository(db),
      inject: [DATABASE_PORT],
    },
    // #4787：站点公开地址（惰性——复用邮件配置的 lazy Proxy，配置缺项时读取才抛）。
    {
      provide: APP_PUBLIC_URL_PROVIDER,
      useFactory: (emailConfig: CloudflareEmailConfig) => ({ get: () => emailConfig.appPublicUrl }),
      inject: [CLOUDFLARE_EMAIL_CONFIG],
    },
    // #4787：按姓名加人之后通知被加的人（邮件优先、站内通知兜底；失败由调用方吞掉）。
    {
      provide: PROJECT_MEMBER_ADDED_NOTIFIER,
      useFactory: (projects: ProjectNameLookupPort, credentials: CredentialRepository, notifications: NotificationPublisher, mail: TransactionalMailTransport, publicUrl: AppPublicUrlProvider) =>
        new DefaultProjectMemberAddedNotifier(projects, credentials, notifications, mail, () => publicUrl.get()),
      inject: [PROJECT_NAME_LOOKUP, CREDENTIAL_REPOSITORY, NOTIFICATION_CENTER, TRANSACTIONAL_MAIL_TRANSPORT, APP_PUBLIC_URL_PROVIDER],
    },
    // 项目中枢 B3-T1（#4495）：证据单元仓储 + 采集器的只读来源（`project.controller.ts` 与 `KgExtractionWorker` 消费）。
    {
      provide: PROJECT_EVIDENCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectEvidenceRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: EVIDENCE_SOURCE_REPOSITORY,
      // #4615：白板便签证据要解码 Yjs 快照——用白板存储同一个校验器（一次性 worker）。
      useFactory: (db: DatabasePort, validator: WhiteboardUpdateValidator, collaboration: PgWhiteboardCollaborationStore) =>
        new PgEvidenceSources(db, validator, collaboration),
      inject: [DATABASE_PORT, WHITEBOARD_UPDATE_VALIDATOR, WHITEBOARD_COLLABORATION_STORE],
    },
    // F141 → #785: `skill` now reads/writes real Postgres (`skills`/`skill_versions`/
    // `skill_version_files`, model A) via `PgAssetFileRepository`; every other kind (incl.
    // `agent`, AG4) still delegates to the fixture -- see `pg-asset-file-repository.ts`'s
    // class header for why `agent` stays fixture-backed for now (#787).
    {
      provide: ASSET_FILE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAssetFileRepository(db, new FixtureAssetFileRepository()),
      inject: [DATABASE_PORT],
    },
    // F134: in-memory (no persisted store across all six AssetKinds yet, AG1) -- see the
    // repository's class header for why.
    { provide: ASSET_GOVERNANCE_REPOSITORY, useFactory: () => new InMemoryAssetGovernanceRepository() },
    // F137: always-"no blocking gate" (the six gates themselves stay in phase-2, Q-0) -- see
    // the class header for why.
    { provide: ASSET_GATE_STATUS_PORT, useFactory: () => new AlwaysPassingAssetGateStatus() },
    // F138: in-memory (no persisted store for review clocks yet) -- see the repository's class
    // header. Shared by PublishAsset (writes the initial clock), ReviewAsset, GetReviewClock,
    // and ScanReviewClocks.
    { provide: REVIEW_CLOCK_REPOSITORY, useFactory: () => new InMemoryReviewClockRepository() },
    // F143: delegates to the SAME `AssetFileRepository` instance -- see the class header for
    // why this is I-6's actual fix, not a shortcut.
    {
      provide: ASSET_RUNTIME_LOADER_PORT,
      useFactory: (assets: AssetFileRepository) => new DirectoryBackedAssetRuntimeLoader(assets),
      inject: [ASSET_FILE_REPOSITORY],
    },
    // F140: no "deactivated account" signal exists in this org model yet -- see the class
    // header for why this always answers "still active".
    { provide: ASSET_OWNER_STATUS_PORT, useFactory: () => new AlwaysActiveAssetOwnerStatus() },
    // F124：独立 provider，见 `pg-project-archive-repository.ts` 文件头。
    {
      provide: PROJECT_ARCHIVE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectArchiveRepository(db),
      inject: [DATABASE_PORT],
    },
    // F185（2026-08-16 delta）：独立 provider，见 `pg-project-tags-repository.ts` 文件头。
    {
      provide: PROJECT_TAGS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectTagsRepository(db),
      inject: [DATABASE_PORT],
    },
    // B2-S5（#4429）：独立 provider，见 `pg-project-ai-settings-repository.ts` 文件头。
    {
      provide: PROJECT_AI_SETTINGS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectAiSettingsRepository(db),
      inject: [DATABASE_PORT],
    },
    // #728 D4：独立 provider，见 `pg-project-name-lookup.ts` 文件头。
    {
      provide: PROJECT_NAME_LOOKUP,
      useFactory: (db: DatabasePort) => new PgProjectNameLookup(db),
      inject: [DATABASE_PORT],
    },
    // F125：独立 provider，见 `pg-project-membership-repository.ts` 文件头。
    {
      provide: PROJECT_MEMBERSHIP_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectMembershipRepository(db),
      inject: [DATABASE_PORT],
    },
    // #609：`listProjectMembers` 的读端口。`useExisting` 而不是再 new 一个——
    //   同一个类同时实现读写两个接口（见 `pg-project-membership-repository.ts`），
    //   两个 provider 各造一个实例只会让「同一份仓储」在运行时变成两份。
    {
      provide: PROJECT_MEMBER_ROSTER_REPOSITORY,
      useExisting: PROJECT_MEMBERSHIP_REPOSITORY,
    },
    // F125：独立 provider，见 `pg-invite-token-member-resolver.ts` 文件头。
    {
      provide: MEMBER_SUBJECT_RESOLVER,
      useFactory: (db: DatabasePort) => new PgInviteTokenMemberResolver(db),
      inject: [DATABASE_PORT],
    },
    // F127：独立 provider，见 `pg-temporary-grant-repository.ts` 文件头。
    // `temporary-grant-ports.ts` 头部把这张表标为「F05 故意没建」的缺口——本 provider
    // 是 F127 补上的存储层，接进 `advanceAgendaSegment` 的 `revokedTemporaryGrants`。
    {
      provide: TEMPORARY_GRANT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgTemporaryGrantRepository(db),
      inject: [DATABASE_PORT],
    },
    // #463：canvas 模板注册表。独立 provider，读写的是 `canvas_templates` 与
    // `canvas_template_bindings` 两张新表，与任何既有仓储没有共享的读写路径。
    {
      provide: CANVAS_TEMPLATE_REPOSITORY,
      useFactory: (db: DatabasePort): CanvasTemplateRepository =>
        new PgCanvasTemplateRepository(db),
      inject: [DATABASE_PORT],
    },
    // #1468：议程环节 ↔ skill 绑定。独立 provider（独立的表 `canvas_segment_skill_bindings`
    // 与独立的端口），与模板注册表那条没有共享的读写路径——理由见
    // `application/canvas/segment-skill-ports.ts` 的文件头。
    {
      provide: CANVAS_SEGMENT_SKILL_REPOSITORY,
      useFactory: (db: DatabasePort): CanvasSegmentSkillRepository =>
        new PgCanvasSegmentSkillRepository(db),
      inject: [DATABASE_PORT],
    },
    // #1493：画布实例 + immutable 版本链。读写 `canvas_instances` 与
    // `canvas_instance_versions` 两张新表，与任何既有仓储没有共享的读写路径。
    {
      provide: CANVAS_INSTANCE_REPOSITORY,
      useFactory: (db: DatabasePort): CanvasInstanceRepository =>
        new PgCanvasInstanceRepository(db),
      inject: [DATABASE_PORT],
    },
    // F173（BP-01）：蓝本落库。读写 `blueprints` 与 `blueprint_design_facets` 两张新表，
    // 与既有仓储没有共享读写路径。
    {
      provide: BLUEPRINT_PERSISTENCE_PORT,
      useFactory: (db: DatabasePort): BlueprintPersistencePort =>
        new PgBlueprintRepository(db),
      inject: [DATABASE_PORT],
    },
    // F23 补实现（#1667）：只读解析（存在性/可见性/目标版本/档位/flow-agenda 内容）。
    {
      provide: APPLY_BLUEPRINT_RESOLVER_PORT,
      useFactory: (db: DatabasePort): ApplyBlueprintResolverPort => new PgApplyBlueprintResolver(db),
      inject: [DATABASE_PORT],
    },
    // F23 补实现（#1667）：写路径。注入既有 `PROJECT_REPOSITORY`——不新开第二处
    // `INSERT INTO projects`，见 `pg-apply-blueprint-repository.ts` 文件头。
    {
      provide: APPLY_BLUEPRINT_REPOSITORY,
      useFactory: (db: DatabasePort, projects: ProjectRepository, ids: UuidIdFactory): ApplyBlueprintRepository =>
        new PgApplyBlueprintRepository(db, projects, ids),
      inject: [DATABASE_PORT, PROJECT_REPOSITORY, ID_FACTORY],
    },
    // F29 补实现（#1667）：diff 基准读取，见 `pg-compute-deviations-repository.ts` 文件头。
    {
      provide: COMPUTE_DEVIATIONS_REPOSITORY,
      useFactory: (db: DatabasePort): ComputeDeviationsRepository => new PgComputeDeviationsRepository(db),
      inject: [DATABASE_PORT],
    },
    // F29 补实现（#1667）：待审改动写入，见 `pg-submit-change-request-repository.ts` 文件头。
    {
      provide: SUBMIT_CHANGE_REQUEST_REPOSITORY,
      useFactory: (db: DatabasePort): SubmitChangeRequestRepository => new PgSubmitChangeRequestRepository(db),
      inject: [DATABASE_PORT],
    },
    // F29 补实现（#1667）：只读，见 `pg-list-pending-changes-repository.ts` 文件头。
    {
      provide: LIST_PENDING_CHANGES_REPOSITORY,
      useFactory: (db: DatabasePort): ListPendingChangesRepository => new PgListPendingChangesRepository(db),
      inject: [DATABASE_PORT],
    },
    // F950（2026-08-16 delta）：三个独立 provider，各自的 `lint-permission-paths` 豁免
    // 各自成立，见各自 `pg-*.ts` 文件头。
    {
      provide: PROJECT_PREP_REPOSITORY,
      useFactory: (db: DatabasePort): ProjectPrepRepository => new PgProjectPrepRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: PROJECT_TOPIC_REPOSITORY,
      useFactory: (db: DatabasePort): ProjectTopicRepository => new PgProjectTopicRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: GROUPING_REPOSITORY,
      useFactory: (db: DatabasePort): GroupingRepository => new PgGroupingRepository(db),
      inject: [DATABASE_PORT],
    },
    // F960（2026-08-17 delta）：观察/访谈对象表读写。同 F950 一批新仓储的先例，
    // 与既有仓储没有共享读写路径。
    {
      provide: INTERVIEW_SUBJECTS_REPOSITORY,
      useFactory: (db: DatabasePort): InterviewSubjectsRepository => new PgInterviewSubjectsRepository(db),
      inject: [DATABASE_PORT],
    },
    // #1680 gap-fill：读写 `project_workflow_orchestration` / `workflow_template_catalog`
    // 两张新表，与既有仓储没有共享读写路径。`OrchestrationRepository`/`WorkflowTemplateCatalogPort`
    // 的方法签名不带 `orgId`，所以这两个 provider 的令牌是「工厂」而不是端口本身
    // （见 `workflow-orchestration-ports.ts` 里两个 factory 接口的文件头注）；
    // `OrgTemplateCreatePort` 的入参本就带 `orgId`，直接注册端口本身。
    {
      provide: ORCHESTRATION_REPOSITORY_FACTORY,
      useFactory: (db: DatabasePort): OrchestrationRepositoryFactory => new PgOrchestrationRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: WORKFLOW_TEMPLATE_CATALOG_FACTORY,
      useFactory: (db: DatabasePort): WorkflowTemplateCatalogFactory =>
        new PgWorkflowTemplateCatalogRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ORG_TEMPLATE_CREATE_PORT,
      useFactory: (
        db: DatabasePort,
        ids: import("./application/artifact/ports").IdFactory,
      ): OrgTemplateCreatePort => new PgOrgTemplateCreateRepository(db, ids),
      inject: [DATABASE_PORT, ID_FACTORY],
    },
    // #465: recording session lifecycle.
    {
      provide: RETENTION_POLICY_REPOSITORY,
      useFactory: (db: DatabasePort): RetentionPolicyRepository =>
        new PgRetentionPolicyRepository(db),
      inject: [DATABASE_PORT],
    },
    { provide: RECORDING_ID_GENERATOR, useFactory: () => new UuidRecordingIdGenerator() },
    {
      provide: RECORDING_UNIT_OF_WORK,
      useFactory: (
        db: DatabasePort,
        policies: RetentionPolicyRepository,
        ids: RecordingIdGenerator,
      ) => new PgRecordingUnitOfWork(db, policies, ids),
      inject: [DATABASE_PORT, RETENTION_POLICY_REPOSITORY, RECORDING_ID_GENERATOR],
    },
    // ⚠ Constructing the provider does NOT read the environment; `policy()` does, per call.
    //   Reading it here would freeze whatever the process started with, and the one thing
    //   this provider exists to guarantee is that an unconfigured deployment refuses to
    //   ingest rather than silently flagging nothing (see `env-transcription-policy.ts`).
    { provide: TRANSCRIPTION_POLICY_PROVIDER, useFactory: () => new EnvTranscriptionPolicyProvider() },
    {
      provide: PERSONAL_TRANSCRIPTION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPersonalTranscriptionRepository(db),
      inject: [DATABASE_PORT],
    },
    { provide: REALTIME_ASR_TICKET_STORE, useFactory: (db: DatabasePort) => new PgRealtimeAsrTicketStore(db), inject: [DATABASE_PORT] },
    { provide: ASR_USAGE_METER, useFactory: (db: DatabasePort) => configuredAsrUsageMeter(db,process.env), inject: [DATABASE_PORT] },
    // #466: the realtime ASR upstream. ONE adapter, selected explicitly by
    // `KERNEL_ASR_PROVIDER`; unconfigured means `ASR_NOT_CONFIGURED` reaches the browser,
    // never a silent fallback to some other provider. See the adapter's header for why
    // that is a structural property here and not a promise.
    { provide: ASR_PROVIDER, useFactory: (db:DatabasePort,policies:RetentionPolicyRepository,ids:RecordingIdGenerator,nativeWiring:NativeQuotaWiring|null) => new ConfiguredRealtimeAsrProvider(undefined,new PgAsrRequestAccounting(db,scoped=>({identities:new PgIdentityRepository(scoped),recording:new PgRecordingUnitOfWork(scoped,policies,ids)})),process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1",nativeWiring?.asr),inject:[DATABASE_PORT,RETENTION_POLICY_REPOSITORY,RECORDING_ID_GENERATOR,NATIVE_AI_QUOTA_RUNTIME_WIRING] },
    // #459: declarative-contract Skills. The provider hands out a *factory* -- the scoped
    // repository cannot be constructed without a tenant, so there is no "untenanted skill
    // repository" object for a forgetful caller to reach for.
    {
      provide: SKILL_CONTRACT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillContractRepository(db),
      inject: [DATABASE_PORT],
    },
    // #459: both of these stand in for data sources that do not exist anywhere in the repo
    // yet (submitter data-scope grants; a durable security-audit table). Neither fails open
    // -- see the reasoning in `infrastructure/skill/skill-gate-adapters.ts`.
    { provide: SKILL_SUBMITTER_GRANTS, useFactory: () => new FailClosedSubmitterGrants() },
    // Live steering survives gateway restarts and is acknowledged at a kernel boundary.
    {
      provide: INTERJECTION_STORE,
      useFactory: (db: DatabasePort) => new PgInterjectionStore(db),
      inject: [DATABASE_PORT],
    },
    // #467: same factory shape and same reason as SKILL_CONTRACT_REPOSITORY above --
    // a thread mount store that is not bound to a tenant must not be constructible.
    {
      provide: THREAD_MOUNT_STORE,
      useFactory: (db: DatabasePort) => new PgThreadMountStore(db),
      inject: [DATABASE_PORT],
    },
    // F176: same factory shape and same reason as the two above -- `rateMessage.in` has no
    // `orgId` (only `messageId`), so a rating repository not bound to a tenant would be a
    // thing that can write a rating into somebody else's organization.
    {
      provide: MESSAGE_RATING_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgMessageRatingRepository(db),
      inject: [DATABASE_PORT],
    },
    // FB-2: same factory shape and same reason as the three above -- `submitFeedback.in` has
    // no `orgId` (it comes from the principal), so a feedback repository not bound to a
    // tenant would be a thing that can write feedback into somebody else's organization.
    {
      provide: PRODUCT_FEEDBACK_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProductFeedbackRepository(db),
      inject: [DATABASE_PORT],
    },
    // UC-17.8——收件箱看板列内排序：同 `PRODUCT_FEEDBACK_REPOSITORY` 的理由，
    // `reorderInboxItem.in` 没有 `orgId`，仓储必须按组织构造。
    {
      provide: INBOX_ORDER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInboxOrderRepository(db),
      inject: [DATABASE_PORT],
    },
    // 2026-09-08——收件箱反馈 / 设计方案标签侧表，同上按组织构造。
    {
      provide: INBOX_TAG_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInboxTagRepository(db),
      inject: [DATABASE_PORT],
    },
    // 2026-08-30："转开发"建 GitHub issue + 任意分诊转移发状态变更邮件（ADR-108）。
    // ⚠ 两个配置都走 lazy Proxy——同 `CLOUDFLARE_EMAIL_CONFIG` 那一条：它们是可选子
    // 系统，没有任何一次部署要求"进程启动时就必须能建 issue / 发反馈通知邮件"。
    {
      provide: GITHUB_ISSUE_CONFIG,
      useFactory: () => lazyGithubIssueConfig(),
    },
    {
      provide: GITHUB_ISSUE_CREATOR,
      useFactory: (config: GithubIssueConfig) => new FetchGithubIssueCreator(config),
      inject: [GITHUB_ISSUE_CONFIG],
    },
    // ⑥ 附件图片上传(`uploadImage`)与建 issue(`create`)共用**同一个** `FetchGithubIssueCreator`
    // 实例——同一份 PAT/仓库配置,`useExisting` 只是给它挂第二个 token,不是新建一份配置。
    // 见 `notification-ports.ts` 里 `GithubIssueImageUploader` 头注(含 2026-09-03 人类决策记录)。
    { provide: GITHUB_ISSUE_IMAGE_UPLOADER, useExisting: GITHUB_ISSUE_CREATOR },
    {
      provide: FEEDBACK_SUBMITTER_DIRECTORY,
      useFactory: (db: DatabasePort) => new PgFeedbackSubmitterDirectory(db),
      inject: [DATABASE_PORT],
    },
    // FB-5：附件仓储不按组织构造（同 `MESSAGE_RATING_REPOSITORY`）——每个方法自己接收
    // `orgId` 参数,见 `attachment-ports.ts` 与 `pg-feedback-attachment-repository.ts`。
    {
      provide: FEEDBACK_ATTACHMENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgFeedbackAttachmentRepository(db),
      inject: [DATABASE_PORT],
    },
    // FB-5：语音转录整理用例的固定模型配置——同 `THREAD_TITLE_MODEL_CONFIG` 既有先例,
    // 用户点击触发,不需要"是否启用"这道开关(那道开关是给"每条消息都可能触发"的场景用的)。
    {
      provide: FEEDBACK_STRUCTURE_MODEL_CONFIG,
      useFactory: () => readFeedbackStructureModelConfig(),
    },
    // UC-17.8 B1：草稿仓储按组织构造（`forOrg`），同 `PRODUCT_FEEDBACK_REPOSITORY` 的理由。
    {
      provide: FEEDBACK_DRAFT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgFeedbackDraftRepository(db),
      inject: [DATABASE_PORT],
    },
    // UC-17.8 B4.3：设计项目仓储按组织构造（`forOrg`），同 `FEEDBACK_DRAFT_REPOSITORY` 的理由。
    {
      provide: WHITEBOARD_UPDATE_VALIDATOR,
      useFactory: () => new WorkerWhiteboardUpdateValidator(),
    },
    {
      provide: WHITEBOARD_COLLABORATION_STORE,
      useFactory: (db: DatabasePort, objects: ObjectStore) => new PgWhiteboardCollaborationStore(db, new WorkerWhiteboardUpdateValidator(), 120, objects, new PgWhiteboardProjectAccess()),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_COMMENT_STORE,
      useFactory: (db:DatabasePort,validator:WhiteboardUpdateValidator,collaboration:WhiteboardCollaborationStore,objects:ObjectStore)=>new PgWhiteboardCommentStore(db,validator,undefined,collaboration,objects,new PgWhiteboardProjectAccess()),
      inject:[DATABASE_PORT,WHITEBOARD_UPDATE_VALIDATOR,WHITEBOARD_COLLABORATION_STORE,OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_RECOVERY_SERVICE,
      useFactory:(db:DatabasePort,collaboration:WhiteboardCollaborationStore,objects:ObjectStore)=>{const adapter=new PgWhiteboardRecoveryAdapter(db,collaboration,objects,new PgWhiteboardProjectAccess());return new WhiteboardRecoveryService(adapter,adapter,objects);},
      inject:[DATABASE_PORT,WHITEBOARD_COLLABORATION_STORE,OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWhiteboardRepository(db, undefined, new PgWhiteboardProjectAccess()),
      inject: [DATABASE_PORT],
    },
    {
      provide: WHITEBOARD_SECURE_OBJECT_STORE,
      useFactory: (objects: ObjectStore) => new SecureWhiteboardObjectStore(objects, whiteboardObjectEncryptionPolicy()),
      inject: [OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_IMAGE_ASSETS,
      useFactory: (boards: PgWhiteboardRepository, db: DatabasePort, objects: SecureWhiteboardObjectStore) => new WhiteboardImageAssets(boards, new PgBoardImageAssets(db), objects, new DecodedBoardImageVerifier(), boardAssetDownloadGrantSignerFromEnv()),
      inject: [WHITEBOARD_REPOSITORY, DATABASE_PORT, WHITEBOARD_SECURE_OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_FILE_ASSETS,
      useFactory: (boards: PgWhiteboardRepository, db: DatabasePort, objects: SecureWhiteboardObjectStore) => new WhiteboardFileAssets(boards, new PgBoardFileAssets(db, boards), objects),
      inject: [WHITEBOARD_REPOSITORY, DATABASE_PORT, WHITEBOARD_SECURE_OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_PORTABLE_SERVICE,
      useFactory:(boards:PgWhiteboardRepository,collaboration:PgWhiteboardCollaborationStore,validator:WhiteboardUpdateValidator,db:DatabasePort,objects:ObjectStore,images:WhiteboardImageAssets)=>new PortableBoardService(boards,collaboration,validator,images,new DecodedBoardImageVerifier(),new PgPortableBoard(db,collaboration,objects,new PgBoardImageAssets(db))),
      inject:[WHITEBOARD_REPOSITORY,WHITEBOARD_COLLABORATION_STORE,WHITEBOARD_UPDATE_VALIDATOR,DATABASE_PORT,OBJECT_STORE,WHITEBOARD_IMAGE_ASSETS],
    },
    {
      provide: WHITEBOARD_IMPORT_SERVICE,
      useFactory: (boards: PgWhiteboardRepository, collaboration: PgWhiteboardCollaborationStore, db: DatabasePort, objects: SecureWhiteboardObjectStore, images: WhiteboardImageAssets) => new WhiteboardImportService(boards,new PgWhiteboardImportRepository(db),collaboration,objects,new PgWhiteboardExportRepository(db),undefined,images,new BaselineWhiteboardImportScanner()),
      inject: [WHITEBOARD_REPOSITORY, WHITEBOARD_COLLABORATION_STORE, DATABASE_PORT, WHITEBOARD_SECURE_OBJECT_STORE, WHITEBOARD_IMAGE_ASSETS],
    },
    {
      provide: WHITEBOARD_TAG_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWhiteboardTagRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: BOARD_CONTENT_COPY_PORT,
      useFactory: (db: DatabasePort, collaboration: PgWhiteboardCollaborationStore, objects: ObjectStore) => new PgBoardContentCopyStore(db, collaboration, objects),
      inject: [DATABASE_PORT, WHITEBOARD_COLLABORATION_STORE, OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_OPERATION_AUDIT_REPOSITORY,
      useFactory: () => BOARD_AGENT_API_ACCEPTANCE ? new AcceptanceWhiteboardActorRepository() : new PgWhiteboardOperationRepository(),
    },
    {
      provide: WHITEBOARD_OPERATION_SERVICE,
      useFactory: (db: DatabasePort, collaboration: PgWhiteboardCollaborationStore,objects:ObjectStore,validator:WorkerWhiteboardUpdateValidator,audit:PgWhiteboardOperationRepository,templates:CanvasTemplateRepository,identity:IdentityRepository,ids:DecisionIdFactory) => new WhiteboardOperationService(db, collaboration, audit,undefined,objects,validator,new PgWhiteboardOperationUndoStore(collaboration,objects),async principal=>(await listTemplates({templates,identity,ids},{orgId:principal.orgId,userId:principal.userId})).templates),
      inject: [DATABASE_PORT, WHITEBOARD_COLLABORATION_STORE,OBJECT_STORE,WHITEBOARD_UPDATE_VALIDATOR,WHITEBOARD_OPERATION_AUDIT_REPOSITORY,CANVAS_TEMPLATE_REPOSITORY,IDENTITY_REPOSITORY,DECISION_ID_FACTORY],
    },
    ...(BOARD_AGENT_API_ACCEPTANCE ? [{
      provide: WHITEBOARD_ACTOR_SERVICE,
      useFactory: (db: DatabasePort, audit: AcceptanceWhiteboardActorRepository, operations: WhiteboardOperationService) => new WhiteboardActorService(db, audit, audit, operations),
      inject: [DATABASE_PORT, WHITEBOARD_OPERATION_AUDIT_REPOSITORY, WHITEBOARD_OPERATION_SERVICE],
    }] : []),
    {
      provide: WHITEBOARD_PROPOSAL_SERVICE,
      useFactory: (db: DatabasePort, collaboration: PgWhiteboardCollaborationStore, operations: WhiteboardOperationService, agents:PublishedAgentReader, objects:ObjectStore) => new WhiteboardProposalService(db,collaboration,new PgWhiteboardOperationRepository(),new PgWhiteboardProposalRepository(objects),operations,undefined,agents),
      inject: [DATABASE_PORT, WHITEBOARD_COLLABORATION_STORE, WHITEBOARD_OPERATION_SERVICE,PUBLISHED_AGENT_READER,OBJECT_STORE],
    },
    {
      provide: WHITEBOARD_ORGANIZE_SERVICE,
      useFactory: (db:DatabasePort,collaboration:PgWhiteboardCollaborationStore,proposals:WhiteboardProposalService,agents:PublishedAgentReader,skills:AgentRunStore,model:ModelCallPort)=>new WhiteboardOrganizeService(db,new PgWhiteboardOperationRepository(),collaboration,proposals,agents,skills,model,new PgBoardOrganizeActorDirectory(db)),
      inject:[DATABASE_PORT,WHITEBOARD_COLLABORATION_STORE,WHITEBOARD_PROPOSAL_SERVICE,PUBLISHED_AGENT_READER,AGENT_RUN_STORE,MODEL_CALL_PORT],
    },
    {
      provide: WHITEBOARD_PRESENTATION_SERVICE,
      useFactory: (db: DatabasePort) => new WhiteboardPresentationService(db,new PgWhiteboardOperationRepository(),new PgWhiteboardPresentationRepository()),
      inject: [DATABASE_PORT],
    },
    {
      provide: DUPLICATE_BOARD_SERVICE,
      useFactory: (content: BoardContentCopyPort) => new DuplicateBoard(content),
      inject: [BOARD_CONTENT_COPY_PORT],
    },
    {
      provide: DESIGN_PROJECT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDesignProjectRepository(db),
      inject: [DATABASE_PORT],
    },
    // 迭代 13：参考图元信息仓储——**同一个实现类**（参考图属于设计项目这个聚合，
    // 可见性完全跟随项目）。端口在应用层仍是两个窄接口，用例只依赖它需要的那一个。
    {
      provide: DESIGN_REF_IMAGE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDesignProjectRepository(db),
      inject: [DATABASE_PORT],
    },
    // 深度 S2（#3988）：批注——同一个类（见 pg-design-project-repository.ts 头注），第三个窄端口。
    {
      provide: DESIGN_COMMENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDesignProjectRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: TRANSACTIONAL_MAIL_CONFIG,
      useFactory: () => lazyTransactionalMailConfig(),
    },
    {
      provide: TRANSACTIONAL_MAIL_TRANSPORT,
      // 2026-09-08：每封发给注册用户的邮件同时推一条 `email` 通知到通知中心（只带主题，不带正文）。
      useFactory: (config: TransactionalMailConfig, credentials: CredentialRepository, notifications: NotificationPublisher, logger: LoggerPort) =>
        new NotifyingMailTransport(new CloudflareTransactionalEmailTransport(config), credentials, notifications, (message, detail) =>
          logger.error(message, { traceId: randomUUID(), err: detail.err ?? message, ...detail })),
      inject: [TRANSACTIONAL_MAIL_CONFIG, CREDENTIAL_REPOSITORY, NOTIFICATION_CENTER, LOGGER_PORT],
    },
    // 2026-09-03：反馈闭环反向对账（定时把已关闭的 GitHub issue 同步回反馈状态 +
    // 通知提交人）。`FeedbackGithubIssuePollWorker` 复用上面已经注册的
    // `GITHUB_ISSUE_CONFIG` / `GITHUB_ISSUE_CREATOR` / `FEEDBACK_SUBMITTER_DIRECTORY` /
    // `TRANSACTIONAL_MAIL_TRANSPORT` / `PRODUCT_FEEDBACK_REPOSITORY`,只多绑一个
    // 新端口 `FEEDBACK_GITHUB_ISSUE_SCANNER`。
    {
      provide: FEEDBACK_GITHUB_ISSUE_SCANNER,
      useFactory: (db: DatabasePort) => new PgFeedbackGithubIssueScanner(db),
      inject: [DATABASE_PORT],
    },
    FeedbackGithubIssuePollWorker,
    // issue #2645：运营状态屏的服务中断时长/可用性可视化——定时 ping `DEV_APP_UPTIME_URL`，
    // 写进 `service_uptime_checks`，`SystemUptimeController` 只读折算成红绿 bar。
    {
      provide: SERVICE_UPTIME_CONFIG,
      useFactory: () => serviceUptimeConfig(),
    },
    {
      provide: SERVICE_UPTIME_PROBE,
      useFactory: () => new HttpServiceUptimeProbe(),
    },
    {
      provide: SERVICE_UPTIME_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgServiceUptimeRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: SERVICE_UPTIME_TARGET,
      useFactory: (config: ServiceUptimeConfig) => new ConfiguredServiceUptimeTarget(config),
      inject: [SERVICE_UPTIME_CONFIG],
    },
    ServiceUptimePollWorker,
    // D9：客户实例侧运行信号上报（出站、可关、可查看最近一次原样报告）。
    { provide: TELEMETRY_CONFIG, useFactory: () => readTelemetryConfig() },
    { provide: TELEMETRY_STATE_REPOSITORY, useFactory: (db: DatabasePort) => new PgTelemetryStateRepository(db), inject: [DATABASE_PORT] },
    { provide: CRM_CONTACT_REPOSITORY, useFactory: (db: DatabasePort) => new PgCrmContactRepository(db), inject: [DATABASE_PORT] },
    { provide: TELEMETRY_FACTS_SOURCE, useFactory: (db: DatabasePort) => new PgTelemetryFacts(db), inject: [DATABASE_PORT] },
    { provide: TELEMETRY_TRANSPORT, useFactory: () => new HttpTelemetryTransport() },
    // E3：第一个价值时刻本地事实（先写者胜；记录 fire-and-forget，失败只记日志）。
    { provide: FIRST_VALUE_FACT_STORE, useFactory: (db: DatabasePort) => new PgFirstValueFacts(db), inject: [DATABASE_PORT] },
    {
      provide: FIRST_VALUE_RECORDER,
      useFactory: (store: FirstValueFactStore, logger: LoggerPort) => new FirstValueRecorder(store, logger),
      inject: [FIRST_VALUE_FACT_STORE, LOGGER_PORT],
    },
    TelemetryReportWorker,
    // D12：开发过程投影同步（默认关，WSX_DEV_PROJECTION_SYNC_ORG 打开；幂等，失败只记日志）。
    { provide: DEV_PROJECTION_SYNC_CONFIG, useFactory: () => readDevProjectionSyncConfig() },
    { provide: DEV_PROJECTION_SYNC_RUNNER, useValue: scriptProjectionSyncRunner },
    DevProcessProjectionSyncWorker,
    // Phase 18（ADR-114）：本体唯一写入口（F03）+ AGE 投影 worker（F04，outbox → 各 org 的图）。
    { provide: ONTOLOGY_STORE_PORT, useFactory: (db: DatabasePort) => new PgOntologyStore(db), inject: [DATABASE_PORT] },
    { provide: GRAPH_PROJECTION_PORT, useFactory: (db: DatabasePort) => new PgGraphProjection(db), inject: [DATABASE_PORT] },
    KgProjectionWorker,
    // S9（#4366）：结论 / 实体的嵌入流水线（outbox → EMBEDDING_PORT → object_embeddings）；没配置嵌入模型 ⇒ worker 不启动。
    { provide: KG_EMBEDDING_QUEUE_PORT, useFactory: (db: DatabasePort) => new PgKgEmbeddingQueue(db), inject: [DATABASE_PORT] },
    KgEmbeddingWorker,
    // F06：会话消息 → 知识抽取（模型只提出，经执行器落表）。
    { provide: KG_EXTRACTION_MODEL_CONFIG, useFactory: () => readKgExtractionModelConfig() },
    { provide: KG_EXTRACTION_QUEUE_PORT, useFactory: (db: DatabasePort) => new PgKgExtraction(db), inject: [DATABASE_PORT] },
    { provide: KG_EXTRACTION_SOURCE_PORT, useExisting: KG_EXTRACTION_QUEUE_PORT },
    // issue #4352：UC-KG-4「整理本会话」——只经 SECURITY DEFINER 函数重新排队。
    { provide: KG_REINDEX_PORT, useFactory: (db: DatabasePort) => new PgKgReindex(db), inject: [DATABASE_PORT] },
    { provide: KG_CONFLICT_PORT, useFactory: (db: DatabasePort) => new PgKgConflict(db), inject: [DATABASE_PORT] },
    // issue #4283：本人说的决定自动记进本人个人空间（系统写，目标空间由数据库按证据作者推出）+ 本人撤销。
    { provide: KG_AUTO_COPY_PORT, useFactory: (db: DatabasePort) => new PgKgAutoCopy(db), inject: [DATABASE_PORT] },
    {
      provide: KNOWLEDGE_EXTRACTOR_PORT,
      useFactory: (model: ModelCallPort, config: KgExtractionModelConfig, logger: LoggerPort) => new ModelKnowledgeExtractor(model, config, logger),
      inject: [MODEL_CALL_PORT, KG_EXTRACTION_MODEL_CONFIG, LOGGER_PORT],
    },
    // B3-T2（#4496）：项目证据入图的留痕 / 项目实体 / 待处理项目读口；证据本身的仓储（PROJECT_EVIDENCE_REPOSITORY）由 T1 提供，
    // worker 对它 @Optional——没接上时项目入图这一轮静默不跑，消息抽取不受影响。
    { provide: KG_PROJECT_INGESTION_PORT, useFactory: (db: DatabasePort) => new PgKgProjectIngestion(db), inject: [DATABASE_PORT] },
    // issue #4360 / #4362（S5）：「关于我」挂目标 / 改写（只调数据库函数）、模型提议挂哪个目标、开场简报（只读本人个人空间）。
    { provide: KG_GOAL_LINK_PORT, useFactory: (db: DatabasePort) => new PgKgProfile(db), inject: [DATABASE_PORT] },
    {
      provide: KG_GOAL_LINK_PROPOSER_PORT,
      useFactory: (model: ModelCallPort, config: KgExtractionModelConfig, logger: LoggerPort) => new ModelGoalLinker(model, config, logger),
      inject: [MODEL_CALL_PORT, KG_EXTRACTION_MODEL_CONFIG, LOGGER_PORT],
    },
    { provide: KG_SESSION_BRIEFING_PORT, useFactory: (db: DatabasePort) => new PgSessionBriefing(db), inject: [DATABASE_PORT] },
    // S8（#4365）：抽取 SLO（进程内窗口 + 全库队列现数 + 阈值）、可选的便宜模型门控（默认关）、记忆整合（默认关）。
    { provide: KG_EXTRACTION_SLO_RECORDER, useValue: new ExtractionSloRecorder() },
    { provide: KG_EXTRACTION_SLO_COUNTS_PORT, useFactory: (db: DatabasePort) => new PgKgExtractionSloCounts(db), inject: [DATABASE_PORT] },
    { provide: KG_EXTRACTION_SLO_THRESHOLDS, useFactory: () => readExtractionSloThresholds() },
    {
      provide: KG_EXTRACTION_GATE_MODEL,
      useFactory: (model: ModelCallPort, config: KgExtractionModelConfig) =>
        (config.enabled && readKgExtractionGateModelEnabled() ? new ModelWorthinessCheck(model, config) : null),
      inject: [MODEL_CALL_PORT, KG_EXTRACTION_MODEL_CONFIG],
    },
    { provide: KG_CONSOLIDATION_PORT, useFactory: (db: DatabasePort) => new PgKgConsolidation(db), inject: [DATABASE_PORT] },
    KgConsolidationWorker,
    KgExtractionWorker,
    // F09：知识面板 / 来源抽屉 / 每轮记忆行的读口。传入的仍只是 provider 是否配置（启动参数，
    // 构造时定住）；部署开关的现值 `PgKnowledgeRead` 自己每次调用时现查（见该类头注——
    // `KNOWLEDGE_READ_PORT` 是单例，构造时读一次会冻住平台管理员之后的任何切换）。
    {
      provide: KNOWLEDGE_READ_PORT,
      useFactory: (db: DatabasePort, config: KgExtractionModelConfig) => new PgKnowledgeRead(db, config.enabled),
      inject: [DATABASE_PORT, KG_EXTRACTION_MODEL_CONFIG],
    },
    // issue #4178：记忆抽取的组织开关（读任何成员，写仅组织 admin，判据在 controller）。
    { provide: KG_ORG_EXTRACTION_SETTINGS_PORT, useFactory: (db: DatabasePort) => new PgKgOrgExtractionSettings(db), inject: [DATABASE_PORT] },
    // 用户直接交办（2026-09-25，ad-hoc）：记忆抽取的部署级开关（读写都要求平台运营准入，
    // 判据在 `PlatformExtractionSettingController` 的类级 `PlatformOperatorGuard`）。
    {
      provide: KG_DEPLOYMENT_EXTRACTION_SETTINGS_PORT,
      useFactory: (db: DatabasePort) => new PgKgDeploymentExtractionSettings(db),
      inject: [DATABASE_PORT],
    },
    // F10：人工编辑动作（只经 kg_apply_human_action 落表）。
    { provide: HUMAN_ACTION_PORT, useFactory: (db: DatabasePort) => new PgHumanAction(db), inject: [DATABASE_PORT] },
    // F11：晋升到个人空间（只经 kg_promote_claim 落表）。
    { provide: PROMOTION_PORT, useFactory: (db: DatabasePort) => new PgPromotion(db), inject: [DATABASE_PORT] },
    // S10（#4367）：「分享到项目…」（只经 kg_share_claim_to_project / kg_unshare_claim_from_project 落表）。
    { provide: PROJECT_SHARE_PORT, useFactory: (db: DatabasePort) => new PgProjectShare(db), inject: [DATABASE_PORT] },
    // F17：「记住 / 忘掉」确认卡（只经 kg_open_memory_card / kg_act_on_memory_card 落表）。
    { provide: MEMORY_CARD_PORT, useFactory: (db: DatabasePort) => new PgMemoryCard(db), inject: [DATABASE_PORT] },
    // S7（#4364）：引用 chip 上的「这条不对」/「已过时」（只经 kg_correct_citation 落表）与纠正率。
    // CLAIM_EXPIRY_PORT（expireClaim）与纠正同一个实现：整家 valid_to = now()（S6 有效期，迁移 20260928220000）。
    { provide: CITATION_CORRECTION_PORT, useFactory: (db: DatabasePort) => new PgCitationCorrection(db), inject: [DATABASE_PORT] },
    { provide: CLAIM_EXPIRY_PORT, useExisting: CITATION_CORRECTION_PORT },
    {
      provide: SKILL_SECURITY_AUDIT,
      useFactory: (logger: LoggerPort) => new LoggingSkillSecurityAudit(logger),
      inject: [LOGGER_PORT],
    },
    // Guard registered GLOBALLY. Per-route mounting means one missed route is a silent
    // authorization hole, and nothing would ever report it.
    { provide: APP_GUARD, useClass: PrincipalGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class KernelModule {
  static withPlatformModelTests(configuration:PlatformModelTestWiringConfig):DynamicModule{
    return {module:KernelModule,providers:[{provide:PLATFORM_MODEL_TEST_CONFIGURATION,useValue:configuration}]};
  }
  /** Optional trusted deployment composition; the environment enforcement flag remains off by default. */
  static withAiQuotaRuntime(configuration:AiQuotaRuntimeConfiguration):DynamicModule{
    return {module:KernelModule,providers:[{provide:AI_QUOTA_RUNTIME_CONFIGURATION,useValue:configuration}]};
  }
}
