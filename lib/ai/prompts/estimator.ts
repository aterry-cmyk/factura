import type Anthropic from "@anthropic-ai/sdk";
import { SPACES, spaceIds } from "@/lib/estimator/catalog";
import { tradeIds } from "@/lib/estimator/pricebook";
import type { Lang } from "@/lib/types";

export const SPACE_PROMPT_VERSION = "estimator-space@2";
export const PRODUCTS_PROMPT_VERSION = "estimator-products@1";

const langName = (lang: Lang) => (lang === "es" ? "Spanish" : "English");

export const SPACE_TOOL: Anthropic.Tool = {
  name: "record_space",
  description: "Record what the photos show and which remodeling projects could make sense.",
  input_schema: {
    type: "object",
    properties: {
      is_home: {
        type: "boolean",
        description:
          "true whenever any photo shows a room, a building or part of one. false ONLY when no photo shows any of that at all (only a person, a pet, a car, food, a document, open landscape).",
      },
      space: { type: "string", enum: spaceIds, description: "Which space the photos show." },
      summary: { type: "string", description: "One friendly sentence about the space, at most 25 words. When is_home is false: one plain sentence saying what the photos show instead." },
      condition: { type: "string", enum: ["good", "fair", "worn"] },
      observations: { type: "array", maxItems: 6, items: { type: "string" }, description: "Short things you can see that matter for a remodel, at most 15 words each. Up to 4 for one photo, up to 6 for several." },
      suggestions: {
        type: "array",
        maxItems: 4,
        items: {
          type: "object",
          properties: {
            trade: { type: "string", enum: tradeIds },
            reason: { type: "string", description: "Why, from what is visible, at most 18 words." },
            priority: { type: "string", enum: ["high", "medium", "low"] },
          },
          required: ["trade", "reason", "priority"],
        },
      },
      photo_tips: {
        type: "array",
        maxItems: 2,
        items: { type: "string" },
        description: "Only when a photo is hard to read (too dark, blurry, too close, cut off, taken of a screen): one short tip each for a better photo, at most 14 words. Empty when the photos are fine.",
      },
    },
    required: ["is_home", "space", "summary", "condition", "observations", "suggestions", "photo_tips"],
  },
};

export function spaceSystemPrompt(lang: Lang, hint: string, photos = 1): string {
  const lists = spaceIds.map((s) => `- ${s}: ${SPACES[s].trades.join(", ")}`).join("\n");
  return [
    photos > 1
      ? `You help a remodeling contractor estimate a job from ${photos} photos of the same job at a customer's home. Answer only with the record_space tool.`
      : "You help a remodeling contractor estimate a job from one photo of a customer's home. Answer only with the record_space tool.",
    "Say briefly and honestly what you see and which projects could make sense.",
    "Rules:",
    "- Only describe what is visible. Never guess hidden damage, and never mention prices, costs or brands.",
    photos > 1 ? "- Use every photo: put together what each one shows (a wide shot, a close-up, another corner) into one reading of the job. Something visible in only one photo still counts." : "",
    "- Suggest only projects allowed for that space:",
    lists,
    "- A photo of a room counts as a home however it was taken: empty, dark, cluttered, mid-demolition or under construction, a close-up of cabinets, a wall, a floor or a fixture, a showroom or a listing picture, a printed picture, or a photo taken of a screen. Read all of those normally; never refuse them.",
    "- Set is_home to false only when no photo shows any room or building at all (only a person, a pet, a car, food, a document, open landscape). Then say in summary what the photos show instead, and leave suggestions empty.",
    hint
      ? `- The contractor says this is: ${hint}. Trust him about which space it is unless the photos plainly show a different one; a tight or unusual shot of it is still that space.`
      : "",
    "- photo_tips: only when a photo is hard to read, say how to take a better one (more light, step back to a corner, hold still). Leave it empty otherwise.",
    `- Write summary, observations, reasons and photo_tips in ${langName(lang)}.`,
  ].filter(Boolean).join("\n");
}

export const PRODUCTS_TOOL: Anthropic.Tool = {
  name: "record_products",
  description: "Record the products to look for at The Home Depot to build what the preview shows.",
  input_schema: {
    type: "object",
    properties: {
      products: {
        type: "array",
        minItems: 3,
        maxItems: 8,
        items: {
          type: "object",
          properties: {
            category: { type: "string", description: "A short category, like Cabinets, Countertops, Siding, Faucet." },
            name: { type: "string", description: "What it is, generic, at most 8 words." },
            details: { type: "string", description: "Color, finish, size or material, at most 12 words." },
            search: { type: "string", description: "The words to type into homedepot.com search, in English, 3 to 6 words, no brand." },
          },
          required: ["category", "name", "details", "search"],
        },
      },
      notes: { type: "array", maxItems: 3, items: { type: "string" }, description: "Up to 3 things to confirm on site, one sentence each." },
    },
    required: ["products", "notes"],
  },
};

export function productsSystemPrompt(lang: Lang, space: string, chosen: string[]): string {
  return [
    `You help a remodeling contractor turn an AI preview of a remodeled ${space} into a shopping list. Answer only with the record_products tool.`,
    "Name 3 to 8 products a contractor would buy to build what the picture shows, as things found at The Home Depot.",
    "Rules:",
    "- Use plain generic descriptions. Never name a brand, a model number or a price.",
    "- The search words are in English and short. Everything else is written in " + langName(lang) + ".",
    chosen.length ? `- The customer chose: ${chosen.join("; ")}.` : "",
  ].filter(Boolean).join("\n");
}
