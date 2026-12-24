// The only place the model ids are defined. Override with ANTHROPIC_MODEL / ANTHROPIC_CHAT_MODEL.
export const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

/**
 * The quick model that reads what a WhatsApp message means (thanks, small talk, a new job, a change
 * to the draft) and writes Loro's short conversational replies. It runs on every message, so it is
 * the fast one; writing the invoice itself stays on MODEL.
 */
export const CHAT_MODEL = process.env.ANTHROPIC_CHAT_MODEL || "claude-haiku-5-5";

export const aiConfigured = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY);
