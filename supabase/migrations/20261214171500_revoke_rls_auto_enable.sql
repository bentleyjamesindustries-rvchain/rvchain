-- rls_auto_enable is an event-trigger helper; nobody needs to call it over the API.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
