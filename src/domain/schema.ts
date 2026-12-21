import { z } from "zod";
const id = z.uuidv4();
const day = z.iso.date();
const instant = z.iso.datetime();
const ids = z
  .array(id)
  .refine((values) => new Set(values).size === values.length);
const text = z.string();
export const SourceRef = z.strictObject({ entityId: id, objectId: id });
const source = z.array(SourceRef).min(1);
const zone = text.refine((timeZone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return !/^[+-]/.test(timeZone);
  } catch {
    return false;
  }
});
export const EntryBody = z.strictObject({
  day,
  occurredAt: instant.optional(),
  zone,
  recordedAt: instant,
  source: z.enum(["typed", "dictation", "handwriting", "photo"]),
  rawText: text,
  attachmentIds: ids,
});
const bytes = z.int().positive();
export const AttachmentBody = z
  .strictObject({
    name: text,
    mime: text.min(1),
    byteLength: bytes,
    sha256: z.string().regex(/^[a-f\d]{64}$/i),
    chunks: z.array(z.strictObject({ objectId: id, bytes })).min(1),
  })
  .refine(
    (a) =>
      a.chunks.reduce((sum, c) => sum + c.bytes, 0) === a.byteLength &&
      new Set(a.chunks.map((c) => c.objectId)).size === a.chunks.length,
  );
const generation = {
  source,
  text,
  model: text,
  promptVersion: text,
  generatedAt: instant,
};
export const DerivativeBody = z.strictObject({
  ...generation,
  type: z.enum(["ocr", "organized", "summary"]),
  day,
  tags: z.array(text),
  memoryAnchors: z.array(text).optional(),
  providerLabel: text,
  userEdited: z.boolean(),
});
export const ReviewBody = z
  .strictObject({
    ...generation,
    from: day,
    to: day,
    question: text.optional(),
    citations: z.array(z.strictObject({ label: text, source: SourceRef })),
  })
  .refine(
    (r) =>
      r.from <= r.to &&
      r.citations.every((c) =>
        r.source.some(
          (s) =>
            s.objectId === c.source.objectId &&
            s.entityId === c.source.entityId,
        ),
      ),
  );
const base = {
  schema: z.literal(1),
  vaultId: id,
  objectId: id,
  entityId: id,
  parents: ids,
  createdAt: instant,
  deviceId: id,
  deleted: z.boolean(),
};
function revision<K extends string, B extends z.ZodType>(kind: K, body: B) {
  return z.strictObject({
    ...base,
    kind: z.literal(kind),
    body: body.nullable(),
  });
}
export const Revision = z
  .discriminatedUnion("kind", [
    revision("entry", EntryBody),
    revision("attachment", AttachmentBody),
    revision("derivative", DerivativeBody),
    revision("review", ReviewBody),
  ])
  .refine((r) => r.deleted || r.body !== null)
  .refine(
    (r) => new TextEncoder().encode(JSON.stringify(r)).length <= 400 * 1024,
  );
const binary = z.base64().refine((s) => btoa(atob(s)) === s, {
  when: (ctx) => z.base64().safeParse(ctx.value).success,
});
const ivB64 = binary.refine((s) => atob(s).length === 12, {
  when: (ctx) => binary.safeParse(ctx.value).success,
});
const header = { format: z.literal(1), vaultId: id };
export const VaultHeader = z.strictObject({
  ...header,
  keyEpoch: z.int().nonnegative(),
  kdf: z.strictObject({
    name: z.literal("PBKDF2"),
    hash: z.literal("SHA-256"),
    saltB64: binary.pipe(text.refine((s) => atob(s).length >= 16)),
    iterations: z.int().min(100000).max(2000000),
  }),
  wrappedDek: z.strictObject({
    ivB64,
    cipherB64: binary.pipe(text.length(64)),
  }),
});
export const Envelope = z.strictObject({
  ...header,
  objectId: id,
  kind: z.enum(["revision", "chunk"]),
  ivB64,
  cipherB64: binary.pipe(text.min(24).refine((s) => atob(s).length >= 16)),
});
export type Revision = z.infer<typeof Revision>;
export type EntryBody = z.infer<typeof EntryBody>;
export type AttachmentBody = z.infer<typeof AttachmentBody>;
export type DerivativeBody = z.infer<typeof DerivativeBody>;
export type ReviewBody = z.infer<typeof ReviewBody>;
export type VaultHeader = z.infer<typeof VaultHeader>;
export type Envelope = z.infer<typeof Envelope>;
export type SourceRef = z.infer<typeof SourceRef>;
