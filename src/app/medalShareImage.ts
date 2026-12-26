import type { readProfile } from "./Profile";

type Card = ReturnType<typeof readProfile> & {
  name: string;
  rule: string;
  earned: string;
  date: string;
};

async function loadImage(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

export async function medalShareImage(art: SVGSVGElement, card: Card) {
  const svg = art.cloneNode(true) as SVGSVGElement;
  svg.setAttribute("width", "360");
  svg.setAttribute("height", "360");
  const source = new XMLSerializer().serializeToString(svg);
  const defaultAvatar = "./icon-192.png";
  const [badge, avatar] = await Promise.all([
    loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(source)),
    loadImage(card.avatar ?? defaultAvatar).catch(() =>
      loadImage(defaultAvatar),
    ),
  ]);

  const canvas = document.createElement("canvas");
  const width = 720;
  const height = 880;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const center = width / 2;
  ctx.fillStyle = "#1c203c";
  ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(center, 100, 0, center, 100, 620);
  glow.addColorStop(0, "#535983");
  glow.addColorStop(1, "#1c203c");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#c7a75b80";
  ctx.lineWidth = 2;
  ctx.roundRect(26, 26, width - 52, height - 52, 28);
  ctx.stroke();

  const label = (text: string, y: number, font: string, color: string) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, center, y, 610);
  };
  const sans = "system-ui, sans-serif";
  label("LifeLog", 91, "bold 34px Georgia, serif", "#f7df98");
  ctx.save();
  ctx.shadowColor = "#151831b0";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 18;
  ctx.drawImage(badge, 180, 133, 360, 360);
  ctx.restore();
  label(card.name, 551, "600 49px " + sans, "#f7df98");
  label(card.rule, 610, "27px " + sans, "#eef0ff");
  label(card.earned + " · " + card.date, 656, "23px " + sans, "#c3c5dc");

  ctx.strokeStyle = "#c7a75b55";
  ctx.beginPath();
  ctx.moveTo(160, 698);
  ctx.lineTo(560, 698);
  ctx.stroke();

  const avatarY = 756;
  const radius = 32;
  const crop = Math.min(avatar.naturalWidth, avatar.naturalHeight);
  ctx.save();
  ctx.beginPath();
  ctx.arc(center, avatarY, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(
    avatar,
    (avatar.naturalWidth - crop) / 2,
    (avatar.naturalHeight - crop) / 2,
    crop,
    crop,
    center - radius,
    avatarY - radius,
    radius * 2,
    radius * 2,
  );
  ctx.restore();
  ctx.beginPath();
  ctx.arc(center, avatarY, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "#e8cd82";
  ctx.stroke();
  label(card.nickname, 816, "600 29px " + sans, "#eef0ff");

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG encoding failed"));
    }, "image/png");
  });
}
