-- Live definition of sol_course_hidden_assignment_lessons() (last changed in drizzle/0120_lesson_assignment_visibility.sql).
-- Edit here, then run `npm run db:functions:migrate` to write the migration.

CREATE OR REPLACE FUNCTION sol_course_hidden_assignment_lessons(p_course_id uuid)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
  v_ids uuid[];
BEGIN
  SELECT COALESCE(c.tenant_id, c.workspace_id) INTO v_tenant
  FROM courses c WHERE c.id = p_course_id;
  IF v_tenant IS NULL THEN RETURN ARRAY[]::uuid[]; END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true);
  SELECT COALESCE(array_agg(l.id), ARRAY[]::uuid[]) INTO v_ids
  FROM lessons l
  WHERE l.course_id = p_course_id
    AND l.deleted_at IS NULL
    AND NOT l.show_in_assignments;
  RETURN v_ids;
END;
$$;
