import Anthropic from "@anthropic-ai/sdk";

/**
 * The one place the app talks to Claude. Server-only: the API key never
 * reaches the browser, and the browser can't call Claude directly.
 *
 * Swapping to a cheaper/faster model is a one-line change here.
 */
export const MODEL = "claude-opus-5-5";

export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

let client: Anthropic | null = null;

/** Lazily created so a missing key doesn't crash the app at import time. */
export function getClient(): Anthropic {
  // The SDK retries rate limits, overloads and network blips with backoff.
  client ??= new Anthropic({ maxRetries: 2, timeout: 55_000 });
  return client;
}

/**
 * Turn any failure into a message a business user can act on. The full
 * error (status, request id) is logged on the server only.
 */
export function describeAiError(err: unknown): string {
  console.error("AI request failed:", err);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return "The AI service rejected the API key. Check ANTHROPIC_API_KEY on the server.";
  }
  if (err instanceof Anthropic.RateLimitError) {
    return "The AI service is rate limiting requests right now. Wait a minute and try again.";
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return "The AI service took too long to respond. Try again, or narrow the date range.";
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return "Couldn't reach the AI service. Check the network connection and try again.";
  }
  if (err instanceof Anthropic.InternalServerError) {
    return "The AI service is having problems right now (it may be overloaded). Try again shortly.";
  }
  if (err instanceof Anthropic.BadRequestError) {
    return "The AI service couldn't process this request. Try a shorter question or a different view.";
  }
  if (err instanceof Anthropic.APIError) {
    return `The AI service returned an error (${err.status ?? "unknown"}). Try again shortly.`;
  }
  return "Something went wrong generating the analysis. Try again.";
}
