# Planner da família

Metas e planner semanal para um casal, feito para o iPhone. Cada um tem seu login e o que é marcado como privado só aparece para o dono.

- `app/`: as telas (sem etapa de compilação)
- `supabase/migrations/`: tabelas e regras de privacidade
- Listas de compras e manutenções só finalizam com a nota fiscal, guardada em um espaço privado (`notas`)
- `supabase/functions/agenda/`: ligação com o Google Agenda
- `supabase/functions/lembretes/`: avisos no celular antes de cada atividade e, às 21h, do que ficou sem fazer
- `app/financas/`: Prumo, o app de finanças, com o mesmo login
- `supabase/functions/banco/`: leitura das compras do banco pela Pluggy (só leitura)
- `testes/`: `npm install` e depois `npm test`

Para ver a demonstração: `npm run dev` e abra http://localhost:4173. Ela usa dados de exemplo e nunca acessa o banco real.

## Colocar no ar

1. Criar um projeto no Supabase e aplicar as migrações, na ordem.
2. Preencher `app/config.js` com o endereço e a chave **pública** do projeto.
3. Publicar a pasta `app/` em um endereço https.
4. No Supabase, em Authentication, colocar esse endereço em Site URL e Redirect URLs.
5. No Google Cloud, ativar a Google Calendar API, criar um cliente OAuth do tipo "Aplicativo da Web" e usar o mesmo endereço como URI de redirecionamento. Publicar o app OAuth: em modo de teste, o acesso vence em 7 dias.
6. Publicar a função `agenda` com os segredos `APP_URL`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.
7. Publicar a função `banco`. Cada pessoa liga o próprio banco no Prumo, em Ajustes, “Ligar meu banco”, com as chaves da conta dela em passport.pluggy.ai/acesso-api. As chaves ficam na tabela `fin_bank_keys`, que o app não consegue ler. Como alternativa, as chaves podem ficar nos segredos `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e `PLUGGY_ITEM_ID` (ou `PLUGGY2_…`), com o `slot` 1 ou 2 em `fin_bank_owners`. Outros bancos da mesma pessoa entram por “Adicionar outro banco”. Tudo o que vem do banco é lançado sozinho; o app só pergunta a categoria quando o banco não diz, e o cartão quando ainda não sabe qual é. O plano de dívidas (`fin_debts`) continua no banco, sem tela no app. O app abre no Início; Contas, Cartões, Limites e Ajustes ficam em Mais. A aba Orçamento começa pelos gastos do mês anterior no banco (“Montar com base em…”), sem lançar nada, e depois a pessoa edita os itens.
8. Depois que as duas pessoas criarem conta, desligar novos cadastros no Supabase.

O site só é publicado se todos os testes passarem.

Nunca coloque no repositório a chave `service_role`, o segredo do Google nem as chaves da Pluggy.
