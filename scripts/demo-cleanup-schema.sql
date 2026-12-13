-- Everything the AI driver added to the database.
drop trigger if exists rides_ai_driver_offer on public.rides;
drop trigger if exists rides_ai_driver_counter on public.rides;
drop trigger if exists ride_messages_ai_driver_reply on public.ride_messages;

drop function if exists public.demo_negotiation_on_request();
drop function if exists public.demo_negotiation_on_number();
drop function if exists public.demo_negotiation_on_message();
drop function if exists public.demo_negotiation_retry();
drop function if exists public.demo_negotiation_post(text, uuid, uuid, boolean);
drop function if exists public.demo_simulation_on();

do $$
begin
  if exists (select 1 from cron.job where jobname = 'demo-negotiation-retry') then
    perform cron.unschedule('demo-negotiation-retry');
  end if;
end $$;

drop table if exists public.ride_negotiations;
drop table if exists public.demo_fence;

delete from vault.secrets where name = 'demo_service_role_key';
delete from public.app_settings where key = 'ai_negotiation_enabled';
