import { z } from 'zod';

/** Content contract only. Actor identity, ACL and durable sequence belong to the host. */
export const WHITEBOARD_LAYER_LIMIT = 1_000_000;
const WhiteboardLayer = z.number().int().min(-WHITEBOARD_LAYER_LIMIT).max(WHITEBOARD_LAYER_LIMIT);
export const WHITEBOARD_LIMITS = { objects: 10000, tombstones: 10000, text: 20000, batch: 1000, layoutSelection: 500, extensionBytes: 16384 } as const;
const BINARY_KEY = /(base64|binary|bytes?|blob|payload|buffers?|chunks?|fragments?)/i;
const OPAQUE_KEY = /opaque/i;

function decodesAsBinaryBase64(value: string): boolean {
  const compact = value.trim();
  if (compact.length < 4 || compact.length % 4 === 1 || !/^[a-z0-9+/_-]+={0,2}$/i.test(compact)) return false;
  try {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const encoded = compact.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    const output: number[] = [];
    let accumulator = 0, bits = 0;
    for (const character of encoded) {
      const digit = alphabet.indexOf(character);
      if (digit < 0) return false;
      accumulator = (accumulator << 6) | digit;
      bits += 6;
      if (bits >= 8) { bits -= 8; output.push((accumulator >> bits) & 0xff); }
    }
    const decoded = Uint8Array.from(output);
    if (!decoded.length) return false;
    const printable = decoded.filter(byte => byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte <= 126)).length;
    return printable / decoded.length < 0.85;
  } catch { return false; }
}
function hasFragmentedBinary(value: unknown): boolean {
  const fragments: string[] = [];
  const visit = (candidate: unknown): void => {
    if (typeof candidate === 'string') { fragments.push(candidate.trim()); return; }
    if (Array.isArray(candidate)) { candidate.forEach(visit); return; }
    if (candidate && typeof candidate === 'object' && Object.getPrototypeOf(candidate) === Object.prototype) Object.values(candidate as Record<string, unknown>).forEach(visit);
  };
  visit(value);
  return fragments.length > 1
    && fragments.every(fragment => fragment.length >= 2 && fragment.length <= 12 && /^[a-z0-9_-]+$/i.test(fragment) && /[A-Z0-9_-]/.test(fragment))
    && decodesAsBinaryBase64(fragments.join(''));
}
/** Single inert-JSON validator shared by contract parsing and the content-object domain. */
export function validateWhiteboardExtensionData(value: unknown, depth = 0, key = ''): void {
  if (depth > 8) throw new Error('UNSAFE_EXTENSION');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') {
    if (/^(data|blob):/i.test(value.trim())) throw new Error('UNSAFE_EXTENSION_URL');
    const compact = value.trim();
    if (compact && BINARY_KEY.test(key)) throw new Error('UNSAFE_EXTENSION_BINARY');
    if (compact && OPAQUE_KEY.test(key) && decodesAsBinaryBase64(compact)) throw new Error('UNSAFE_EXTENSION_BINARY');
    const base64Like = compact.length >= 8 && compact.length % 4 === 0 && /^[a-z0-9+/_-]*={0,2}$/i.test(compact);
    if (base64Like && (compact.length >= 128 || /[+/=]/.test(compact))) throw new Error('UNSAFE_EXTENSION_BINARY');
    return;
  }
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new Error('UNSAFE_EXTENSION'); return; }
  if (Array.isArray(value)) {
    const possibleBytes = value.filter(item => item !== null);
    const bytes = possibleBytes.length > 0 && possibleBytes.every(item => Number.isInteger(item) && item >= 0 && item <= 255);
    const mixedBytes = value.some(item => typeof item === 'number') && value.filter(item => typeof item === 'number').every(item => Number.isInteger(item) && item >= 0 && item <= 255);
    if (bytes || mixedBytes || (BINARY_KEY.test(key) && value.length > 0) || (OPAQUE_KEY.test(key) && hasFragmentedBinary(value))) throw new Error('UNSAFE_EXTENSION_BINARY');
    value.forEach(item => validateWhiteboardExtensionData(item, depth + 1, key)); return;
  }
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) throw new Error('UNSAFE_EXTENSION_BINARY');
  if (OPAQUE_KEY.test(key) && hasFragmentedBinary(value)) throw new Error('UNSAFE_EXTENSION_BINARY');
  for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) {
    if (['__proto__', 'constructor', 'prototype'].includes(childKey)) throw new Error('UNSAFE_EXTENSION');
    validateWhiteboardExtensionData(child, depth + 1, `${key}.${childKey}`);
  }
}
export const WhiteboardObjectId = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);
/** Native tree identity is carried by edges; node metadata never duplicates parentage. */
export const WhiteboardMindmapMetadata = z.discriminatedUnion('role', [
  z.object({version:z.literal(1),role:z.literal('node'),treeId:WhiteboardObjectId,collapsed:z.boolean()}).strict(),
  z.object({version:z.literal(1),role:z.literal('edge'),treeId:WhiteboardObjectId,siblingOrder:z.string().min(1).max(128)}).strict(),
]);
export type WhiteboardMindmapMetadata = z.infer<typeof WhiteboardMindmapMetadata>;
export const WhiteboardGeometry = z.object({
  x: z.number().finite().min(-1000000).max(1000000), y: z.number().finite().min(-1000000).max(1000000),
  width: z.number().finite().positive().max(100000), height: z.number().finite().positive().max(100000),
  rotation: z.number().finite().min(-360).max(360),
}).strict();
export type WhiteboardGeometry = z.infer<typeof WhiteboardGeometry>;
export const WhiteboardStyle = z.object({
  fill: z.string().max(64).optional(), stroke: z.string().max(64).optional(),
  color: z.string().max(64).optional(), fontSize: z.number().min(8).max(200).optional(),
}).strict();
export const WhiteboardExtensionData = z.record(z.unknown()).superRefine((value, ctx) => {
  try {
    const encoded = JSON.stringify(value);
    if (new TextEncoder().encode(encoded).length > WHITEBOARD_LIMITS.extensionBytes) throw new Error();
    validateWhiteboardExtensionData(value);
    if (value.mindmap !== undefined) WhiteboardMindmapMetadata.parse(value.mindmap);
  } catch (error) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: error instanceof Error && error.message.startsWith('UNSAFE_EXTENSION') ? error.message : 'Extension must be bounded plain JSON' });
  }
});
export const WhiteboardPoint = z.object({ x: z.number().finite().min(-1000000).max(1000000), y: z.number().finite().min(-1000000).max(1000000) }).strict();
export const WHITEBOARD_CONNECTOR_LIMITS = { defaultStrokeWidth: 2, strokeWidthMin: 1, strokeWidthMax: 24, waypointsMax: 8, freeWaypointsMax: 64, labelOffsetMax: 1000000 } as const;
export const WhiteboardConnectorRoute = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('curve'), startOffset: WhiteboardPoint, endOffset: WhiteboardPoint }).strict(),
  z.object({ kind: z.literal('free'), waypoints: z.array(WhiteboardPoint).max(WHITEBOARD_CONNECTOR_LIMITS.freeWaypointsMax) }).strict(),
  z.object({ kind: z.literal('elbow'), waypoints: z.array(WhiteboardPoint).min(1).max(WHITEBOARD_CONNECTOR_LIMITS.waypointsMax) }).strict(),
]);
export type WhiteboardConnectorRoute = z.infer<typeof WhiteboardConnectorRoute>;
export const WhiteboardConnectorLabelPosition = z.object({ t: z.number().finite().min(0).max(1), normalOffset: z.number().finite().min(-WHITEBOARD_CONNECTOR_LIMITS.labelOffsetMax).max(WHITEBOARD_CONNECTOR_LIMITS.labelOffsetMax) }).strict();
export type WhiteboardConnectorLabelPosition = z.infer<typeof WhiteboardConnectorLabelPosition>;
export const WhiteboardConnector = z.object({
  from: WhiteboardObjectId.optional(), to: WhiteboardObjectId.optional(),
  fromPoint: WhiteboardPoint.optional(), toPoint: WhiteboardPoint.optional(),
  /** Local pixel displacement from the attached anchor, rotated with its object. */
  fromOffset: WhiteboardPoint.optional(), toOffset: WhiteboardPoint.optional(),
  fromAnchor: z.enum(['top', 'right', 'bottom', 'left', 'center']).optional(),
  toAnchor: z.enum(['top', 'right', 'bottom', 'left', 'center']).optional(),
  type: z.enum(['straight', 'elbow', 'curve', 'free']).optional(),
  startStyle: z.enum(['none', 'arrow', 'circle', 'diamond']).optional(),
  endStyle: z.enum(['none', 'arrow', 'circle', 'diamond']).optional(),
  lineStyle: z.enum(['solid', 'dashed', 'dotted']).optional(),
  label: z.string().max(1000).optional(), semanticRelation: z.string().max(256).optional(),
  strokeWidth: z.number().finite().min(WHITEBOARD_CONNECTOR_LIMITS.strokeWidthMin).max(WHITEBOARD_CONNECTOR_LIMITS.strokeWidthMax).optional(),
  route: WhiteboardConnectorRoute.optional(),
  labelPosition: WhiteboardConnectorLabelPosition.optional(),
}).strict().superRefine((connector, ctx) => {
  if (connector.route && connector.route.kind !== (connector.type ?? 'straight')) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Route kind must match connector type' });
  if (connector.fromOffset && !connector.from) ctx.addIssue({code:z.ZodIssueCode.custom,message:'Offset requires attached from endpoint'});
  if (connector.toOffset && !connector.to) ctx.addIssue({code:z.ZodIssueCode.custom,message:'Offset requires attached to endpoint'});
  if (Boolean(connector.from) === Boolean(connector.fromPoint)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Connector from endpoint must be attached or free' });
  if (Boolean(connector.to) === Boolean(connector.toPoint)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Connector to endpoint must be attached or free' });
});
export type WhiteboardConnector = z.infer<typeof WhiteboardConnector>;
export const WhiteboardObject = z.object({
  id: WhiteboardObjectId, schemaVersion: z.literal(1),
  kind: z.enum(['sticky', 'text', 'rectangle', 'ellipse', 'frame', 'group', 'connector', 'image', 'drawing', 'extension']),
  geometry: WhiteboardGeometry, text: z.string().max(WHITEBOARD_LIMITS.text), style: WhiteboardStyle,
  parentId: WhiteboardObjectId.nullable().default(null), orderKey: z.string().max(128).default(''),
  locked: z.boolean().optional(), hidden: z.boolean().optional(), zIndex: WhiteboardLayer.optional(),
  connector: WhiteboardConnector.optional(),
  restoredFrom: WhiteboardObjectId.optional(),
  extensionData: WhiteboardExtensionData.optional(),
}).strict().superRefine((object, ctx) => {
  if (object.extensionData?.mindmap) {
    const metadata = WhiteboardMindmapMetadata.parse(object.extensionData.mindmap);
    if (object.kind !== (metadata.role === 'node' ? 'sticky' : 'connector')) ctx.addIssue({code:z.ZodIssueCode.custom,message:'Mindmap metadata requires native sticky or connector'});
  }
  if ((object.kind === 'connector') !== Boolean(object.connector)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Connector endpoints required only for connector objects' });
});
export type WhiteboardObject = z.infer<typeof WhiteboardObject>;
const WhiteboardExtensionValue = z.unknown().superRefine((value, ctx) => {
  const parsed = WhiteboardExtensionData.safeParse({ value });
  if (!parsed.success) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Extension must be bounded plain JSON' });
});
export const WhiteboardCommand = z.union([
  z.object({ type: z.literal('create'), object: WhiteboardObject }).strict(),
  z.object({ type: z.literal('geometry'), id: WhiteboardObjectId, geometry: WhiteboardGeometry }).strict(),
  z.object({ type: z.literal('text'), id: WhiteboardObjectId, index: z.number().int().nonnegative(), deleteCount: z.number().int().nonnegative(), insert: z.string().max(WHITEBOARD_LIMITS.text) }).strict(),
  z.object({ type: z.literal('style'), id: WhiteboardObjectId, style: WhiteboardStyle }).strict(),
  z.object({
    type: z.literal('extension'), id: WhiteboardObjectId,
    key: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/).refine(key => !['__proto__', 'constructor', 'prototype'].includes(key)).optional(),
    value: WhiteboardExtensionValue.optional(), extensionData: WhiteboardExtensionData.nullable().optional(),
  }).strict().superRefine((command, ctx) => {
    const keyed = command.key !== undefined || command.value !== undefined;
    const replacement = command.extensionData !== undefined;
    if (keyed === replacement || (keyed && (command.key === undefined || command.value === undefined))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Extension command must update one key or replace the full extension object' });
  }),
  z.object({ type: z.literal('parent'), id: WhiteboardObjectId, parentId: WhiteboardObjectId.nullable(), orderKey: z.string().max(128) }).strict(),
  z.object({ type: z.literal('state'), id: WhiteboardObjectId, locked: z.boolean().optional(), hidden: z.boolean().optional(), zIndex: WhiteboardLayer.optional() }).strict(),
  z.object({ type: z.literal('connector'), id: WhiteboardObjectId, connector: WhiteboardConnector }).strict(),
  z.object({ type: z.literal('delete'), id: WhiteboardObjectId }).strict(),
  /** Restore the same logical object identity from its durable tombstone. */
  z.object({ type: z.literal('restore'), id: WhiteboardObjectId }).strict(),
]);
export type WhiteboardCommand = z.infer<typeof WhiteboardCommand>;
export const WhiteboardCommandBatch = z.array(WhiteboardCommand).min(1).max(WHITEBOARD_LIMITS.batch);
export const WhiteboardMindmapCommand = z.object({
  action:z.enum(['create-root','add-child','add-sibling','reparent','set-collapsed','layout','delete-subtree','import-mermaid']),
  treeId:WhiteboardObjectId,
  /** Hex Yjs state vector captured before planning: stale geometry/parentage is rejected. */
  expectedStateVector:z.string().max(65536).regex(/^(?:[a-f0-9]{2})+$/),
  commands:WhiteboardCommandBatch,
}).strict().superRefine((command, ctx) => {
  const allowed: Record<typeof command.action, readonly string[]> = {
    'create-root':['create'], 'import-mermaid':['create','geometry'],
    'add-child':['create','geometry','extension'], 'add-sibling':['create','geometry','extension'],
    reparent:['connector','geometry','extension'], 'set-collapsed':['extension','geometry'],
    layout:['geometry'], 'delete-subtree':['delete','geometry'],
  };
  const reject = (message:string) => ctx.addIssue({code:z.ZodIssueCode.custom,message});
  if (command.commands.some(primitive => !allowed[command.action].includes(primitive.type))) reject('Mindmap action cannot issue this primitive command');
  if (command.action === 'create-root' && (command.commands.length !== 1 || command.commands[0]?.type !== 'create' || command.commands[0].object.id !== command.treeId)) reject('Root creation must create its root identity exactly once');
  if (['add-child','add-sibling'].includes(command.action) && command.commands.filter(primitive => primitive.type === 'create').length !== 2) reject('Adding a topic must create one sticky and one tree edge');
  if (command.action === 'reparent' && command.commands.filter(primitive => primitive.type === 'connector').length !== 1) reject('Reparent must change exactly one tree edge');
  if (command.action === 'set-collapsed' && command.commands.filter(primitive => primitive.type === 'extension').length !== 1) reject('Collapse must update exactly one node metadata');
  if (command.action === 'delete-subtree' && !command.commands.some(primitive => primitive.type === 'delete')) reject('Delete subtree must delete a member');
});
export type WhiteboardMindmapCommand = z.infer<typeof WhiteboardMindmapCommand>;


export const WhiteboardLayoutKind = z.enum([
  'align-left', 'align-center', 'align-right', 'align-top', 'align-middle', 'align-bottom',
  'distribute-horizontal', 'distribute-vertical', 'grid', 'row', 'column', 'tidy-up',
  'equal-width', 'equal-height', 'equal-size',
]);
export type WhiteboardLayoutKind = z.infer<typeof WhiteboardLayoutKind>;
export const WhiteboardLayoutCommand = z.object({
  type: z.literal('arrange-objects'), kind: WhiteboardLayoutKind,
  objectIds: z.array(WhiteboardObjectId).min(2).max(WHITEBOARD_LIMITS.layoutSelection),
  gap: z.number().finite().min(0).max(10000).optional(),
  horizontalGap: z.number().finite().min(0).max(10000).optional(),
  verticalGap: z.number().finite().min(0).max(10000).optional(),
  columns: z.number().int().min(1).max(100).optional(),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.objectIds).size !== value.objectIds.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Layout object ids must be unique', path: ['objectIds'] });
});
export type WhiteboardLayoutCommand = z.infer<typeof WhiteboardLayoutCommand>;
