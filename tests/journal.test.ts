import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ConversationJournal } from "../src/memory/journal.js";

test("conversation history is encrypted at rest and searchable", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "git-journal-"));
  const journal = new ConversationJournal(dir);
  journal.add("user", "תפתח את כרום מחר בבוקר");
  journal.add("model", "אפתח את כרום.");
  journal.add("fact", "Elad likes the office quiet");
  const db = fs.readFileSync(path.join(dir, "conversations.sqlite"));
  assert.equal(db.includes(Buffer.from("כרום")), false);
  assert.equal(db.includes(Buffer.from("quiet")), false);
  const hits = journal.search("כרום");
  assert.equal(hits.length, 2);
  assert.equal(journal.recent(4)[0]?.role, "user");
  journal.clear();
  assert.equal(journal.search().length, 0);
  journal.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
