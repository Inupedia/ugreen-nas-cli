export { UgreenNasClient, SOCKET, type UgreenNasClientOptions } from './client.js'
export { OpenCLIClient, unwrapOpenCLIResult, endpointHost, type OpenCLIClientOptions, type CallOptions, type CallResult } from './protocol/opencli.js'
export type {
  DiagnosticEvent,
  DiagnosticListenerMap,
  RelayRefreshEvent,
  RequestCompleteEvent,
  RequestRetryEvent,
  RequestStartEvent,
  TransportErrorEvent,
} from './protocol/diagnostics.js'
export { assessProbe, type ProbeVerdict } from './probe-shape.js'
export {
  normalizeEndpoint,
  detectUgreenlinkId,
  resolveEndpoint,
  resolveUgreenlinkId,
  UGREENLINK_LOOKUP_URL,
} from './protocol/endpoint.js'
export { encodeMessage, decodeMessage, methodSchema } from './protocol/protobuf.js'
export { loadCatalog, resetCatalogCache } from './catalog/index.js'
export type { ProtoCatalog, ProtoField, ProtoMessage, ProtoMethod, ProtoService } from './catalog/types.js'
export { OpenCLIError } from './errors.js'
export { withRpcSignal } from './protocol/call-context.js'
export { SDK_VERSION, SDK_USER_AGENT } from './version.js'
export { requireConfirmation, localPlan, asServerDryRun, type RiskLevel, type MutationOptions } from './safety.js'
export { classifyProbe, type CapabilityState } from './capabilities.js'
export { socketForService } from './rpc.js'
export { RPC_METHODS, type RpcMethod } from './generated/methods.js'
export type { CatalogMessages, RpcTree, RpcServiceName, RpcMethodName, RpcInput, RpcOutput, RpcResult } from './generated/catalog-types.js'
export { loadPinStore } from './tls/agent.js'
export { redactSecrets, redactValue } from './util/redact.js'
export type { TlsMode, TlsOptions } from './tls/agent.js'
export { createAgents } from './tls/agent.js'
