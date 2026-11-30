import base from './board-performance-acceptance.config';

export default {
  ...base,
  testMatch: /board-collaboration-performance\.spec\.ts/,
  outputDir: '../test-results/board-collaboration-performance',
};
