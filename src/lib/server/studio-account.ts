import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { freeDatabase } from "./free-database";
import type { Session } from "../api";

const apiUrl = () => process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";
export class AccountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function createStudioSession(userId: number | string) {
  const token = randomBytes(24).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  await (await freeDatabase()).batch([
    { sql: "DELETE FROM studio_sessions WHERE expires_at < ?", args: [Date.now()] },
    { sql: "INSERT INTO studio_sessions(token_hash,user_id,expires_at) VALUES (?,?,?)", args: [hash, Number(userId), Date.now() + 30 * 86400000] },
  ]);
  return token;
}
export async function linkCustomerSession(accessToken: unknown) {
  if (typeof accessToken !== "string" || accessToken.length > 4096) throw new AccountError(401, "Please sign in again.");
  const response = await fetch(`${apiUrl()}/customer/me`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new AccountError(401, "Please sign in again.");
  const result = await response.json();
  return { sessionToken: await createStudioSession(result.data.id), user: { email: result.data.email } };
}
export async function authenticateCustomer(mode: "login" | "register", email: string, password: string) {
  if (mode === "register") {
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) throw new AccountError(400, "Use upper case, lower case and a number in your password.");
    const db = await freeDatabase();
    const existing = await db.execute({ sql: "SELECT id FROM customers WHERE email=?", args: [email] });
    if (existing.rows.length) throw new AccountError(409, "This email already has a customer account. Please sign in.");
    try {
      await db.execute({ sql: "INSERT INTO customers(first_name,last_name,email,phone,password_hash) VALUES (?,?,?,?,?)", args: [email.split("@")[0].slice(0,100), "", email, "", await bcrypt.hash(password,12)] });
    } catch (error) {
      if (String(error).includes("UNIQUE")) throw new AccountError(409, "This email already has a customer account. Please sign in.");
      throw error;
    }
  }
  const response = await fetch(`${apiUrl()}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }), cache: "no-store", signal: AbortSignal.timeout(15000) });
  const result = await response.json();
  if (!response.ok) throw new AccountError(response.status, result.message || "Email or password is incorrect.");
  const session = result.data as Session;
  return { sessionToken: await createStudioSession(session.user.id), user: { email: session.user.email }, session };
}
