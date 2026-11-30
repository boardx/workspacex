import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import { McpInvokeOutput, MCP_EXECUTION_LIMITS } from "@repo/contracts/mcp-execution-snapshot";

/** A succeeded execution receipt must contain a bounded, policy-compatible response. */
export function validateMcpExecutionResult(raw: unknown, outputSchema?: Record<string, unknown>) {
  const result = McpInvokeOutput.parse(raw);
  if (result.isError || Buffer.byteLength(JSON.stringify(result), "utf8") > MCP_EXECUTION_LIMITS.maxResultBytes) {
    throw new Error("mcp_execution_unconfirmed");
  }
  if (outputSchema) {
    const validate = new AjvJsonSchemaValidator().getValidator(outputSchema);
    if (!result.structuredContent || !validate(result.structuredContent).valid) {
      throw new Error("mcp_execution_unconfirmed");
    }
  }
  return result;
}
