import Dexie from "dexie";

const vault = new Dexie("lifelog-credentials");
vault.version(1).stores({ keys: "" });
const keys = vault.table<CryptoKey, string>("keys");

export type Secret = { iv: number[]; ciphertext: number[] };

const binding = (base: string) => new TextEncoder().encode(base);

/**
 * 每种凭据用自己的密钥，互不影响。
 * 密钥不可导出，只存在于本机 IndexedDB，清除站点数据即无法恢复密文。
 */
async function keyFor(name: string) {
  const existing = await keys.get(name);
  if (existing) return existing;
  const generated = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return vault.transaction("rw", keys, async () => {
    const current = await keys.get(name);
    if (current) return current;
    await keys.add(generated, name);
    return generated;
  });
}

export async function sealNamed(
  name: string,
  base: string,
  value: string,
): Promise<Secret> {
  const key = await keyFor(name);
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

export async function unsealNamed(name: string, base: string, secret: Secret) {
  const key = await keys.get(name);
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

export async function seal(base: string, value: string): Promise<Secret> {
  return sealNamed("cloud", base, value);
}

export async function unseal(base: string, secret: Secret) {
  return unsealNamed("cloud", base, secret);
}
