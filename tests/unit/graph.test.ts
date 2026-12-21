import { expect, it } from "vitest";
import { buildGraph, GraphError } from "../../src/domain/graph";
import {
  AttachmentBody,
  DerivativeBody,
  Envelope,
  ReviewBody,
  VaultHeader,
} from "../../src/domain/schema";
const id = () => crypto.randomUUID();
const vaultId = id(),
  deviceId = id(),
  day = "2024-02-29",
  createdAt = day + "T12:00:00Z";
function entry(entityId = id(), parents: string[] = []) {
  return {
    schema: 1,
    vaultId,
    deviceId,
    entityId,
    objectId: id(),
    kind: "entry",
    parents,
    createdAt,
    deleted: false,
    body: {
      day,
      recordedAt: createdAt,
      zone: "Asia/Shanghai",
      rawText: "合成🍃\n",
      source: "typed",
      attachmentIds: [],
    },
  };
}
it("retains branches and sorts same-day entries, then merges all parents", () => {
  const a = entry(),
    b = entry(),
    c = entry(a.entityId, [a.objectId]),
    d = entry(a.entityId, [a.objectId]);
  const branch = buildGraph([c, b, d, a]);
  expect(branch.heads.get(a.entityId)).toHaveLength(2);
  expect(branch.forDay(day).map((r) => r.objectId)).toEqual(
    [b, c, d].map((r) => r.objectId).sort(),
  );
  const m = entry(a.entityId, [c.objectId, d.objectId]);
  const merged = buildGraph([m, d, c, a]);
  expect(merged.ordered).toEqual([a, d, c, m]);
  expect(merged.forDay(day)).toEqual([m]);
});
it("tombstone does not hide independent same-day entries or history", () => {
  const a = entry(),
    b = entry(),
    del = { ...entry(a.entityId, [a.objectId]), deleted: true, body: null };
  const graph = buildGraph([del, a, b]);
  expect(graph.forDay(day)).toEqual([b]);
  expect(graph.heads.get(a.entityId)).toEqual([del]);
  expect(graph.ordered).toContainEqual(a);
  expect(
    buildGraph([del, a, entry(a.entityId, [del.objectId])]).forDay(day),
  ).toHaveLength(1);
});
it("rejects corrupt snapshots even when cyclic component is disconnected", () => {
  const a = entry(),
    b = entry(a.entityId, [a.objectId]);
  for (const data of [
    [a, a],
    [b],
    [a, entry(id(), [a.objectId])],
    [a, { ...b, vaultId: id() }],
    [entry(), { ...a, parents: [b.objectId] }, b],
    [{ ...a, body: null }],
    [{ ...a, schema: 2 }],
    [{ ...a, body: { ...a.body, day: "2023-02-29" } }],
    [{ ...a, body: { ...a.body, rawText: "中".repeat(140000) } }],
  ])
    expect(() => buildGraph(data)).toThrow(GraphError);
});
it("binds citations and validates attachment sizes", () => {
  const a = entry(),
    ref = { objectId: a.objectId, entityId: a.entityId };
  const generated = {
    source: [ref],
    model: "test",
    promptVersion: "1",
    generatedAt: createdAt,
    text: "test",
  };
  expect(
    DerivativeBody.safeParse({
      ...generated,
      type: "summary",
      providerLabel: "test",
      tags: [],
      day,
      userEdited: false,
    }).success,
  ).toBe(true);
  const review = {
    ...generated,
    from: day,
    to: day,
    citations: [{ label: "test", source: ref }],
  };
  expect(ReviewBody.safeParse(review).success).toBe(true);
  expect(
    ReviewBody.safeParse({ ...review, source: [{ ...ref, objectId: id() }] })
      .success,
  ).toBe(false);
  const file = {
    name: "sample",
    mime: "image/png",
    byteLength: 1,
    sha256: "0".repeat(64),
    chunks: [{ objectId: id(), bytes: 1 }],
  };
  expect(AttachmentBody.safeParse(file).success).toBe(true);
  expect(AttachmentBody.safeParse({ ...file, byteLength: 2 }).success).toBe(
    false,
  );
});
it("validates format only with synthetic byte strings", () => {
  const metadata = { format: 1, vaultId },
    wrappedDek = { ivB64: "A".repeat(16), cipherB64: "A".repeat(64) };
  const header = {
    ...metadata,
    keyEpoch: 1,
    kdf: {
      name: "PBKDF2",
      hash: "SHA-256",
      saltB64: "A".repeat(24),
      iterations: 600000,
    },
    wrappedDek,
  };
  expect(VaultHeader.safeParse(header).success).toBe(true);
  expect(VaultHeader.safeParse({ ...header, format: 2 }).success).toBe(false);
  const envelope = {
    ...metadata,
    ...wrappedDek,
    kind: "revision",
    objectId: id(),
  };
  expect(Envelope.safeParse(envelope).success).toBe(true);
  expect(Envelope.safeParse({ ...envelope, ivB64: "!" }).success).toBe(false);
});
