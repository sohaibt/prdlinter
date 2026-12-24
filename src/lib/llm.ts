import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";
import { PERSONA_PROMPTS, type PersonaId } from "./personas";

export type Provider = "groq" | "anthropic" | "openai" | "gemini";

export interface GrowthFocus {
  skill: string;
  diagnosis: string;
  recommendation: string;
}

export interface InlineAnnotation {
  /** Exact quote from the PRD text (used to locate the annotation) */
  quote: string;
  /** The feedback message */
  comment: string;
  /** Severity level */
  severity: "critical" | "warning" | "suggestion";
  /** Which dimension this relates to */
  dimension: string;
}

export interface AnalysisResult {
  persona?: string;
  overall_score: number;
  overall_verdict: string;
  ship_recommendation?: "ship" | "revise" | "reject";
  ship_rationale?: string;
  dimensions: {
    name: string;
    score: number;
    status: "pass" | "warning" | "fail";
    issues: string[];
    suggestions: string[];
    rewrite_example?: string;
  }[];
  growth_focus?: GrowthFocus;
  annotations?: InlineAnnotation[];
}

function stripMarkdownFences(text: string): string {
  return text.replace(/```(?:json)?\s*/gi, "").replace(/```/g, "").trim();
}

function extractOutermostJsonObject(text: string): string {
  const start = text.indexOf("{");
  if (start === -1) {
    throw new Error("Model response did not contain a JSON object");
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  throw new Error("Model response contained an unbalanced JSON object");
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function assertAnalysisResult(value: unknown): asserts value is AnalysisResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Model response JSON must be an object");
  }

  const result = value as Record<string, unknown>;
  if (!isFiniteNumber(result.overall_score)) {
    throw new Error("Model response is missing a finite overall_score");
  }
  if (typeof result.overall_verdict !== "string") {
    throw new Error("Model response is missing overall_verdict");
  }
  if (!Array.isArray(result.dimensions) || result.dimensions.length === 0) {
    throw new Error("Model response is missing a non-empty dimensions array");
  }

  result.dimensions.forEach((dimension, index) => {
    if (!dimension || typeof dimension !== "object" || Array.isArray(dimension)) {
      throw new Error(`Dimension ${index} must be an object`);
    }
    const dim = dimension as Record<string, unknown>;
    if (typeof dim.name !== "string" || dim.name.length === 0) {
      throw new Error(`Dimension ${index} is missing name`);
    }
    if (!isFiniteNumber(dim.score)) {
      throw new Error(`Dimension ${index} is missing a finite score`);
    }
    if (typeof dim.status !== "string" || dim.status.length === 0) {
      throw new Error(`Dimension ${index} is missing status`);
    }
    if (!Array.isArray(dim.issues)) {
      throw new Error(`Dimension ${index} is missing an issues array`);
    }
    if (!Array.isArray(dim.suggestions)) {
      throw new Error(`Dimension ${index} is missing a suggestions array`);
    }
  });
}

export function parseJsonResponse(text: string): AnalysisResult {
  const unfenced = stripMarkdownFences(text);
  const jsonText = extractOutermostJsonObject(unfenced);

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid JSON";
    throw new Error(`Model response was not valid JSON: ${detail}`);
  }

  assertAnalysisResult(parsed);
  return parsed;
}

export async function analyzePRD(
  prdText: string,
  provider: Provider,
  persona: PersonaId = "senior-pm"
): Promise<AnalysisResult> {
  const systemPrompt = PERSONA_PROMPTS[persona];

  switch (provider) {
    case "groq":
      return analyzeWithGroq(prdText, systemPrompt);
    case "anthropic":
      return analyzeWithAnthropic(prdText, systemPrompt);
    case "openai":
      return analyzeWithOpenAI(prdText, systemPrompt);
    case "gemini":
      return analyzeWithGemini(prdText, systemPrompt);
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
}

async function analyzeWithGroq(
  prdText: string,
  systemPrompt: string
): Promise<AnalysisResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY is not set in .env");

  const model = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.groq.com/openai/v1",
  });
  const response = await client.chat.completions.create({
    model,
    temperature: 0.2,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: `Analyze the following PRD:\n\n${prdText}` },
    ],
  });

  const text = response.choices[0]?.message?.content;
  if (!text) throw new Error("No response from Groq");
  return parseJsonResponse(text);
}

async function analyzeWithAnthropic(
  prdText: string,
  systemPrompt: string
): Promise<AnalysisResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set in .env");

  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5-20250929";
  const client = new Anthropic({ apiKey });
  const message = await client.messages.create({
    model,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [
      {
        role: "user",
        content: `Analyze the following PRD:\n\n${prdText}`,
      },
    ],
  });

  const textBlock = message.content.find((block) => block.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text response from Anthropic");
  }
  return parseJsonResponse(textBlock.text);
}

async function analyzeWithOpenAI(
  prdText: string,
  systemPrompt: string
): Promise<AnalysisResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set in .env");

  const model = process.env.OPENAI_MODEL || "gpt-4.1";
  const client = new OpenAI({ apiKey });
  const response = await client.chat.completions.create({
    model,
    temperature: 0.2,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: `Analyze the following PRD:\n\n${prdText}` },
    ],
  });

  const text = response.choices[0]?.message?.content;
  if (!text) throw new Error("No response from OpenAI");
  return parseJsonResponse(text);
}

async function analyzeWithGemini(
  prdText: string,
  systemPrompt: string
): Promise<AnalysisResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set in .env");

  const model = process.env.GEMINI_MODEL || "gemini-2.5-pro";
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: `Analyze the following PRD:\n\n${prdText}`,
    config: {
      systemInstruction: systemPrompt,
      temperature: 0.2,
    },
  });

  const text = response.text;
  if (!text) throw new Error("No response from Gemini");
  return parseJsonResponse(text);
}
