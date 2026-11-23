const { SUPABASE_URL, SUPABASE_SERVICE_KEY, FRUYAKI_ADMIN_EMAIL } = process.env;
if (!FRUYAKI_ADMIN_EMAIL || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  throw new Error('Falta configurar el correo del administrador o el acceso a Supabase.');
}

const response = await fetch(new URL('/rest/v1/rpc/fruyaki_bootstrap',SUPABASE_URL),{
  method:'POST',
  headers:{
    apikey:SUPABASE_SERVICE_KEY,Authorization:'Bearer '+SUPABASE_SERVICE_KEY,
    'Content-Type':'application/json'
  },
  body:JSON.stringify({admin_email:FRUYAKI_ADMIN_EMAIL})
});
if (!response.ok) throw new Error('No se pudo preparar la cuenta de administración ('+response.status+').');
const ready = await response.json();
console.log(ready ? 'Administración habilitada.' : 'La cuenta de administración se habilitará cuando confirme su correo y se vuelva a ejecutar este flujo.');
