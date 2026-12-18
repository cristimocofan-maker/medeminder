import crypto from "crypto";

const ALGO = "aes-256-gcm";
const KEY_ENV = process.env.ENCRYPTION_KEY ?? "";

const getKey = (): Buffer | null => {
  if (!KEY_ENV || KEY_ENV.trim() === "") return null;

  try {
    // accept base64 or hex (detect)
    if (/^[0-9a-fA-F]+$/.test(KEY_ENV)) {
      return Buffer.from(KEY_ENV, "hex");
    }

    return Buffer.from(KEY_ENV, "base64");
  } catch {
    return null;
  }
};

export const encrypt = (plaintext: string): string => {
  const key = getKey();

  if (!key || key.length !== 32) {
    // no encryption key configured -> return plaintext as-is (not secure)
    // In production you should set ENCRYPTION_KEY env variable (32 bytes base64 or 64 hex)
    return plaintext;
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  // store as base64 of iv|tag|ciphertext
  return Buffer.concat([iv, tag, ciphertext]).toString("base64");
};

export const decrypt = (payload: string): string => {
  const key = getKey();

  if (!key || key.length !== 32) {
    return payload;
  }

  try {
    const data = Buffer.from(payload, "base64");
    const iv = data.slice(0, 12);
    const tag = data.slice(12, 28);
    const ciphertext = data.slice(28);

    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch (err) {
    // if decryption fails, return original payload to avoid breaking reads
    return payload;
  }
};
