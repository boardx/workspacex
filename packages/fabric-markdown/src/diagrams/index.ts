/**
 * Barrel that pulls in every diagram plugin so they self-register.
 * Importing this module is what activates er/gantt/pie/... support.
 */
import './er';
import './mindmap';
import './gitgraph';
import './gantt';
import './journey';
import './timeline';
import './pie';
import './quadrant';
import './xychart';
import '../templates-entry';
import './usecase';

export * from './registry';
