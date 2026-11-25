import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export const people = {
  admin:'00000000-0000-4000-8000-000000000001',
  maker:'00000000-0000-4000-8000-000000000002',
  sales:'00000000-0000-4000-8000-000000000003',
  buyer:'00000000-0000-4000-8000-000000000004',
  other:'00000000-0000-4000-8000-000000000005'
};

export async function database() {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz,raw_user_meta_data jsonb,invited_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant insert on storage.objects to authenticated;
  `);
  const migrations = new URL('../supabase/migrations/',import.meta.url);
  for (const filename of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(filename,migrations),'utf8'));
  }
  for (const [name,id] of Object.entries(people)) {
    await db.query('insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values ($1,$2,now(),$3)',[id,name+'@example.invalid',{name:'Prueba '+name}]);
  }
  await db.query('select public.fruyaki_bootstrap($1)',['admin@example.invalid']);
  await db.query('select public.fruyaki_invited($1,$2)',[people.maker,'produccion']);
  await db.query('select public.fruyaki_invited($1,$2)',[people.sales,'ventas']);
  return db;
}

export function call(db,person,name,params = []) {
  return db.transaction(async transaction => {
    await transaction.exec('set local role '+(person ? 'authenticated' : 'anon'));
    await transaction.query("select set_config('request.jwt.claim.sub',$1,true)",[people[person] || '']);
    const placeholders = params.map((_,index) => '$'+(index+1)).join(',');
    const result = await transaction.query('select public.fruyaki_'+name+'('+placeholders+') as value',params);
    return result.rows[0].value;
  });
}
export const submit = (db,person,action,data,token=crypto.randomUUID()) =>
  call(db,person,'submit',[action,data,token]);
