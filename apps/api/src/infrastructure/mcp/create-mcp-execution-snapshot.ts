import type {DatabasePort} from '../../application/ports/database.port';
import type {ToolExecutionAuthority} from '../../application/agent-run/tool-execution-authority';
import type {ResolveVisibilityDeps} from '../../application/chat/resolve-visibility';
import {PgParentRunControlReader} from '../agent-run/pg-parent-run-control';
import {PgMcpExecutionSnapshot} from './pg-mcp-execution-snapshot';
import type {McpCredentialExecutionBroker} from './mcp-credential-execution-broker';
import type {McpExecutionCall} from './http-mcp-execution';
/** Transport substitution preserves the same capture, per-call authority and receipt store. */
export function createMcpExecutionSnapshot(db:DatabasePort,authority:ToolExecutionAuthority,visibility:ResolveVisibilityDeps,execute:McpExecutionCall,broker?:McpCredentialExecutionBroker){return new PgMcpExecutionSnapshot(db,new PgParentRunControlReader(db),authority,visibility,execute,broker);}
