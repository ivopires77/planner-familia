# Planner da família

Metas e planner semanal para um casal, feito para o iPhone. Cada um tem seu login e o que é marcado como privado só aparece para o dono.

- `app/`: as telas (sem etapa de compilação)
- `supabase/migrations/`: tabelas e regras de privacidade
- Listas de compras e manutenções só finalizam com a nota fiscal, guardada em um espaço privado (`notas`)
- `supabase/functions/agenda/`: ligação com o Google Agenda
- `testes/`: `npm install` e depois `npm test`

Para ver a demonstração: `npm run dev` e abra http://localhost:4173. Sem `app/config.js` preenchido, o app abre com dados de exemplo.

## Colocar no ar

1. Criar um projeto no Supabase e aplicar as migrações, na ordem.
2. Preencher `app/config.js` com o endereço e a chave **pública** do projeto.
3. Publicar a pasta `app/` em um endereço https.
4. No Supabase, em Authentication, colocar esse endereço em Site URL e Redirect URLs.
5. No Google Cloud, ativar a Google Calendar API, criar um cliente OAuth do tipo "Aplicativo da Web" e usar o mesmo endereço como URI de redirecionamento. Publicar o app OAuth: em modo de teste, o acesso vence em 7 dias.
6. Publicar a função `agenda` com os segredos `APP_URL`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.
7. Depois que as duas pessoas criarem conta, desligar novos cadastros no Supabase.

Nunca coloque no repositório a chave `service_role` nem o segredo do Google.
