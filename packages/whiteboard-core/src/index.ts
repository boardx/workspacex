export { orderWhiteboardStack } from './stacking-order';
export { createWhiteboardDocument, cloneDocument, readObjects, visibleWhiteboardObjects, readStoredObject, validateDocument, executeCommands, setWhiteboardUpdateAdmission, copyObjects } from './document';
export { BoardCommandPort, WhiteboardCommandOrigin, type BoardCommandAccepted, type BoardCommandEnvelope } from './command-port';
export { WhiteboardUndo } from './undo';
export { WhiteboardObject, WhiteboardGeometry, WhiteboardStyle, WhiteboardCommand, WhiteboardCommandBatch, WhiteboardLayoutCommand, WhiteboardLayoutKind, WHITEBOARD_LIMITS } from '@repo/contracts/whiteboard-document';
export { prepareWhiteboardUpdate, WHITEBOARD_UPDATE_LIMITS } from './update';
export { duplicateWhiteboardSnapshot, type DuplicatedWhiteboardSnapshot } from './duplicate';
export { geometryBoundsInLocalSpace, localPointFromScene, rotatedAnchorPoint, rotatedGeometryCorners, scenePointFromLocal, type SpatialAnchor, type SpatialPoint } from './spatial-geometry';
export {
  WhiteboardCommentService, WhiteboardPresenceRegistry, checkpointHash, verifyCheckpoint, restoredHead,
  type CollaborationAccepted, type CollaborationActor, type CollaborationDependencies,
  type PresenceInput, type PresenceState,
} from './collaboration';
export {
  ContentObjectCommandPort,
  SHAPE_SEMANTICS,
  SHAPE_VARIANTS,
  appendDrawingStroke,
  createContentObject,
  createContentObjectEnvelope,
  drawingEraserLayers,
  instantiateTemplateEnvelope,
  parseContentObject,
  readContentObject,
  semanticContentTitle,
  updateDrawingStroke,
  validateContentExtension,
  validateSafeExtensionTree,
  type BorderStyle,
  type CanonicalContentObject,
  type ContentObjectAccepted,
  type ContentObjectCommandEnvelope,
  type ContentObjectCreatedAccepted,
  type ContentObjectEvent,
  type ContentObjectType,
  type CreateContentObjectInput,
  type DrawingContent,
  type DrawingStroke,
  type DrawingTool,
  type IconContent,
  type ImageContent,
  type InstantiateTemplateInput,
  type ReplaceContentObjectCommand,
  type ShapeContent,
  type ShapeVariant,
  type StrokePoint,
  type TableContent,
  type TemplateContent,
  type TemplateObjectBlueprint,
  type TileContent,
  type TileField,
  type WebTileContent,
} from './content-objects';
export {
  SpatialRelationshipCommandPort,
  translateConnector,
  type ConnectorAnchor,
  type ConnectorLineStyle,
  type ConnectorRelationship,
  type ConnectorTip,
  type ConnectorType,
  type LayerAction,
  type SpatialCommand,
  type SpatialCommandAccepted,
  type SpatialCommandEnvelope,
  type SpatialEvent,
  type SpatialPrecondition,
} from './spatial-relationships';
export { resolveConnectorPath, sampleConnectorPath, nearestConnectorPoint, connectorPathHandles, editConnectorPathHandle, connectorLabelPlacement, connectorPathHitTest, connectorPathVisualBounds, connectorPathToSvg, type ConnectorPathInput, type ConnectorPathPoint, type ConnectorPathBounds, type ConnectorArcSample, type ResolvedConnectorPath, type ConnectorPathSample, type ConnectorPathHandle } from './connector-path';
export { snapConnectorEndpoint, type ConnectorSnapCandidate } from './connector-snap';
export { parsePanelMetadata, readPanelMetadata, type FlowDirection, type PanelMetadata, type PanelMode, type PanelShape, type PanelTemplate } from './spatial-model';
export {
  DEFAULT_LAYOUT_GAP,
  SelectionLayoutCommandPort,
  arrangeObjects,
  calculateSnapGuides,
  prepareSnapGuides,
  calculateRotationSnap,
  canonicalSceneBounds,
  createLayoutPreconditions,
  resolveSelection,
  type LayoutCommandAccepted,
  type LayoutCommandEnvelope,
  type LayoutGeometryState,
  type LayoutPrecondition,
  type LayoutPreview,
  type ObjectsArrangedEvent,
  type SelectionResolution,
  type SnapGuide,
  type SnapMeasurement,
  type SnapResult,
  type RotationSnapResult,
} from './selection-layout';
export {
  STICKY_COLOR_PRESETS,
  beginComposition,
  beginTextInput,
  cancelComposition,
  cancelTextInput,
  commitComposition,
  commitTextInput,
  createStickyBatchEnvelope,
  nextStickyPlacement,
  parseBulkStickyLines,
  parseThinkingPaste,
  resolveStickyColor,
  updateTextInput,
  validateTextAttributes,
  type CanonicalTextAttributes,
  type ContinuationPlacement,
  type StickyBatchInput,
  type StickyBatchItem,
  type StickyColor,
  type StickyColorPreset,
  type StickySizingMode,
  type StickyVariant,
  type TextAlignment,
  type TextAttributes,
  type TextInputIntent,
  type TextListStyle,
  type TextStylePreset,
  type ThinkingInputMetadata,
  type ThinkingInputGeometry,
  type ThinkingPaste,
} from './thinking-input';
export { mapImportedBoard, type ImportedBoardItem, type ImportMappingIssue, type ImportMappingOutcome, type ImportMappingResult, type ImportSource } from './import-mapping';
export { WhiteboardOperationKernel, digestWhiteboardObject, stableBoardDigest, type BoardHead, type BoardOperationAuthorizer, type OperationIds } from './operation-kernel';
export { WhiteboardAIProposalManager, proposalCommands } from './ai-proposal';
export { computeRenderedLayoutHash, renderedLayoutToCommands, renderedDiagramObjectKind, verifyRenderedDiagramLayout } from './artifact-handoff';
export { WhiteboardPresentationSession, type PresentationState } from './presentation';
export {compensateWhiteboardSnapshot} from './snapshot-compensation';

export { MindmapCommandPort, mindmapStateVector, type MindmapCommandEnvelope } from './mindmap-authority';
export { validateMindmapTrees, mindmapStructureDigest, commandsChangeMindmapStructure } from './mindmap-validation';
export { WhiteboardMindmapMetadata, WhiteboardMindmapCommand } from '@repo/contracts/whiteboard-document';

export { computeMindmapLayout, mindmapHiddenIds, readMindmapTree, readMindmapMetadata, type MindmapTree } from './mindmap-layout';
