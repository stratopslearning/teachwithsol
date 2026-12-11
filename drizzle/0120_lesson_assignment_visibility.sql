-- Interactive chapters live in Modules; by default they are not listed in
-- Assignments. Professors can opt a lesson in (show_in_assignments).
ALTER TABLE lessons
  ADD COLUMN IF NOT EXISTS show_in_assignments boolean NOT NULL DEFAULT true;
--> statement-breakpoint
UPDATE lessons SET show_in_assignments = false
WHERE chapter IS NOT NULL AND jsonb_typeof(chapter) = 'object' AND show_in_assignments;
--> statement-breakpoint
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sol_create_lesson(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_course uuid := (p_payload->>'courseId')::uuid;
  v_professor uuid := (p_payload->>'professorId')::uuid;
  v_hint uuid := NULLIF(p_payload->>'tenantId', '')::uuid;
  v_tenant uuid;
  v_offering uuid;
  v_id uuid;
  v_card jsonb;
  v_pos int := 0;
BEGIN
  IF v_course IS NULL OR v_professor IS NULL THEN
    RAISE EXCEPTION 'courseId and professorId required';
  END IF;

  IF v_hint IS NOT NULL THEN
    PERFORM set_config('app.tenant_id', v_hint::text, true);
  ELSE
    PERFORM set_config('app.tenant_id', '', true);
  END IF;

  SELECT COALESCE(c.tenant_id, c.workspace_id),
         sol_default_offering_for_course(c.id)
  INTO v_tenant, v_offering
  FROM courses c WHERE c.id = v_course AND c.deleted_at IS NULL;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Course not found'; END IF;
  v_tenant := COALESCE(v_hint, v_tenant);
  PERFORM set_config('app.tenant_id', v_tenant::text, true);

  INSERT INTO lessons (
    professor_id, course_id, tenant_id, offering_id, title, markdown, chapter,
    is_active, source_outline_item_id, show_in_assignments
  ) VALUES (
    v_professor, v_course, v_tenant, v_offering,
    COALESCE(NULLIF(trim(p_payload->>'title'), ''), 'Untitled lesson'),
    COALESCE(p_payload->>'markdown', ''),
    CASE
      WHEN p_payload ? 'chapter' AND p_payload->'chapter' IS NOT NULL
           AND jsonb_typeof(p_payload->'chapter') = 'object'
        THEN p_payload->'chapter'
      ELSE NULL
    END,
    COALESCE((p_payload->>'isActive')::boolean, false),
    NULLIF(p_payload->>'sourceOutlineItemId', '')::uuid,
    -- Interactive chapters stay out of Assignments unless asked for.
    COALESCE(
      (p_payload->>'showInAssignments')::boolean,
      NOT (p_payload ? 'chapter' AND jsonb_typeof(p_payload->'chapter') = 'object')
    )
  )
  RETURNING id INTO v_id;

  FOR v_card IN
    SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'flashcards', '[]'::jsonb))
  LOOP
    IF NULLIF(trim(v_card->>'front'), '') IS NULL
       OR NULLIF(trim(v_card->>'back'), '') IS NULL THEN
      CONTINUE;
    END IF;
    INSERT INTO flashcards (lesson_id, tenant_id, front, back, position)
    VALUES (
      v_id, v_tenant,
      trim(v_card->>'front'), trim(v_card->>'back'), v_pos
    );
    v_pos := v_pos + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'id', v_id,
    'title', COALESCE(NULLIF(trim(p_payload->>'title'), ''), 'Untitled lesson'),
    'courseId', v_course,
    'professorId', v_professor,
    'isActive', COALESCE((p_payload->>'isActive')::boolean, false),
    'sourceOutlineItemId', NULLIF(p_payload->>'sourceOutlineItemId', '')::uuid
  );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION sol_create_lesson(jsonb) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION sol_student_activities_bundle(
  p_student_id uuid,
  p_section_ids uuid[],
  p_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quiz_ids uuid[];
  v_lesson_ids uuid[];
  v_chatbot_ids uuid[];
  v_interactive_ids uuid[];
BEGIN
  IF p_student_id IS NULL
     OR p_section_ids IS NULL
     OR cardinality(p_section_ids) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT qs.quiz_id), ARRAY[]::uuid[])
  INTO v_quiz_ids
  FROM quiz_sections qs
  WHERE qs.section_id = ANY(p_section_ids);

  -- Lessons hidden from Assignments (interactive chapters by default) are
  -- reached through Modules instead.
  SELECT COALESCE(array_agg(DISTINCT ls.lesson_id), ARRAY[]::uuid[])
  INTO v_lesson_ids
  FROM lesson_sections ls
  JOIN lessons l ON l.id = ls.lesson_id
  WHERE ls.section_id = ANY(p_section_ids)
    AND l.show_in_assignments;

  SELECT COALESCE(array_agg(DISTINCT cs.chatbot_id), ARRAY[]::uuid[])
  INTO v_chatbot_ids
  FROM chatbot_sections cs
  WHERE cs.section_id = ANY(p_section_ids);

  SELECT COALESCE(array_agg(DISTINCT isec.interactive_id), ARRAY[]::uuid[])
  INTO v_interactive_ids
  FROM interactive_sections isec
  WHERE isec.section_id = ANY(p_section_ids);

  IF cardinality(v_quiz_ids) = 0
     AND cardinality(v_lesson_ids) = 0
     AND cardinality(v_chatbot_ids) = 0
     AND cardinality(v_interactive_ids) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE(
    (
      SELECT jsonb_agg(row_to_json(x)::jsonb ORDER BY x."updatedAt" DESC)
      FROM (
        SELECT
          ca.id,
          ca.type,
          ca.title,
          ca.description,
          ca.course_id AS "courseId",
          c.title AS "courseTitle",
          ca.professor_id AS "professorId",
          ca.is_active AS "isActive",
          ca.start_date AS "startDate",
          ca.end_date AS "endDate",
          ca.position,
          ca.quiz_id AS "quizId",
          ca.lesson_id AS "lessonId",
          ca.chatbot_id AS "chatbotId",
          ca.interactive_id AS "interactiveId",
          i.kind AS "interactiveKind",
          q.max_attempts AS "maxAttempts",
          q.start_date AS "quizStartDate",
          q.end_date AS "quizEndDate",
          ca.updated_at AS "updatedAt",
          (
            SELECT COALESCE(jsonb_agg(DISTINCT jsonb_build_object(
              'id', sec.id,
              'name', sec.name
            )), '[]'::jsonb)
            FROM (
              SELECT s.id, s.name
              FROM quiz_sections qs2
              JOIN sections s ON s.id = qs2.section_id
              WHERE ca.quiz_id IS NOT NULL
                AND qs2.quiz_id = ca.quiz_id
                AND qs2.section_id = ANY(p_section_ids)
              UNION
              SELECT s.id, s.name
              FROM lesson_sections ls2
              JOIN sections s ON s.id = ls2.section_id
              WHERE ca.lesson_id IS NOT NULL
                AND ls2.lesson_id = ca.lesson_id
                AND ls2.section_id = ANY(p_section_ids)
              UNION
              SELECT s.id, s.name
              FROM chatbot_sections cs2
              JOIN sections s ON s.id = cs2.section_id
              WHERE ca.chatbot_id IS NOT NULL
                AND cs2.chatbot_id = ca.chatbot_id
                AND cs2.section_id = ANY(p_section_ids)
              UNION
              SELECT s.id, s.name
              FROM interactive_sections is2
              JOIN sections s ON s.id = is2.section_id
              WHERE ca.interactive_id IS NOT NULL
                AND is2.interactive_id = ca.interactive_id
                AND is2.section_id = ANY(p_section_ids)
            ) sec
          ) AS sections,
          (
            SELECT jsonb_build_object(
              'bestPercentage',
                (
                  SELECT max(
                    COALESCE(
                      a.percentage,
                      CASE WHEN a.max_score > 0
                        THEN round((a.score::numeric / a.max_score) * 100)::int
                        ELSE 0
                      END
                    )
                  )
                  FROM attempts a
                  WHERE a.student_id = p_student_id
                    AND a.quiz_id = ca.quiz_id
                    AND a.submitted_at IS NOT NULL
                ),
              'attemptCount',
                (
                  SELECT count(*)::int
                  FROM attempts a
                  WHERE a.student_id = p_student_id
                    AND a.quiz_id = ca.quiz_id
                    AND a.submitted_at IS NOT NULL
                )
            )
            WHERE ca.type = 'QUIZ' AND ca.quiz_id IS NOT NULL
          ) AS "quizProgress",
          (
            SELECT lp.status
            FROM lesson_progress lp
            WHERE lp.student_id = p_student_id
              AND lp.lesson_id = ca.lesson_id
            LIMIT 1
          ) AS "lessonStatus",
          (
            SELECT ca2.is_completed
            FROM chatbot_assignments ca2
            WHERE ca2.student_id = p_student_id
              AND ca2.chatbot_id = ca.chatbot_id
            LIMIT 1
          ) AS "chatbotCompleted",
          (
            SELECT EXISTS (
              SELECT 1 FROM chatbot_assignments ca2
              WHERE ca2.student_id = p_student_id
                AND ca2.chatbot_id = ca.chatbot_id
            )
          ) AS "chatbotAssigned",
          (
            SELECT ip.status
            FROM interactive_progress ip
            WHERE ip.student_id = p_student_id
              AND ip.interactive_id = ca.interactive_id
            LIMIT 1
          ) AS "interactiveStatus"
        FROM course_activities ca
        LEFT JOIN courses c ON c.id = ca.course_id
        LEFT JOIN quizzes q ON q.id = ca.quiz_id
        LEFT JOIN interactives i ON i.id = ca.interactive_id
        WHERE ca.deleted_at IS NULL
          AND ca.is_active = true
          AND (p_type IS NULL OR p_type = 'ALL' OR ca.type = p_type)
          AND (
            (ca.quiz_id IS NOT NULL AND ca.quiz_id = ANY(v_quiz_ids))
            OR (ca.lesson_id IS NOT NULL AND ca.lesson_id = ANY(v_lesson_ids))
            OR (ca.chatbot_id IS NOT NULL AND ca.chatbot_id = ANY(v_chatbot_ids))
            OR (ca.interactive_id IS NOT NULL AND ca.interactive_id = ANY(v_interactive_ids))
          )
        ORDER BY ca.updated_at DESC
      ) x
    ),
    '[]'::jsonb
  );
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  fn text;
  fns text[] := ARRAY[
    'sol_create_lesson(jsonb)',
    'sol_student_activities_bundle(uuid,uuid[],text)',
    'sol_course_hidden_assignment_lessons(uuid)'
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
