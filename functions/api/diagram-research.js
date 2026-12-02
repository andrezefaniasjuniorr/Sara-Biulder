import {
  formatFriendlyEdgeError,
  handleOptions,
  jsonResponse,
  resolveEdgeApiKeys,
  runDiagramResearchEdge,
} from './_saraEdge.js';

export async function onRequestOptions() {
  return handleOptions();
}

export async function onRequestPost(context) {
  try {
    const body = await context.request.json();
    const apiKeys = resolveEdgeApiKeys(context.request, context.env);
    const result = await runDiagramResearchEdge(apiKeys, body);
    return jsonResponse(result, 200);
  } catch (err) {
    return jsonResponse(
      { error: formatFriendlyEdgeError(err, false) },
      err?.status === 503 ? 503 : 500
    );
  }
}
