import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const site = Deno.env.get('FRUYAKI_SITE_ORIGIN');
const url = Deno.env.get('SUPABASE_URL')!;
const publicKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const privilegedKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const options = { auth:{persistSession:false,autoRefreshToken:false} };
const privileged = createClient(url,privilegedKey,options);

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  const allowed = site && origin===site;
  const headers: Record<string,string> = {
    'Content-Type':'application/json',
    'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
    'Access-Control-Allow-Methods':'POST, OPTIONS',
    'Vary':'Origin'
  };
  if (allowed) headers['Access-Control-Allow-Origin']=origin!;
  const respond = (status:number,error?:string,kind='invitacion') =>
    new Response(JSON.stringify(error ? {error} : {ok:true,kind}),{status,headers});

  if (!allowed) return respond(403,'Este sitio no tiene acceso.');
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if (request.method!=='POST') return respond(405,'Método no disponible.');
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return respond(401,'Inicia sesión de nuevo.');
  const actor = createClient(url,publicKey,{...options,global:{headers:{Authorization:auth}}});
  const user = await actor.auth.getUser(auth.slice(7));
  if (user.error || !user.data.user) return respond(401,'Inicia sesión de nuevo.');
  const permission = await actor.rpc('fruyaki_role');
  if (permission.error || permission.data!=='administracion') return respond(403,'Solo administración puede invitar personal.');

  const input = await request.json().catch(() => null);
  const email = typeof input?.email==='string' ? input.email.trim().toLowerCase() : '';
  const name = typeof input?.name==='string' ? input.name.trim() : '';
  const role = input?.role;
  if (!name || name.length>120 || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || !['ventas','produccion'].includes(role)) {
    return respond(400,'Revisa el nombre, el correo y el acceso.');
  }

  const invitation = await privileged.auth.admin.inviteUserByEmail(email,{data:{name},redirectTo:site+'/'});
  if (invitation.error || !invitation.data.user) {
    if (['email_exists','user_already_exists'].includes(invitation.error?.code || '')) {
      const retry = await privileged.rpc('fruyaki_personnel_by_email',{staff_email:email,staff_role:role});
      if (!retry.error && retry.data) return respond(200,undefined,'existente');
      return respond(409,'Ese correo ya está en uso. Si la persona ya figura en Personal, cambia su acceso desde esa lista.');
    }
    return respond(502,'No se pudo enviar la invitación. Verifica el servicio de correo y vuelve a intentarlo.');
  }
  const provisioned = await privileged.rpc('fruyaki_invited',{staff_id:invitation.data.user.id,staff_role:role});
  if (provisioned.error) return respond(502,'La invitación salió, pero el acceso no se guardó. Repite la operación con el mismo correo.');
  return respond(200);
});
