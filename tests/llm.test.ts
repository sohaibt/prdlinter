import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseJsonResponse } from "../src/lib/llm";

const valid = {
  overall_score: 82,
  overall_verdict: "Solid draft with a few gaps.",
  dimensions: [
    {
      name: "Problem",
      score: 8,
      status: "pass",
      issues: [],
      suggestions: ["Keep the user quote."],
    },
  ],
};

describe("parseJsonResponse", () => {
  it("parses a fenced JSON object", () => {
    const result = parseJsonResponse(
      "```json\n" + JSON.stringify(valid) + "\n```"
    );
    assert.equal(result.overall_score, 82);
    assert.equal(result.dimensions[0].name, "Problem");
  });

  it("recovers JSON wrapped in surrounding prose", () => {
    const result = parseJsonResponse(
      `Here is the review:\n${JSON.stringify(valid)}\nThanks.`
    );
    assert.equal(result.overall_verdict, valid.overall_verdict);
  });

  it("throws on malformed JSON", () => {
    assert.throws(
      () => parseJsonResponse("{not json"),
      /unbalanced JSON object|not valid JSON|did not contain a JSON object/i
    );
  });

  it("throws when required keys are missing", () => {
    assert.throws(
      () => parseJsonResponse(JSON.stringify({ overall_verdict: "nope" })),
      /overall_score/
    );
    assert.throws(
      () =>
        parseJsonResponse(
          JSON.stringify({
            overall_score: 70,
            overall_verdict: "ok",
            dimensions: [],
          })
        ),
      /dimensions/
    );
    assert.throws(
      () =>
        parseJsonResponse(
          JSON.stringify({
            overall_score: 70,
            overall_verdict: "ok",
            dimensions: [{ name: "Problem", score: 7, status: "pass" }],
          })
        ),
      /issues/
    );
  });
});
