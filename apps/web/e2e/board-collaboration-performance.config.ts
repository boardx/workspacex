import {execFileSync} from 'node:child_process';
import base from './board-performance-acceptance.config';

// Set in the runner before either production server starts. Worker processes
// inherit this value, even if the local branch moves while Next is compiling.
process.env.BOARD_COLLABORATION_BUILD_SHA ??= execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();

const fullstackDist = '.next-fullstack-e2e';
const collaborationDist = '.next-board-collaboration';
process.env.BOARD_COLLABORATION_BUILD_DIR = collaborationDist;
const webServer = base.webServer.map(server => {
  if (!('NEXT_DIST_DIR' in server.env) || server.env.NEXT_DIST_DIR !== fullstackDist) return server;
  // Use a dedicated build while the isolation wrapper serializes browser suites.
  return {
    ...server,
    command: server.command.replace(fullstackDist, collaborationDist),
    env: {...server.env, NEXT_DIST_DIR: collaborationDist},
  };
});

export default {
  ...base,
  webServer,
  testMatch: /board-collaboration-performance\.spec\.ts/,
  outputDir: '../test-results/board-collaboration-performance',
};
