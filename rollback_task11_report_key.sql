-- Desfaz a Tarefa 11 no banco do Wop (a Function /api/reports/summary passa a responder 503).
drop function if exists public.wop_report_summary(text);
drop table if exists public.wop_report_keys;
