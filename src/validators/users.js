import { httpError } from "../lib/errors.js";
import {
  booleanValue,
  dateOnly,
  email,
  nonNegativeMoney,
  optionalText,
  password,
  requiredText,
  uuid,
} from "./common.js";

const optionalDate = (value, label) => value == null || value === "" ? null : dateOnly(value, label);
const allowedPermissions = new Set([
  "catalog:read",
  "catalog:manage",
  "favorites:manage",
  "cart:manage",
  "orders:create",
  "orders:read:all",
  "orders:manage",
  "sales:create_pos",
  "sales:read",
  "inventory:read",
  "inventory:manage",
  "payments:read",
  "payments:manage",
  "invoices:read",
  "invoices:manage",
  "reports:read",
  "users:read",
  "users:create",
  "users:update",
  "users:manage",
]);
const protectedRoleNames = new Set([
  "cliente",
  "operador",
  "colaborador",
  "supervisor",
  "auxiliar_bodega",
  "gerente",
  "administrador",
]);

export const rolePath = ({ params }) => {
  const name = requiredText(params.name, "El rol", 50);
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw httpError(400, "El nombre del rol no es válido.");
  return { name };
};

export const roleBody = ({ body }) => {
  const name = requiredText(body.name, "El nombre del rol", 50);
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw httpError(400, "El nombre del rol debe usar minúsculas, números o guion bajo.");
  if (!Array.isArray(body.permissions) || body.permissions.length > allowedPermissions.size + 1) {
    throw httpError(400, "permissions debe ser una lista de permisos válidos.");
  }
  const permissions = body.permissions.map((permission) => requiredText(permission, "El permiso", 50));
  if (new Set(permissions).size !== permissions.length) throw httpError(400, "No repitas permisos.");
  if (permissions.includes("*")) {
    if (!["gerente", "administrador"].includes(name) || permissions.length !== 1) {
      throw httpError(400, "El permiso total solo está permitido para gerente o administrador.");
    }
  } else if (permissions.some((permission) => !allowedPermissions.has(permission))) {
    throw httpError(400, "Uno o más permisos no son reconocidos.");
  }
  return {
    name,
    permissions,
    salary: nonNegativeMoney(body.salary, "El salario"),
  };
};

export const roleUpdate = ({ params, body }) => {
  const { name: currentName } = rolePath({ params });
  const updated = roleBody({ body });
  if (protectedRoleNames.has(currentName) && updated.name !== currentName) {
    throw httpError(400, "Los roles iniciales no se pueden renombrar.");
  }
  return { currentName, ...updated };
};

export const deletableRolePath = ({ params }) => {
  const { name } = rolePath({ params });
  if (protectedRoleNames.has(name)) throw httpError(400, "No se puede eliminar un rol inicial.");
  return { name };
};

export const profile = ({ body }) => ({
  firstName: requiredText(body.firstName, "El nombre", 80),
  lastName: requiredText(body.lastName, "Los apellidos", 100),
  phone: optionalText(body.phone, "El teléfono", 30),
});

export const address = ({ body }) => ({
  city: requiredText(body.city, "La ciudad", 100),
  streetNumber: requiredText(body.streetNumber, "La dirección", 40),
  locality: optionalText(body.locality, "La localidad", 100),
  neighborhood: optionalText(body.neighborhood, "El barrio", 100),
  streetType: optionalText(body.streetType, "El tipo de vía", 40),
  unitNumber: optionalText(body.unitNumber, "El número de vivienda", 40),
  complement: optionalText(body.complement, "El complemento", 200),
  isDefault: body.isDefault === undefined ? false : booleanValue(body.isDefault, "isDefault"),
});

export const addressPath = ({ params }) => ({ id: uuid(params.id, "La dirección") });
export const userPath = ({ params }) => ({ id: uuid(params.userId ?? params.id, "El usuario") });
export const addressForUser = ({ params, body }) => ({
  userId: uuid(params.userId, "El usuario"),
  ...address({ body }),
});
export const updateManagedAddress = ({ params, body }) => ({
  id: uuid(params.id, "La dirección"),
  userId: uuid(body.userId, "El usuario"),
  ...address({ body }),
});

export const updateUser = ({ body, params }) => {
  const status = body.status;
  if (!["active", "inactive"].includes(status)) throw httpError(400, "El estado debe ser active o inactive.");
  const updated = {
    id: uuid(params.id, "El usuario"),
    status,
    role: requiredText(body.role, "El rol", 50),
  };
  if (body.firstName !== undefined) updated.firstName = requiredText(body.firstName, "El nombre", 80);
  if (body.lastName !== undefined) updated.lastName = requiredText(body.lastName, "Los apellidos", 100);
  if (body.email !== undefined) updated.email = email(body.email);
  if (body.phone !== undefined) updated.phone = optionalText(body.phone, "El teléfono", 30);
  if (body.documentType !== undefined) updated.documentType = optionalText(body.documentType, "El tipo de documento", 20);
  if (body.documentNumber !== undefined) updated.documentNumber = optionalText(body.documentNumber, "El documento", 40);
  if (body.birthDate !== undefined) updated.birthDate = optionalDate(body.birthDate, "La fecha de nacimiento");
  if (body.hiredAt !== undefined) updated.hiredAt = optionalDate(body.hiredAt, "La fecha de ingreso");
  return updated;
};

export const createUser = ({ body }) => {
  const status = body.status ?? "active";
  if (!["active", "inactive"].includes(status)) throw httpError(400, "El estado debe ser active o inactive.");
  return {
    firstName: requiredText(body.firstName, "El nombre", 80),
    lastName: requiredText(body.lastName, "Los apellidos", 100),
    email: email(body.email),
    password: password(body.password),
    phone: optionalText(body.phone, "El teléfono", 30),
    documentType: optionalText(body.documentType, "El tipo de documento", 20),
    documentNumber: optionalText(body.documentNumber, "El documento", 40),
    birthDate: optionalDate(body.birthDate, "La fecha de nacimiento"),
    hiredAt: optionalDate(body.hiredAt, "La fecha de ingreso"),
    role: requiredText(body.role, "El rol", 50),
    status,
  };
};

export const addressDefault = ({ params, body }) => ({
  id: uuid(params.id, "La dirección"),
  isDefault: body.isDefault === undefined ? true : booleanValue(body.isDefault, "isDefault"),
});
