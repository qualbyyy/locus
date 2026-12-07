import type { AIConfig } from '../../core/types';
import type {
  AiChatRequest,
  AiConversationMessage,
  AiProviderReply,
  AiSendChat,
  AiToolCall,
} from '../types';
import {
  extractPayloadError,
  isRecord,
  parseArgsObject,
  readHttpError,
  readJsonResponse,
  type FetchLike,
} from './http';

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  thought_signature?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

function contentFromMessage(message: AiConversationMessage): GeminiContent {
  if (message.role === 'user') {
    const parts: GeminiPart[] = [];
    for (const image of message.images ?? []) {
      parts.push({
        inlineData: { mimeType: image.mimeType, data: image.dataBase64 },
      });
    }
    if (message.text) parts.push({ text: message.text });
    return { role: 'user', parts };
  }
  if (message.role === 'assistant') {
    if (Array.isArray(message.rawModelParts) && message.rawModelParts.length > 0) {
      return { role: 'model', parts: message.rawModelParts as GeminiPart[] };
    }
    const parts: GeminiPart[] = [];
    if (message.text.trim()) parts.push({ text: message.text });
    for (const call of message.toolCalls) {
      const part: GeminiPart = { functionCall: { name: call.name, args: call.args } };
      if (call.thoughtSignature) {
        part.thoughtSignature = call.thoughtSignature;
      }
      parts.push(part);
    }
    if (parts.length === 0) parts.push({ text: ' ' });
    return { role: 'model', parts };
  }

  let parsed: Record<string, unknown> = { result: message.content };
  try {
    const value = JSON.parse(message.content) as unknown;
    parsed = { result: value };
  } catch {
    // Keep the raw string result.
  }
  return {
    role: 'user',
    parts: [{ functionResponse: { name: message.name, response: parsed } }],
  };
}

function toGeminiContents(messages: AiConversationMessage[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  for (const message of messages) {
    const next = contentFromMessage(message);
    const last = contents[contents.length - 1];
    if (last && last.role === next.role) {
      last.parts.push(...next.parts);
    } else {
      contents.push(next);
    }
  }
  return contents;
}

export function createGeminiSend(
  ai: AIConfig,
  fetchImpl: FetchLike
): AiSendChat {
  return async ({ system, messages, tools, signal }: AiChatRequest) => {
    const apiKey = ai.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error('Нет API-ключа — укажите его в настройках (Ctrl+,)');
    }
    const model = (ai.geminiModel.trim() || 'gemini-4-hydrogen').replace(/^models\//, '');
    const response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: toGeminiContents(messages),
          tools: [
            {
              functionDeclarations: tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters,
              })),
            },
          ],
          generationConfig: { temperature: 0.4 },
        }),
      }
    );

    if (!response.ok) {
      throw new Error(await readHttpError(response));
    }

    const payload = await readJsonResponse(response, 'Gemini');
    if (!isRecord(payload)) {
      throw new Error('Gemini вернул неожиданный ответ');
    }

    const payloadError = extractPayloadError(payload);
    if (payloadError) {
      throw new Error(payloadError);
    }

    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    const first = candidates[0];
    const finishReason =
      isRecord(first) && typeof first.finishReason === 'string'
        ? first.finishReason
        : null;
    if (finishReason === 'MAX_TOKENS') {
      throw new Error(
        'Ответ Gemini оборвался по лимиту токенов (MAX_TOKENS). Попробуйте упростить задачу.'
      );
    }
    const content = isRecord(first) && isRecord(first.content) ? first.content : null;
    const parts = content && Array.isArray(content.parts) ? content.parts : [];

    let text = '';
    const toolCalls: AiToolCall[] = [];
    parts.forEach((rawPart, index) => {
      if (!isRecord(rawPart)) return;
      if (typeof rawPart.text === 'string' && rawPart.thought !== true) {
        text += rawPart.text;
      }
      const call = rawPart.functionCall;
      if (isRecord(call) && typeof call.name === 'string') {
        const thoughtSignature =
          typeof rawPart.thoughtSignature === 'string'
            ? rawPart.thoughtSignature
            : typeof rawPart.thought_signature === 'string'
              ? rawPart.thought_signature
              : undefined;
        toolCalls.push({
          id: `gemini_call_${index}`,
          name: call.name,
          args: parseArgsObject(call.args, call.name),
          ...(thoughtSignature ? { thoughtSignature } : {}),
        });
      }
    });

    if (text.trim() === '' && toolCalls.length === 0) {
      const feedback = isRecord(payload.promptFeedback) ? payload.promptFeedback : null;
      const reason =
        feedback && typeof feedback.blockReason === 'string'
          ? `Запрос заблокирован: ${feedback.blockReason}`
          : finishReason && finishReason !== 'STOP'
            ? `Ответ Gemini остановлен (${finishReason})`
            : 'Gemini вернул пустой ответ';
      throw new Error(reason);
    }

    return {
      text: text.trim(),
      toolCalls,
      ...(parts.length > 0 ? { rawModelParts: parts } : {}),
    } satisfies AiProviderReply;
  };
}
