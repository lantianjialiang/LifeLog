import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Photo } from "../infra/db/local";
import { deletePhoto, editPhoto, validPhotoImage } from "../infra/db/photos";
import { ActionIcon } from "./ActionIcon";
import { t } from "./language";
import "./memories.css";

async function preparePhoto(file: File, day: string): Promise<Photo> {
  if (
    file.size > 25 * 1024 * 1024 ||
    (file.type !== "" && !file.type.startsWith("image/")) ||
    file.type === "image/svg+xml"
  )
    throw Error("Unsupported image");
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    const scale = Math.min(
      1,
      1920 / Math.max(photo.naturalWidth, photo.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw Error("Canvas unavailable");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(Error("Encoding failed"))),
        "image/jpeg",
        0.85,
      ),
    );
    const bytes = await image.arrayBuffer();
    if (!validPhotoImage(bytes)) throw Error("Invalid JPEG");
    return {
      id: crypto.randomUUID(),
      day,
      added: Date.now(),
      image: bytes,
      title: file.name
        .replace(/\.[^.]+$/, "")
        .slice(0, 100)
        .trim(),
      description: "",
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function PhotoRow({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(
      new Blob([photo.image], { type: "image/jpeg" }),
    );
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [photo.image]);
  const title = photo.title || t("未命名照片", "Untitled photo");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title")).trim();
    const description = String(form.get("description")).trim();
    setBusy(true);
    setError("");
    try {
      await editPhoto(photo.id, title, description);
      setOpen(false);
    } catch {
      setError(t("保存失败，请重试。", "Could not save. Try again."));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!confirm(t("删除这张照片？", "Delete this photo?"))) return;
    setBusy(true);
    setError("");
    try {
      await deletePhoto(photo.id);
    } catch {
      setError(t("删除失败，请重试。", "Could not delete. Try again."));
      setBusy(false);
    }
  }
  return (
    <div className="photoItem">
      <button
        type="button"
        className="photoRow"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setError("");
        }}
      >
        {src && <img className="photoThumb" src={src} alt="" loading="lazy" />}
        <span>
          <b>{title}</b>
          {photo.description && <small>{photo.description}</small>}
        </span>
        <span aria-hidden="true">›</span>
      </button>
      {open && (
        <form className="photoEditor" onSubmit={(event) => void save(event)}>
          {src && <img className="photoPreview" src={src} alt={title} />}
          <label>
            {t("照片标题", "Photo title")}
            <input name="title" maxLength={100} defaultValue={photo.title} />
          </label>
          <label>
            {t("照片说明", "Photo description")}
            <textarea
              name="description"
              rows={3}
              maxLength={500}
              defaultValue={photo.description}
            />
          </label>
          <div className="actions">
            <button className="primary" disabled={busy}>
              {t("保存照片信息", "Save photo details")}
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => void remove()}
            >
              {t("删除照片", "Delete photo")}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </div>
  );
}

export function Photos({ day }: { day: string }) {
  const photos = useLiveQuery(
    async () => {
      const rows = await db.photos.where("day").equals(day).toArray();
      return rows.sort((a, b) => a.added - b.added);
    },
    [day],
    [],
  );
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add(files: File[]) {
    setBusy(true);
    setError("");
    try {
      const photos: Photo[] = [];
      for (const file of files) photos.push(await preparePhoto(file, day));
      await db.transaction("rw", db.photos, () => db.photos.bulkAdd(photos));
    } catch {
      setError(
        t(
          "添加失败。请选择浏览器支持且不超过 25 MB 的照片，或检查可用空间。",
          "Could not add photos. Choose supported images up to 25 MB each or check available storage.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="dayPhotos" aria-label={t("照片", "Photos")}>
      <h2>{t(`照片 · ${photos.length} 张`, `Photos · ${photos.length}`)}</h2>
      {photos.map((photo) => (
        <PhotoRow key={photo.id} photo={photo} />
      ))}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void add(files);
        }}
      />
      <button
        className="soft addPhotos"
        type="button"
        disabled={busy}
        onClick={() => picker.current?.click()}
      >
        <ActionIcon kind="photo" />
        {busy
          ? t("正在添加照片…", "Adding photos…")
          : t("添加照片", "Add photos")}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
