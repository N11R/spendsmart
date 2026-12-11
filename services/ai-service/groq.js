// Talks to the Groq API. The API key stays here on the server and is
// never sent to the frontend.
//
// AI_MODE=mock skips Groq completely and returns predictable answers, so the
// app can be developed and demoed without an API key or rate limits.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

const GROQ_URL = process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1/chat/completions';
// A Groq model that can read both text and images, and supports tool calling
const MODEL = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';
// Used when GROQ_MODEL is removed or unavailable (preview models can disappear)
const FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b';

// status 429: Groq rate limit; 503: any other AI problem
class GroqError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.status = status;
  }
}

function isMock() {
  return (process.env.AI_MODE || '').toLowerCase() === 'mock';
}

function hasKey() {
  return Boolean(process.env.GROQ_API_KEY);
}

async function send(model, { messages, tools, json }) {
  try {
    return await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        ...(tools && { tools }),
        ...(json && { response_format: { type: 'json_object' } }),
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new GroqError('Could not reach the Groq API. Please try again later.');
  }
}

// Sends a request to Groq and returns the assistant message ({ content, tool_calls })
async function complete({ messages, tools, json = false }) {
  if (!hasKey()) {
    throw new GroqError('The AI is not set up: GROQ_API_KEY is missing. Add it to .env, or set AI_MODE=mock.');
  }

  let response = await send(MODEL, { messages, tools, json });

  // The main model was removed or renamed: try the fallback model once
  if ((response.status === 404 || response.status === 400) && FALLBACK_MODEL && FALLBACK_MODEL !== MODEL) {
    const detail = await response.text();
    if (/model/i.test(detail)) {
      console.error(`Groq model ${MODEL} is unavailable, retrying with ${FALLBACK_MODEL}`);
      response = await send(FALLBACK_MODEL, { messages, tools, json });
    } else {
      console.error(`Groq error ${response.status}: ${detail.slice(0, 300)}`);
      throw new GroqError('The assistant is temporarily unavailable. Please try again later.');
    }
  }

  if (!response.ok) {
    const detail = await response.text();
    console.error(`Groq error ${response.status}: ${detail.slice(0, 300)}`);
    if (response.status === 429) throw new GroqError('The AI is busy (Groq rate limit reached). Wait a minute and try again.', 429);
    if (response.status === 401) throw new GroqError('The AI is not set up correctly (the Groq API key was rejected).');
    throw new GroqError('The assistant is temporarily unavailable. Please try again later.');
  }

  const data = await response.json();
  const message = data.choices?.[0]?.message || {};
  // Some models include their reasoning in <think> tags; keep only the answer
  if (typeof message.content === 'string') {
    message.content = message.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  }
  return message;
}

// Simple text/JSON chat (no tools): returns the reply text
async function chat(messages, { json = false } = {}) {
  const message = await complete({ messages, json });
  return message.content || '';
}

// Pulls the JSON object out of a reply, even if extra text surrounds it
function parseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new GroqError('The AI did not return valid JSON.');
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new GroqError('The AI did not return valid JSON.');
  }
}

module.exports = { chat, complete, parseJson, hasKey, isMock, GroqError, MODEL, FALLBACK_MODEL };
