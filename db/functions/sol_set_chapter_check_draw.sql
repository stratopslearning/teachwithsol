-- Live definition of sol_set_chapter_check_draw() (last changed in drizzle/0119_chapter_adaptive_checks.sql).
-- Edit here, then run `npm run db:functions:migrate` to write the migration.

CREATE OR REPLACE FUNCTION sol_set_chapter_check_draw(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lesson uuid := (p_payload->>'lessonId')::uuid;
  v_student uuid := (p_payload->>'studentId')::uuid;
  v_section text := NULLIF(trim(p_payload->>'sectionId'), '');
  v_draw jsonb := p_payload->'draw';
  v_tenant uuid;
  v_row interactive_chapter_progress%ROWTYPE;
BEGIN
  IF v_lesson IS NULL OR v_student IS NULL OR v_section IS NULL THEN
    RAISE EXCEPTION 'lessonId, studentId, and sectionId required';
  END IF;
  IF v_draw IS NULL OR jsonb_typeof(v_draw) <> 'array' THEN
    RAISE EXCEPTION 'draw must be a JSON array of question keys';
  END IF;
  SELECT COALESCE(l.tenant_id, c.tenant_id, c.workspace_id)
  INTO v_tenant
  FROM lessons l
  JOIN courses c ON c.id = l.course_id
  WHERE l.id = v_lesson AND l.deleted_at IS NULL;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Lesson not found'; END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true);

  -- A draw is not an attempt: attempts/passed are untouched.
  INSERT INTO interactive_chapter_progress (
    lesson_id, student_id, tenant_id, section_id, attempts, passed, current_draw, updated_at
  ) VALUES (
    v_lesson, v_student, v_tenant, v_section, 0, false, v_draw, now()
  )
  ON CONFLICT (lesson_id, student_id, section_id) DO UPDATE SET
    current_draw = EXCLUDED.current_draw,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;
