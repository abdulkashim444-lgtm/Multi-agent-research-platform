import { APICallError, wrapLanguageModel } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

/**
 * Google Gemini provider via Gemini's OpenAI-compatible endpoint.
 * The API key comes from the GEMINI_API_KEY environment variable and is
 * only ever read on the server.
 */
export function createGeminiProvider(apiKey: string) {
  return createOpenAICompatible({
    name: "google-gemini",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey,
  });
}

function shouldFallBack(error: unknown): boolean {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode ?? 0;
    return error.isRetryable || status === 408 || status === 429 || status >= 500;
  }
  // Network failures (DNS, reset connections) surface as TypeError from fetch.
  return error instanceof TypeError;
}

/**
 * A Gemini model that, if the request fails before any output is produced
 * (e.g. the primary model returns 503 "high demand"), retries the same call
 * once on each fallback model in order. Errors after streaming has started
 * are passed through, since the user may already have seen partial text.
 * Combined with maxRetries: 0 in streamText, a busy model fails over in
 * about a second instead of hanging the UI in "Thinking..." through
 * repeated same-model retries.
 */
export function createGeminiModelWithFallbacks(
  apiKey: string,
  modelIds: string[],
) {
  const provider = createGeminiProvider(apiKey);
  const [primaryId, ...fallbackIds] = modelIds;
  const fallbacks = fallbackIds.map((id) => provider(id));

  return wrapLanguageModel({
    model: provider(primaryId),
    middleware: {
      wrapStream: async ({ doStream, params }) => {
        let lastError: unknown;
        try {
          return await doStream();
        } catch (error) {
          if (!shouldFallBack(error)) throw error;
          lastError = error;
        }
        for (const fallback of fallbacks) {
          try {
            console.warn(
              `Gemini model ${primaryId} unavailable, falling back to ${fallback.modelId}`,
            );
            return await fallback.doStream(params);
          } catch (error) {
            if (!shouldFallBack(error)) throw error;
            lastError = error;
          }
        }
        throw lastError;
      },
    },
  });
}
