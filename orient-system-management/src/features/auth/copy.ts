import type { Session } from "./api/session";

export const roles = {
  owner: "Propietario",
  admin: "Administrador",
  user: "Usuario",
} satisfies Record<Session["user"]["role"], string>;

export const authCopy = {
  login: "Iniciar sesión",
  introduction: "Accede al panel de tu restaurante.",
  email: "Correo electrónico",
  emailHint: "Escribe tu correo electrónico",
  password: "Contraseña",
  passwordHint: "Escribe tu contraseña",
  show: "Mostrar contraseña",
  hide: "Ocultar contraseña",
  invalidEmail: "Ingresá un correo electrónico válido de hasta 254 caracteres.",
  invalidPassword: "Ingresá tu contraseña de hasta 128 caracteres.",
  signingIn: "Iniciando sesión…",
  credentials: "El correo electrónico o la contraseña son incorrectos.",
  rateLimit:
    "Demasiados intentos. Esperá un momento antes de volver a intentar.",
  invalid: "Revisá el correo electrónico y la contraseña.",
  origin: "No se pudo autorizar la solicitud. Verificá la dirección del panel.",
  busy: "Hay otra solicitud en curso. Esperá a que termine.",
  timeout:
    "Se agotó el tiempo de espera. Verificá tu sesión antes de continuar.",
  network: "Se interrumpió la conexión. Verificá tu sesión antes de continuar.",
  unavailable:
    "El servicio no está disponible. Volvé a verificar tu sesión más tarde.",
  uncertain:
    "No pudimos confirmar el inicio de sesión. Verificá tu sesión antes de continuar.",
  verify: "Verificar sesión",
  account: "Mi cuenta",
  personal: "Información personal",
  readOnly: "Datos de solo lectura",
  fullName: "Nombre completo",
  role: "Rol",
  preferences: "Preferencias",
  dark: "Modo oscuro",
  appearance: "Cambiá la apariencia del sistema.",
  session: "Sesión",
  device: "Cerrá la sesión en este dispositivo.",
  logout: "Cerrar sesión",
  signingOut: "Cerrando sesión…",
  stillActive: "La sesión sigue activa. Volvé a intentar cerrarla.",
};
