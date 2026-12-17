import { describe, expect, it } from "vitest";
import { maskSecrets, maskValue } from "@/lib/secrets/mask-secrets";

/** Fake keys are assembled at run time, so secret scanners do not flag this file. */
const fake = (prefix: string, length: number) => prefix + "aB3dE5fG7hJ9kL1mN0pQ2rS4tU6vW8xY".repeat(4).slice(0, length);

describe("maskSecrets", () => {
  it.each([
    ["Anthropic", fake("sk-" + "ant-api03-", 40)],
    ["OpenAI", fake("sk-" + "proj-", 40)],
    ["GitHub", fake("gh" + "p_", 36)],
    ["GitHub fine-grained", fake("github" + "_pat_", 50)],
    ["GitLab", fake("gl" + "pat-", 20)],
    ["AWS", "AK" + "IA" + "ABCDEFGHIJKLMNOP"],
    ["Google", fake("AI" + "za", 35)],
    ["Slack", fake("xo" + "xb-", 30)],
    ["Stripe", fake("sk" + "_live_", 24)],
    ["Supabase", fake("sb" + "p_", 40)],
    ["npm", fake("np" + "m_", 36)],
    ["Hugging Face", fake("h" + "f_", 34)],
    ["JWT", `${fake("ey" + "J", 20)}.${fake("ey" + "J", 30)}.${fake("", 40)}`],
  ])("hides a %s key", (_name, key) => {
    const masked = maskSecrets(`before ${key} after`);
    expect(masked).not.toContain(key.slice(8));
    expect(masked).toMatch(/^before \[hidden .+\] after$/);
  });

  it.each([
    ["DB_PASSWORD=hunter2hunter2", "hunter2hunter2"],
    ["export API_KEY='abcd-efgh-1234'", "abcd-efgh-1234"],
    ['{"client_secret": "q1w2e3r4t5"}', "q1w2e3r4t5"],
    ['{\\"password\\": \\"q1w2e3r4t5\\"}', "q1w2e3r4t5"],
    ["postgres://app:s3cr3tpass@db.local/main", "s3cr3tpass"],
    ["Authorization: Bearer abcdefghijklmnop1234", "abcdefghijklmnop1234"],
  ])("hides the value in %s", (text, secret) => {
    expect(maskSecrets(text)).not.toContain(secret);
  });

  it("hides a whole private key, even when its end is missing", () => {
    const head = "-----BEGIN RSA " + "PRIVATE KEY-----";
    expect(maskSecrets(`${head}\nMIIEabc\n-----END RSA PRIVATE KEY-----\nok`)).toBe("[hidden private key]\nok");
    expect(maskSecrets(`${head}\nMIIEabc`)).toBe("[hidden private key]");
  });

  it.each([
    "The token count went from 180 to 21",
    "const password: string;",
    "token = process.env.API_TOKEN",
    "src/auth/session.ts",
    "https://example.com/docs?page=2",
    "function maskSecrets(text) { return text }",
  ])("leaves ordinary text alone: %s", text => {
    expect(maskSecrets(text)).toBe(text);
  });

  it("gives the same result when it runs twice", () => {
    const once = maskSecrets(`DB_PASSWORD=hunter2hunter2 ${fake("gh" + "p_", 36)}`);
    expect(maskSecrets(once)).toBe(once);
  });

  it("walks objects and hides values by key name", () => {
    expect(maskValue({ apiKey: "plain", nested: [{ password: "abc" }], count: 3, path: "src/a.ts" })).toEqual({
      apiKey: "[hidden secret value]", nested: [{ password: "[hidden secret value]" }], count: 3, path: "src/a.ts",
    });
  });
});
