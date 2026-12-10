-- Protect workspace ownership — 2026-12-10
CREATE OR REPLACE FUNCTION public.workspace_members_protect_owner()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.role = 'owner' AND pg_trigger_depth() = 0 THEN
      RAISE EXCEPTION 'The workspace owner cannot be removed';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.role = 'owner' AND NEW.role <> 'owner' THEN
    RAISE EXCEPTION 'The owner role cannot be changed';
  END IF;
  IF OLD.role <> 'owner' AND NEW.role = 'owner' THEN
    RAISE EXCEPTION 'Ownership transfer is not supported';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspace_members_protect_owner ON public.workspace_members;
CREATE TRIGGER workspace_members_protect_owner
  BEFORE UPDATE OR DELETE ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.workspace_members_protect_owner();

NOTIFY pgrst, 'reload schema';
