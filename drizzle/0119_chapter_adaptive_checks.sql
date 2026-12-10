-- Adaptive chapter knowledge checks: the server draws each attempt's questions
-- from the bank using the student's per-question history.
ALTER TABLE interactive_chapter_progress
  ADD COLUMN IF NOT EXISTS question_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS current_draw jsonb,
  ADD COLUMN IF NOT EXISTS previous_draw jsonb;
--> statement-breakpoint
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sol_upsert_chapter_section_progress(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lesson uuid := (p_payload->>'lessonId')::uuid;
  v_student uuid := (p_payload->>'studentId')::uuid;
  v_section text := NULLIF(trim(p_payload->>'sectionId'), '');
  v_passed boolean := COALESCE((p_payload->>'passed')::boolean, false);
  -- Optional: replace per-question stats and retire the pending draw.
  v_stats jsonb := p_payload->'questionStats';
  v_tenant uuid;
  v_row interactive_chapter_progress%ROWTYPE;
BEGIN
  IF v_lesson IS NULL OR v_student IS NULL OR v_section IS NULL THEN
    RAISE EXCEPTION 'lessonId, studentId, and sectionId required';
  END IF;
  SELECT COALESCE(l.tenant_id, c.tenant_id, c.workspace_id)
  INTO v_tenant
  FROM lessons l
  JOIN courses c ON c.id = l.course_id
  WHERE l.id = v_lesson AND l.deleted_at IS NULL;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Lesson not found'; END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true);

  INSERT INTO interactive_chapter_progress (
    lesson_id, student_id, tenant_id, section_id, attempts, passed, question_stats, last_submitted_at, updated_at
  ) VALUES (
    v_lesson, v_student, v_tenant, v_section, 1, v_passed, COALESCE(v_stats, '{}'::jsonb), now(), now()
  )
  ON CONFLICT (lesson_id, student_id, section_id) DO UPDATE SET
    attempts = interactive_chapter_progress.attempts + 1,
    passed = interactive_chapter_progress.passed OR EXCLUDED.passed,
    question_stats = COALESCE(v_stats, interactive_chapter_progress.question_stats),
    previous_draw = CASE WHEN v_stats IS NULL THEN interactive_chapter_progress.previous_draw
                         ELSE interactive_chapter_progress.current_draw END,
    current_draw = CASE WHEN v_stats IS NULL THEN interactive_chapter_progress.current_draw
                        ELSE NULL END,
    last_submitted_at = now(),
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  fn text;
  fns text[] := ARRAY[
    'sol_set_chapter_check_draw(jsonb)',
    'sol_upsert_chapter_section_progress(jsonb)'
  ];
BEGIN
  FOREACH fn IN ARRAY fns LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sol_app') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO sol_app', fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neondb_owner')
       AND pg_has_role(current_user, 'neondb_owner', 'member') THEN
      EXECUTE format('ALTER FUNCTION %s OWNER TO neondb_owner', fn);
    END IF;
  END LOOP;
END $$;
