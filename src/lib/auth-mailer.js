import nodemailer from "nodemailer";
import { httpError } from "./errors.js";

export function createAuthMailer() {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  const port = Number(process.env.SMTP_PORT);
  const secure = process.env.SMTP_SECURE;

  if (
    !SMTP_HOST
    || !SMTP_USER
    || !SMTP_PASS
    || !SMTP_FROM
    || !Number.isInteger(port)
    || port < 1
    || port > 65_535
    || !["true", "false"].includes(secure)
  ) {
    throw httpError(503, "El servicio de correo no está configurado.");
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: secure === "true",
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });

  const send = async ({ to, name, code, subject, purpose }) => {
    await transporter.sendMail({
      from: SMTP_FROM,
      to,
      subject,
      text: [
        `Hola ${name},`,
        "",
        `Tu código de ${purpose} es: ${code}`,
        "El código vence en 10 minutos y solo puede usarse una vez.",
        "Si no solicitaste este cambio, puedes ignorar este mensaje.",
      ].join("\n"),
    });
  };

  return {
    sendPasswordReset({ to, name, code }) {
      return send({
        to,
        name,
        code,
        subject: "Código para restablecer tu contraseña de MiKet",
        purpose: "restablecimiento",
      });
    },
    sendRegistrationVerification({ to, name, code }) {
      return send({
        to,
        name,
        code,
        subject: "Verifica tu correo para crear tu cuenta MiKet",
        purpose: "verificación",
      });
    },
  };
}
