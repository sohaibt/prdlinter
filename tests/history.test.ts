import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { AnalysisResult } from "../src/lib/llm";
import {
  clearHistory,
  deleteFromHistory,
  getHistory,
  saveToHistory,
} from "../src/lib/history";

const result: AnalysisResult = {
  overall_score: 74,
  overall_verdict: "Needs a clearer metric.",
  dimensions: [
    {
      name: "Metrics",
      score: 6,
      status: "warning",
      issues: ["No success metric"],
      suggestions: ["Add a KPI"],
    },
  ],
};

class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
}

const originalWindow = globalThis.window;
const originalStorage = globalThis.localStorage;

function installBrowser() {
  const storage = new MemoryStorage();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: globalThis,
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: storage,
  });
  return storage;
}

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: originalWindow,
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: originalStorage,
  });
});

describe("getHistory", () => {
  it("returns [] during SSR when window is undefined", () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    assert.deepEqual(getHistory(), []);
  });

  it("returns [] for empty storage", () => {
    installBrowser();
    assert.deepEqual(getHistory(), []);
  });

  it("returns [] for corrupt JSON", () => {
    const storage = installBrowser();
    storage.setItem("prdlinter-history", "{not json");
    assert.deepEqual(getHistory(), []);
  });

  it("returns [] for non-array JSON", () => {
    const storage = installBrowser();
    storage.setItem("prdlinter-history", JSON.stringify({ entries: [] }));
    assert.deepEqual(getHistory(), []);
  });
});

describe("saveToHistory", () => {
  it("strips a markdown heading, truncates long titles, and falls back", () => {
    installBrowser();
    const heading = saveToHistory("# Launch plan", result, "senior-pm", "groq");
    assert.equal(heading.title, "Launch plan");

    const longTitle = "A".repeat(90);
    const truncated = saveToHistory(longTitle, result, "senior-pm", "groq");
    assert.equal(truncated.title, `${"A".repeat(77)}...`);

    const untitled = saveToHistory("   \n\n", result, "senior-pm", "groq");
    assert.equal(untitled.title, "Untitled PRD");
  });

  it("stores a 200-character preview and caps history at 50 entries", () => {
    installBrowser();
    const previewSource = "P".repeat(250);
    const saved = saveToHistory(previewSource, result, "senior-pm", "groq");
    assert.equal(saved.preview, "P".repeat(200));

    for (let i = 0; i < 55; i++) {
      saveToHistory(`Entry ${i}`, result, "senior-pm", "groq");
    }
    assert.equal(getHistory().length, 50);
  });
});

describe("deleteFromHistory and clearHistory", () => {
  it("deletes one entry and can clear the rest", () => {
    installBrowser();
    const first = saveToHistory("First", result, "senior-pm", "groq");
    const second = saveToHistory("Second", result, "senior-pm", "groq");
    deleteFromHistory(first.id);
    assert.deepEqual(
      getHistory().map((entry) => entry.id),
      [second.id]
    );
    clearHistory();
    assert.deepEqual(getHistory(), []);
  });
});
