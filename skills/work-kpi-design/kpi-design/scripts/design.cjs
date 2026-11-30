'use strict';
const { createHash } = require('node:crypto');

function design(request) {
  if (request.syntheticOnly !== true || request.mode !== 'design-new') {
    throw new Error('SYNTHETIC_DESIGN_REQUIRED');
  }
  const { parent, children, tolerance } = request;
  const nodes = [parent, ...children];
  if (new Set(nodes.map(node => node.kpiId)).size !== nodes.length) {
    throw new Error('DUPLICATE_KPI_ID');
  }
  if (children.some(child => child.unit !== parent.unit || child.grain !== parent.grain)) {
    throw new Error('INCOMPATIBLE_SUM_UNIT_OR_GRAIN');
  }
  const childIds = children.map(child => child.kpiId);
  const digest = createHash('sha256').update(JSON.stringify([parent.kpiId, childIds])).digest('hex');
  return {
    mode: request.mode,
    objective: request.objective,
    reviewCadence: request.reviewCadence,
    nodes,
    decompositionChecks: [{
      checkId: 'sum-' + digest,
      parent: parent.kpiId,
      children: childIds,
      relation: 'sum',
      tolerance,
    }],
    definitionRequests: nodes.map(({ kpiId, intent, grain }) => ({
      kpiId, intent, grain,
      ambiguities: ['Resolve the approved definition and windows; confirm coverage and disjoint child groups.'],
    })),
    handoff: 'definitions-and-observations-required',
  };
}

module.exports = { design };
