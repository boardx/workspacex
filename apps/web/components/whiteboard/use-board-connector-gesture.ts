"use client";

import { WHITEBOARD_CONNECTOR_LIMITS } from "@repo/contracts/whiteboard-document";
import { useCallback, useEffect, useRef, useState } from "react";
import { connectorLabelPlacement, connectorPathHandles, type ConnectorRelationship, type ConnectorType, type SpatialCommand, type SpatialPrecondition, type WhiteboardObject } from "@repo/whiteboard-core";
import type { BoardViewport } from "./fabric/board-fabric-object";
import type { ConnectorOverlayPointerEvent, ConnectorHandleKind } from "./board-connector-handles";
import { connectorEndpointChange, connectorGestureChange, connectorGestureSnap, connectorRelationshipFromObject, connectorResolvedPath, type ConnectorScenePoint } from "./connector-gesture";

type CaptureTarget = HTMLElement | SVGElement;
interface Gesture {
  nodes?: ConnectorScenePoint[];
  pointerId: number;
  target: CaptureTarget;
  id: string;
  creating: boolean;
  kind: ConnectorHandleKind;
  handleId: string | null;
  initial: ConnectorScenePoint;
  current: ConnectorScenePoint;
  before: ConnectorRelationship;
  baseline: string | null;
  originalConnector?: WhiteboardObject["connector"];
  handleOrigin?: ConnectorScenePoint;
  heldSnapTargetId?: string;
  heldSnapTarget?: WhiteboardObject;
  bypass: boolean;
  moved: boolean;
  previewRevision: number;
}
interface Props {
  objects: readonly WhiteboardObject[];
  readLiveObjects?: () => readonly WhiteboardObject[];
  viewport: BoardViewport;
  blocked: boolean;
  selectedId: string | null;
  host: () => HTMLElement | null;
  execute: (command: SpatialCommand, preconditions?: SpatialPrecondition[]) => boolean;
  onCreated: (id: string) => void;
  onFailure: () => void;
}

export function useBoardConnectorGesture(props: Props) {
  const latest = useRef(props); latest.current = props;
  const activeRef = useRef<Gesture | null>(null);
  const spaceHeld = useRef(false);
  const [active, setActive] = useState<Gesture | null>(null);
  const scenePoint = (event: ConnectorOverlayPointerEvent) => {
    const { viewport, host } = latest.current, rect = host()?.getBoundingClientRect();
    if (!rect) return null;
    return { x: (event.clientX - rect.left - viewport.panX) / viewport.zoom, y: (event.clientY - rect.top - viewport.panY) / viewport.zoom };
  };
  const cancel = useCallback(() => {
    const old = activeRef.current; activeRef.current = null; setActive(null);
    if (old?.target.hasPointerCapture?.(old.pointerId)) old.target.releasePointerCapture(old.pointerId);
  }, []);
  const legal = (gesture: Gesture, objects = latest.current.objects) => {
    const { blocked } = latest.current;
    if (blocked) return false;
    if (!gesture.creating) {
      const edge = objects.find(object => object.id === gesture.id);
      if (!edge || edge.locked || edge.hidden) return false;
      if (gesture.kind === 'from' || gesture.kind === 'to') {
        // A held endpoint owns only its own slots. A remote move of the other
        // endpoint is allowed, while owned endpoint/route/appearance changes cancel.
        const opposite = gesture.kind === 'from' ? 'to' : 'from';
        const unchanged = (connector: WhiteboardObject['connector']) => {
          const fields: Record<string, unknown> = { ...connector };
          for (const key of [opposite, `${opposite}Point`, `${opposite}Anchor`, `${opposite}Offset`]) delete fields[key];
          return JSON.stringify(fields);
        };
        if (unchanged(edge.connector) !== unchanged(gesture.originalConnector)) return false;
      } else if (JSON.stringify(edge.connector) !== gesture.baseline) return false;
      return [edge.connector?.from, edge.connector?.to].every(id => !id || objects.some(object => object.id === id && !object.locked && !object.hidden));
    }
    return [gesture.before.from, gesture.before.to].every(id => !id || objects.some(object => object.id === id && !object.locked && !object.hidden));
  };
  const project = (gesture: Gesture, objects = latest.current.objects) => {
    const { viewport } = latest.current;
    if (gesture.nodes) {
      const nodes = gesture.nodes;
      const snap=connectorGestureSnap(objects,gesture.current,viewport.zoom,gesture.before.from?[gesture.before.from]:[],gesture.bypass);
      const relationship=connectorEndpointChange({...gesture.before,route:{kind:'free',waypoints:nodes.slice(1,nodes[nodes.length-1]!.x===gesture.current.x && nodes[nodes.length-1]!.y===gesture.current.y ? -1 : undefined)}},'to',gesture.current,snap);
      return {relationship,snap};
    }
    const relationship = gesture.creating ? gesture.before : connectorRelationshipFromObject(objects.find(object => object.id === gesture.id)!) ?? gesture.before;
    if (gesture.kind === "from" || gesture.kind === "to") {
      const opposite = gesture.kind === "from" ? relationship.to : relationship.from;
      const snap = connectorGestureSnap(objects, gesture.current, viewport.zoom, [gesture.id, ...(opposite ? [opposite] : [])], gesture.bypass);
      return { relationship: connectorEndpointChange(relationship, gesture.kind, gesture.current, snap), snap };
    }
    const path = connectorResolvedPath(gesture.before, objects);
    const current = gesture.handleOrigin ? { x: gesture.handleOrigin.x + gesture.current.x - gesture.initial.x, y: gesture.handleOrigin.y + gesture.current.y - gesture.initial.y } : gesture.current;
    return { relationship: path ? { ...relationship, ...connectorGestureChange(gesture.before, path, gesture.kind, gesture.handleId, current, gesture.initial, objects) } : relationship, snap: null };
  };
  const begin = (gesture: Gesture, event: ConnectorOverlayPointerEvent) => {
    if (activeRef.current || event.button !== 0 || spaceHeld.current || latest.current.blocked || !legal(gesture)) return;
    event.preventDefault(); event.stopPropagation();
    latest.current.host()?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    activeRef.current = gesture; setActive(gesture);
  };
  const onPointerDown = (kind: ConnectorHandleKind, handleId: string | null, event: ConnectorOverlayPointerEvent) => {
    const object = latest.current.objects.find(object => object.id === latest.current.selectedId);
    const before = object && connectorRelationshipFromObject(object), point = scenePoint(event);
    if (!before || !point) return;
    const path = connectorResolvedPath(before, latest.current.objects);
    const handleOrigin = path && kind === "route" ? connectorPathHandles(path).find(handle => handle.id === handleId)?.point : path && kind === "label" ? connectorLabelPlacement(path, before.labelPosition).point : undefined;
    begin({ pointerId: event.pointerId, target: event.currentTarget, id: object.id, creating: false, kind, handleId, handleOrigin, initial: point, current: point, before, baseline: JSON.stringify(object.connector), originalConnector: object.connector, bypass: event.metaKey || event.ctrlKey, moved: false, previewRevision: 1 }, event);
  };
  const beginCreation = (before: ConnectorRelationship, event: ConnectorOverlayPointerEvent) => {
    const point = scenePoint(event); if (!point) return;
    begin({ pointerId: event.pointerId, target: event.currentTarget, id: crypto.randomUUID(), creating: true, kind: "to", handleId: null, initial: point, current: point, before, baseline: null, bypass: event.metaKey || event.ctrlKey, moved: false, previewRevision: 1 }, event);
  };
  const beginFreeCreation = (type: ConnectorType, event: ConnectorOverlayPointerEvent) => {
    const point = scenePoint(event); if (!point) return;
    if (type === 'free') {
      event.preventDefault(); event.stopPropagation(); latest.current.host()?.focus({preventScroll:true});
      if (latest.current.blocked || event.button !== 0 || spaceHeld.current) return;
      const old = activeRef.current;
      if (old?.nodes) {
        if (Math.hypot(point.x-old.nodes[old.nodes.length-1]!.x,point.y-old.nodes[old.nodes.length-1]!.y)*latest.current.viewport.zoom < 3) return;
        if (old.nodes.length >= WHITEBOARD_CONNECTOR_LIMITS.freeWaypointsMax + 2) { latest.current.onFailure(); return; }
        const next = {...old,nodes:[...old.nodes,point],current:point,bypass:event.metaKey||event.ctrlKey,previewRevision:old.previewRevision+1}; next.heldSnapTargetId=project(next).snap?.objectId; activeRef.current=next;setActive(next); return;
      }
      const startSnap=connectorGestureSnap(latest.current.objects,point,latest.current.viewport.zoom,[],event.metaKey||event.ctrlKey);
      const start=startSnap?.point??point;
      const before: ConnectorRelationship = {...(startSnap?{from:startSnap.objectId}:{fromPoint:start}),toPoint:start,type:'free',route:{kind:'free',waypoints:[]},fromAnchor:startSnap?.anchor??'right',toAnchor:'left',startStyle:'none',endStyle:'arrow',lineStyle:'solid',label:'',semanticRelation:''};
      const next: Gesture = {nodes:[start],pointerId:event.pointerId,target:event.currentTarget,id:crypto.randomUUID(),creating:true,kind:'to',handleId:null,initial:point,current:point,before,baseline:null,bypass:event.metaKey||event.ctrlKey,moved:false,previewRevision:1}; activeRef.current=next;setActive(next); return;
    }
    const snap = connectorGestureSnap(latest.current.objects, point, latest.current.viewport.zoom, [], event.metaKey || event.ctrlKey);
    const start = snap?.point ?? point;
    beginCreation({ ...(snap ? { from: snap.objectId } : { fromPoint: start }), toPoint: start, fromAnchor: snap?.anchor ?? "right", toAnchor: "left", type, startStyle: "none", endStyle: "arrow", lineStyle: "solid", label: "", semanticRelation: "" }, event);
  };
  const hasMoved = (gesture: Gesture, point: ConnectorScenePoint, snapped = false) => {
    if (gesture.moved) return true;
    const distance = Math.hypot(point.x - gesture.initial.x, point.y - gesture.initial.y);
    // Fine route adjustments and endpoint snaps can already be visible below 3 px.
    return gesture.kind === "route" || snapped ? distance > 0 : distance * latest.current.viewport.zoom >= 3;
  };
  const onPointerMove = (event: ConnectorOverlayPointerEvent) => {
    const gesture = activeRef.current, point = scenePoint(event);
    if (!gesture || (!gesture.nodes && event.pointerId !== gesture.pointerId) || !point) return;
    event.preventDefault(); event.stopPropagation();
    if (!legal(gesture)) { cancel(); return; }
    const next = { ...gesture, current: gesture.nodes && gesture.nodes.length >= WHITEBOARD_CONNECTOR_LIMITS.freeWaypointsMax + 2 ? gesture.nodes[gesture.nodes.length-1]! : point, bypass: event.metaKey || event.ctrlKey, previewRevision: gesture.previewRevision + 1 };
    next.heldSnapTargetId = project(next).snap?.objectId;
    next.heldSnapTarget = latest.current.objects.find(object => object.id === next.heldSnapTargetId);
    next.moved = hasMoved(gesture, point, !next.creating && Boolean(next.heldSnapTarget));
    activeRef.current = next; setActive(next);
  };
  const finishFree = () => {
    const draft=activeRef.current; if (!draft?.nodes) return;
    const nodes=draft.nodes; const live=latest.current.readLiveObjects?.()??latest.current.objects;
    if (nodes.length<2 || !legal(draft,live)) { cancel();return; }
    if(draft.heldSnapTargetId&&!live.some(object=>object.id===draft.heldSnapTargetId&&!object.locked&&!object.hidden)){cancel();return;}
    const final={...draft,current:nodes[nodes.length-1]!};
    const {relationship}=project(final,live);
    cancel();
    try { const accepted=latest.current.execute({type:'create-connector',id:draft.id,relationship},[...new Set([relationship.from,relationship.to].filter((id):id is string=>Boolean(id)))].map(id=>({id,locked:false}))); if(accepted)latest.current.onCreated(draft.id);else latest.current.onFailure(); } catch {latest.current.onFailure();}
  };
  const finishFreeRef = useRef(finishFree); finishFreeRef.current = finishFree;
  const onPointerUp = (event: ConnectorOverlayPointerEvent) => {
    const gesture = activeRef.current;
    if (!gesture || gesture.nodes || event.pointerId !== gesture.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    // Fast/coalesced pointer drags can arrive as down → up with no React move.
    // The release coordinate is authoritative for the drag threshold as well.
    const point = scenePoint(event), final = point ? { ...gesture, current: point, bypass: event.metaKey || event.ctrlKey, moved: hasMoved(gesture, point) } : gesture;
    try {
      // React may not have rendered a remote transaction before this pointer release.
      const liveObjects = latest.current.readLiveObjects?.() ?? latest.current.objects;
      if (!legal(final, liveObjects) || !final.moved) { cancel(); return; }
      const release = project(final, liveObjects);
      let relationship = release.relationship;
      const held = gesture.heldSnapTarget;
      if (!release.snap && held && !final.bypass) {
        const available = liveObjects.some(object => object.id === held.id && !object.locked && !object.hidden);
        if (available && !final.creating) {
          // A pointerup can land just past the snap boundary without a move
          // clearing the cue. Resolve the last held snap against the live board.
          const preview = project(gesture, liveObjects);
          if (preview.snap?.objectId === held.id) relationship = preview.relationship;
        } else if (!available) {
          // Check the former target only to detect a revoked snap. A valid
          // release candidate always wins and historical geometry never commits.
          const intentObjects = [...liveObjects.filter(object => object.id !== held.id), held];
          if (project(final, intentObjects).snap?.objectId === held.id ||
              (!final.creating && project(gesture, intentObjects).snap?.objectId === held.id)) { cancel(); return; }
        }
      }
      if (![relationship.from, relationship.to].every(id => !id || liveObjects.some(object => object.id === id && !object.locked && !object.hidden))) { cancel(); return; }
      const path = connectorResolvedPath(relationship, liveObjects);
      if (JSON.stringify(relationship) === JSON.stringify(final.before) || (final.creating && (!path || path.length * latest.current.viewport.zoom < 3))) { cancel(); return; }
      cancel();
      const endpointEdit = !final.creating && (final.kind === 'from' || final.kind === 'to');
      const priorTargets = endpointEdit ? [final.kind === 'from' ? final.before.from : final.before.to] : [final.before.from, final.before.to];
      const targetIds = new Set([...priorTargets, relationship.from, relationship.to].filter((id): id is string => Boolean(id)));
      const preconditions: SpatialPrecondition[] = [...targetIds].map(id => ({ id, locked: false }));
      if (!final.creating) preconditions.push({ id: final.id, locked: false, connector: endpointEdit ? liveObjects.find(object => object.id === final.id)?.connector : final.originalConnector });
      const endpointChanges: readonly ('from' | 'to')[] | undefined = final.kind === 'from' ? ['from'] : final.kind === 'to' ? ['to'] : final.kind === 'translate' ? ['from', 'to'] : undefined;
      const command: SpatialCommand = final.creating ? { type: 'create-connector', id: final.id, relationship } : { type: 'update-connector', id: final.id, relationship, ...(endpointChanges ? { endpointChanges } : {}) };
      const accepted = latest.current.execute(command, preconditions);
      if (accepted && final.creating) latest.current.onCreated(final.id);
      if (!accepted) latest.current.onFailure();
    } catch { cancel(); latest.current.onFailure(); }
  };
  const onLostPointerCapture = (event?: ConnectorOverlayPointerEvent) => {
    const gesture = activeRef.current;
    // Unrelated Fabric/overlay captures bubble through the editor too.
    if (gesture && !gesture.nodes && (!event || (event.pointerId === gesture.pointerId && event.target === gesture.target))) cancel();
  };
  useEffect(() => {
    const gesture = activeRef.current;
    if (gesture && !legal(gesture)) cancel();
  });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === " " && !(event.target instanceof Element && event.target.closest("input,textarea,[contenteditable=true]"))) { spaceHeld.current = true; if (activeRef.current) cancel(); }
      if (event.key === "Enter" && activeRef.current?.nodes && !(event.target instanceof Element && event.target.closest("input,textarea,[contenteditable=true]"))) {event.preventDefault();finishFreeRef.current();}
      if (event.key === "Escape" && activeRef.current) { event.preventDefault(); cancel(); }
    };
    const keyup = (event: KeyboardEvent) => { if (event.key === " ") spaceHeld.current = false; };
    const blur = () => { spaceHeld.current = false; cancel(); };
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", keydown); window.removeEventListener("keyup", keyup); window.removeEventListener("blur", blur); const old = activeRef.current; activeRef.current = null; if (old?.target.hasPointerCapture?.(old.pointerId)) old.target.releasePointerCapture(old.pointerId); };
  }, [cancel]);
  const projected = active && legal(active) ? project(active) : null;
  const candidateObject = projected?.snap ? props.objects.find(object => object.id === projected.snap!.objectId) : null;
  return { active: Boolean(active), creating: Boolean(active?.creating), id: active?.id ?? null, previewRevision: active?.previewRevision ?? 0, relationship: projected?.relationship ?? null, path: projected ? connectorResolvedPath(projected.relationship, props.objects) : null, snapCandidate: candidateObject ? { id: candidateObject.id, geometry: candidateObject.geometry } : null, beginCreation, beginFreeCreation, finishFree, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: cancel, onLostPointerCapture, cancel };
}
