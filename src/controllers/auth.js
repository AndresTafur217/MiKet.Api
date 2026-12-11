import bcrypt from "bcryptjs";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";
import { inTransaction } from "../lib/transaction.js";
import { createAuthMailer } from "../lib/auth-mailer.js";
import { httpError } from "../lib/errors.js";

function publicUser(user) {
  return {
    id: user.id,
    nombre: user.first_name,
    apellidos: user.last_name,
    correo: user.email,
    telefono: user.phone,
    id_rol: user.role,
    permisos: user.permissions,
  };
}

function issueToken(user) {
  return jwt.sign({ sub: user.id, ver: user.token_version }, process.env.JWT_SECRET, { expiresIn: "12h" });
}

export async function register(req, res) {
  const { firstName, lastName, email, password, phone } = req.validated;
  const passwordHash = await bcrypt.hash(password, 12);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const codeHash = hashRegistrationCode(email, code);
  const pending = await inTransaction(async (client) => {
    await client.query("DELETE FROM registration_verification_codes WHERE expires_at <= now()");
    const { rows: existingUsers } = await client.query(
      "SELECT id FROM users WHERE lower(email) = $1",
      [email],
    );
    if (existingUsers[0]) return null;

    const { rows: existingCodes } = await client.query(
      "SELECT requested_at FROM registration_verification_codes WHERE email = $1 FOR UPDATE",
      [email],
    );
    if (existingCodes[0] && Date.now() - new Date(existingCodes[0].requested_at).getTime() < 60_000) {
      return null;
    }

    const { rows } = await client.query(
      `INSERT INTO registration_verification_codes (
         email, first_name, last_name, password_hash, phone, code_hash, requested_at, expires_at, attempts
       )
       VALUES ($1, $2, $3, $4, $5, $6, now(), now() + interval '10 minutes', 0)
       ON CONFLICT (email) DO UPDATE SET
         first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name,
         password_hash = EXCLUDED.password_hash,
         phone = EXCLUDED.phone,
         code_hash = EXCLUDED.code_hash,
         requested_at = now(),
         expires_at = now() + interval '10 minutes',
         attempts = 0
       WHERE registration_verification_codes.requested_at <= now() - interval '60 seconds'
       RETURNING email`,
      [email, firstName, lastName, passwordHash, phone, codeHash],
    );
    return rows[0] ? { email, firstName, code, codeHash } : null;
  });

  if (pending) {
    const mailer = createAuthMailer();
    try {
      await mailer.sendRegistrationVerification({
        to: pending.email,
        name: pending.firstName,
        code: pending.code,
      });
    } catch (error) {
      console.error("No se pudo enviar el código de registro.", {
        code: error.code || "SMTP_ERROR",
        responseCode: error.responseCode || null,
      });
      await pool.query(
        "UPDATE registration_verification_codes SET expires_at = now() WHERE email = $1 AND code_hash = $2",
        [pending.email, pending.codeHash],
      );
      throw httpError(503, "No fue posible enviar el código. Revisa la configuración del correo e inténtalo más tarde.");
    }
  }

  res.status(202).json({
    message: "Si el correo está disponible, recibirá un código para verificarlo y crear la cuenta.",
  });
}

export async function login(req, res) {
  const { email, password } = req.validated;
  const { rows } = await pool.query(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.phone, u.password_hash, u.token_version,
            r.name AS role, r.permissions
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE lower(u.email) = $1 AND u.status = 'active'`,
    [email],
  );
  if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) {
    throw httpError(401, "Correo o contraseña incorrectos.");
  }
  const { password_hash: _passwordHash, ...user } = rows[0];
  res.json({ token: issueToken(user), user: publicUser(user) });
}

function hashResetCode(userId, code) {
  return createHmac("sha256", process.env.JWT_SECRET)
    .update(`miket-password-reset-v1:${userId}:${code}`)
    .digest("hex");
}

function hashRegistrationCode(email, code) {
  return createHmac("sha256", process.env.JWT_SECRET)
    .update(`miket-registration-v1:${email}:${code}`)
    .digest("hex");
}

function resetCodeMatches(userId, code, codeHash) {
  const expected = Buffer.from(codeHash, "hex");
  const actual = Buffer.from(hashResetCode(userId, code), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function registrationCodeMatches(email, code, codeHash) {
  const expected = Buffer.from(codeHash, "hex");
  const actual = Buffer.from(hashRegistrationCode(email, code), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function confirmRegistration(req, res) {
  const { email, code } = req.validated;
  const user = await inTransaction(async (client) => {
    const { rows: pendingRows } = await client.query(
      `SELECT first_name, last_name, password_hash, phone, code_hash, expires_at, attempts
       FROM registration_verification_codes
       WHERE email = $1
       FOR UPDATE`,
      [email],
    );
    const pending = pendingRows[0];
    if (!pending || pending.attempts >= 5 || new Date(pending.expires_at).getTime() <= Date.now()) {
      if (pending) await client.query("DELETE FROM registration_verification_codes WHERE email = $1", [email]);
      return null;
    }
    if (!registrationCodeMatches(email, code, pending.code_hash)) {
      await client.query(
        "UPDATE registration_verification_codes SET attempts = attempts + 1 WHERE email = $1",
        [email],
      );
      return null;
    }

    const { rows } = await client.query(
      `INSERT INTO users (first_name, last_name, email, password_hash, phone, role_id)
       SELECT $1, $2, $3, $4, $5, id
       FROM roles
       WHERE name = 'cliente'
       ON CONFLICT DO NOTHING
       RETURNING id, first_name, last_name, email, phone, role_id, token_version`,
      [pending.first_name, pending.last_name, email, pending.password_hash, pending.phone],
    );
    if (!rows[0]) {
      await client.query("DELETE FROM registration_verification_codes WHERE email = $1", [email]);
      return null;
    }
    const { rows: roleRows } = await client.query(
      "SELECT name AS role, permissions FROM roles WHERE id = $1",
      [rows[0].role_id],
    );
    await client.query("DELETE FROM registration_verification_codes WHERE email = $1", [email]);
    return { ...rows[0], ...roleRows[0] };
  });

  if (!user) throw httpError(400, "El código no es válido o expiró. Solicita uno nuevo.");
  res.status(201).json({ token: issueToken(user), user: publicUser(user) });
}

export async function requestPasswordReset(req, res) {
  const mailer = createAuthMailer();
  const { email } = req.validated;
  const reset = await inTransaction(async (client) => {
    const { rows: users } = await client.query(
      "SELECT id, email, first_name FROM users WHERE lower(email) = $1 AND status = 'active' FOR UPDATE",
      [email],
    );
    if (!users[0]) return null;

    const { rows: existingCodes } = await client.query(
      "SELECT requested_at FROM password_reset_codes WHERE user_id = $1 FOR UPDATE",
      [users[0].id],
    );
    if (existingCodes[0] && Date.now() - new Date(existingCodes[0].requested_at).getTime() < 60_000) {
      return null;
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const codeHash = hashResetCode(users[0].id, code);
    await client.query(
      `INSERT INTO password_reset_codes (user_id, code_hash, requested_at, expires_at, attempts)
       VALUES ($1, $2, now(), now() + interval '10 minutes', 0)
       ON CONFLICT (user_id) DO UPDATE SET
         code_hash = EXCLUDED.code_hash,
         requested_at = now(),
         expires_at = now() + interval '10 minutes',
         attempts = 0`,
      [users[0].id, codeHash],
    );
    return { user: users[0], code, codeHash };
  });

  if (reset) {
    try {
      await mailer.sendPasswordReset({ to: reset.user.email, name: reset.user.first_name, code: reset.code });
    } catch (error) {
      console.error("No se pudo enviar el código de restablecimiento.", {
        code: error.code || "SMTP_ERROR",
        responseCode: error.responseCode || null,
      });
      await pool.query(
        "UPDATE password_reset_codes SET expires_at = now() WHERE user_id = $1 AND code_hash = $2",
        [reset.user.id, reset.codeHash],
      );
    }
  }

  res.status(202).json({
    message: "Si el correo corresponde a una cuenta activa, recibirá un código para restablecer la contraseña.",
  });
}

export async function confirmPasswordReset(req, res) {
  const { email, code, newPassword } = req.validated;
  const updated = await inTransaction(async (client) => {
    const { rows: users } = await client.query(
      "SELECT id FROM users WHERE lower(email) = $1 AND status = 'active' FOR UPDATE",
      [email],
    );
    if (!users[0]) return false;

    const userId = users[0].id;
    const { rows: resetCodes } = await client.query(
      "SELECT code_hash, expires_at, attempts FROM password_reset_codes WHERE user_id = $1 FOR UPDATE",
      [userId],
    );
    const reset = resetCodes[0];
    if (!reset || reset.attempts >= 5 || new Date(reset.expires_at).getTime() <= Date.now()) {
      if (reset) await client.query("DELETE FROM password_reset_codes WHERE user_id = $1", [userId]);
      return false;
    }
    if (!resetCodeMatches(userId, code, reset.code_hash)) {
      await client.query(
        "UPDATE password_reset_codes SET attempts = attempts + 1 WHERE user_id = $1",
        [userId],
      );
      return false;
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await client.query(
      `UPDATE users SET password_hash = $1, token_version = token_version + 1, updated_at = now()
       WHERE id = $2`,
      [passwordHash, userId],
    );
    await client.query("DELETE FROM password_reset_codes WHERE user_id = $1", [userId]);
    return true;
  });

  if (!updated) throw httpError(400, "El código no es válido o expiró. Solicita uno nuevo.");
  res.json({ message: "Contraseña actualizada. Inicia sesión con tu nueva contraseña." });
}

export function me(req, res) {
  res.json({ user: publicUser(req.user) });
}
