import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  LocalPessimisticStockSimulator,
  sanitizeNextPath,
  sanitizePostgrestSearch,
} from "../lib/security.ts";

describe("AutoParts Pro — Security & Concurrency Suite", () => {
  it("blocks open redirect payloads in auth callback `next` parameter", () => {
    assert.equal(sanitizeNextPath("/panel-aliado"), "/panel-aliado");
    assert.equal(sanitizeNextPath("/repuestos?query=bosch"), "/repuestos?query=bosch");
    assert.equal(sanitizeNextPath("//evil.com/phish"), "/");
    assert.equal(sanitizeNextPath("https://evil.com"), "/");
    assert.equal(sanitizeNextPath("/\\evil.com"), "/");
    assert.equal(sanitizeNextPath(null), "/");
  });

  it("strips PostgREST .or() filter injection metacharacters from search queries", () => {
    assert.equal(sanitizePostgrestSearch("Bosch 0986"), "Bosch 0986");
    assert.equal(
      sanitizePostgrestSearch("bosch%,estado.eq.PENDIENTE,id.gt.0)"),
      "bosch estado.eq.PENDIENTE id.gt.0"
    );
    assert.equal(sanitizePostgrestSearch("',or(1=1)"), "or 1=1");
  });

  it("serializes 5 concurrent reservations via Promise.all without overselling", async () => {
    const sim = new LocalPessimisticStockSimulator(2);
    const results = await Promise.all([
      sim.reserve(1),
      sim.reserve(1),
      sim.reserve(1),
      sim.reserve(1),
      sim.reserve(1),
    ]);

    const committed = results.filter((r) => r.ok);
    const rejected = results.filter((r) => !r.ok);

    assert.equal(committed.length, 2);
    assert.equal(rejected.length, 3);
    assert.equal(sim.getStock(), 0);
    for (const rej of rejected) {
      assert.equal(rej.code, "23514");
      assert.match(rej.error ?? "", /Stock insuficiente/i);
    }
  });
});
