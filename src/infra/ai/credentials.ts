import Dexie from "dexie";

const vault = new Dexie("lifelog-credentials");
vault.version(1).stores({ keys: "" });
const keys = vault.table<CryptoKey, string>("keys");

type Secret = { iv: number[]; ciphertext: number[] };
const binding = (base: string) => new TextEncoder().encode(base);

export async function seal(base: string, value: string): Promise<Secret> {
  let key = await keys.get("cloud");
  if (!key) {
    const generated = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    key = await vault.transaction("rw", keys, async () => {
      const existing = await keys.get("cloud");
      if (existing) return existing;
      await keys.add(generated, "cloud");
      return generated;
    });
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: binding(base) },
    key,
    new TextEncoder().encode(value),
  );
  return {
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(ciphertext)),
  };
}

export async function unseal(base: string, secret: Secret) {
  const key = await keys.get("cloud");
  if (!key) throw Error("无法读取本机密钥");
  const bytes = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: new Uint8Array(secret.iv),
      additionalData: binding(base),
    },
    key,
    new Uint8Array(secret.ciphertext),
  );
  return new TextDecoder().decode(bytes);
}
