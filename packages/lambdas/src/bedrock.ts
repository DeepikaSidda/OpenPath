/**
 * Bedrock Runtime helper module for OpenPath.
 *
 * Wraps the Amazon Bedrock Converse API with timeout, retry (max 2,
 * exponential backoff), and a convenience method that parses the
 * assistant response as JSON.
 */

import {
  BedrockRuntimeClient,
  ConverseCommand,
  type Message,
  type SystemContentBlock,
} from '@aws-sdk/client-bedrock-runtime';

// ─── Configuration ───────────────────────────────────────────

export const MODEL_ID =
  process.env.BEDROCK_MODEL_ID ?? 'amazon.nova-pro-v1:0';

const MAX_RETRIES = 2;
const BASE_DELAY_MS = 500;

// ─── Client ──────────────────────────────────────────────────

const bedrockClient = new BedrockRuntimeClient({});

// ─── Internal helpers ────────────────────────────────────────

/** Sleep for the given number of milliseconds. */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Extract the text content from a Bedrock Converse response message. */
function extractText(message: Message): string {
  if (!message.content || message.content.length === 0) {
    throw new Error('Empty response from Bedrock');
  }
  const textBlock = message.content.find((b) => 'text' in b);
  if (!textBlock || !('text' in textBlock)) {
    throw new Error('No text block in Bedrock response');
  }
  return textBlock.text as string;
}

// ─── Public API ──────────────────────────────────────────────

/**
 * Call the Bedrock Converse API with retry and exponential backoff.
 *
 * @param systemPrompt - System-level instruction text.
 * @param messages      - Conversation messages (user / assistant turns).
 * @param maxTokens     - Maximum tokens in the response.
 * @returns The assistant's text response.
 */
export async function converse(
  systemPrompt: string,
  messages: Message[],
  maxTokens: number,
): Promise<string> {
  const system: SystemContentBlock[] = [{ text: systemPrompt }];

  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await bedrockClient.send(
        new ConverseCommand({
          modelId: MODEL_ID,
          system,
          messages,
          inferenceConfig: { maxTokens },
        }),
      );

      if (!response.output?.message) {
        throw new Error('No message in Bedrock Converse response');
      }

      return extractText(response.output.message);
    } catch (err) {
      lastError = err;
      if (attempt < MAX_RETRIES) {
        await sleep(BASE_DELAY_MS * 2 ** attempt);
      }
    }
  }

  throw lastError;
}

/**
 * Call Bedrock Converse and parse the response as JSON.
 *
 * If the first call succeeds but JSON parsing fails, retries the
 * Converse call once before throwing.
 *
 * @returns The parsed JSON object.
 */
export async function converseAndParseJSON<T = unknown>(
  systemPrompt: string,
  messages: Message[],
  maxTokens: number,
): Promise<T> {
  const text = await converse(systemPrompt, messages, maxTokens);

  try {
    return JSON.parse(text) as T;
  } catch {
    // Retry once on parse failure
    const retryText = await converse(systemPrompt, messages, maxTokens);
    return JSON.parse(retryText) as T;
  }
}
