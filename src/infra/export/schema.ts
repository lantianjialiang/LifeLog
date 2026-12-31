import { z } from "zod";
import { content, type Photo, type Review, type Weekly } from "../db/local";

export const settingsSchema = z.strictObject({
  language: z.enum(["zh", "en"]),
  theme: z.enum(["light", "dark"]),
  style: z.enum(["plain", "colorful"]),
  profile: z.strictObject({
    nickname: z
      .string()
      .trim()
      .min(1)
      .refine((v) => Array.from(v).length <= 32),
    avatar: z
      .string()
      .max(512 * 1024)
      .regex(/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/)
      .nullable(),
  }),
});

export type BackupSettings = z.infer<typeof settingsSchema>;

export const draftSchema = z.strictObject({
  day: z.iso.date(),
  text: z.string().min(1),
  base: z.int().nonnegative(),
  token: z.string(),
  index: z.int().optional(),
});

export const trashSchema = z.strictObject({
  id: z.string().min(1),
  page: content.extend({
    version: z.int().positive(),
    updated: z.iso.datetime(),
  }),
  expires: z.int().positive(),
});

export type Extras = {
  weeks: Weekly[];
  reviews: Review[];
  photos?: Photo[];
  /** 已经删掉的照片，导入后不要再复活。 */
  deletedPhotos?: string[];
  drafts?: z.infer<typeof draftSchema>[];
  trash?: z.infer<typeof trashSchema>[];
  settings?: BackupSettings;
};
