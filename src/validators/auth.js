import { email, httpError, password, requiredText, optionalText } from "./common.js";

export const register = ({ body }) => ({
  firstName: requiredText(body.firstName, "El nombre", 80),
  lastName: requiredText(body.lastName, "Los apellidos", 100),
  email: email(body.email),
  password: password(body.password),
  phone: optionalText(body.phone, "El teléfono", 30),
});

export const registerConfirmation = ({ body }) => {
  const code = requiredText(body.code, "El código", 6);
  if (!/^\d{6}$/.test(code)) throw httpError(400, "El código debe tener seis dígitos.");
  return { email: email(body.email), code };
};

export const login = ({ body }) => ({
  email: email(body.email),
  password: password(body.password, { requireMinimum: false }),
});

export const passwordResetRequest = ({ body }) => ({
  email: email(body.email),
});

export const passwordResetConfirmation = ({ body }) => {
  const code = requiredText(body.code, "El código", 6);
  if (!/^\d{6}$/.test(code)) throw httpError(400, "El código debe tener seis dígitos.");
  return {
    email: email(body.email),
    code,
    newPassword: password(body.newPassword),
  };
};
