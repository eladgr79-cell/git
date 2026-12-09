import path from "node:path";
import { readJson, writeJson } from "./store.js";

interface MemoryFile {
  facts: { text: string; at: string }[];
  lastGreetingAt: number;
}

export class MemoryStore {
  private facts: { text: string; at: string }[] = [];
  lastGreetingAt = 0;

  constructor(private readonly file: string) {
    const saved = readJson<MemoryFile>(file, { facts: [], lastGreetingAt: 0 });
    this.facts = Array.isArray(saved.facts) ? saved.facts.slice(-40) : [];
    this.lastGreetingAt = saved.lastGreetingAt || 0;
  }

  remember(text: string): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 240);
    if (!clean) return;
    this.facts.push({ text: clean, at: new Date().toISOString() });
    this.facts = this.facts.slice(-40);
    this.save();
    this.onFact?.(clean);
  }

  onFact?: (text: string) => void;
  extraRecall?: (topic?: string) => string;

  recall(topic?: string): string {
    const rows = topic
      ? this.facts.filter((fact) => fact.text.toLowerCase().includes(topic.toLowerCase()))
      : this.facts;
    const picked = rows.length ? rows : this.facts.slice(-5);
    const facts = picked.map((fact) => fact.text).join("\n");
    const extra = this.extraRecall?.(topic) ?? "";
    return [facts, extra].filter(Boolean).join("\n");
  }

  promptBlock(): string {
    return this.facts.slice(-20).map((fact) => `- ${fact.text}`).join("\n");
  }

  markGreeted(now: number): void {
    this.lastGreetingAt = now;
    this.save();
  }

  private save(): void {
    const body: MemoryFile = { facts: this.facts, lastGreetingAt: this.lastGreetingAt };
    writeJson(path.resolve(this.file), body);
  }
}
