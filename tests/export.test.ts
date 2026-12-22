import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exportAsHtml, exportAsMarkdown } from "../src/lib/export";
import type { AnalysisResult } from "../src/lib/llm";

const xssResult: AnalysisResult = {
  overall_score: 61,
  overall_verdict: "Needs work <script>alert(1)</script>",
  dimensions: [
    {
      name: `Clarity <img src=x onerror=alert(1)> & "quotes" 'apos'`,
      score: 4,
      status: "fail",
      issues: [`Missing metric <b>now</b>`],
      suggestions: [`Add a KPI with "quotes" and 'apos'`],
    },
  ],
  growth_focus: {
    skill: `Writing <script>alert("xss")</script>`,
    diagnosis: `Uses raw HTML & quotes`,
    recommendation: `Escape 'everything'`,
  },
};

describe("exportAsHtml", () => {
  it("escapes dimension names, issues, suggestions, and growth_focus", () => {
    const html = exportAsHtml(xssResult);
    assert.equal(html.includes("<img src=x"), false);
    assert.equal(html.includes("<script>alert"), false);
    assert.match(html, /Clarity &lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;quotes&quot; &#39;apos&#39;/);
    assert.match(html, /Missing metric &lt;b&gt;now&lt;\/b&gt;/);
    assert.match(html, /Add a KPI with &quot;quotes&quot; and &#39;apos&#39;/);
    assert.match(html, /Writing &lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/);
    assert.match(html, /Uses raw HTML &amp; quotes/);
    assert.match(html, /Escape &#39;everything&#39;/);
  });
});

describe("exportAsMarkdown", () => {
  it("links to the real GitHub repository", () => {
    const markdown = exportAsMarkdown(xssResult);
    assert.match(markdown, /https:\/\/github.com\/sohaibt\/prdlinter/);
    assert.equal(markdown.includes("your-username/prdlinter"), false);
  });
});
