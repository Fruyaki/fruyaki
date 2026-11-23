import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLIC_KEY;
export const client = url && key ? createClient(url,key) : null;

export function unwrap(response) {
  if (response.error) throw response.error;
  return response.data;
}

export async function rpc(name, input) {
  if (!client) throw new Error('La tienda todavía está en preparación.');
  return unwrap(await client.rpc('fruyaki_' + name,input));
}

export function message(error) {
  const mapped = {
    '23505':'Ya existe un registro con ese código o nombre.',
    '23503':'Selecciona un registro que exista.',
    '23502':'Completa todos los campos obligatorios.',
    '23514':'Revisa las cantidades, los importes y los campos obligatorios.',
    '22P02':'Revisa el formato de los datos ingresados.',
    '22003':'La cantidad o el importe supera el límite permitido.',
    invalid_credentials:'Revisa el correo y la contraseña.',
    email_not_confirmed:'Confirma tu correo antes de iniciar sesión.',
    user_already_exists:'Ya hay una cuenta con ese correo.',
    over_email_send_rate_limit:'Espera unos minutos antes de pedir otro correo.',
    weak_password:'Elige una contraseña de al menos ocho caracteres.',
    otp_expired:'El enlace venció. Solicita otro correo.'
  };
  if (mapped[error?.code]) return mapped[error.code];
  if (error?.code === 'P0001' || !error?.code && !error?.status && error?.message && /[áéíóúñ¿]|^La tienda/.test(error.message)) return error.message;
  return 'No se pudo completar la operación. Revisa la conexión y vuelve a intentarlo.';
}
