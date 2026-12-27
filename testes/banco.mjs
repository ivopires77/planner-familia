// Banco de verdade em memória, com o mínimo do Supabase imitado (login e arquivos).
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
export const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b', C = '00000000-0000-0000-0000-00000000000c'
export async function criarBanco() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true),'')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    create schema storage; grant usage on schema storage to authenticated, anon;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security; grant all on storage.objects to authenticated, anon;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
    insert into auth.users values ('${A}'),('${B}'),('${C}');`)
  const pasta = new URL('../supabase/migrations/', import.meta.url)
  for (const f of readdirSync(pasta).sort()) await db.exec(readFileSync(new URL(f, pasta), 'utf8'))
  const como = (uid, sql, p = []) => db.transaction(async tx => {
    await tx.query(`select set_config('teste.uid', $1, true)`, [uid ?? ''])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    return (await tx.query(sql, p)).rows
  })
  como.servidor = async (sql, p = []) => (await db.query(sql, p)).rows
  como.fechar = () => db.close()
  return como
}
