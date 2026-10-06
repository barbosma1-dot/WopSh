# Wop ← PO: sincronização contínua (Tarefa 11c)

O PO é a fonte única de identidade, nível, área e catálogo (regional, missão, setor). O Wop **puxa** o feed do PO (`po_wop_changes` / `po_wop_snapshot_full`; contrato em `docs/integracao-sincronizacao.md` do PO). O Wop nunca escreve no PO por este caminho.

## Quando sincroniza
1. **No login/abertura do app** (`startPoSyncOnLogin`): `POST /api/integrations/po/sync`. O banco limita a 1 execução por 60 s e uma por vez.
2. **Botão "Sync PO"** (canto inferior esquerdo, só admin do Wop): "Sincronizar agora" (ignora os 60 s) e "Ressincronizar tudo" (snapshot completo).
3. **Tarefa agendada: NÃO existe.** O Wop roda em Cloudflare Pages (sem Express, sem `pg_cron`/`pg_net` confirmados). Enquanto ninguém abre o app, nada sincroniza. Agendar exigiria Worker com Cron Trigger chamando o mesmo endpoint (decisão do dono).

## Endpoint
`POST /api/integrations/po/sync[?force=1|?full=1]` (`functions/api/integrations/po/sync.ts`; núcleo em `_posync.ts`). Exige `Authorization: Bearer <JWT do Supabase do Wop>` (validado em `/auth/v1/user`); `force`/`full` só para admin do Wop (senão 403). Respostas: `200 {ok,status,mode,cursor,pages,events,catalog_changed,users_changed,errors,me_changed}`; `200 {ok:true,skipped:"recent"|"running"}`; `503 {configured:false}`; `502 {error}` genérico; `403`; `401`. `me_changed=true`: o recarregamento acontece **uma vez** (anti-laço de 2 min).

## Variáveis (só servidor / Cloudflare Secrets; nunca `VITE_`)
`PO_SUPABASE_URL`, `PO_SUPABASE_ANON_KEY`, `PO_SYNC_KEY` (chave `wop`/`outbound`/`sync:read`) e `SUPABASE_SERVICE_ROLE_KEY` **do próprio Wop** (a Function aplica o feed por RPCs `service_role`; nunca usar a service role de outro app). Já existentes: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Banco do Wop (`migration_task11c_po_sync_consumer.sql`)
- `profiles.area`, `profiles.po_synced_at` (CHECK financeiro|apostolico|formativo). Gatilho `wop_guard_profiles_po`: nem admin pelo navegador altera esses campos.
- Tabelas (RLS ligado, sem acesso de API): `wop_po_sync_state`, `wop_po_entity_map` (`wop_ref`: id da missão; nome atual da regional; nulo para setor/sem vínculo), `wop_po_sync_log` (30 dias, sem e-mails).
- RPCs só `service_role`: `wop_po_sync_claim`, `wop_po_apply_events`, `wop_po_apply_snapshot`, `wop_po_sync_finish`. `wop_po_sync_status()` só admin do Wop.

## Regras aplicadas
- **Níveis → papéis do Wop** (sem migrar o modelo de papéis): regional → `regional_coordinator`; missão → `coordinator`; setor → `ministry_coordinator`; user → `member`. Se o papel atual já tem o **mesmo nível** equivalente (`pastor`, `formador`, `nucleo`…), ele é mantido. A migração completa de papéis continua no pedido `docs/pedido-mudanca-niveis.md` do PO.
- **Escopo**: regional = texto `profiles.regional`; missão = `profiles.mission_id`. Setor do PO não tem equivalente no Wop (não há tabela de setores): `allowed_sectors` é ignorado e o escopo do coordenador de setor é a missão.
- **Catálogo**: vínculo por `external_id` aprovado no PO. Missão: `external_id` = `missions.id` (renomeia e ajusta `regional`). Regional: `external_id` = nome atual no Wop; renomear no PO atualiza o texto `regional` em `missions, groups, profiles, members, meetings, communions, access_codes` (se o novo nome já existir, a renomeação é ignorada e registrada). Setor: só mapa. Remoção no PO = `active=false` no mapa; **nada é apagado no Wop**.
- **Usuário**: casa por `external_user_id` = `profiles.id`; senão por e-mail (lower, único). Não cria usuário. **Admin local nunca é alterado**; `nivel` inválido é ignorado. Escopo não mapeado: nível igual/maior = nada muda (log); nível **menor** = cai para `member` na hora. `deactivate` ou ausência no snapshot = `member`, sem missão/regional/área (o `group_id` não é tocado).
- **Idempotente**; cursor só avança (`greatest`) e só sem erro; erro por evento = status `parcial`. Snapshot sem usuários é recusado quando já houve sincronizados.

## Operação
1. PO (admin): `select public.po_issue_integration_key('wop','outbound',array['sync:read'],'Wop sync feed');` (a chave aparece uma vez; não colar no chat).
2. Wop (Cloudflare → Variables and Secrets): `PO_SUPABASE_URL`, `PO_SUPABASE_ANON_KEY`, `PO_SYNC_KEY` (Secret), `SUPABASE_SERVICE_ROLE_KEY`; redeploy.
3. Wop (SQL Editor): rodar `migration_task11c_po_sync_consumer.sql`; depois `tests/wop_task11c_tests.sql` (deve terminar em `TESTES_OK`).
4. PO: aprovar os vínculos de regional/missão do `app='wop'` (`external_id` conforme acima) e os de usuário; sem isso o feed vem sem usuários/`external_id`.
5. Wop: abrir como admin → "Sync PO" → "Sincronizar agora"; conferir "Entidades sem vínculo" e o log.

## Limites conhecidos
- O Wop **ainda não informa** seus usuários/missões ao PO (`po_link_external_user`, `po_entity_links`): hoje não há vínculos `wop` no PO; os vínculos precisam ser criados/aprovados lá (pedido: o Wop enviar o catálogo e os usuários).
- `area` fica gravada em `profiles`, mas as políticas RLS do Wop não filtram por área.
- Desativados no PO ficam só no mapa; a interface do Wop ainda os mostra.
- `SUPABASE_SETUP.md` mostra a política "Dono pode atualizar o próprio" em `profiles` sem restrição de coluna: conferir no banco real do Wop se alguém consegue alterar o próprio `role`.
