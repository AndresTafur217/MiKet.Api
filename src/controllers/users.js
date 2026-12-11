import bcrypt from "bcryptjs";
import { pool } from "../db/pool.js";
import { httpError } from "../lib/errors.js";
import { inTransaction } from "../lib/transaction.js";

export async function listUsers(_req, res) {
  const { rows } = await pool.query(
    `SELECT u.id, u.first_name AS nombre, u.last_name AS apellidos, u.email AS correo,
            u.document_type AS tipo_de_documento, u.document_number AS numero_documento,
            u.birth_date AS fecha_de_nacimiento, u.hired_at AS fecha_de_ingreso,
            u.phone AS telefono, u.status AS estado, r.name AS id_rol, u.created_at AS fecha_registro
     FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.created_at DESC`,
  );
  res.json({ data: rows });
}

export async function listRoles(_req, res) {
  const { rows } = await pool.query(
    `SELECT name AS id, name AS nombre, permissions, permissions AS funciones,
            salary::float8 AS salario
     FROM roles ORDER BY name`,
  );
  res.json({ data: rows });
}

export async function createRole(req, res) {
  const { name, permissions, salary } = req.validated;
  const { rows } = await pool.query(
    `INSERT INTO roles (name, permissions, salary)
     VALUES ($1, $2, $3)
     RETURNING name AS id, name AS nombre, permissions, permissions AS funciones, salary::float8 AS salario`,
    [name, permissions, salary],
  );
  res.status(201).json({ data: rows[0] });
}

export async function updateRole(req, res) {
  const { currentName, name, permissions, salary } = req.validated;
  const { rows } = await pool.query(
    `UPDATE roles SET name = $1, permissions = $2, salary = $3
     WHERE name = $4
     RETURNING name AS id, name AS nombre, permissions, permissions AS funciones, salary::float8 AS salario`,
    [name, permissions, salary, currentName],
  );
  if (!rows[0]) throw httpError(404, "Rol no encontrado.");
  res.json({ data: rows[0] });
}

export async function deleteRole(req, res) {
  const { name } = req.validated;
  const { rowCount } = await pool.query("DELETE FROM roles WHERE name = $1", [name]);
  if (!rowCount) throw httpError(404, "Rol no encontrado.");
  res.status(204).end();
}

export async function createUser(req, res) {
  const {
    firstName,
    lastName,
    email,
    password,
    phone,
    documentType,
    documentNumber,
    birthDate,
    hiredAt,
    role,
    status,
  } = req.validated;
  const privilegedRoles = new Set(["administrador", "gerente", "supervisor"]);
  if (req.user.role === "supervisor" && privilegedRoles.has(role)) {
    throw httpError(403, "Un supervisor no puede crear cuentas con roles privilegiados.");
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const { rows } = await pool.query(
    `INSERT INTO users (first_name, last_name, email, password_hash, phone, role_id,
       document_type, document_number, birth_date, hired_at, status)
     SELECT $1, $2, $3, $4, $5, id, $7, $8, $9, $10, $11
     FROM roles WHERE name = $6
     RETURNING id, first_name AS nombre, last_name AS apellidos, email AS correo,
       document_type AS tipo_de_documento, document_number AS numero_documento,
       birth_date AS fecha_de_nacimiento, hired_at AS fecha_de_ingreso,
       phone AS telefono, role_id, status AS estado`,
    [
      firstName,
      lastName,
      email,
      passwordHash,
      phone,
      role,
      documentType,
      documentNumber,
      birthDate,
      hiredAt ?? (role === "cliente" ? null : new Date().toISOString().slice(0, 10)),
      status,
    ],
  );
  if (!rows[0]) throw httpError(400, "El rol indicado no existe.");
  const { rows: roleRows } = await pool.query("SELECT name FROM roles WHERE id = $1", [rows[0].role_id]);
  res.status(201).json({ data: { ...rows[0], id_rol: roleRows[0].name } });
}

export async function updateUser(req, res) {
  const { id, status, role, ...optionalFields } = req.validated;
  if (id === req.user.id && status === "inactive") throw httpError(400, "No puedes desactivar tu propia cuenta.");

  const { rows: roleRows } = await pool.query("SELECT id FROM roles WHERE name = $1", [role]);
  if (!roleRows[0]) throw httpError(400, "El rol indicado no existe.");
  const updates = [
    ["status", status],
    ["role_id", roleRows[0].id],
  ];
  const columns = {
    firstName: "first_name",
    lastName: "last_name",
    email: "email",
    phone: "phone",
    documentType: "document_type",
    documentNumber: "document_number",
    birthDate: "birth_date",
    hiredAt: "hired_at",
  };
  for (const [field, column] of Object.entries(columns)) {
    if (optionalFields[field] !== undefined) updates.push([column, optionalFields[field]]);
  }
  const values = updates.map(([, value]) => value);
  values.push(id);
  const setClause = updates.map(([column], index) => `${column} = $${index + 1}`).join(", ");
  const { rows } = await pool.query(
    `UPDATE users SET ${setClause}, updated_at = now()
     WHERE id = $${values.length}
     RETURNING id, first_name AS nombre, last_name AS apellidos, email AS correo,
       document_type AS tipo_de_documento, document_number AS numero_documento,
       birth_date AS fecha_de_nacimiento, hired_at AS fecha_de_ingreso,
       phone AS telefono, status AS estado`,
    values,
  );
  if (!rows[0]) throw httpError(404, "Usuario no encontrado.");
  res.json({ data: { ...rows[0], id_rol: role } });
}

export async function updateProfile(req, res) {
  const { firstName, lastName, phone } = req.validated;
  const { rows } = await pool.query(
    `UPDATE users SET first_name = $1, last_name = $2, phone = $3, updated_at = now()
     WHERE id = $4
     RETURNING id, first_name AS nombre, last_name AS apellidos, email AS correo, phone AS telefono`,
    [firstName, lastName, phone, req.user.id],
  );
  res.json({ data: rows[0] });
}

export async function listAddresses(req, res) {
  const { rows } = await pool.query(
    `SELECT id, city AS ciudad, locality AS localidad, neighborhood AS barrio,
            street_type AS tipo_de_via, street_number AS numero_de_via,
            unit_number AS numero_de_vivienda, complement AS complemento, is_default AS predeterminada
     FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`,
    [req.user.id],
  );
  res.json({ data: rows });
}

export async function listAllAddresses(_req, res) {
  const { rows } = await pool.query(
    `SELECT a.id, a.user_id AS id_usuario, a.city AS ciudad, a.locality AS localidad,
            a.neighborhood AS barrio, a.street_type AS tipo_de_via,
            a.street_number AS numero_de_via, a.unit_number AS numero_de_vivienda,
            a.complement AS complemento, a.is_default AS predeterminada,
            u.first_name AS nombre_usuario, u.last_name AS apellidos_usuario
     FROM addresses a JOIN users u ON u.id = a.user_id
     ORDER BY a.user_id, a.is_default DESC, a.created_at DESC`,
  );
  res.json({ data: rows });
}

export async function listUserAddresses(req, res) {
  const { id: userId } = req.validated;
  const { rows: users } = await pool.query("SELECT id FROM users WHERE id = $1", [userId]);
  if (!users[0]) throw httpError(404, "Usuario no encontrado.");
  const { rows } = await pool.query(
    `SELECT id, user_id AS id_usuario, city AS ciudad, locality AS localidad,
            neighborhood AS barrio, street_type AS tipo_de_via,
            street_number AS numero_de_via, unit_number AS numero_de_vivienda,
            complement AS complemento, is_default AS predeterminada
     FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`,
    [userId],
  );
  res.json({ data: rows });
}

async function insertAddress(userId, input) {
  const { city, streetNumber, locality, neighborhood, streetType, unitNumber, complement, isDefault } = input;
  const address = await inTransaction(async (client) => {
    const { rows: users } = await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (!users[0]) throw httpError(404, "Usuario no encontrado.");
    if (isDefault) await client.query("UPDATE addresses SET is_default = false WHERE user_id = $1", [userId]);
    const { rows } = await client.query(
      `INSERT INTO addresses (user_id, city, locality, neighborhood, street_type, street_number,
         unit_number, complement, is_default)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, city AS ciudad, locality AS localidad, neighborhood AS barrio,
         street_type AS tipo_de_via, street_number AS numero_de_via,
         unit_number AS numero_de_vivienda, complement AS complemento, is_default AS predeterminada`,
      [userId, city, locality, neighborhood, streetType, streetNumber, unitNumber, complement, isDefault],
    );
    return rows[0];
  });
  return address;
}

export async function createAddress(req, res) {
  res.status(201).json({ data: await insertAddress(req.user.id, req.validated) });
}

export async function createAddressForUser(req, res) {
  const { userId, ...address } = req.validated;
  res.status(201).json({ data: await insertAddress(userId, address) });
}

export async function updateManagedAddress(req, res) {
  const { id, userId, city, streetNumber, locality, neighborhood, streetType, unitNumber, complement, isDefault } = req.validated;
  const address = await inTransaction(async (client) => {
    const { rows: currentRows } = await client.query(
      "SELECT user_id FROM addresses WHERE id = $1",
      [id],
    );
    if (!currentRows[0]) throw httpError(404, "Dirección no encontrada.");
    const originalUserId = currentRows[0].user_id;
    const userIds = [...new Set([originalUserId, userId])].sort();
    const { rows: lockedUsers } = await client.query(
      "SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE",
      [userIds],
    );
    if (lockedUsers.length !== userIds.length) throw httpError(404, "Usuario no encontrado.");
    const { rows: addressRows } = await client.query(
      "SELECT user_id FROM addresses WHERE id = $1 FOR UPDATE",
      [id],
    );
    if (!addressRows[0]) throw httpError(404, "Dirección no encontrada.");
    if (addressRows[0].user_id !== originalUserId) {
      throw httpError(409, "La dirección cambió durante la actualización; vuelve a consultar.");
    }
    if (isDefault) {
      await client.query(
        "UPDATE addresses SET is_default = false WHERE user_id = $1 AND id <> $2",
        [userId, id],
      );
    }
    const { rows } = await client.query(
      `UPDATE addresses SET user_id = $1, city = $2, locality = $3, neighborhood = $4,
         street_type = $5, street_number = $6, unit_number = $7, complement = $8, is_default = $9
       WHERE id = $10
       RETURNING id, user_id AS id_usuario, city AS ciudad, locality AS localidad,
         neighborhood AS barrio, street_type AS tipo_de_via, street_number AS numero_de_via,
         unit_number AS numero_de_vivienda, complement AS complemento, is_default AS predeterminada`,
      [userId, city, locality, neighborhood, streetType, streetNumber, unitNumber, complement, isDefault, id],
    );
    return rows[0];
  });
  res.json({ data: address });
}

export async function deleteManagedAddress(req, res) {
  const { id } = req.validated;
  const { rowCount } = await pool.query("DELETE FROM addresses WHERE id = $1", [id]);
  if (!rowCount) throw httpError(404, "Dirección no encontrada.");
  res.status(204).end();
}

export async function setDefaultAddress(req, res) {
  const { id, isDefault } = req.validated;
  const address = await inTransaction(async (client) => {
    const { rows: users } = await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [req.user.id]);
    if (!users[0]) throw httpError(404, "Usuario no encontrado.");
    const { rows: addressRows } = await client.query(
      "SELECT id FROM addresses WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [id, req.user.id],
    );
    if (!addressRows[0]) throw httpError(404, "Dirección no encontrada.");
    if (isDefault) await client.query("UPDATE addresses SET is_default = false WHERE user_id = $1", [req.user.id]);
    const { rows } = await client.query(
      "UPDATE addresses SET is_default = $1 WHERE id = $2 RETURNING id, is_default AS predeterminada",
      [isDefault, id],
    );
    return rows[0];
  });
  res.json({ data: address });
}

export async function deleteAddress(req, res) {
  const { id } = req.validated;
  const { rowCount } = await pool.query(
    "DELETE FROM addresses WHERE id = $1 AND user_id = $2",
    [id, req.user.id],
  );
  if (!rowCount) throw httpError(404, "Dirección no encontrada.");
  res.status(204).end();
}
