import { createRoot } from 'react-dom/client';
import type { WhiteboardObject } from '@repo/contracts/whiteboard-document';
import { BoardDiagramSourceExport } from '../../components/whiteboard/board-diagram-source-export';
import '../../app/globals.css';

function sample(artifactId: string, text: string): WhiteboardObject {
  return {
    id: artifactId, schemaVersion: 1, kind: 'sticky', text,
    geometry: { x: 0, y: 0, width: 100, height: 100, rotation: 0 },
    style: {}, parentId: null, orderKey: artifactId,
    extensionData: { content: {
      type: 'artifact', artifactId, diagramKind: 'flowchart', originalKind: 'node',
      originalStyle: { shape: 'rect' }, sourceId: 'A',
    } },
  };
}

createRoot(document.getElementById('root')!).render(
  <main className="p-4"><BoardDiagramSourceExport objects={[sample('one', 'First handoff'), sample('two', 'Second handoff')]}/></main>,
);
