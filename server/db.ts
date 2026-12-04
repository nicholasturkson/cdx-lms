import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  GRADING_PRESETS,
  appendAuditLog,
  ensureAccessiblePalette,
  generateMomoRef,
} from './domain.ts';
import {hashPassword} from './auth.ts';

export function initDatabase(dbPath = path.resolve(process.cwd(), 'data/codex-lms.db')): Database.Database {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), {recursive: true});
  }
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schools (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      motto TEXT NOT NULL,
      levels_json TEXT NOT NULL,
      curriculum_track TEXT NOT NULL DEFAULT 'Ghana National (NaCCA / BECE / WASSCE)',
      region TEXT NOT NULL,
      district TEXT NOT NULL,
      logo_url TEXT NOT NULL,
      palette_json TEXT NOT NULL,
      grading_preset TEXT NOT NULL,
      grading_config_json TEXT NOT NULL,
      active_term TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      momo_merchant_code TEXT NOT NULL,
      bank_name TEXT NOT NULL DEFAULT '',
      bank_account_name TEXT NOT NULL DEFAULT '',
      bank_account_number TEXT NOT NULL DEFAULT '',
      bank_branch TEXT NOT NULL DEFAULT '',
      staff_approval_delegated INTEGER NOT NULL DEFAULT 0,
      staff_approval_delegated_by TEXT,
      staff_approval_delegated_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      assigned_class_ids_json TEXT NOT NULL,
      linked_student_ids_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(school_id, email)
    );
    CREATE INDEX IF NOT EXISTS idx_users_school ON users(school_id, role);

    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      name TEXT NOT NULL,
      level TEXT NOT NULL,
      curriculum TEXT NOT NULL DEFAULT 'GES',
      programme TEXT NOT NULL DEFAULT '',
      stream TEXT NOT NULL,
      teacher_id TEXT,
      academic_year TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_classes_school ON classes(school_id, level);

    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      curriculum_override TEXT,
      student_code TEXT NOT NULL,
      momo_ref TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      gender TEXT NOT NULL,
      dob TEXT NOT NULL,
      house TEXT NOT NULL,
      guardian_name TEXT NOT NULL,
      guardian_phone TEXT NOT NULL,
      guardian_email TEXT NOT NULL,
      guardian_relationship TEXT NOT NULL,
      dpa_consent_sms INTEGER NOT NULL DEFAULT 1,
      dpa_consent_photo INTEGER NOT NULL DEFAULT 0,
      dpa_consent_updated_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, student_code),
      UNIQUE(school_id, momo_ref)
    );
    CREATE INDEX IF NOT EXISTS idx_students_school_class ON students(school_id, class_id);
    CREATE INDEX IF NOT EXISTS idx_students_school_momo ON students(school_id, momo_ref);

    CREATE TABLE IF NOT EXISTS attendance (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      client_updated_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, student_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_attendance_school_date ON attendance(school_id, class_id, date);

    CREATE TABLE IF NOT EXISTS grades (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      term TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      class_score REAL NOT NULL,
      exam_score REAL NOT NULL,
      total_score REAL NOT NULL,
      grade_letter TEXT NOT NULL,
      grade_remark TEXT NOT NULL,
      teacher_remark TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, student_id, subject, term, academic_year)
    );
    CREATE INDEX IF NOT EXISTS idx_grades_school_student ON grades(school_id, student_id, term);
    CREATE INDEX IF NOT EXISTS idx_grades_school_class ON grades(school_id, class_id, subject);

    CREATE TABLE IF NOT EXISTS fee_structures (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      level TEXT NOT NULL,
      term TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      tuition_ghs REAL NOT NULL,
      pta_ghs REAL NOT NULL,
      feeding_ghs REAL NOT NULL,
      ict_lab_ghs REAL NOT NULL,
      total_ghs REAL NOT NULL,
      UNIQUE(school_id, level, term, academic_year)
    );

    CREATE TABLE IF NOT EXISTS fee_invoices (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      term TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      momo_ref TEXT NOT NULL,
      amount_due_ghs REAL NOT NULL,
      amount_paid_ghs REAL NOT NULL DEFAULT 0,
      balance_ghs REAL NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, student_id, term, academic_year)
    );
    CREATE INDEX IF NOT EXISTS idx_invoices_school_ref ON fee_invoices(school_id, momo_ref);

    CREATE TABLE IF NOT EXISTS momo_transactions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      external_tx_id TEXT NOT NULL,
      momo_ref TEXT NOT NULL,
      payer_phone TEXT NOT NULL,
      amount_ghs REAL NOT NULL,
      matched_student_id TEXT,
      matched_invoice_id TEXT,
      match_status TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL,
      UNIQUE(school_id, external_tx_id)
    );
    CREATE INDEX IF NOT EXISTS idx_momo_school_status ON momo_transactions(school_id, match_status);

    CREATE TABLE IF NOT EXISTS weekly_reports (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      week_label TEXT NOT NULL,
      channel TEXT NOT NULL,
      summary_text TEXT NOT NULL,
      attendance_rate REAL NOT NULL,
      avg_score REAL NOT NULL,
      fee_balance_ghs REAL NOT NULL,
      delivery_status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      sent_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_weekly_school ON weekly_reports(school_id, created_at);

    CREATE TABLE IF NOT EXISTS timetable_slots (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      subject TEXT NOT NULL,
      teacher_name TEXT NOT NULL,
      room TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_timetable_school ON timetable_slots(school_id, class_id);

    CREATE TABLE IF NOT EXISTS homework_assignments (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      instructions TEXT NOT NULL,
      due_date TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_homework_school ON homework_assignments(school_id, class_id);

    CREATE TABLE IF NOT EXISTS lesson_notes (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      week_number INTEGER NOT NULL,
      strand TEXT NOT NULL,
      sub_strand TEXT NOT NULL,
      content TEXT NOT NULL,
      status TEXT NOT NULL,
      author_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lesson_notes_school ON lesson_notes(school_id, class_id);

    CREATE TABLE IF NOT EXISTS learning_resources (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      level TEXT NOT NULL,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      size_kb INTEGER NOT NULL,
      offline_ready INTEGER NOT NULL DEFAULT 1,
      content_markdown TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_resources_school ON learning_resources(school_id, level);

    CREATE TABLE IF NOT EXISTS background_jobs (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      job_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      result_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_school ON background_jobs(school_id, status);

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      key TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      response_status INTEGER NOT NULL,
      response_body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(school_id, key, endpoint)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_school_created ON audit_logs(school_id, created_at);

    CREATE TABLE IF NOT EXISTS student_restrictions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      category TEXT NOT NULL,
      reason TEXT NOT NULL,
      block_portal INTEGER NOT NULL DEFAULT 0,
      block_grades INTEGER NOT NULL DEFAULT 1,
      block_library INTEGER NOT NULL DEFAULT 1,
      block_homework INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      restricted_by_id TEXT NOT NULL,
      restricted_by_name TEXT NOT NULL,
      restricted_by_role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      lifted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_restrictions_school_student ON student_restrictions(school_id, student_id, is_active);

    CREATE TABLE IF NOT EXISTS library_books (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      isbn TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      category TEXT NOT NULL,
      curriculum TEXT NOT NULL DEFAULT 'GES',
      level TEXT NOT NULL,
      subject TEXT NOT NULL,
      total_copies INTEGER NOT NULL DEFAULT 5,
      available_copies INTEGER NOT NULL DEFAULT 5,
      shelf_code TEXT NOT NULL DEFAULT 'A1',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_books_school ON library_books(school_id, curriculum, level);

    CREATE TABLE IF NOT EXISTS library_loans (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      book_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      borrowed_at TEXT NOT NULL,
      due_date TEXT NOT NULL,
      returned_at TEXT,
      status TEXT NOT NULL DEFAULT 'borrowed',
      issued_by TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_loans_school ON library_loans(school_id, student_id, status);

    CREATE TABLE IF NOT EXISTS homework_submissions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      homework_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted',
      note TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, homework_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS idx_hw_sub_school_student ON homework_submissions(school_id, student_id);

    CREATE TABLE IF NOT EXISTS parent_messages (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      parent_user_id TEXT NOT NULL,
      teacher_user_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_parent_msg_school_student ON parent_messages(school_id, student_id, created_at);

    CREATE TABLE IF NOT EXISTS parent_alert_preferences (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      grade_drops INTEGER NOT NULL DEFAULT 1,
      absence_lateness INTEGER NOT NULL DEFAULT 1,
      missed_homework INTEGER NOT NULL DEFAULT 1,
      behavior_notes INTEGER NOT NULL DEFAULT 1,
      fee_reminders INTEGER NOT NULL DEFAULT 1,
      grade_threshold INTEGER NOT NULL DEFAULT 60,
      channel_sms INTEGER NOT NULL DEFAULT 1,
      channel_whatsapp INTEGER NOT NULL DEFAULT 1,
      channel_in_app INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, user_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS behavior_notes (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      note TEXT NOT NULL,
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_behavior_school_student ON behavior_notes(school_id, student_id, created_at);

    CREATE TABLE IF NOT EXISTS school_calendar_events (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      title TEXT NOT NULL,
      event_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      description TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'All School',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_calendar_school_date ON school_calendar_events(school_id, start_date);

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'school',
      class_id TEXT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Newsletter',
      body TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      published_at TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_announcements_school ON announcements(school_id, scope, published_at);

    CREATE TABLE IF NOT EXISTS extracurricular_activities (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'club',
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      mentor_name TEXT NOT NULL,
      schedule_text TEXT NOT NULL,
      location TEXT NOT NULL,
      level_scope TEXT NOT NULL DEFAULT 'All Levels',
      capacity INTEGER NOT NULL DEFAULT 25,
      term TEXT NOT NULL DEFAULT 'Term 1',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ec_act_school ON extracurricular_activities(school_id, kind);

    CREATE TABLE IF NOT EXISTS extracurricular_signups (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      activity_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      signed_up_by_user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'enrolled',
      project_role TEXT NOT NULL DEFAULT 'Member',
      guardian_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, activity_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ec_signup_student ON extracurricular_signups(school_id, student_id, status);

    CREATE TABLE IF NOT EXISTS conference_slots (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      teacher_user_id TEXT NOT NULL,
      teacher_name TEXT NOT NULL,
      slot_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      location TEXT NOT NULL,
      meeting_mode TEXT NOT NULL DEFAULT 'In-Person',
      status TEXT NOT NULL DEFAULT 'available',
      booked_student_id TEXT,
      booked_by_parent_id TEXT,
      agenda_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_conf_school_date ON conference_slots(school_id, slot_date, status);

    CREATE TABLE IF NOT EXISTS permission_slips (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      title TEXT NOT NULL,
      slip_type TEXT NOT NULL,
      class_id TEXT,
      event_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      summary TEXT NOT NULL,
      full_terms TEXT NOT NULL,
      fee_ghs REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_perm_slip_school ON permission_slips(school_id, due_date);

    CREATE TABLE IF NOT EXISTS permission_slip_responses (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      slip_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'approved',
      guardian_signature TEXT NOT NULL,
      emergency_phone TEXT NOT NULL DEFAULT '',
      medical_notes TEXT NOT NULL DEFAULT '',
      responded_by_user_id TEXT NOT NULL,
      responded_at TEXT NOT NULL,
      UNIQUE(school_id, slip_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS idx_perm_resp_student ON permission_slip_responses(school_id, student_id);

    CREATE TABLE IF NOT EXISTS staff_payroll_profiles (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      user_id TEXT,
      staff_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      department TEXT NOT NULL,
      base_salary_ghs REAL NOT NULL,
      allowances_ghs REAL NOT NULL DEFAULT 0,
      ssnit_employee_ghs REAL NOT NULL DEFAULT 0,
      ssnit_employer_ghs REAL NOT NULL DEFAULT 0,
      tier3_pension_ghs REAL NOT NULL DEFAULT 0,
      paye_tax_ghs REAL NOT NULL DEFAULT 0,
      insurance_deduction_ghs REAL NOT NULL DEFAULT 0,
      other_deductions_ghs REAL NOT NULL DEFAULT 0,
      deductions_ghs REAL NOT NULL DEFAULT 0,
      net_salary_ghs REAL NOT NULL,
      payment_channel TEXT NOT NULL DEFAULT 'GCB Bank',
      account_ref TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_profiles_school ON staff_payroll_profiles(school_id, is_active);

    CREATE TABLE IF NOT EXISTS payroll_runs (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      pay_period TEXT NOT NULL,
      month_label TEXT NOT NULL,
      total_gross_ghs REAL NOT NULL,
      total_ssnit_employee_ghs REAL NOT NULL DEFAULT 0,
      total_ssnit_employer_ghs REAL NOT NULL DEFAULT 0,
      total_tier3_pension_ghs REAL NOT NULL DEFAULT 0,
      total_paye_tax_ghs REAL NOT NULL DEFAULT 0,
      total_insurance_ghs REAL NOT NULL DEFAULT 0,
      total_deductions_ghs REAL NOT NULL,
      total_net_ghs REAL NOT NULL,
      total_employer_cost_ghs REAL NOT NULL DEFAULT 0,
      staff_count INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'computed_by_accounts',
      processed_by TEXT NOT NULL,
      processed_at TEXT NOT NULL,
      principal_validated_by TEXT,
      principal_validated_at TEXT,
      principal_validation_note TEXT NOT NULL DEFAULT '',
      admin_it_validated_by TEXT,
      admin_it_validated_at TEXT,
      admin_it_validation_note TEXT NOT NULL DEFAULT '',
      proprietor_approved_by TEXT,
      proprietor_approved_at TEXT,
      returned_by TEXT,
      return_reason TEXT,
      paid_at TEXT,
      items_json TEXT NOT NULL,
      UNIQUE(school_id, pay_period)
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_runs_school ON payroll_runs(school_id, pay_period DESC);

    CREATE TABLE IF NOT EXISTS school_expenses (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL,
      vendor TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_ghs REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Bank Transfer',
      reference_code TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'paid',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_expenses_school_date ON school_expenses(school_id, expense_date DESC);

    CREATE TABLE IF NOT EXISTS owner_broadcasts (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      audience TEXT NOT NULL,
      class_id TEXT,
      channels_json TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      recipient_count INTEGER NOT NULL DEFAULT 0,
      sent_by TEXT NOT NULL,
      sent_by_role TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_broadcasts_school ON owner_broadcasts(school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS enrollment_snapshots (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      term TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      total_enrolled INTEGER NOT NULL,
      target_capacity INTEGER NOT NULL,
      new_admissions INTEGER NOT NULL DEFAULT 0,
      withdrawals INTEGER NOT NULL DEFAULT 0,
      UNIQUE(school_id, academic_year, term)
    );
    CREATE INDEX IF NOT EXISTS idx_enroll_snap_school ON enrollment_snapshots(school_id, sort_order);

    CREATE TABLE IF NOT EXISTS staff_assignment_requests (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_user_id TEXT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      password_hash TEXT,
      requested_role TEXT NOT NULL,
      previous_role TEXT,
      assigned_class_ids_json TEXT NOT NULL DEFAULT '[]',
      rationale TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_dual_validation',
      requested_by_id TEXT NOT NULL,
      requested_by_name TEXT NOT NULL,
      requested_by_role TEXT NOT NULL,
      requested_at TEXT NOT NULL,
      principal_validated_by TEXT,
      principal_validated_at TEXT,
      principal_note TEXT NOT NULL DEFAULT '',
      admin_it_validated_by TEXT,
      admin_it_validated_at TEXT,
      admin_it_note TEXT NOT NULL DEFAULT '',
      finalized_by TEXT,
      finalized_at TEXT,
      finalized_via TEXT,
      rejected_by TEXT,
      rejected_at TEXT,
      rejection_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_staff_assign_school ON staff_assignment_requests(school_id, status, requested_at DESC);

    CREATE TABLE IF NOT EXISTS period_attendance (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      date TEXT NOT NULL,
      period_label TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      parent_alerted_at TEXT,
      recorded_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, student_id, date, period_label)
    );
    CREATE INDEX IF NOT EXISTS idx_period_att_school ON period_attendance(school_id, class_id, date, period_label);

    CREATE TABLE IF NOT EXISTS missed_lesson_alerts (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      period_label TEXT NOT NULL,
      date TEXT NOT NULL,
      channel TEXT NOT NULL,
      delivery_note TEXT NOT NULL DEFAULT '',
      sent_by TEXT NOT NULL,
      sent_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_missed_alerts_school ON missed_lesson_alerts(school_id, date, sent_at DESC);

    CREATE TABLE IF NOT EXISTS teacher_assessments (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      term TEXT NOT NULL,
      academic_year TEXT NOT NULL,
      assessment_type TEXT NOT NULL,
      title TEXT NOT NULL,
      max_score REAL NOT NULL,
      weight_pct REAL NOT NULL DEFAULT 100,
      due_date TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_t_assess_school ON teacher_assessments(school_id, class_id, subject, term);

    CREATE TABLE IF NOT EXISTS teacher_assessment_scores (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      assessment_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      score REAL NOT NULL,
      remark TEXT NOT NULL DEFAULT '',
      graded_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, assessment_id, student_id)
    );
    CREATE INDEX IF NOT EXISTS idx_t_scores_assess ON teacher_assessment_scores(school_id, assessment_id);

    CREATE TABLE IF NOT EXISTS live_class_sessions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      class_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'Custom A/V Conference',
      meeting_link TEXT NOT NULL,
      join_code TEXT NOT NULL,
      scheduled_start TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      host_user_id TEXT NOT NULL,
      host_name TEXT NOT NULL,
      attendee_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      started_at TEXT,
      ended_at TEXT,
      min_learner_age INTEGER NOT NULL DEFAULT 12,
      allow_parent_guardian INTEGER NOT NULL DEFAULT 1,
      av_enabled INTEGER NOT NULL DEFAULT 1,
      external_provider TEXT NOT NULL DEFAULT 'custom_av',
      external_url TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_live_class_school ON live_class_sessions(school_id, class_id, scheduled_start DESC);

    CREATE TABLE IF NOT EXISTS teacher_profiles (
      user_id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      staff_code TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT 'General Studies',
      specialization TEXT NOT NULL DEFAULT '',
      qualification TEXT NOT NULL DEFAULT '',
      office_room TEXT NOT NULL DEFAULT '',
      homeroom_class_id TEXT,
      bio TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_teacher_prof_school ON teacher_profiles(school_id, department);

    CREATE TABLE IF NOT EXISTS teacher_cpd_records (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      teacher_user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      provider TEXT NOT NULL,
      category TEXT NOT NULL,
      credit_hours REAL NOT NULL DEFAULT 2,
      completed_date TEXT NOT NULL,
      certificate_ref TEXT NOT NULL DEFAULT '',
      evidence_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_approval',
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_teacher_cpd_school ON teacher_cpd_records(school_id, teacher_user_id, status);

    CREATE TABLE IF NOT EXISTS teacher_leave_requests (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      teacher_user_id TEXT NOT NULL,
      leave_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      days_count INTEGER NOT NULL DEFAULT 1,
      reason TEXT NOT NULL,
      cover_teacher_name TEXT NOT NULL DEFAULT '',
      handover_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_principal',
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_teacher_leave_school ON teacher_leave_requests(school_id, teacher_user_id, status);

    CREATE TABLE IF NOT EXISTS fee_payments (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      invoice_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      reference_code TEXT NOT NULL,
      receipt_number TEXT NOT NULL,
      amount_ghs REAL NOT NULL,
      entry_type TEXT NOT NULL DEFAULT 'payment',
      reason TEXT NOT NULL DEFAULT '',
      payer_name TEXT NOT NULL DEFAULT '',
      payer_phone TEXT NOT NULL DEFAULT '',
      bank_reconciled INTEGER NOT NULL DEFAULT 0,
      recorded_by TEXT NOT NULL,
      paid_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fee_payments_school ON fee_payments(school_id, paid_at DESC);
    CREATE INDEX IF NOT EXISTS idx_fee_payments_invoice ON fee_payments(school_id, invoice_id);

    CREATE TABLE IF NOT EXISTS fee_payment_plans (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      invoice_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      total_amount_ghs REAL NOT NULL,
      installment_count INTEGER NOT NULL,
      installments_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fee_plans_school ON fee_payment_plans(school_id, status);

    CREATE TABLE IF NOT EXISTS fee_waivers (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      invoice_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      waiver_type TEXT NOT NULL,
      amount_ghs REAL NOT NULL,
      percentage_off REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fee_waivers_school ON fee_waivers(school_id, status);

    CREATE TABLE IF NOT EXISTS bank_statement_lines (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      statement_date TEXT NOT NULL,
      channel TEXT NOT NULL,
      external_ref TEXT NOT NULL,
      description TEXT NOT NULL,
      credit_ghs REAL NOT NULL DEFAULT 0,
      debit_ghs REAL NOT NULL DEFAULT 0,
      match_status TEXT NOT NULL DEFAULT 'unmatched',
      matched_payment_id TEXT,
      matched_expense_id TEXT,
      imported_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bank_stmt_school ON bank_statement_lines(school_id, match_status, statement_date DESC);

    CREATE TABLE IF NOT EXISTS recurring_expenses (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      vendor TEXT NOT NULL,
      amount_ghs REAL NOT NULL,
      frequency TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      next_due_date TEXT NOT NULL,
      last_posted_date TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rec_exp_school ON recurring_expenses(school_id, is_active);

    CREATE TABLE IF NOT EXISTS petty_cash_entries (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      entry_type TEXT NOT NULL,
      voucher_no TEXT NOT NULL,
      custodian TEXT NOT NULL,
      payee TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_ghs REAL NOT NULL,
      balance_after_ghs REAL NOT NULL,
      receipt_ref TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_petty_cash_school ON petty_cash_entries(school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS expense_requisitions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      requester_id TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      department TEXT NOT NULL,
      category TEXT NOT NULL,
      vendor TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_ghs REAL NOT NULL,
      urgency TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'pending_bursar',
      requires_proprietor INTEGER NOT NULL DEFAULT 0,
      bursar_reviewed_by TEXT,
      bursar_reviewed_at TEXT,
      proprietor_approved_by TEXT,
      proprietor_approved_at TEXT,
      disbursed_by TEXT,
      disbursed_at TEXT,
      disbursement_method TEXT NOT NULL DEFAULT 'Bank Transfer',
      voucher_ref TEXT NOT NULL DEFAULT '',
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_exp_req_school ON expense_requisitions(school_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS bursary_budgets (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      fiscal_year TEXT NOT NULL,
      term TEXT NOT NULL,
      department TEXT NOT NULL,
      category TEXT NOT NULL,
      allocated_ghs REAL NOT NULL,
      requested_ghs REAL NOT NULL DEFAULT 0,
      request_status TEXT NOT NULL DEFAULT 'allocated',
      notes TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, fiscal_year, term, department, category)
    );
    CREATE INDEX IF NOT EXISTS idx_budgets_school ON bursary_budgets(school_id, fiscal_year, term);

    CREATE TABLE IF NOT EXISTS procurement_vendors (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      vendor_name TEXT NOT NULL,
      category TEXT NOT NULL,
      contact_person TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      tin_number TEXT NOT NULL DEFAULT '',
      bank_account TEXT NOT NULL DEFAULT '',
      payment_terms TEXT NOT NULL DEFAULT 'Net 14 Days',
      contract_ref TEXT NOT NULL DEFAULT '',
      contract_expiry TEXT NOT NULL DEFAULT '',
      rating INTEGER NOT NULL DEFAULT 5,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_proc_vendors_school ON procurement_vendors(school_id, is_active);

    CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity_on_hand INTEGER NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL DEFAULT 10,
      unit TEXT NOT NULL DEFAULT 'Units',
      unit_cost_ghs REAL NOT NULL DEFAULT 0,
      preferred_vendor_id TEXT,
      low_stock_triggered INTEGER NOT NULL DEFAULT 0,
      last_restocked_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, sku)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_school ON inventory_items(school_id, low_stock_triggered);

    CREATE TABLE IF NOT EXISTS procurement_requisitions (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      pr_number TEXT NOT NULL,
      department TEXT NOT NULL,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit TEXT NOT NULL,
      estimated_unit_ghs REAL NOT NULL,
      estimated_total_ghs REAL NOT NULL,
      linked_inventory_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending_approval',
      quotes_json TEXT NOT NULL DEFAULT '[]',
      selected_vendor_id TEXT,
      selected_vendor_name TEXT,
      po_number TEXT,
      po_issued_at TEXT,
      grn_number TEXT,
      received_by TEXT,
      received_at TEXT,
      delivery_notes TEXT NOT NULL DEFAULT '',
      vendor_invoice_no TEXT,
      vendor_invoice_amount_ghs REAL,
      invoice_paid INTEGER NOT NULL DEFAULT 0,
      requested_by TEXT NOT NULL,
      approved_by TEXT,
      approved_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_proc_req_school ON procurement_requisitions(school_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS gra_compliance_tasks (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      title TEXT NOT NULL,
      authority TEXT NOT NULL,
      due_date TEXT NOT NULL,
      period_label TEXT NOT NULL,
      reference_no TEXT NOT NULL DEFAULT '',
      amount_ghs REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT NOT NULL DEFAULT '',
      completed_by TEXT,
      completed_at TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gra_comp_school ON gra_compliance_tasks(school_id, task_type, status);

    CREATE TABLE IF NOT EXISTS bursary_communications (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      channel_type TEXT NOT NULL,
      target_id TEXT,
      target_name TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      delivery_channel TEXT NOT NULL DEFAULT 'In-App Hub',
      amount_ghs REAL,
      status TEXT NOT NULL DEFAULT 'open',
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      reply_note TEXT NOT NULL DEFAULT '',
      replied_by TEXT,
      replied_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bursary_comms_school ON bursary_communications(school_id, channel_type, created_at DESC);

    -- Administration Hub: Multi-Branch Campuses & Org Hierarchy
    CREATE TABLE IF NOT EXISTS school_branches (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      campus_type TEXT NOT NULL DEFAULT 'Main Campus',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      head_user_id TEXT,
      capacity INTEGER NOT NULL DEFAULT 300,
      is_primary INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(school_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_branches_school ON school_branches(school_id, is_active);

    -- Administration Hub: Approval Workflows, Unified Inbox, Facilities, Work Orders, Discipline
    CREATE TABLE IF NOT EXISTS admin_approval_workflows (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      request_type TEXT NOT NULL,
      title TEXT NOT NULL,
      requester_id TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      requester_role TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL,
      amount_ghs REAL NOT NULL DEFAULT 0,
      route_chain_json TEXT NOT NULL DEFAULT '[]',
      current_step TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      e_signature_name TEXT NOT NULL DEFAULT '',
      e_signed_at TEXT,
      decision_note TEXT NOT NULL DEFAULT '',
      decided_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_wf_school ON admin_approval_workflows(school_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS admin_unified_messages (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      channel TEXT NOT NULL,
      recipient_group TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      recipient_contact TEXT NOT NULL DEFAULT '',
      template_name TEXT NOT NULL DEFAULT 'Custom',
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      sender_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_msg_school ON admin_unified_messages(school_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS facility_assets (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      asset_code TEXT NOT NULL,
      name TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      location TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 0,
      condition_status TEXT NOT NULL DEFAULT 'operational',
      assigned_to TEXT NOT NULL DEFAULT '',
      serial_or_tag TEXT NOT NULL DEFAULT '',
      last_inspection_date TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, asset_code)
    );
    CREATE INDEX IF NOT EXISTS idx_facility_school ON facility_assets(school_id, asset_type);

    CREATE TABLE IF NOT EXISTS maintenance_work_orders (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      asset_id TEXT,
      asset_name TEXT NOT NULL,
      title TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium',
      reported_by TEXT NOT NULL,
      assigned_technician TEXT NOT NULL DEFAULT 'Estate Maintenance Unit',
      status TEXT NOT NULL DEFAULT 'open',
      estimated_cost_ghs REAL NOT NULL DEFAULT 0,
      resolution_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_work_orders_school ON maintenance_work_orders(school_id, status);

    CREATE TABLE IF NOT EXISTS discipline_incidents (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      student_id TEXT NOT NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      action_taken TEXT NOT NULL DEFAULT '',
      escalated_to TEXT NOT NULL DEFAULT 'Head / Principal',
      parent_notified INTEGER NOT NULL DEFAULT 0,
      parent_notified_at TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      recorded_by TEXT NOT NULL,
      incident_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_discipline_school ON discipline_incidents(school_id, status, incident_date DESC);

    -- Administration Hub: Learner Registration & First-Time Enrolment Portal
    CREATE TABLE IF NOT EXISTS admission_applications (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      application_no TEXT NOT NULL,
      step_completed INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft',
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT 'F',
      dob TEXT NOT NULL DEFAULT '2014-01-01',
      previous_school TEXT NOT NULL DEFAULT '',
      target_level TEXT NOT NULL DEFAULT 'Primary',
      target_class_id TEXT NOT NULL DEFAULT '',
      curriculum_preference TEXT NOT NULL DEFAULT 'GES',
      programme TEXT NOT NULL DEFAULT '',
      guardian_name TEXT NOT NULL DEFAULT '',
      guardian_phone TEXT NOT NULL DEFAULT '',
      guardian_email TEXT NOT NULL DEFAULT '',
      guardian_relationship TEXT NOT NULL DEFAULT 'Mother',
      emergency_contact_name TEXT NOT NULL DEFAULT '',
      emergency_contact_phone TEXT NOT NULL DEFAULT '',
      medical_conditions TEXT NOT NULL DEFAULT '',
      special_needs TEXT NOT NULL DEFAULT '',
      documents_json TEXT NOT NULL DEFAULT '{}',
      duplicate_warning TEXT NOT NULL DEFAULT '',
      interview_date TEXT NOT NULL DEFAULT '',
      interview_time TEXT NOT NULL DEFAULT '',
      interview_venue TEXT NOT NULL DEFAULT '',
      assessment_score REAL,
      decision_note TEXT NOT NULL DEFAULT '',
      offer_letter_issued_at TEXT,
      registration_fee_ghs REAL NOT NULL DEFAULT 150,
      fee_payment_status TEXT NOT NULL DEFAULT 'unpaid',
      fee_payment_channel TEXT NOT NULL DEFAULT '',
      fee_receipt_no TEXT NOT NULL DEFAULT '',
      consent_photo INTEGER NOT NULL DEFAULT 0,
      consent_data INTEGER NOT NULL DEFAULT 1,
      consent_trips INTEGER NOT NULL DEFAULT 0,
      consent_signature TEXT NOT NULL DEFAULT '',
      enrolled_student_id TEXT,
      provisioned_student_email TEXT NOT NULL DEFAULT '',
      provisioned_parent_email TEXT NOT NULL DEFAULT '',
      linked_existing_parent INTEGER NOT NULL DEFAULT 0,
      orientation_json TEXT NOT NULL DEFAULT '{"uniformIssued":false,"booksIssued":false,"deviceIssued":false,"idCardPrinted":false}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, application_no)
    );
    CREATE INDEX IF NOT EXISTS idx_admissions_school ON admission_applications(school_id, status, updated_at DESC);

    -- Administration Hub: Staff HR Profiles, Recruitment & Appraisals
    CREATE TABLE IF NOT EXISTS staff_hr_profiles (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      employee_code TEXT NOT NULL,
      qualifications TEXT NOT NULL DEFAULT '',
      contract_type TEXT NOT NULL DEFAULT 'Full-Time',
      contract_start_date TEXT NOT NULL DEFAULT '2025-09-01',
      contract_end_date TEXT NOT NULL DEFAULT '',
      certifications_json TEXT NOT NULL DEFAULT '[]',
      onboarding_json TEXT NOT NULL DEFAULT '[]',
      offboarding_json TEXT NOT NULL DEFAULT '[]',
      annual_leave_balance INTEGER NOT NULL DEFAULT 18,
      last_check_in_at TEXT,
      last_check_in_method TEXT NOT NULL DEFAULT '',
      last_check_in_geo TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_staff_hr_school ON staff_hr_profiles(school_id, user_id);

    CREATE TABLE IF NOT EXISTS recruitment_vacancies (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      title TEXT NOT NULL,
      department TEXT NOT NULL,
      designation TEXT NOT NULL,
      employment_type TEXT NOT NULL DEFAULT 'Full-Time',
      status TEXT NOT NULL DEFAULT 'open',
      closing_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recruitment_candidates (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      vacancy_id TEXT NOT NULL,
      candidate_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      qualification_summary TEXT NOT NULL DEFAULT '',
      interview_score REAL,
      stage TEXT NOT NULL DEFAULT 'applied',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_appraisals (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      staff_user_id TEXT NOT NULL,
      review_period TEXT NOT NULL,
      goals_summary TEXT NOT NULL,
      observation_notes TEXT NOT NULL DEFAULT '',
      feedback_360_summary TEXT NOT NULL DEFAULT '',
      overall_score REAL NOT NULL DEFAULT 80,
      rating TEXT NOT NULL DEFAULT 'Meets Expectations',
      reviewer_name TEXT NOT NULL,
      reviewed_at TEXT NOT NULL
    );

    -- Teaching & Non-Teaching Specialist Desks
    CREATE TABLE IF NOT EXISTS exam_timetable_entries (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      class_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      exam_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      hall_name TEXT NOT NULL,
      invigilator_name TEXT NOT NULL,
      mark_entry_status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS curriculum_map_entries (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      level TEXT NOT NULL,
      curriculum TEXT NOT NULL,
      subject TEXT NOT NULL,
      standard_code TEXT NOT NULL,
      strand_title TEXT NOT NULL,
      term_label TEXT NOT NULL,
      pacing_weeks TEXT NOT NULL,
      coverage_status TEXT NOT NULL DEFAULT 'in_progress',
      coordinator_note TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS front_office_visitors (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      visitor_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      organization TEXT NOT NULL DEFAULT 'Parent / Visitor',
      purpose TEXT NOT NULL,
      host_staff_name TEXT NOT NULL,
      badge_number TEXT NOT NULL,
      check_in_at TEXT NOT NULL,
      check_out_at TEXT,
      status TEXT NOT NULL DEFAULT 'on_site'
    );

    CREATE TABLE IF NOT EXISTS front_office_enquiries (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      entry_type TEXT NOT NULL DEFAULT 'enquiry',
      contact_name TEXT NOT NULL,
      contact_channel TEXT NOT NULL DEFAULT 'Phone Call',
      subject TEXT NOT NULL,
      summary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS it_helpdesk_tickets (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      ticket_no TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium',
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      assigned_to TEXT NOT NULL DEFAULT 'IT Officer',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS counsellor_case_notes (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      case_category TEXT NOT NULL,
      risk_level TEXT NOT NULL DEFAULT 'low',
      summary TEXT NOT NULL,
      referral_to TEXT NOT NULL DEFAULT '',
      next_check_in_date TEXT NOT NULL DEFAULT '',
      counsellor_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nurse_clinic_visits (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      student_id TEXT NOT NULL,
      visit_date TEXT NOT NULL,
      symptoms TEXT NOT NULL,
      allergy_alert TEXT NOT NULL DEFAULT '',
      vaccination_note TEXT NOT NULL DEFAULT '',
      treatment_given TEXT NOT NULL,
      parent_notified INTEGER NOT NULL DEFAULT 0,
      nurse_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transport_gate_logs (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      branch_id TEXT,
      log_type TEXT NOT NULL,
      route_or_gate_name TEXT NOT NULL,
      vehicle_or_badge TEXT NOT NULL DEFAULT '',
      driver_or_officer TEXT NOT NULL,
      students_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'on_schedule',
      notes TEXT NOT NULL DEFAULT '',
      logged_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_rules (
      id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL,
      name TEXT NOT NULL,
      trigger_event TEXT NOT NULL,
      condition_summary TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_channel_or_role TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      trigger_count INTEGER NOT NULL DEFAULT 0,
      last_triggered_at TEXT,
      last_result TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS school_security_policies (
      school_id TEXT PRIMARY KEY,
      require_2fa_for_staff INTEGER NOT NULL DEFAULT 0,
      sso_provider TEXT NOT NULL DEFAULT 'None',
      data_retention_months INTEGER NOT NULL DEFAULT 84,
      act_843_dpo_name TEXT NOT NULL DEFAULT 'Administrator / IT Office',
      lms_plugins_json TEXT NOT NULL DEFAULT '["Attendance Sync","MoMo Gateway","Live Video Rooms"]',
      preferred_language TEXT NOT NULL DEFAULT 'English',
      high_contrast_default INTEGER NOT NULL DEFAULT 0,
      last_backup_at TEXT,
      open_api_webhooks_count INTEGER NOT NULL DEFAULT 2
    );
  `);

  const alterStatements = [
    `ALTER TABLE schools ADD COLUMN curriculum_track TEXT NOT NULL DEFAULT 'Ghana National (NaCCA / BECE / WASSCE)'`,
    `ALTER TABLE schools ADD COLUMN bank_name TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE schools ADD COLUMN bank_account_name TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE schools ADD COLUMN bank_account_number TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE schools ADD COLUMN bank_branch TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE schools ADD COLUMN staff_approval_delegated INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE schools ADD COLUMN staff_approval_delegated_by TEXT`,
    `ALTER TABLE schools ADD COLUMN staff_approval_delegated_at TEXT`,
    `ALTER TABLE classes ADD COLUMN curriculum TEXT NOT NULL DEFAULT 'GES'`,
    `ALTER TABLE classes ADD COLUMN programme TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE students ADD COLUMN curriculum_override TEXT`,
    `ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'`,
    `ALTER TABLE parent_alert_preferences ADD COLUMN channel_push INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE parent_alert_preferences ADD COLUMN channel_email INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE parent_alert_preferences ADD COLUMN digest_mode TEXT NOT NULL DEFAULT 'instant'`,
    `ALTER TABLE parent_alert_preferences ADD COLUMN digest_time TEXT NOT NULL DEFAULT '17:30'`,
    `ALTER TABLE parent_alert_preferences ADD COLUMN digest_day TEXT NOT NULL DEFAULT 'Friday'`,
    `ALTER TABLE parent_alert_preferences ADD COLUMN quiet_hours_enabled INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE staff_payroll_profiles ADD COLUMN ssnit_employee_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE staff_payroll_profiles ADD COLUMN ssnit_employer_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE staff_payroll_profiles ADD COLUMN tier3_pension_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE staff_payroll_profiles ADD COLUMN paye_tax_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE staff_payroll_profiles ADD COLUMN insurance_deduction_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE staff_payroll_profiles ADD COLUMN other_deductions_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE payroll_runs ADD COLUMN total_ssnit_employee_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE payroll_runs ADD COLUMN total_ssnit_employer_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE payroll_runs ADD COLUMN total_tier3_pension_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE payroll_runs ADD COLUMN total_paye_tax_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE payroll_runs ADD COLUMN total_insurance_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE payroll_runs ADD COLUMN total_employer_cost_ghs REAL NOT NULL DEFAULT 0`,
    `ALTER TABLE payroll_runs ADD COLUMN principal_validated_by TEXT`,
    `ALTER TABLE payroll_runs ADD COLUMN principal_validated_at TEXT`,
    `ALTER TABLE payroll_runs ADD COLUMN principal_validation_note TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE payroll_runs ADD COLUMN admin_it_validated_by TEXT`,
    `ALTER TABLE payroll_runs ADD COLUMN admin_it_validated_at TEXT`,
    `ALTER TABLE payroll_runs ADD COLUMN admin_it_validation_note TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE payroll_runs ADD COLUMN proprietor_approved_by TEXT`,
    `ALTER TABLE payroll_runs ADD COLUMN proprietor_approved_at TEXT`,
    `ALTER TABLE payroll_runs ADD COLUMN returned_by TEXT`,
    `ALTER TABLE payroll_runs ADD COLUMN return_reason TEXT`,
    `ALTER TABLE homework_assignments ADD COLUMN max_points REAL NOT NULL DEFAULT 20`,
    `ALTER TABLE homework_assignments ADD COLUMN submission_type TEXT NOT NULL DEFAULT 'online'`,
    `ALTER TABLE homework_assignments ADD COLUMN curriculum TEXT NOT NULL DEFAULT 'GES'`,
    `ALTER TABLE homework_submissions ADD COLUMN attachment_url TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE homework_submissions ADD COLUMN score REAL`,
    `ALTER TABLE homework_submissions ADD COLUMN teacher_feedback TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE homework_submissions ADD COLUMN graded_by TEXT`,
    `ALTER TABLE homework_submissions ADD COLUMN graded_at TEXT`,
    `ALTER TABLE lesson_notes ADD COLUMN calendar_event_id TEXT`,
    `ALTER TABLE lesson_notes ADD COLUMN scheduled_date TEXT`,
    `ALTER TABLE lesson_notes ADD COLUMN syllabus_code TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE lesson_notes ADD COLUMN curriculum TEXT NOT NULL DEFAULT 'GES'`,
    `ALTER TABLE lesson_notes ADD COLUMN objectives TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE lesson_notes ADD COLUMN materials TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE lesson_notes ADD COLUMN assessment_plan TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE lesson_notes ADD COLUMN reviewer_note TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE lesson_notes ADD COLUMN reviewed_by TEXT`,
    `ALTER TABLE lesson_notes ADD COLUMN curriculum_framework TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE lesson_notes ADD COLUMN template_sections_json TEXT NOT NULL DEFAULT '{}'`,
    `ALTER TABLE teacher_assessments ADD COLUMN curriculum_framework TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE teacher_assessments ADD COLUMN assessment_subtype TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE grades ADD COLUMN curriculum_framework TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE grades ADD COLUMN grading_rule_label TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE extracurricular_signups ADD COLUMN teacher_milestone_note TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE live_class_sessions ADD COLUMN min_learner_age INTEGER NOT NULL DEFAULT 12`,
    `ALTER TABLE live_class_sessions ADD COLUMN allow_parent_guardian INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE live_class_sessions ADD COLUMN av_enabled INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE live_class_sessions ADD COLUMN external_provider TEXT NOT NULL DEFAULT 'custom_av'`,
    `ALTER TABLE live_class_sessions ADD COLUMN external_url TEXT`,
    `ALTER TABLE fee_invoices ADD COLUMN due_date TEXT NOT NULL DEFAULT '2026-09-15'`,
    `ALTER TABLE users ADD COLUMN branch_id TEXT`,
    `ALTER TABLE users ADD COLUMN designation TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN department TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN reports_to_user_id TEXT`,
    `ALTER TABLE users ADD COLUMN permissions_json TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE users ADD COLUMN two_factor_enabled INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE classes ADD COLUMN branch_id TEXT`,
    `ALTER TABLE classes ADD COLUMN capacity INTEGER NOT NULL DEFAULT 36`,
    `ALTER TABLE students ADD COLUMN branch_id TEXT`,
    `ALTER TABLE audit_logs ADD COLUMN device_info TEXT NOT NULL DEFAULT 'Web Browser / API'`,
  ];
  for (const stmt of alterStatements) {
    try {
      db.exec(stmt);
    } catch {
      // Column already exists
    }
  }

  return db;
}

export function ensureDemoBackfill(db: Database.Database): void {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const demoPassHash = hashPassword('Demo#Ghana2026');

  // Ensure founder accounts use the updated 'proprietor' section role
  db.prepare(`UPDATE users SET role = 'proprietor' WHERE id IN ('usr_aks_owner', 'usr_krs_owner') AND role = 'school_owner'`).run();

  // Backfill individual receiving bank accounts for seeded demo & onboarding schools if unset
  const seededBankAccounts: Array<[string, string, string, string, string]> = [
    ['sch_accra_ridge', 'GCB Bank PLC', 'Accra Ridge Preparatory & JHS', '1041130048921', 'High Street Branch, Accra'],
    ['sch_kumasi_royal', 'Ecobank Ghana PLC', 'Kumasi Royal Senior High', '1441002918442', 'Adum Main Branch, Kumasi'],
    ['sch_ges_adenta', 'Consolidated Bank Ghana', 'Adenta Model Basic & SHS', '0521004419820', 'Adenta Barrier Branch'],
    ['sch_intl_eastlegon', 'Stanbic Bank Ghana', 'Airport Ridge International Academy', '9040008123456', 'Airport City Branch'],
    ['sch_tvet_takoradi', 'Fidelity Bank Ghana', 'Takoradi Technical & Vocational Institute', '1051092341189', 'Takoradi Market Circle Branch'],
  ];
  for (const [sid, bName, bAccName, bAccNo, bBranch] of seededBankAccounts) {
    db.prepare(
      `UPDATE schools
       SET bank_name = ?, bank_account_name = ?, bank_account_number = ?, bank_branch = ?
       WHERE id = ? AND COALESCE(bank_account_number, '') = ''`,
    ).run(bName, bAccName, bAccNo, bBranch, sid);
  }

  const kumasiExistsForAdmin = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_kumasi_royal'`).get();
  if (kumasiExistsForAdmin) {
    db.prepare(
      `INSERT OR IGNORE INTO users (id, school_id, email, phone, full_name, role, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
       VALUES ('usr_krs_admin', 'sch_kumasi_royal', 'admin@kumasiroyal.edu.gh', '0244998808', 'Mr. Kwabena Boateng', 'school_admin', ?, '[]', '[]', ?)`,
    ).run(demoPassHash, now);
  }

  const accraExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_accra_ridge'`).get();
  if (accraExists) {
    const extraAccraUsers = [
      ['usr_aks_principal', 'sch_accra_ridge', 'principal@accraridge.edu.gh', '0244112209', 'Mr. Samuel K. Boateng', 'head_principal', '[]', '[]'],
      ['usr_aks_admin', 'sch_accra_ridge', 'admin@accraridge.edu.gh', '0244112208', 'Mr. Daniel Osei-Mensah', 'school_admin', '[]', '[]'],
      ['usr_aks_student_ama', 'sch_accra_ridge', 'ama.osei@accraridge.edu.gh', '0208112299', 'Ama Osei (JHS 2A)', 'student', JSON.stringify(['cls_aks_jhs2']), JSON.stringify(['stu_aks_01'])],
      ['usr_aks_student_kofi', 'sch_accra_ridge', 'kofi.osei@accraridge.edu.gh', '0208112298', 'Kofi Osei (Basic 5 · Under 12)', 'student', JSON.stringify(['cls_aks_p5']), JSON.stringify(['stu_aks_02'])],
      ['usr_aks_student_esi', 'sch_accra_ridge', 'esi.bonsu@accraridge.edu.gh', '0549012299', 'Esi Mensah-Bonsu (Fee Hold)', 'student', JSON.stringify(['cls_aks_jhs2']), JSON.stringify(['stu_aks_04'])],
    ];
    for (const u of extraAccraUsers) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, school_id, email, phone, full_name, role, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(u[0], u[1], u[2], u[3], u[4], u[5], demoPassHash, u[6], u[7], now);
    }

    const aksBooksCount = (db.prepare(`SELECT COUNT(*) as c FROM library_books WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (aksBooksCount === 0) {
      const accraBooks = [
        ['lib_aks_1', 'sch_accra_ridge', '978-1108437189', 'Cambridge IGCSE Mathematics Core & Extended', 'Karen Morrison & Nick Hamshaw', 'Textbook', 'International', 'JHS', 'Cambridge IGCSE Mathematics', 14, 13, 'INT-M1'],
        ['lib_aks_2', 'sch_accra_ridge', '978-9988642105', 'NaCCA Basic 8 Integrated Science Learner Book', 'GES Curriculum Panel', 'Textbook', 'GES', 'JHS', 'Integrated Science', 25, 25, 'GES-S2'],
        ['lib_aks_3', 'sch_accra_ridge', '978-0198390114', 'Oxford International Primary English Stage 5', 'Izabella Hearn', 'Textbook', 'International', 'Primary', 'English Language', 18, 18, 'INT-E1'],
        ['lib_aks_4', 'sch_accra_ridge', '978-9988551022', 'BECE Past Questions & Marking Schemes (2018-2025)', 'Aki-Ola Publications', 'Past Papers', 'GES', 'JHS', 'Core Mathematics', 20, 20, 'GES-P1'],
        ['lib_aks_5', 'sch_accra_ridge', '978-0385474542', 'Things Fall Apart (Literature Reader)', 'Chinua Achebe', 'Storybook', 'GES', 'JHS', 'English Language', 12, 12, 'LIT-A4'],
      ];
      for (const b of accraBooks) {
        db.prepare(
          `INSERT OR IGNORE INTO library_books (id, school_id, isbn, title, author, category, curriculum, level, subject, total_copies, available_copies, shelf_code, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...b, now);
      }
      const dueSoon = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      db.prepare(
        `INSERT OR IGNORE INTO library_loans (id, school_id, book_id, student_id, borrowed_at, due_date, returned_at, status, issued_by)
         VALUES ('loan_aks_1', 'sch_accra_ridge', 'lib_aks_1', 'stu_aks_03', ?, ?, NULL, 'borrowed', 'Mr. Kojo Appiah')`,
      ).run(today, dueSoon);
    }

    const aksRestrictionsCount = (db.prepare(`SELECT COUNT(*) as c FROM student_restrictions WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (aksRestrictionsCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO student_restrictions (id, school_id, student_id, category, reason, block_portal, block_grades, block_library, block_homework, is_active, restricted_by_id, restricted_by_name, restricted_by_role, created_at, updated_at, lifted_at)
         VALUES ('rst_aks_01', 'sch_accra_ridge', 'stu_aks_04', 'fees_arrears', 'Term 1 tuition balance GHS 1,750.00 outstanding. Settle via MoMo ref CDX-AKS-0104-T1 to restore report card & library access.', 0, 1, 1, 0, 1, 'usr_aks_bursar', 'Mr. Kwame Boateng', 'bursar', ?, ?, NULL)`,
      ).run(now, now);
    }
  }

  const kumasiExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_kumasi_royal'`).get();
  if (kumasiExists) {
    const extraKumasiUsers = [
      ['usr_krs_principal', 'sch_kumasi_royal', 'principal@kumasiroyal.edu.gh', '0244998809', 'Mrs. Grace Osei-Tutu', 'head_principal', '[]', '[]'],
      ['usr_krs_student', 'sch_kumasi_royal', 'nana.prempeh@kumasiroyal.edu.gh', '0244778899', 'Nana Prempeh (SHS 1)', 'student', JSON.stringify(['cls_krs_shs1']), JSON.stringify(['stu_krs_01'])],
    ];
    for (const u of extraKumasiUsers) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, school_id, email, phone, full_name, role, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(u[0], u[1], u[2], u[3], u[4], u[5], demoPassHash, u[6], u[7], now);
    }

    const krsBooksCount = (db.prepare(`SELECT COUNT(*) as c FROM library_books WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsBooksCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO library_books (id, school_id, isbn, title, author, category, curriculum, level, subject, total_copies, available_copies, shelf_code, created_at)
         VALUES ('lib_krs_1', 'sch_kumasi_royal', '978-9988802141', 'WASSCE Elective Physics Practicals & Theory', 'Dr. K. Boateng', 'Textbook', 'GES', 'SHS', 'Elective Physics', 30, 30, 'SHS-P1', ?)`,
      ).run(now);
    }
  }

  seedParentHubDemoData(db);
  seedProprietorHubDemoData(db);
  seedTeachersHubDemoData(db);
  seedBursaryHubDemoData(db);
  seedAdminHubDemoData(db);
}

function isoDateOffset(daysOffset: number): string {
  return new Date(Date.now() + daysOffset * 86400000).toISOString().slice(0, 10);
}

export function seedParentHubDemoData(db: Database.Database): void {
  const now = new Date().toISOString();
  const accraExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_accra_ridge'`).get();
  if (accraExists) {
    // 1. Ensure Kofi Osei (stu_aks_02, Basic 5 Gold - International) also has rich subject grades for multi-child switching
    const kofiGrades = (db.prepare(`SELECT COUNT(*) as c FROM grades WHERE school_id = 'sch_accra_ridge' AND student_id = 'stu_aks_02'`).get() as {c: number}).c;
    if (kofiGrades === 0) {
      const kofiSeed = [
        ['grd_kofi_1', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Cambridge IGCSE Mathematics', 'Term 1', '2026/2027', 74, 68, 69.8, '3', 'High', 'Good grasp of fractions; check word-problem units.', 'Mr. Kojo Appiah'],
        ['grd_kofi_2', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'English Language', 'Term 1', '2026/2027', 80, 76, 77.2, '2', 'Higher', 'Expressive reading and creative writing.', 'Mr. Kojo Appiah'],
        ['grd_kofi_3', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Integrated Science', 'Term 1', '2026/2027', 58, 52, 53.8, '5', 'Average', 'Needs revision on plant photosynthesis.', 'Mr. Kojo Appiah'],
        ['grd_kofi_4', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Computing / ICT', 'Term 1', '2026/2027', 86, 82, 83.2, '1', 'Highest', 'Excellent Scratch & logic project.', 'Mr. Kojo Appiah'],
      ];
      for (const g of kofiSeed) {
        db.prepare(
          `INSERT OR IGNORE INTO grades (id, school_id, student_id, class_id, subject, term, academic_year, class_score, exam_score, total_score, grade_letter, grade_remark, teacher_remark, recorded_by, version, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        ).run(...g, now);
      }
    }

    // 2. Historical attendance records for Ama (stu_aks_01) and Kofi (stu_aks_02) including absence/lateness alerts
    const attHistory = [
      ['att_hist_1', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', isoDateOffset(-4), 'present', '', 'Mr. Kojo Appiah'],
      ['att_hist_2', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', isoDateOffset(-3), 'present', '', 'Mr. Kojo Appiah'],
      ['att_hist_3', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', isoDateOffset(-2), 'late', 'Arrived 7:42 AM — morning assembly gate check', 'Mr. Kojo Appiah'],
      ['att_hist_4', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', isoDateOffset(-1), 'present', '', 'Mr. Kojo Appiah'],
      ['att_hist_5', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', isoDateOffset(-4), 'present', '', 'Mr. Kojo Appiah'],
      ['att_hist_6', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', isoDateOffset(-3), 'absent', 'Absent at 8:00 AM morning roll call — parent notified', 'Mr. Kojo Appiah'],
      ['att_hist_7', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', isoDateOffset(-2), 'late', 'Arrived 7:50 AM due to heavy rain traffic', 'Mr. Kojo Appiah'],
      ['att_hist_8', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', isoDateOffset(-1), 'present', '', 'Mr. Kojo Appiah'],
      ['att_hist_9', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', isoDateOffset(0), 'present', '', 'Mr. Kojo Appiah'],
    ];
    for (const a of attHistory) {
      db.prepare(
        `INSERT OR IGNORE INTO attendance (id, school_id, student_id, class_id, date, status, note, recorded_by, version, client_updated_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], now, now);
    }

    // 3. Timetable slots for Basic 5 Gold (cls_aks_p5) & extra JHS 2A days
    const extraSlots = [
      ['tt_aks_p5_1', 'sch_accra_ridge', 'cls_aks_p5', 'Monday', '08:00', '09:00', 'Cambridge IGCSE Mathematics', 'Mr. Kojo Appiah', 'Primary Rm 5'],
      ['tt_aks_p5_2', 'sch_accra_ridge', 'cls_aks_p5', 'Tuesday', '09:15', '10:15', 'English Language', 'Ms. Sarah Quarshie', 'Primary Rm 5'],
      ['tt_aks_p5_3', 'sch_accra_ridge', 'cls_aks_p5', 'Wednesday', '08:00', '09:00', 'Integrated Science', 'Ms. Sarah Quarshie', 'Junior Science Lab'],
      ['tt_aks_p5_4', 'sch_accra_ridge', 'cls_aks_p5', 'Thursday', '10:30', '11:30', 'Computing / ICT', 'Mr. Kojo Appiah', 'ICT Lab 1'],
      ['tt_aks_p5_5', 'sch_accra_ridge', 'cls_aks_p5', 'Friday', '08:00', '09:00', 'French (Foreign Language)', 'Mme. Claire Mensah', 'Primary Rm 5'],
      ['tt_aks_jhs_wed', 'sch_accra_ridge', 'cls_aks_jhs2', 'Wednesday', '10:00', '11:00', 'Social Studies', 'Mr. Samuel K. Boateng', 'JHS Block Rm 2'],
      ['tt_aks_jhs_thu', 'sch_accra_ridge', 'cls_aks_jhs2', 'Thursday', '08:00', '09:00', 'Computing / ICT', 'Mr. Kojo Appiah', 'ICT Lab 1'],
      ['tt_aks_jhs_fri', 'sch_accra_ridge', 'cls_aks_jhs2', 'Friday', '09:00', '10:00', 'Core Mathematics', 'Mr. Kojo Appiah', 'JHS Block Rm 2'],
    ];
    for (const sl of extraSlots) {
      db.prepare(`INSERT OR IGNORE INTO timetable_slots (id, school_id, class_id, day_of_week, start_time, end_time, subject, teacher_name, room) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...sl);
    }

    // 4. Homework assignments (due, submitted, and late) + submissions
    const extraHomework = [
      ['hw_aks_2', 'sch_accra_ridge', 'cls_aks_jhs2', 'Integrated Science', 'Photosynthesis Lab Worksheet', 'Complete diagram labeling and submit observation table in science workbook.', isoDateOffset(3), 'Mr. Kojo Appiah', now],
      ['hw_aks_3', 'sch_accra_ridge', 'cls_aks_jhs2', 'English Language', 'Argumentative Essay Draft', 'Write a 350-word essay on renewable energy in Ghana.', isoDateOffset(-2), 'Mr. Kojo Appiah', now],
      ['hw_aks_4', 'sch_accra_ridge', 'cls_aks_p5', 'Cambridge IGCSE Mathematics', 'Fractions & Decimals Practice', 'Complete Cambridge Stage 5 Workbook pages 24–26.', isoDateOffset(2), 'Mr. Kojo Appiah', now],
      ['hw_aks_5', 'sch_accra_ridge', 'cls_aks_p5', 'Integrated Science', 'Plant Growth Observation Log', 'Record 5-day bean sprout height measurements.', isoDateOffset(-1), 'Mr. Kojo Appiah', now],
    ];
    for (const h of extraHomework) {
      db.prepare(
        `INSERT OR IGNORE INTO homework_assignments (id, school_id, class_id, subject, title, instructions, due_date, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(...h);
    }
    db.prepare(
      `INSERT OR IGNORE INTO homework_submissions (id, school_id, homework_id, student_id, status, note, submitted_at, updated_at)
       VALUES ('hwsub_1', 'sch_accra_ridge', 'hw_1', 'stu_aks_01', 'submitted', 'Completed and checked at home.', ?, ?)`,
    ).run(now, now);

    // 5. Direct messages between parent and teacher
    const msgCount = (db.prepare(`SELECT COUNT(*) as c FROM parent_messages WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (msgCount === 0) {
      const msgs = [
        [
          'msg_aks_1',
          'sch_accra_ridge',
          'stu_aks_01',
          'usr_aks_parent',
          'usr_aks_teacher',
          'usr_aks_teacher',
          'Mr. Kojo Appiah',
          'teacher',
          'JHS 2A Core Math Progress & BECE Prep',
          'Good morning Madam Abena. Ama scored 85.2% in Core Mathematics this week and is leading her study group. Keep encouraging her daily practice.',
          0,
          isoDateOffset(-1) + 'T09:15:00.000Z',
        ],
        [
          'msg_aks_2',
          'sch_accra_ridge',
          'stu_aks_02',
          'usr_aks_parent',
          'usr_aks_teacher',
          'usr_aks_teacher',
          'Mr. Kojo Appiah',
          'teacher',
          'Kofi Basic 5 Science Revision Follow-up',
          'Hello Madam Abena, Kofi missed Wednesday roll call and needs to turn in his Plant Growth Observation Log by Friday. Happy to review it during prep.',
          0,
          isoDateOffset(-1) + 'T14:20:00.000Z',
        ],
      ];
      for (const m of msgs) {
        db.prepare(
          `INSERT OR IGNORE INTO parent_messages (id, school_id, student_id, parent_user_id, teacher_user_id, sender_id, sender_name, sender_role, subject, body, is_read, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...m);
      }
    }

    // 6. Behavior & pastoral notes
    const behCount = (db.prepare(`SELECT COUNT(*) as c FROM behavior_notes WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (behCount === 0) {
      const notes = [
        ['beh_aks_1', 'sch_accra_ridge', 'stu_aks_01', 'commendation', 'House Leadership & Peer Tutoring', 'Assisted two classmates with simultaneous equations during afternoon prep.', 'Mr. Kojo Appiah', isoDateOffset(-2) + 'T15:00:00.000Z'],
        ['beh_aks_2', 'sch_accra_ridge', 'stu_aks_02', 'academic', 'Science Lab Attention Reminder', 'Reminded to bring lab notebook and complete photosynthesis diagrams before Friday.', 'Mr. Kojo Appiah', isoDateOffset(-1) + 'T11:30:00.000Z'],
      ];
      for (const b of notes) {
        db.prepare(
          `INSERT OR IGNORE INTO behavior_notes (id, school_id, student_id, category, title, note, recorded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...b);
      }
    }

    // 7. School Academic Calendar Events
    const calCount = (db.prepare(`SELECT COUNT(*) as c FROM school_calendar_events WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (calCount === 0) {
      const events = [
        ['cal_aks_1', 'sch_accra_ridge', 'Parent-Teacher Consultative Open Day', 'pta', isoDateOffset(5), isoDateOffset(5), 'One-on-one progress conferences for KG, Primary, and JHS parents (8:30 AM – 2:00 PM).', 'All School', now],
        ['cal_aks_2', 'sch_accra_ridge', 'Mid-Term Break', 'holiday', isoDateOffset(12), isoDateOffset(14), 'School closes Thursday afternoon and resumes Monday morning.', 'All School', now],
        ['cal_aks_3', 'sch_accra_ridge', 'Inter-House Athletics & Cultural Festival', 'sports', isoDateOffset(20), isoDateOffset(20), 'Nkrumah, Aggrey, Guggisberg & Sunshine Houses compete on the main oval.', 'All School', now],
        ['cal_aks_4', 'sch_accra_ridge', 'End of Term 1 Examinations', 'exam', isoDateOffset(28), isoDateOffset(34), 'BECE Mock & Cambridge Checkpoint Term 1 assessments.', 'Primary & JHS', now],
      ];
      for (const ev of events) {
        db.prepare(
          `INSERT OR IGNORE INTO school_calendar_events (id, school_id, title, event_type, start_date, end_date, description, level, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...ev);
      }
    }

    // 8. School-Wide & Class Announcements / Newsletters
    const annCount = (db.prepare(`SELECT COUNT(*) as c FROM announcements WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (annCount === 0) {
      const anns = [
        [
          'ann_aks_1',
          'sch_accra_ridge',
          'school',
          null,
          'Term 1 Principal Newsletter: Dual-Track Excellence & Gate Safety',
          'Newsletter',
          'Dear Parents & Guardians, thank you for an energetic start to Term 1. Morning gate check-ins close promptly at 7:45 AM; late arrivals trigger an automated Parent Hub alert. Our Cambridge Checkpoint and NaCCA JHS 2 mock clinics run every Wednesday afternoon.',
          'Mr. Samuel K. Boateng',
          'head_principal',
          isoDateOffset(-2) + 'T08:00:00.000Z',
          1,
        ],
        [
          'ann_aks_2',
          'sch_accra_ridge',
          'school',
          null,
          'MTN MoMo, Telecel Cash & AT Money Fee Settlement Guide',
          'PTA',
          'All term tuition payments can now be settled directly inside the Parent Hub Fees & MoMo Pay tab using your ward’s unique CDX reference for instant receipt verification.',
          'Mr. Kwame Boateng',
          'bursar',
          isoDateOffset(-4) + 'T10:00:00.000Z',
          0,
        ],
        [
          'ann_aks_3',
          'sch_accra_ridge',
          'class',
          'cls_aks_jhs2',
          'JHS 2A BECE Algebra & Science Practical Clinic',
          'Class Update',
          'JHS 2A learners should bring their mathematical sets and science workbooks on Thursdays for extra BECE past-question drills.',
          'Mr. Kojo Appiah',
          'teacher',
          isoDateOffset(-1) + 'T12:00:00.000Z',
          1,
        ],
        [
          'ann_aks_4',
          'sch_accra_ridge',
          'class',
          'cls_aks_p5',
          'Basic 5 Gold Cambridge Stage 5 Science Project Week',
          'Class Update',
          'Parents of Basic 5 Gold: kindly help learners observe their bean sprout cup daily and bring their logbook on Friday morning.',
          'Mr. Kojo Appiah',
          'teacher',
          isoDateOffset(-1) + 'T13:00:00.000Z',
          1,
        ],
      ];
      for (const a of anns) {
        db.prepare(
          `INSERT OR IGNORE INTO announcements (id, school_id, scope, class_id, title, category, body, author_name, author_role, published_at, pinned)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...a);
      }
    }
  }

  const kumasiExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_kumasi_royal'`).get();
  if (kumasiExists) {
    const krsCalCount = (db.prepare(`SELECT COUNT(*) as c FROM school_calendar_events WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsCalCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO school_calendar_events (id, school_id, title, event_type, start_date, end_date, description, level, created_at)
         VALUES ('cal_krs_1', 'sch_kumasi_royal', 'SHS Visiting Day & Academic Review', 'pta', ?, ?, 'Parents and guardians visit boarding houses and review WASSCE mock targets.', 'SHS', ?)`,
      ).run(isoDateOffset(7), isoDateOffset(7), now);
    }
    const krsAnnCount = (db.prepare(`SELECT COUNT(*) as c FROM announcements WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsAnnCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO announcements (id, school_id, scope, class_id, title, category, body, author_name, author_role, published_at, pinned)
         VALUES ('ann_krs_1', 'sch_kumasi_royal', 'school', NULL, 'Kumasi Royal SHS Term 1 Parent Bulletin', 'Newsletter', 'Boarding gate passes and WASSCE Elective Science lab schedules are now live in the Parent Hub.', 'Mrs. Grace Osei-Tutu', 'head_principal', ?, 1)`,
      ).run(now);
    }
  }

  if (accraExists) {
    // 9. Multi-term historical grades for Ama & Kofi (Progress Trend Charts & Official Transcripts)
    const multiTermGrades = [
      // Ama Osei (stu_aks_01) 2025/2026 Term 2 (~72.9%) -> Term 3 (~77.3%) -> 2026/2027 Term 1 (~81.5%)
      ['grd_hist_ama_t2_1', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Core Mathematics', 'Term 2', '2025/2026', 76, 74, 74.6, '2', 'Higher', 'Solid foundation in linear graphs.', 'Mr. Kojo Appiah'],
      ['grd_hist_ama_t2_2', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'English Language', 'Term 2', '2025/2026', 74, 71, 71.9, '2', 'Higher', 'Good reading comprehension.', 'Mr. Kojo Appiah'],
      ['grd_hist_ama_t2_3', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Integrated Science', 'Term 2', '2025/2026', 78, 76, 76.6, '2', 'Higher', 'Accurate lab observations.', 'Mr. Kojo Appiah'],
      ['grd_hist_ama_t2_4', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Social Studies', 'Term 2', '2025/2026', 70, 68, 68.6, '3', 'High', 'Well-organized project work.', 'Mr. Kojo Appiah'],

      ['grd_hist_ama_t3_1', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Core Mathematics', 'Term 3', '2025/2026', 82, 78, 79.2, '2', 'Higher', 'Strong improvement in geometry proofs.', 'Mr. Kojo Appiah'],
      ['grd_hist_ama_t3_2', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'English Language', 'Term 3', '2025/2026', 78, 75, 75.9, '2', 'Higher', 'Fluent persuasive writing.', 'Mr. Kojo Appiah'],
      ['grd_hist_ama_t3_3', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Integrated Science', 'Term 3', '2025/2026', 84, 81, 81.9, '1', 'Highest', 'Top practical score in cohort.', 'Mr. Kojo Appiah'],
      ['grd_hist_ama_t3_4', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Social Studies', 'Term 3', '2025/2026', 74, 71, 71.9, '2', 'Higher', 'Thoughtful civic analysis.', 'Mr. Kojo Appiah'],

      // Kofi Osei (stu_aks_02) 2025/2026 Term 2 -> Term 3 -> 2026/2027 Term 1 (shows Computing rising & Science needing attention)
      ['grd_hist_kofi_t2_1', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Cambridge IGCSE Mathematics', 'Term 2', '2025/2026', 76, 72, 73.2, '2', 'Higher', 'Steady fraction arithmetic.', 'Mr. Kojo Appiah'],
      ['grd_hist_kofi_t2_2', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'English Language', 'Term 2', '2025/2026', 72, 70, 70.6, '2', 'Higher', 'Clear vocabulary.', 'Mr. Kojo Appiah'],
      ['grd_hist_kofi_t2_3', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Integrated Science', 'Term 2', '2025/2026', 68, 65, 65.9, '3', 'High', 'Enjoyed ecosystems module.', 'Mr. Kojo Appiah'],
      ['grd_hist_kofi_t2_4', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Computing / ICT', 'Term 2', '2025/2026', 78, 76, 76.6, '2', 'Higher', 'Quick learner in block coding.', 'Mr. Kojo Appiah'],

      ['grd_hist_kofi_t3_1', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Cambridge IGCSE Mathematics', 'Term 3', '2025/2026', 73, 70, 70.9, '2', 'Higher', 'Check word-problem steps carefully.', 'Mr. Kojo Appiah'],
      ['grd_hist_kofi_t3_2', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'English Language', 'Term 3', '2025/2026', 76, 73, 73.9, '2', 'Higher', 'Confident class presentations.', 'Mr. Kojo Appiah'],
      ['grd_hist_kofi_t3_3', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Integrated Science', 'Term 3', '2025/2026', 64, 60, 61.2, '4', 'High Average', 'Review scientific method notes.', 'Mr. Kojo Appiah'],
      ['grd_hist_kofi_t3_4', 'sch_accra_ridge', 'stu_aks_02', 'cls_aks_p5', 'Computing / ICT', 'Term 3', '2025/2026', 82, 79, 79.9, '2', 'Higher', 'Built interactive quiz project.', 'Mr. Kojo Appiah'],
    ];
    for (const g of multiTermGrades) {
      db.prepare(
        `INSERT OR IGNORE INTO grades (id, school_id, student_id, class_id, subject, term, academic_year, class_score, exam_score, total_score, grade_letter, grade_remark, teacher_remark, recorded_by, version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      ).run(...g, isoDateOffset(-90) + 'T12:00:00.000Z');
    }

    // 10. Extracurricular Clubs, Sports & Capstone Projects
    const ecActivities = [
      [
        'ec_aks_1',
        'sch_accra_ridge',
        'Robotics, Coding & Arduino Makers Club',
        'club',
        'STEM & Coding',
        'Hands-on microcontroller kits, Scratch/Python games, and inter-school robotics challenge preparation.',
        'Mr. Kojo Appiah',
        'Wednesdays · 3:15 PM – 4:30 PM',
        'ICT & Innovation Lab 1',
        'Primary & JHS',
        20,
        'Term 1',
      ],
      [
        'ec_aks_2',
        'sch_accra_ridge',
        'National Heritage Debate & Literary Society',
        'club',
        'Public Speaking',
        'Parliamentary debate drills, creative essay coaching, and termly inter-house public speaking showcase.',
        'Mr. Samuel K. Boateng',
        'Tuesdays · 3:15 PM – 4:15 PM',
        'School Library Hall',
        'JHS & Upper Primary',
        24,
        'Term 1',
      ],
      [
        'ec_aks_3',
        'sch_accra_ridge',
        'Solar Water Purifier — Science Fair Capstone Project',
        'project',
        'Science & Engineering Project',
        'Team research project designing low-cost solar water filtration prototypes for Ghana Science Week.',
        'Ms. Sarah Quarshie',
        'Fridays · 2:00 PM – 3:30 PM',
        'Integrated Science Lab',
        'Primary & JHS',
        12,
        'Term 1',
      ],
      [
        'ec_aks_4',
        'sch_accra_ridge',
        'Accra Ridge Junior Football & Athletics Academy',
        'sports',
        'Athletics & Football',
        'Structured agility, relay sprints, and 7-a-side tactical coaching ahead of Inter-School Sports.',
        'Coach Isaac Mensah',
        'Thursdays · 3:30 PM – 5:00 PM',
        'Main Sports Oval',
        'All Levels',
        30,
        'Term 1',
      ],
      [
        'ec_aks_5',
        'sch_accra_ridge',
        'Young Entrepreneurs & Kente Craft Venture Project',
        'project',
        'Leadership & Craft',
        'Learners design eco-friendly stationery & woven craft products and run a mini-budget pitch.',
        'Mme. Claire Mensah',
        'Fridays · 3:00 PM – 4:30 PM',
        'Creative Arts Studio',
        'Primary & JHS',
        16,
        'Term 1',
      ],
    ];
    for (const act of ecActivities) {
      db.prepare(
        `INSERT OR IGNORE INTO extracurricular_activities (id, school_id, title, kind, category, description, mentor_name, schedule_text, location, level_scope, capacity, term, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(...act, now);
    }

    const ecSignupCount = (db.prepare(`SELECT COUNT(*) as c FROM extracurricular_signups WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (ecSignupCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO extracurricular_signups (id, school_id, activity_id, student_id, signed_up_by_user_id, status, project_role, guardian_note, created_at, updated_at)
         VALUES
         ('ecsig_1', 'sch_accra_ridge', 'ec_aks_2', 'stu_aks_01', 'usr_aks_parent', 'enrolled', 'Lead Speaker', 'Ama loves debating civic topics.', ?, ?),
         ('ecsig_2', 'sch_accra_ridge', 'ec_aks_1', 'stu_aks_02', 'usr_aks_parent', 'enrolled', 'Builder & Coder', 'Excited about robotics sensors.', ?, ?)`,
      ).run(now, now, now, now);
    }

    // 11. Parent-Teacher Conference Slots
    const confCount = (db.prepare(`SELECT COUNT(*) as c FROM conference_slots WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (confCount === 0) {
      const openDay = isoDateOffset(5);
      const nextWeek = isoDateOffset(8);
      const slots = [
        ['conf_aks_1', 'sch_accra_ridge', 'usr_aks_teacher', 'Mr. Kojo Appiah', openDay, '08:30', '08:50', 'JHS Block Room 2', 'In-Person', 'booked', 'stu_aks_01', 'usr_aks_parent', 'Review BECE mock targets & Science Fair project options.'],
        ['conf_aks_2', 'sch_accra_ridge', 'usr_aks_teacher', 'Mr. Kojo Appiah', openDay, '09:00', '09:20', 'JHS Block Room 2', 'In-Person', 'available', null, null, ''],
        ['conf_aks_3', 'sch_accra_ridge', 'usr_aks_teacher', 'Mr. Kojo Appiah', openDay, '09:30', '09:50', 'Codex Video Meet Link', 'Video Call', 'available', null, null, ''],
        ['conf_aks_4', 'sch_accra_ridge', 'usr_aks_teacher', 'Mr. Kojo Appiah', nextWeek, '15:15', '15:35', 'Primary Block Room 5', 'In-Person', 'available', null, null, ''],
        ['conf_aks_5', 'sch_accra_ridge', 'usr_aks_principal', 'Mr. Samuel K. Boateng', openDay, '10:00', '10:25', 'Principal Office / Video', 'Video Call', 'available', null, null, ''],
        ['conf_aks_6', 'sch_accra_ridge', 'usr_aks_principal', 'Mr. Samuel K. Boateng', nextWeek, '11:00', '11:25', 'Principal Office', 'In-Person', 'available', null, null, ''],
      ];
      for (const s of slots) {
        db.prepare(
          `INSERT OR IGNORE INTO conference_slots (id, school_id, teacher_user_id, teacher_name, slot_date, start_time, end_time, location, meeting_mode, status, booked_student_id, booked_by_parent_id, agenda_note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...s, now, now);
      }
    }

    // 12. Digital Permission Slips & Consent Forms
    const slipCount = (db.prepare(`SELECT COUNT(*) as c FROM permission_slips WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (slipCount === 0) {
      const slips = [
        [
          'slip_aks_1',
          'sch_accra_ridge',
          'Kakum National Park & Cape Coast Heritage Excursion',
          'field_trip',
          'cls_aks_jhs2',
          isoDateOffset(16),
          isoDateOffset(7),
          'Full-day JHS 2A supervised educational excursion covering ecology, Ghana heritage sites, and canopy walkway safety briefing.',
          'Pupils depart Accra Ridge Campus at 6:30 AM aboard certified school coach and return by 5:30 PM. Qualified first-aid staff and 2 teachers accompany the cohort.',
          120,
          'Mr. Kojo Appiah',
        ],
        [
          'slip_aks_2',
          'sch_accra_ridge',
          'Annual School Yearbook & Media Photo Consent (Act 843)',
          'photo_consent',
          null,
          isoDateOffset(20),
          isoDateOffset(10),
          'Digital guardian consent under Ghana Data Protection Act, 2012 (Act 843) for class yearbook portraits and Inter-House Sports photos.',
          'Images are used strictly for school yearbooks, parent newsletters, and internal honour rolls. Never shared with third-party advertisers.',
          0,
          'Mr. Samuel K. Boateng',
        ],
        [
          'slip_aks_3',
          'sch_accra_ridge',
          'Accra Planetarium & STEM Discovery Day Trip',
          'field_trip',
          'cls_aks_p5',
          isoDateOffset(14),
          isoDateOffset(6),
          'Cambridge Stage 5 astronomy dome screening and hands-on solar energy workshop at Accra Planetarium (Cantonments).',
          'Transported by Accra Ridge shuttle bus departing 8:45 AM and returning 1:30 PM. Learners wear full school PE/house jersey.',
          65,
          'Mr. Kojo Appiah',
        ],
        [
          'slip_aks_4',
          'sch_accra_ridge',
          'Emergency Medical & Approved Gate Pickup Authorization',
          'medical',
          null,
          isoDateOffset(3),
          isoDateOffset(4),
          'Annual confirmation of emergency medical contact, allergies/asthma instructions, and authorized gate pickup persons.',
          'Authorizes the school nurse to administer basic first aid and contact the named guardian immediately in any urgent medical situation.',
          0,
          'Mrs. Akosua Mensah',
        ],
      ];
      for (const sl of slips) {
        db.prepare(
          `INSERT OR IGNORE INTO permission_slips (id, school_id, title, slip_type, class_id, event_date, due_date, summary, full_terms, fee_ghs, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...sl, now);
      }

      db.prepare(
        `INSERT OR IGNORE INTO permission_slip_responses (id, school_id, slip_id, student_id, status, guardian_signature, emergency_phone, medical_notes, responded_by_user_id, responded_at)
         VALUES ('slipresp_1', 'sch_accra_ridge', 'slip_aks_2', 'stu_aks_01', 'approved', 'Madam Abena Osei', '0208112203', 'No restrictions', 'usr_aks_parent', ?)`,
      ).run(isoDateOffset(-1) + 'T10:00:00.000Z');
    }
  }
}

export function seedProprietorHubDemoData(db: Database.Database): void {
  const now = new Date().toISOString();
  const accraExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_accra_ridge'`).get();
  if (accraExists) {
    // 1. Staff Payroll Profiles (Ghana SSNIT Tier 1/2: 5.5% Employee + 13% Employer, Tier 3 Pension, PAYE & Group Insurance)
    const payCount = (db.prepare(`SELECT COUNT(*) as c FROM staff_payroll_profiles WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;

    const statutoryProfiles = [
      // id, schoolId, userId, name, roleTitle, dept, base, allow, ssnitEmp(5.5%), ssnitEr(13%), tier3, paye, ins, other, totalDeduct, net, channel, ref
      ['payp_aks_1', 'sch_accra_ridge', 'usr_aks_principal', 'Mr. Samuel K. Boateng', 'Head / Principal', 'School Leadership', 4800, 650, 264, 624, 100, 180, 60, 0, 604, 4846, 'GCB Bank', 'GCB-1042009184'],
      ['payp_aks_admin', 'sch_accra_ridge', 'usr_aks_admin', 'Mr. Daniel Osei-Mensah', 'Head of Admin & IT Office', 'Administration & IT', 3800, 450, 209, 494, 80, 140, 50, 0, 479, 3771, 'GCB Bank', 'GCB-1042009881'],
      ['payp_aks_2', 'sch_accra_ridge', 'usr_aks_bursar', 'Mr. Kwame Boateng', 'School Bursar & Accounts Lead', 'Finance & Bursary', 3400, 400, 187, 442, 70, 115, 45, 0, 417, 3383, 'Ecobank Ghana', 'ECO-1440882101'],
      ['payp_aks_3', 'sch_accra_ridge', 'usr_aks_teacher', 'Mr. Kojo Appiah', 'Senior STEM & JHS Math Teacher', 'Teaching Staff', 2950, 350, 162.25, 383.5, 60, 90, 40, 0, 352.25, 2947.75, 'MTN MoMo', '0553112202'],
      ['payp_aks_4', 'sch_accra_ridge', null, 'Ms. Sarah Quarshie', 'Cambridge Primary & Science Lead', 'Teaching Staff', 2800, 300, 154, 364, 50, 80, 40, 0, 324, 2776, 'MTN MoMo', '0244883211'],
      ['payp_aks_5', 'sch_accra_ridge', null, 'Mr. Emmanuel Tetteh', 'Exam Proctor & Records Officer', 'Examinations', 2100, 220, 115.5, 273, 40, 45, 35, 0, 235.5, 2084.5, 'Telecel Cash', '0207718822'],
    ] as const;

    const statutoryItems = statutoryProfiles.map((p) => ({
      profileId: p[0],
      staffName: p[3],
      roleTitle: p[4],
      department: p[5],
      baseSalaryGhs: p[6],
      allowancesGhs: p[7],
      ssnitEmployeeGhs: p[8],
      ssnitEmployerGhs: p[9],
      tier3PensionGhs: p[10],
      payeTaxGhs: p[11],
      insuranceDeductionGhs: p[12],
      otherDeductionsGhs: p[13],
      deductionsGhs: p[14],
      netSalaryGhs: p[15],
      paymentChannel: p[16],
      accountRef: p[17],
    }));

    const totalGross = Number(statutoryItems.reduce((s, i) => s + i.baseSalaryGhs + i.allowancesGhs, 0).toFixed(2));
    const totalSsnitEmp = Number(statutoryItems.reduce((s, i) => s + i.ssnitEmployeeGhs, 0).toFixed(2));
    const totalSsnitEr = Number(statutoryItems.reduce((s, i) => s + i.ssnitEmployerGhs, 0).toFixed(2));
    const totalTier3 = Number(statutoryItems.reduce((s, i) => s + i.tier3PensionGhs, 0).toFixed(2));
    const totalPaye = Number(statutoryItems.reduce((s, i) => s + i.payeTaxGhs, 0).toFixed(2));
    const totalIns = Number(statutoryItems.reduce((s, i) => s + i.insuranceDeductionGhs, 0).toFixed(2));
    const totalDeduct = Number(statutoryItems.reduce((s, i) => s + i.deductionsGhs, 0).toFixed(2));
    const totalNet = Number(statutoryItems.reduce((s, i) => s + i.netSalaryGhs, 0).toFixed(2));
    const totalEmployerCost = Number((totalGross + totalSsnitEr).toFixed(2));

    if (payCount === 0) {
      for (const p of statutoryProfiles) {
        db.prepare(
          `INSERT OR IGNORE INTO staff_payroll_profiles (
             id, school_id, user_id, staff_name, role_title, department,
             base_salary_ghs, allowances_ghs, ssnit_employee_ghs, ssnit_employer_ghs,
             tier3_pension_ghs, paye_tax_ghs, insurance_deduction_ghs, other_deductions_ghs,
             deductions_ghs, net_salary_ghs, payment_channel, account_ref, is_active, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        ).run(...p, now);
      }

      // September 2026: Full 3-stage cycle completed & funds released by Proprietor
      db.prepare(
        `INSERT OR IGNORE INTO payroll_runs (
           id, school_id, pay_period, month_label,
           total_gross_ghs, total_ssnit_employee_ghs, total_ssnit_employer_ghs,
           total_tier3_pension_ghs, total_paye_tax_ghs, total_insurance_ghs,
           total_deductions_ghs, total_net_ghs, total_employer_cost_ghs, staff_count,
           status, processed_by, processed_at,
           principal_validated_by, principal_validated_at, principal_validation_note,
           admin_it_validated_by, admin_it_validated_at, admin_it_validation_note,
           proprietor_approved_by, proprietor_approved_at,
           paid_at, items_json
         ) VALUES (
           'prun_aks_sep', 'sch_accra_ridge', '2026-09', 'September 2026',
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           'paid', 'Mr. Kwame Boateng', '2026-09-26T10:30:00.000Z',
           'Mr. Samuel K. Boateng', '2026-09-27T09:15:00.000Z', 'Teaching & exam staff hours verified.',
           'Mr. Daniel Osei-Mensah', '2026-09-27T14:20:00.000Z', 'SSNIT Tier 1/2, Tier 3 & group health deductions audited.',
           'Mrs. Akosua Mensah', '2026-09-28T08:45:00.000Z',
           '2026-09-28T09:00:00.000Z', ?
         )`,
      ).run(
        totalGross,
        totalSsnitEmp,
        totalSsnitEr,
        totalTier3,
        totalPaye,
        totalIns,
        totalDeduct,
        totalNet,
        totalEmployerCost,
        statutoryItems.length,
        JSON.stringify(statutoryItems),
      );

      // October 2026: Computed by Accounts, Validated by Head/Principal & Admin/IT -> Awaiting Proprietor Fund Release!
      db.prepare(
        `INSERT OR IGNORE INTO payroll_runs (
           id, school_id, pay_period, month_label,
           total_gross_ghs, total_ssnit_employee_ghs, total_ssnit_employer_ghs,
           total_tier3_pension_ghs, total_paye_tax_ghs, total_insurance_ghs,
           total_deductions_ghs, total_net_ghs, total_employer_cost_ghs, staff_count,
           status, processed_by, processed_at,
           principal_validated_by, principal_validated_at, principal_validation_note,
           admin_it_validated_by, admin_it_validated_at, admin_it_validation_note,
           proprietor_approved_by, proprietor_approved_at,
           paid_at, items_json
         ) VALUES (
           'prun_aks_oct', 'sch_accra_ridge', '2026-10', 'October 2026',
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           'ready_for_proprietor', 'Mr. Kwame Boateng', '2026-10-26T11:00:00.000Z',
           'Mr. Samuel K. Boateng', '2026-10-27T10:10:00.000Z', 'Attendance & proctor duty roster confirmed.',
           'Mr. Daniel Osei-Mensah', '2026-10-27T16:05:00.000Z', 'SSNIT 5.5%/13%, Tier 3 & insurance schedule verified with Accounts.',
           NULL, NULL,
           NULL, ?
         )`,
      ).run(
        totalGross,
        totalSsnitEmp,
        totalSsnitEr,
        totalTier3,
        totalPaye,
        totalIns,
        totalDeduct,
        totalNet,
        totalEmployerCost,
        statutoryItems.length,
        JSON.stringify(statutoryItems),
      );
    } else {
      // Backfill existing persisted SQLite rows with statutory & validation breakdown if upgrading from v1
      const existingFirst = db.prepare(`SELECT ssnit_employee_ghs FROM staff_payroll_profiles WHERE id = 'payp_aks_1'`).get() as {ssnit_employee_ghs?: number} | undefined;
      if (existingFirst && Number(existingFirst.ssnit_employee_ghs ?? 0) === 0) {
        for (const p of statutoryProfiles) {
          db.prepare(
            `INSERT OR REPLACE INTO staff_payroll_profiles (
               id, school_id, user_id, staff_name, role_title, department,
               base_salary_ghs, allowances_ghs, ssnit_employee_ghs, ssnit_employer_ghs,
               tier3_pension_ghs, paye_tax_ghs, insurance_deduction_ghs, other_deductions_ghs,
               deductions_ghs, net_salary_ghs, payment_channel, account_ref, is_active, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          ).run(...p, now);
        }
        db.prepare(
          `UPDATE payroll_runs SET
             total_gross_ghs = ?, total_ssnit_employee_ghs = ?, total_ssnit_employer_ghs = ?,
             total_tier3_pension_ghs = ?, total_paye_tax_ghs = ?, total_insurance_ghs = ?,
             total_deductions_ghs = ?, total_net_ghs = ?, total_employer_cost_ghs = ?, staff_count = ?,
             processed_by = 'Mr. Kwame Boateng',
             principal_validated_by = 'Mr. Samuel K. Boateng', principal_validated_at = '2026-09-27T09:15:00.000Z',
             principal_validation_note = 'Teaching & exam staff hours verified.',
             admin_it_validated_by = 'Mr. Daniel Osei-Mensah', admin_it_validated_at = '2026-09-27T14:20:00.000Z',
             admin_it_validation_note = 'SSNIT Tier 1/2, Tier 3 & group health deductions audited.',
             proprietor_approved_by = 'Mrs. Akosua Mensah', proprietor_approved_at = '2026-09-28T08:45:00.000Z',
             items_json = ?
           WHERE id = 'prun_aks_sep'`,
        ).run(totalGross, totalSsnitEmp, totalSsnitEr, totalTier3, totalPaye, totalIns, totalDeduct, totalNet, totalEmployerCost, statutoryItems.length, JSON.stringify(statutoryItems));

        db.prepare(
          `UPDATE payroll_runs SET
             total_gross_ghs = ?, total_ssnit_employee_ghs = ?, total_ssnit_employer_ghs = ?,
             total_tier3_pension_ghs = ?, total_paye_tax_ghs = ?, total_insurance_ghs = ?,
             total_deductions_ghs = ?, total_net_ghs = ?, total_employer_cost_ghs = ?, staff_count = ?,
             status = 'ready_for_proprietor', paid_at = NULL,
             processed_by = 'Mr. Kwame Boateng',
             principal_validated_by = 'Mr. Samuel K. Boateng', principal_validated_at = '2026-10-27T10:10:00.000Z',
             principal_validation_note = 'Attendance & proctor duty roster confirmed.',
             admin_it_validated_by = 'Mr. Daniel Osei-Mensah', admin_it_validated_at = '2026-10-27T16:05:00.000Z',
             admin_it_validation_note = 'SSNIT 5.5%/13%, Tier 3 & insurance schedule verified with Accounts.',
             proprietor_approved_by = NULL, proprietor_approved_at = NULL,
             items_json = ?
           WHERE id = 'prun_aks_oct'`,
        ).run(totalGross, totalSsnitEmp, totalSsnitEr, totalTier3, totalPaye, totalIns, totalDeduct, totalNet, totalEmployerCost, statutoryItems.length, JSON.stringify(statutoryItems));
      }
    }

    // 3. School Operating Expenses Ledger
    const expCount = (db.prepare(`SELECT COUNT(*) as c FROM school_expenses WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (expCount === 0) {
      const expenses = [
        ['exp_aks_1', 'sch_accra_ridge', isoDateOffset(-20), 'Utilities', 'ECG & Solar Microgrid Ops', 'Prepaid electricity & inverter maintenance for ICT Lab & Admin block', 1420, 'Bank Transfer', 'ECG-2026-881', 'Mr. Kwame Boateng', 'paid'],
        ['exp_aks_2', 'sch_accra_ridge', isoDateOffset(-16), 'Feeding & Canteen', 'Ridge Kitchen & Agro Supplies', 'Term 1 KG & Primary hot meal staples, produce & LPG gas refill', 2650, 'MTN MoMo', 'MOMO-554102', 'Mr. Kwame Boateng', 'paid'],
        ['exp_aks_3', 'sch_accra_ridge', isoDateOffset(-12), 'Learning Materials', 'Aki-Ola & Cambridge Textbooks', 'NaCCA workbooks, IGCSE science reagents & printer toner packs', 1840, 'Bank Transfer', 'INV-CAM-402', 'Mr. Samuel K. Boateng', 'paid'],
        ['exp_aks_4', 'sch_accra_ridge', isoDateOffset(-7), 'Maintenance & Repairs', 'Accra Ridge Facility Works', 'JHS 2A ceiling fan replacements, plumbing & classroom painting', 920, 'Cashier Voucher', 'VCH-109', 'Mr. Kwame Boateng', 'paid'],
        ['exp_aks_5', 'sch_accra_ridge', isoDateOffset(-3), 'Transport', 'Ridge Shuttle Fuel & Servicing', 'Fuel allocation for school bus routes (East Legon / Cantonments)', 1180, 'MTN MoMo', 'GOIL-77412', 'Mr. Kwame Boateng', 'paid'],
        ['exp_aks_6', 'sch_accra_ridge', isoDateOffset(-1), 'Admin & Regulatory', 'GES & Data Protection Compliance', 'Annual school inspection renewal & Act 843 compliance filing', 640, 'Bank Transfer', 'GES-REG-26', 'Mrs. Akosua Mensah', 'approved'],
      ];
      for (const e of expenses) {
        db.prepare(
          `INSERT OR IGNORE INTO school_expenses (id, school_id, expense_date, category, vendor, description, amount_ghs, payment_method, reference_code, recorded_by, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...e, now);
      }
    }

    // 4. Multi-term Enrollment Trend Snapshots
    const snapCount = (db.prepare(`SELECT COUNT(*) as c FROM enrollment_snapshots WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (snapCount === 0) {
      const snaps = [
        ['esnap_aks_1', 'sch_accra_ridge', 'Term 2', '2025/2026', 1, 4, 10, 1, 0],
        ['esnap_aks_2', 'sch_accra_ridge', 'Term 3', '2025/2026', 2, 5, 10, 1, 0],
      ];
      for (const s of snaps) {
        db.prepare(
          `INSERT OR IGNORE INTO enrollment_snapshots (id, school_id, term, academic_year, sort_order, total_enrolled, target_capacity, new_admissions, withdrawals)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...s);
      }
    }

    // 5. Broadcast Communication Log
    const bcCount = (db.prepare(`SELECT COUNT(*) as c FROM owner_broadcasts WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (bcCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO owner_broadcasts (id, school_id, audience, class_id, channels_json, title, message, recipient_count, sent_by, sent_by_role, created_at)
         VALUES
         ('bc_aks_1', 'sch_accra_ridge', 'parents', NULL, '["Portal","SMS","WhatsApp"]', 'Mid-Term Fee Reconciliation & Open Day Notice', 'Dear Parents, kindly settle any outstanding Term 1 tuition balance via your ward’s CDX MoMo reference before Open Day consultative conferences.', 6, 'Mrs. Akosua Mensah', 'proprietor', ?),
         ('bc_aks_2', 'sch_accra_ridge', 'all_staff', NULL, '["Portal","Email"]', 'GES Termly Return & Lesson Note Review Deadline', 'All teachers and heads of department should finalize Term 1 Week 8 lesson notes and continuous assessment marks by Friday 4:00 PM.', 5, 'Mrs. Akosua Mensah', 'proprietor', ?)`,
      ).run(isoDateOffset(-3) + 'T09:00:00.000Z', isoDateOffset(-1) + 'T11:30:00.000Z');
    }

    // 6. Hierarchical Staff Assignment Queue Demo Records
    const sarCount = (db.prepare(`SELECT COUNT(*) as c FROM staff_assignment_requests WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (sarCount === 0) {
      const demoPassHash = hashPassword('Demo#Ghana2026');
      db.prepare(
        `INSERT OR IGNORE INTO staff_assignment_requests (
           id, school_id, action_type, target_user_id, full_name, email, phone, password_hash,
           requested_role, previous_role, assigned_class_ids_json, rationale, status,
           requested_by_id, requested_by_name, requested_by_role, requested_at,
           principal_validated_by, principal_validated_at, principal_note,
           admin_it_validated_by, admin_it_validated_at, admin_it_note,
           finalized_by, finalized_at, finalized_via, rejected_by, rejected_at, rejection_reason
         ) VALUES
         (
           'sar_aks_1', 'sch_accra_ridge', 'new_account', NULL,
           'Ms. Akua Serwaa', 'proctor.serwaa@accraridge.edu.gh', '0244112266', ?,
           'proctor', NULL, '["cls_aks_jhs2"]',
           'BECE Term 1 Mock Examination Invigilation & Script Verification Lead',
           'ready_for_proprietor',
           'usr_aks_principal', 'Mr. Samuel K. Boateng', 'head_principal', ?,
           'Mr. Samuel K. Boateng', ?, 'Exam room timetable & invigilation duties verified.',
           'Mr. Daniel Osei-Mensah', ?, 'Staff IT credentials & biometric exam portal scope cleared.',
           NULL, NULL, NULL, NULL, NULL, NULL
         ),
         (
           'sar_aks_2', 'sch_accra_ridge', 'new_account', NULL,
           'Mr. Francis Agyei', 'f.agyei@accraridge.edu.gh', '0553112277', ?,
           'teacher', NULL, '["cls_aks_p5"]',
           'Additional Cambridge Primary Stage 5 Science & Numeracy Instructor',
           'validated_partial',
           'usr_aks_principal', 'Mr. Samuel K. Boateng', 'head_principal', ?,
           'Mr. Samuel K. Boateng', ?, 'Teaching credentials and GES certificate vetted.',
           NULL, NULL, '',
           NULL, NULL, NULL, NULL, NULL, NULL
         )`,
      ).run(
        demoPassHash,
        isoDateOffset(-2) + 'T08:30:00.000Z',
        isoDateOffset(-2) + 'T08:30:00.000Z',
        isoDateOffset(-1) + 'T14:15:00.000Z',
        demoPassHash,
        isoDateOffset(-1) + 'T10:00:00.000Z',
        isoDateOffset(-1) + 'T10:00:00.000Z',
      );
    }
  }

  const kumasiExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_kumasi_royal'`).get();
  if (kumasiExists) {
    const krsPayCount = (db.prepare(`SELECT COUNT(*) as c FROM staff_payroll_profiles WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsPayCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO staff_payroll_profiles (
           id, school_id, user_id, staff_name, role_title, department,
           base_salary_ghs, allowances_ghs, ssnit_employee_ghs, ssnit_employer_ghs,
           tier3_pension_ghs, paye_tax_ghs, insurance_deduction_ghs, other_deductions_ghs,
           deductions_ghs, net_salary_ghs, payment_channel, account_ref, is_active, updated_at
         ) VALUES
         ('payp_krs_1', 'sch_kumasi_royal', 'usr_krs_principal', 'Mrs. Grace Osei-Tutu', 'Headmistress', 'Leadership', 5100, 700, 280.5, 663, 110, 195, 65, 0, 650.5, 5149.5, 'GCB Bank', 'GCB-301190021', 1, ?),
         ('payp_krs_2', 'sch_kumasi_royal', 'usr_krs_admin', 'Mr. Kwabena Boateng', 'Head of Admin & IT Office', 'Administration & IT', 3900, 450, 214.5, 507, 80, 145, 50, 0, 489.5, 3860.5, 'GCB Bank', 'GCB-301190088', 1, ?),
         ('payp_krs_3', 'sch_kumasi_royal', 'usr_krs_teacher', 'Ms. Efua Sarpong', 'SHS Physics Teacher', 'Science Dept', 3200, 350, 176, 416, 65, 100, 45, 0, 386, 3164, 'MTN MoMo', '0277998802', 1, ?)`,
      ).run(now, now, now);
    }
    const krsExpCount = (db.prepare(`SELECT COUNT(*) as c FROM school_expenses WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsExpCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO school_expenses (id, school_id, expense_date, category, vendor, description, amount_ghs, payment_method, reference_code, recorded_by, status, created_at)
         VALUES ('exp_krs_1', 'sch_kumasi_royal', ?, 'Utilities', 'Ashanti ECG Grid', 'Boarding house & science lab power billing', 1950, 'Bank Transfer', 'ECG-KRS-101', 'Mr. Kofi Mensah', 'paid', ?)`,
      ).run(isoDateOffset(-6), now);
    }
    const krsSnapCount = (db.prepare(`SELECT COUNT(*) as c FROM enrollment_snapshots WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsSnapCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO enrollment_snapshots (id, school_id, term, academic_year, sort_order, total_enrolled, target_capacity, new_admissions, withdrawals)
         VALUES
         ('esnap_krs_1', 'sch_kumasi_royal', 'Term 2', '2025/2026', 1, 2, 10, 1, 0),
         ('esnap_krs_2', 'sch_kumasi_royal', 'Term 3', '2025/2026', 2, 3, 10, 1, 0)`,
      ).run();
    }
  }
}

export function seedTeachersHubDemoData(db: Database.Database): void {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const accraExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_accra_ridge'`).get();
  if (accraExists) {
    // 1. Department affiliations for teaching & academic staff
    db.prepare(
      `INSERT OR IGNORE INTO teacher_profiles (user_id, school_id, staff_code, department, specialization, qualification, office_room, homeroom_class_id, bio, updated_at)
       VALUES
       ('usr_aks_teacher', 'sch_accra_ridge', 'STF-AKS-014', 'Department of Mathematics & Numeracy', 'BECE Core Mathematics & Cambridge Checkpoint Numeracy', 'B.Ed Mathematics (UCC), NTC Licensed', 'JHS Staffroom Desk B2', 'cls_aks_jhs2', 'Lead Mathematics & Computing instructor mentoring Robotics Makers Club and BECE mock clinics.', ?),
       ('usr_aks_principal', 'sch_accra_ridge', 'STF-AKS-001', 'Executive Academic & Social Studies', 'Educational Leadership & Civic Studies', 'M.Ed Educational Administration (UG Legon)', 'Principal Office', NULL, 'Head of Academics and CPD Approving Authority.', ?)`,
    ).run(now, now);

    // 2. Ensure lesson_notes existing row has syllabus/calendar/curriculum-framework metadata
    const beceStarterSections = JSON.stringify({
      core_competencies: 'Critical Thinking & Problem Solving (CP), Communication & Collaboration (CC), Digital Literacy (DL)',
      phase_1_starter: 'Real-world Cedi market scenario comparing prices of 2 exercise books + 1 pen vs 1 book + 2 pens.',
      phase_2_main: 'Model elimination and substitution step-by-step on grid boards; pairs solve 4 CCP exemplar problems.',
      phase_3_plenary: 'Highlight sign-error checks and issue 5-question BECE exit ticket.',
    });
    db.prepare(
      `UPDATE lesson_notes
       SET calendar_event_id = COALESCE(calendar_event_id, 'cal_aks_4'),
           scheduled_date = COALESCE(scheduled_date, ?),
           syllabus_code = CASE WHEN syllabus_code = '' THEN 'NaCCA-B8-ALG-2.3' ELSE syllabus_code END,
           curriculum = CASE WHEN curriculum = '' THEN 'GES' ELSE curriculum END,
           curriculum_framework = CASE WHEN curriculum_framework = '' THEN 'ges_ccp_bece' ELSE curriculum_framework END,
           template_sections_json = CASE WHEN template_sections_json = '{}' THEN ? ELSE template_sections_json END,
           objectives = CASE WHEN objectives = '' THEN 'Learners solve 2-variable simultaneous linear equations using elimination and substitution.' ELSE objectives END,
           materials = CASE WHEN materials = '' THEN 'Graph boards, Cedi market word-problem cards, BECE past paper booklet' ELSE materials END,
           assessment_plan = CASE WHEN assessment_plan = '' THEN '5-question exit ticket + Exercise 4B numbers 1-10' ELSE assessment_plan END,
           reviewed_by = COALESCE(reviewed_by, 'Mr. Samuel K. Boateng')
       WHERE id = 'ln_1' AND school_id = 'sch_accra_ridge'`,
    ).run(isoDateOffset(2), beceStarterSections);

    // Add a pending Cambridge lesson plan so Principal approval workflow can also be demoed immediately
    const cambridgeSections = JSON.stringify({
      walt_wilf: 'WALT: Convert fractions cleanly to percentages & decimals. WILF: Equivalent /100 steps & simplified ratios.',
      vocabulary_diff: 'Numerator, Denominator, Per cent, Equivalent. Support: Fraction strips; Extended: Repeating decimals.',
      starter_retrieval: '5-minute mental starter naming equivalent halves, quarters, and tenths.',
      direct_inquiry: 'Guided fraction wall modeling followed by word problems converting percentages to decimals.',
      afl_plenary: '10-minute timed mental arithmetic quiz & peer check against WILF.',
    });
    db.prepare(
      `INSERT OR IGNORE INTO lesson_notes (
         id, school_id, class_id, subject, week_number, strand, sub_strand, content, status, author_name,
         calendar_event_id, scheduled_date, syllabus_code, curriculum, curriculum_framework, template_sections_json,
         objectives, materials, assessment_plan, reviewer_note, reviewed_by, updated_at
       ) VALUES (
         'ln_aks_p5_2', 'sch_accra_ridge', 'cls_aks_p5', 'Cambridge IGCSE Mathematics', 9, 'Number & Fractions', 'Equivalent Fractions & Percentages',
         'Guided fraction wall modeling followed by word problems converting percentages to decimals.', 'submitted', 'Mr. Kojo Appiah',
         'cal_aks_1', ?, 'CAM-S5-NF-1.4', 'International', 'cambridge_international', ?,
         'Convert simple fractions to percentages and decimals fluently.',
         'Cambridge Stage 5 Workbook, fraction tiles, mini whiteboards',
         '10-minute timed mental arithmetic quiz & peer check', '', NULL, ?
       )`,
    ).run(isoDateOffset(5), cambridgeSections, now);

    // 3. Per-period attendance & missed-lesson alert log
    const periodRows = [
      ['patt_aks_1', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', today, 'Period 1 (08:00 - 09:00)', 'Core Mathematics', 'present', '', null],
      ['patt_aks_2', 'sch_accra_ridge', 'stu_aks_03', 'cls_aks_jhs2', today, 'Period 1 (08:00 - 09:00)', 'Core Mathematics', 'present', '', null],
      ['patt_aks_3', 'sch_accra_ridge', 'stu_aks_04', 'cls_aks_jhs2', today, 'Period 1 (08:00 - 09:00)', 'Core Mathematics', 'late', 'Joined 8 minutes after starter drill', null],
      ['patt_aks_4', 'sch_accra_ridge', 'stu_aks_05', 'cls_aks_jhs2', today, 'Period 1 (08:00 - 09:00)', 'Core Mathematics', 'absent', 'Absent from Core Mathematics Period 1; parent alerted.', now],
    ] as const;
    for (const p of periodRows) {
      db.prepare(
        `INSERT OR IGNORE INTO period_attendance (id, school_id, student_id, class_id, date, period_label, subject, status, note, parent_alerted_at, recorded_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Mr. Kojo Appiah', ?)`,
      ).run(...p, now);
    }

    const mlaCount = (db.prepare(`SELECT COUNT(*) as c FROM missed_lesson_alerts WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (mlaCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO missed_lesson_alerts (id, school_id, student_id, class_id, subject, period_label, date, channel, delivery_note, sent_by, sent_at)
         VALUES ('mla_aks_1', 'sch_accra_ridge', 'stu_aks_05', 'cls_aks_jhs2', 'Core Mathematics', 'Period 1 (08:00 - 09:00)', ?, 'Parent Portal + SMS', 'Yaw Tetteh marked absent during Period 1 Core Mathematics. Automated notice dispatched to Mr. Daniel Tetteh (0277456112).', 'Mr. Kojo Appiah', ?)`,
      ).run(today, now);
    }

    // 4. Granular Teacher Assessments (Assignment, Quiz, Exam) & Itemized Scores for JHS 2A Core Math
    const assessCount = (db.prepare(`SELECT COUNT(*) as c FROM teacher_assessments WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (assessCount === 0) {
      const assessments = [
        ['tass_aks_1', 'sch_accra_ridge', 'cls_aks_jhs2', 'Core Mathematics', 'Term 1', '2026/2027', 'assignment', 'Assignment 1: Linear Equations Problem Set', 20, 40, isoDateOffset(-5), 'Mr. Kojo Appiah', 'ges_ccp_bece', 'CCP Classwork / SBA Task'],
        ['tass_aks_2', 'sch_accra_ridge', 'cls_aks_jhs2', 'Core Mathematics', 'Term 1', '2026/2027', 'quiz', 'Quiz 1: Simultaneous Equations & Graphs', 30, 60, isoDateOffset(-2), 'Mr. Kojo Appiah', 'ges_ccp_bece', 'CCP Topic Test / SBA Quiz'],
        ['tass_aks_3', 'sch_accra_ridge', 'cls_aks_jhs2', 'Core Mathematics', 'Term 1', '2026/2027', 'exam', 'Mid-Term Core Mathematics Paper 1 & 2', 100, 100, isoDateOffset(10), 'Mr. Kojo Appiah', 'ges_ccp_bece', 'BECE Format Terminal Exam'],
      ];
      for (const a of assessments) {
        db.prepare(
          `INSERT OR IGNORE INTO teacher_assessments (id, school_id, class_id, subject, term, academic_year, assessment_type, title, max_score, weight_pct, due_date, created_by, curriculum_framework, assessment_subtype, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...a, now);
      }

      const scores = [
        // Assignment 1 (out of 20)
        ['tas_1', 'sch_accra_ridge', 'tass_aks_1', 'stu_aks_01', 18, 'Clean step-by-step working'],
        ['tas_2', 'sch_accra_ridge', 'tass_aks_1', 'stu_aks_03', 15, 'Minor sign error on Q4'],
        ['tas_3', 'sch_accra_ridge', 'tass_aks_1', 'stu_aks_04', 12, 'Completed all items'],
        ['tas_4', 'sch_accra_ridge', 'tass_aks_1', 'stu_aks_05', 10, 'Review inverse operations'],
        // Quiz 1 (out of 30)
        ['tas_5', 'sch_accra_ridge', 'tass_aks_2', 'stu_aks_01', 26, 'Top score in JHS 2A'],
        ['tas_6', 'sch_accra_ridge', 'tass_aks_2', 'stu_aks_03', 21, 'Steady improvement'],
        ['tas_7', 'sch_accra_ridge', 'tass_aks_2', 'stu_aks_04', 18, 'Good effort'],
        ['tas_8', 'sch_accra_ridge', 'tass_aks_2', 'stu_aks_05', 14, 'Needs remedial drill'],
        // Mid-Term Exam (out of 100)
        ['tas_9', 'sch_accra_ridge', 'tass_aks_3', 'stu_aks_01', 84, 'Strong algebraic reasoning.'],
        ['tas_10', 'sch_accra_ridge', 'tass_aks_3', 'stu_aks_03', 66, 'Needs more practice on geometry.'],
        ['tas_11', 'sch_accra_ridge', 'tass_aks_3', 'stu_aks_04', 54, 'Steady progress this term.'],
        ['tas_12', 'sch_accra_ridge', 'tass_aks_3', 'stu_aks_05', 39, 'Attending remedial clinic.'],
      ];
      for (const sc of scores) {
        db.prepare(
          `INSERT OR IGNORE INTO teacher_assessment_scores (id, school_id, assessment_id, student_id, score, remark, graded_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'Mr. Kojo Appiah', ?)`,
        ).run(...sc, now);
      }
    }

    // 5. Ensure online homework submission from Kwabena Asante is pending teacher grading alongside Ama's submitted work
    db.prepare(
      `INSERT OR IGNORE INTO homework_submissions (id, school_id, homework_id, student_id, status, note, attachment_url, submitted_at, updated_at)
       VALUES ('hwsub_aks_kwabena', 'sch_accra_ridge', 'hw_1', 'stu_aks_03', 'submitted', 'Uploaded scanned exercise book pages 14-15 via mobile portal.', 'https://portal.accraridge.edu.gh/work/hw1-asante.pdf', ?, ?)`,
    ).run(now, now);

    // 6. Live Class Sessions (Custom Audio & Video Conferences with 12+ learner / Parent-Guardian under-12 rules)
    const liveCount = (db.prepare(`SELECT COUNT(*) as c FROM live_class_sessions WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (liveCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO live_class_sessions (id, school_id, class_id, subject, title, topic, mode, meeting_link, join_code, scheduled_start, status, host_user_id, host_name, attendee_count, notes, started_at, ended_at, min_learner_age, allow_parent_guardian, av_enabled)
         VALUES
         ('live_aks_1', 'sch_accra_ridge', 'cls_aks_jhs2', 'Core Mathematics', 'JHS 2A BECE Algebra Clinic', 'Simultaneous Equations & Gradient Word Problems', 'Custom A/V Conference', 'https://meet.codexlms.edu.gh/aks-jhs2-math', 'AKS-M204', ?, 'live', 'usr_aks_teacher', 'Mr. Kojo Appiah', 4, 'Live audio & video room: JHS 2A learners aged 12+ join directly.', ?, NULL, 12, 1, 1),
         ('live_aks_2', 'sch_accra_ridge', 'cls_aks_p5', 'Cambridge IGCSE Mathematics', 'Basic 5 Stage 5 Fractions Walkthrough', 'Equivalent Fractions & Decimal Conversion', 'Custom A/V Conference', 'https://meet.codexlms.edu.gh/aks-p5-math', 'AKS-P509', ?, 'live', 'usr_aks_teacher', 'Mr. Kojo Appiah', 1, 'Basic 5 learners under 12 join via Parent Guardian proxy.', ?, NULL, 12, 1, 1)`,
      ).run(`${today}T10:00`, now, `${today}T14:00`, now);
    } else {
      db.prepare(
        `UPDATE live_class_sessions
         SET mode = 'Custom A/V Conference', min_learner_age = 12, allow_parent_guardian = 1, av_enabled = 1
         WHERE id IN ('live_aks_1', 'live_aks_2') AND school_id = 'sch_accra_ridge'`,
      ).run();
    }

    // 7. Continuing Professional Development (CPD) records — Principal approval required
    const cpdCount = (db.prepare(`SELECT COUNT(*) as c FROM teacher_cpd_records WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (cpdCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO teacher_cpd_records (id, school_id, teacher_user_id, title, provider, category, credit_hours, completed_date, certificate_ref, evidence_notes, status, reviewed_by, reviewed_at, review_note, created_at)
         VALUES
         ('cpd_aks_1', 'sch_accra_ridge', 'usr_aks_teacher', 'NaCCA Differentiated Numeracy & BECE Item Writing Workshop', 'National Teaching Council (NTC Ghana)', 'Curriculum & NaCCA', 6, ?, 'NTC-CPD-2026-8841', 'Completed 2-day Accra Metro STEM teacher practicum and submitted sample rubric.', 'approved', 'Mr. Samuel K. Boateng', ?, 'NTC certificate verified and logged toward annual licensing points.', ?),
         ('cpd_aks_2', 'sch_accra_ridge', 'usr_aks_teacher', 'Cambridge Lower Secondary Digital Assessment & Formative Analytics', 'Cambridge Assessment International', 'Assessment & Inclusion', 4, ?, 'CAM-DIGI-4420', 'Awaiting Principal review of training completion reflection.', 'pending_approval', NULL, NULL, '', ?)`,
      ).run(isoDateOffset(-14), isoDateOffset(-10) + 'T11:00:00.000Z', now, isoDateOffset(-2), now);
    }

    // 8. Teacher Leave Requests
    const leaveCount = (db.prepare(`SELECT COUNT(*) as c FROM teacher_leave_requests WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (leaveCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO teacher_leave_requests (id, school_id, teacher_user_id, leave_type, start_date, end_date, days_count, reason, cover_teacher_name, handover_notes, status, reviewed_by, reviewed_at, review_note, created_at, updated_at)
         VALUES
         ('lvr_aks_1', 'sch_accra_ridge', 'usr_aks_teacher', 'Official Duty', ?, ?, 1, 'Representing Accra Ridge at GES District STEM Quiz Moderation Meeting', 'Ms. Sarah Quarshie', 'Linear Equations worksheet uploaded; Ms. Quarshie will supervise JHS 2A Period 2.', 'approved', 'Mr. Samuel K. Boateng', ?, 'Approved with cover arrangement confirmed.', ?, ?),
         ('lvr_aks_2', 'sch_accra_ridge', 'usr_aks_teacher', 'Study / Exam Leave', ?, ?, 2, 'NTC Postgraduate Curriculum Seminar in Cape Coast', 'Ms. Sarah Quarshie', 'Lesson plans for Week 10 prepared and shared with JHS 2A & Basic 5 Gold.', 'pending_principal', NULL, NULL, '', ?, ?)`,
      ).run(
        isoDateOffset(-8),
        isoDateOffset(-8),
        isoDateOffset(-9) + 'T14:00:00.000Z',
        now,
        now,
        isoDateOffset(11),
        isoDateOffset(12),
        now,
        now,
      );
    }
  }

  const kumasiExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_kumasi_royal'`).get();
  if (kumasiExists) {
    db.prepare(
      `INSERT OR IGNORE INTO teacher_profiles (user_id, school_id, staff_code, department, specialization, qualification, office_room, homeroom_class_id, bio, updated_at)
       VALUES ('usr_krs_teacher', 'sch_kumasi_royal', 'STF-KRS-009', 'Department of Physical Sciences', 'WASSCE Elective Physics & Practical Mechanics', 'B.Sc Physics Education (KNUST)', 'Science Block Lab 1', 'cls_krs_shs1', 'SHS 1 Science Physics lead and practical coordinator.', ?)`,
    ).run(now);
  }

  seedOnboardingCurriculumSuites(db);
}

export const DEFAULT_ONBOARDING_TEST_PASSWORD = process.env.DEMO_ONBOARDING_PASSWORD || 'CodexTest#2026';

export function seedOnboardingCurriculumSuites(db: Database.Database): void {
  const now = new Date().toISOString();
  const onboardPassHash = hashPassword(DEFAULT_ONBOARDING_TEST_PASSWORD);

  // 1. GES Curriculum Onboarding School (OGES)
  const gesPalette = ensureAccessiblePalette('#1D4ED8', '#D97706');
  db.prepare(
    `INSERT OR IGNORE INTO schools (id, code, name, motto, levels_json, curriculum_track, region, district, logo_url, palette_json, grading_preset, grading_config_json, active_term, academic_year, momo_merchant_code, bank_name, bank_account_name, bank_account_number, bank_branch, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 'Term 1', '2026/2027', ?, ?, ?, ?, ?, ?)`,
  ).run(
    'sch_ges_adenta',
    'OGES',
    'Adenta Model Basic & SHS',
    'Service, Wisdom & Excellence',
    JSON.stringify(['Primary', 'JHS', 'SHS']),
    'Ghana National (NaCCA / BECE / WASSCE)',
    'Greater Accra',
    'Adentan Municipal',
    JSON.stringify(gesPalette),
    'wassce',
    JSON.stringify(GRADING_PRESETS.wassce),
    'MTN-710420',
    'Consolidated Bank Ghana',
    'Adenta Model Basic & SHS',
    '0521004419820',
    'Adenta Barrier Branch',
    now,
  );

  // 2. International Curriculum Onboarding School (OINT)
  const intlPalette = ensureAccessiblePalette('#0F172A', '#2563EB');
  db.prepare(
    `INSERT OR IGNORE INTO schools (id, code, name, motto, levels_json, curriculum_track, region, district, logo_url, palette_json, grading_preset, grading_config_json, active_term, academic_year, momo_merchant_code, bank_name, bank_account_name, bank_account_number, bank_branch, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 'Term 1', '2026/2027', ?, ?, ?, ?, ?, ?)`,
  ).run(
    'sch_intl_eastlegon',
    'OINT',
    'Airport Ridge International Academy',
    'Global Minds, Rooted Purpose',
    JSON.stringify(['Primary', 'JHS', 'SHS']),
    'Cambridge International (Checkpoint / IGCSE / A-Level)',
    'Greater Accra',
    'Ayawaso West Municipal',
    JSON.stringify(intlPalette),
    'cambridge_igcse',
    JSON.stringify(GRADING_PRESETS.cambridge_igcse),
    'MTN-820530',
    'Stanbic Bank Ghana',
    'Airport Ridge International Academy',
    '9040008123456',
    'Airport City Branch',
    now,
  );

  // 3. TVET / Vocational Curriculum Onboarding School (OTVT)
  const tvetPalette = ensureAccessiblePalette('#B45309', '#1D4ED8');
  db.prepare(
    `INSERT OR IGNORE INTO schools (id, code, name, motto, levels_json, curriculum_track, region, district, logo_url, palette_json, grading_preset, grading_config_json, active_term, academic_year, momo_merchant_code, bank_name, bank_account_name, bank_account_number, bank_branch, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 'Term 1', '2026/2027', ?, ?, ?, ?, ?, ?)`,
  ).run(
    'sch_tvet_takoradi',
    'OTVT',
    'Takoradi Technical & Vocational Institute',
    'Skill, Precision & Enterprise',
    JSON.stringify(['TVET']),
    'TVET / Technical & Vocational',
    'Western',
    'Sekondi-Takoradi Metropolitan',
    JSON.stringify(tvetPalette),
    'tvet_cbt',
    JSON.stringify(GRADING_PRESETS.tvet_cbt),
    'TLC-930640',
    'Fidelity Bank Ghana',
    'Takoradi Technical & Vocational Institute',
    '1051092341189',
    'Takoradi Market Circle Branch',
    now,
  );

  const onboardingUsers = [
    // GES Pair (2)
    [
      'usr_onb_ges_owner',
      'sch_ges_adenta',
      'ges.owner@codexlms.edu.gh',
      '0244880101',
      'Mrs. Efua Darko (GES Proprietor)',
      'proprietor',
      '[]',
      '[]',
    ],
    [
      'usr_onb_ges_teacher',
      'sch_ges_adenta',
      'ges.teacher@codexlms.edu.gh',
      '0244880102',
      'Mr. Kofi Mensah-Bonsu (GES Teacher)',
      'teacher',
      JSON.stringify(['cls_ges_p6', 'cls_ges_jhs2', 'cls_ges_shs1', 'cls_ges_shs2']),
      '[]',
    ],
    // International Pair (2)
    [
      'usr_onb_intl_owner',
      'sch_intl_eastlegon',
      'intl.owner@codexlms.edu.gh',
      '0244880201',
      'Dr. Nana Ama Kufuor (Intl Proprietor)',
      'proprietor',
      '[]',
      '[]',
    ],
    [
      'usr_onb_intl_teacher',
      'sch_intl_eastlegon',
      'intl.teacher@codexlms.edu.gh',
      '0244880202',
      'Ms. Evelyn Arthur (Intl Teacher)',
      'teacher',
      JSON.stringify(['cls_intl_stage8', 'cls_intl_igcse', 'cls_intl_ib', 'cls_intl_ap']),
      '[]',
    ],
    // TVET / Vocational Pair (2)
    [
      'usr_onb_tvet_owner',
      'sch_tvet_takoradi',
      'tvet.owner@codexlms.edu.gh',
      '0244880301',
      'Engr. Kwesi Appiah-Kubi (TVET Proprietor)',
      'proprietor',
      '[]',
      '[]',
    ],
    [
      'usr_onb_tvet_teacher',
      'sch_tvet_takoradi',
      'tvet.teacher@codexlms.edu.gh',
      '0244880302',
      'Mr. Emmanuel Tetteh (TVET Instructor)',
      'teacher',
      JSON.stringify(['cls_tvet_elec', 'cls_tvet_auto', 'cls_tvet_hosp']),
      '[]',
    ],
  ] as const;

  for (const u of onboardingUsers) {
    db.prepare(
      `INSERT OR IGNORE INTO users (id, school_id, email, phone, full_name, role, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(u[0], u[1], u[2], u[3], u[4], u[5], onboardPassHash, u[6], u[7], now);
  }

  const onboardingClasses = [
    // GES Classes
    ['cls_ges_p6', 'sch_ges_adenta', 'Basic 6A (NaCCA)', 'Primary', 'GES', '', 'A', 'usr_onb_ges_teacher', '2026/2027'],
    ['cls_ges_jhs2', 'sch_ges_adenta', 'JHS 2A (BECE Track)', 'JHS', 'GES', '', 'A', 'usr_onb_ges_teacher', '2026/2027'],
    ['cls_ges_shs1', 'sch_ges_adenta', 'SHS 1 General Science', 'SHS', 'GES', 'General Science', 'A', 'usr_onb_ges_teacher', '2026/2027'],
    ['cls_ges_shs2', 'sch_ges_adenta', 'SHS 2 Business', 'SHS', 'GES', 'Business', 'A', 'usr_onb_ges_teacher', '2026/2027'],
    // International Classes
    ['cls_intl_stage8', 'sch_intl_eastlegon', 'Year 8 Cambridge Checkpoint', 'JHS', 'International', '', 'A', 'usr_onb_intl_teacher', '2026/2027'],
    ['cls_intl_igcse', 'sch_intl_eastlegon', 'Year 10 IGCSE Science & Math', 'SHS', 'International', 'Group 3 · Mathematics', 'A', 'usr_onb_intl_teacher', '2026/2027'],
    ['cls_intl_ib', 'sch_intl_eastlegon', 'IB MYP Year 4 Sciences', 'SHS', 'International', 'Sciences (Group 4)', 'A', 'usr_onb_intl_teacher', '2026/2027'],
    ['cls_intl_ap', 'sch_intl_eastlegon', 'Grade 11 US AP & Honors', 'SHS', 'International', 'AP / Honors Track', 'A', 'usr_onb_intl_teacher', '2026/2027'],
    // TVET Classes
    ['cls_tvet_elec', 'sch_tvet_takoradi', 'TVET Electrical & Solar PV Year 1', 'TVET', 'TVET/Vocational', 'Electrical & Solar PV Engineering', 'A', 'usr_onb_tvet_teacher', '2026/2027'],
    ['cls_tvet_auto', 'sch_tvet_takoradi', 'TVET Automotive Mechanics Year 2', 'TVET', 'TVET/Vocational', 'Motor Vehicle Mechanics & Auto', 'A', 'usr_onb_tvet_teacher', '2026/2027'],
    ['cls_tvet_hosp', 'sch_tvet_takoradi', 'TVET Hospitality & Catering Year 1', 'TVET', 'TVET/Vocational', 'Catering, Hospitality & Culinary', 'A', 'usr_onb_tvet_teacher', '2026/2027'],
  ] as const;

  for (const c of onboardingClasses) {
    db.prepare(
      `INSERT OR IGNORE INTO classes (id, school_id, name, level, curriculum, programme, stream, teacher_id, academic_year)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(...c);
  }

  const onboardingFeeStructures = [
    ['fs_ges_p', 'sch_ges_adenta', 'Primary', 'Term 1', '2026/2027', 950, 80, 250, 70, 1350],
    ['fs_ges_jhs', 'sch_ges_adenta', 'JHS', 'Term 1', '2026/2027', 1200, 100, 0, 120, 1420],
    ['fs_ges_shs', 'sch_ges_adenta', 'SHS', 'Term 1', '2026/2027', 1650, 120, 400, 180, 2350],
    ['fs_intl_jhs', 'sch_intl_eastlegon', 'JHS', 'Term 1', '2026/2027', 4200, 250, 650, 400, 5500],
    ['fs_intl_shs', 'sch_intl_eastlegon', 'SHS', 'Term 1', '2026/2027', 5200, 300, 700, 500, 6700],
    ['fs_tvet_1', 'sch_tvet_takoradi', 'TVET', 'Term 1', '2026/2027', 1450, 100, 0, 350, 1900],
  ] as const;

  for (const fsRow of onboardingFeeStructures) {
    db.prepare(
      `INSERT OR IGNORE INTO fee_structures (id, school_id, level, term, academic_year, tuition_ghs, pta_ghs, feeding_ghs, ict_lab_ghs, total_ghs)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(...fsRow);
  }

  const onboardingStudents = [
    ['stu_ges_01', 'sch_ges_adenta', 'cls_ges_shs1', 'OGES', '3001', 'Kofi', 'Agyapong', 'M', '2009-05-11', 'Volta House', 'Mrs. Beatrice Agyapong', '0244551101', 'bagyapong@ghana.gh', 'Mother', 2350, 2350],
    ['stu_ges_02', 'sch_ges_adenta', 'cls_ges_jhs2', 'OGES', '3002', 'Abena', 'Serwaa', 'F', '2012-03-22', 'Central House', 'Mr. Yaw Serwaa', '0244551102', 'yserwaa@ghana.gh', 'Father', 1420, 900],
    ['stu_intl_01', 'sch_intl_eastlegon', 'cls_intl_igcse', 'OINT', '4001', 'Ethan', 'Mensah-Grant', 'M', '2010-01-19', 'Cambridge House', 'Dr. Kwaku Grant', '0244662201', 'kgrant@oint.edu.gh', 'Father', 6700, 6700],
    ['stu_intl_02', 'sch_intl_eastlegon', 'cls_intl_ib', 'OINT', '4002', 'Zara', 'Osei-Bonsu', 'F', '2010-08-04', 'Oxford House', 'Mrs. Linda Osei-Bonsu', '0244662202', 'loseibonsu@oint.edu.gh', 'Mother', 6700, 4000],
    ['stu_tvet_01', 'sch_tvet_takoradi', 'cls_tvet_elec', 'OTVT', '5001', 'Samuel', 'Kojo-Mensah', 'M', '2008-11-15', 'Workshop Alpha', 'Mr. Albert Mensah', '0244773301', 'amensah@takoradi.gh', 'Father', 1900, 1900],
    ['stu_tvet_02', 'sch_tvet_takoradi', 'cls_tvet_auto', 'OTVT', '5002', 'Mercy', 'Quansah', 'F', '2008-04-27', 'Workshop Beta', 'Madam Joyce Quansah', '0244773302', 'jquansah@takoradi.gh', 'Mother', 1900, 1200],
  ] as const;

  for (const s of onboardingStudents) {
    const momoRef = generateMomoRef(String(s[3]), String(s[4]), 'Term 1');
    const due = Number(s[14]);
    const paid = Number(s[15]);
    const balance = due - paid;
    const invStatus = balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    db.prepare(
      `INSERT OR IGNORE INTO students (id, school_id, class_id, student_code, momo_ref, first_name, last_name, gender, dob, house, guardian_name, guardian_phone, guardian_email, guardian_relationship, dpa_consent_sms, dpa_consent_photo, dpa_consent_updated_at, status, version, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 'active', 1, ?)`,
    ).run(s[0], s[1], s[2], s[4], momoRef, s[5], s[6], s[7], s[8], s[9], s[10], s[11], s[12], s[13], now, now);

    db.prepare(
      `INSERT OR IGNORE INTO fee_invoices (id, school_id, student_id, term, academic_year, momo_ref, amount_due_ghs, amount_paid_ghs, balance_ghs, status, updated_at)
       VALUES (?, ?, ?, 'Term 1', '2026/2027', ?, ?, ?, ?, ?, ?)`,
    ).run(`inv_${s[0]}`, s[1], s[0], momoRef, due, paid, balance, invStatus, now);
  }

  db.prepare(
    `INSERT OR IGNORE INTO teacher_profiles (user_id, school_id, staff_code, department, specialization, qualification, office_room, homeroom_class_id, bio, updated_at)
     VALUES
     ('usr_onb_ges_teacher', 'sch_ges_adenta', 'STF-AMBS-012', 'GES Science & Numeracy', 'WASSCE Chemistry & BECE Core Math', 'B.Ed Science (UEW)', 'Science Block A', 'cls_ges_shs1', 'Onboarding GES test educator.', ?),
     ('usr_onb_intl_teacher', 'sch_intl_eastlegon', 'STF-ELIA-019', 'International STEM & IB Continuum', 'IGCSE Mathematics & IB MYP Sciences', 'M.Sc STEM Education', 'International Wing Rm 4', 'cls_intl_igcse', 'Onboarding International test educator.', ?),
     ('usr_onb_tvet_teacher', 'sch_tvet_takoradi', 'STF-TTVI-007', 'Electrical & Mechanical Trades', 'CTVET Electrical Installation & Solar PV', 'HND Electrical Engineering, CTVET Assessor', 'Workshop Bay 2', 'cls_tvet_elec', 'Onboarding TVET test instructor.', ?)`,
  ).run(now, now, now);
}

export function seedBursaryHubDemoData(db: Database.Database): void {
  const now = new Date().toISOString();

  const accraExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_accra_ridge'`).get();
  if (accraExists) {
    // Set realistic staggered due dates for fee aging buckets (Current, 1-30, 31-60, 61-90, 90+ days overdue)
    db.prepare(`UPDATE fee_invoices SET due_date = ? WHERE id = 'inv_stu_aks_01' AND school_id = 'sch_accra_ridge'`).run(isoDateOffset(-10));
    db.prepare(`UPDATE fee_invoices SET due_date = ? WHERE id = 'inv_stu_aks_02' AND school_id = 'sch_accra_ridge'`).run(isoDateOffset(-18));
    db.prepare(`UPDATE fee_invoices SET due_date = ? WHERE id = 'inv_stu_aks_03' AND school_id = 'sch_accra_ridge'`).run(isoDateOffset(-42));
    db.prepare(`UPDATE fee_invoices SET due_date = ? WHERE id = 'inv_stu_aks_04' AND school_id = 'sch_accra_ridge'`).run(isoDateOffset(-74));
    db.prepare(`UPDATE fee_invoices SET due_date = ? WHERE id = 'inv_stu_aks_05' AND school_id = 'sch_accra_ridge'`).run(isoDateOffset(-5));
    db.prepare(`UPDATE fee_invoices SET due_date = ? WHERE id = 'inv_stu_aks_06' AND school_id = 'sch_accra_ridge'`).run(isoDateOffset(-96));

    // 1. Multi-channel fee payments & automated receipts
    const payCount = (db.prepare(`SELECT COUNT(*) as c FROM fee_payments WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (payCount === 0) {
      const payments = [
        ['fpay_aks_1', 'sch_accra_ridge', 'inv_stu_aks_01', 'stu_aks_01', 'MTN MoMo', 'MTN-99481022', 'RCP-AKS-1001', 1750, 'payment', 'Full Term 1 fee settlement', 'Madam Abena Osei', '0208112203', 1, 'Mr. Kwame Boateng', isoDateOffset(-12) + 'T09:15:00.000Z'],
        ['fpay_aks_2', 'sch_accra_ridge', 'inv_stu_aks_02', 'stu_aks_02', 'Telecel Cash', 'TLC-55102931', 'RCP-AKS-1002', 1000, 'payment', 'Installment 1 part-payment', 'Madam Abena Osei', '0208112203', 1, 'Mr. Kwame Boateng', isoDateOffset(-10) + 'T11:30:00.000Z'],
        ['fpay_aks_3', 'sch_accra_ridge', 'inv_stu_aks_03', 'stu_aks_03', 'Bank Transfer', 'GCB-TRF-88210', 'RCP-AKS-1003', 1200, 'payment', 'GCB counter deposit for Term 1', 'Mr. Emmanuel Asante', '0244321908', 0, 'Mr. Kwame Boateng', isoDateOffset(-8) + 'T14:05:00.000Z'],
        ['fpay_aks_4', 'sch_accra_ridge', 'inv_stu_aks_05', 'stu_aks_05', 'Card / POS', 'POS-VISA-3319', 'RCP-AKS-1004', 1750, 'payment', 'Front desk POS swipe full payment', 'Mr. Daniel Tetteh', '0277456112', 1, 'Mr. Kwame Boateng', isoDateOffset(-5) + 'T08:40:00.000Z'],
        ['fpay_aks_5', 'sch_accra_ridge', 'inv_stu_aks_06', 'stu_aks_06', 'Cash', 'CSH-DESK-204', 'RCP-AKS-1005', 800, 'payment', 'KG 2 admission & Term 1 deposit', 'Ms. Grace Agyemang', '0501224499', 1, 'Mr. Kwame Boateng', isoDateOffset(-4) + 'T10:20:00.000Z'],
      ];
      for (const p of payments) {
        db.prepare(
          `INSERT OR IGNORE INTO fee_payments (id, school_id, invoice_id, student_id, channel, reference_code, receipt_number, amount_ghs, entry_type, reason, payer_name, payer_phone, bank_reconciled, recorded_by, paid_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(...p);
      }
    }

    // 2. Payment plans / Installments
    const planCount = (db.prepare(`SELECT COUNT(*) as c FROM fee_payment_plans WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (planCount === 0) {
      const kofiInstallments = JSON.stringify([
        {installmentNo: 1, dueDate: isoDateOffset(-10), amountGhs: 1000, status: 'paid', paidAt: isoDateOffset(-10) + 'T11:30:00.000Z'},
        {installmentNo: 2, dueDate: isoDateOffset(14), amountGhs: 700, status: 'pending', paidAt: null},
      ]);
      db.prepare(
        `INSERT OR IGNORE INTO fee_payment_plans (id, school_id, invoice_id, student_id, plan_name, total_amount_ghs, installment_count, installments_json, status, created_by, created_at, updated_at)
         VALUES ('fplan_aks_1', 'sch_accra_ridge', 'inv_stu_aks_02', 'stu_aks_02', 'Basic 5 Term 1 2-Part Split', 1700, 2, ?, 'active', 'Mr. Kwame Boateng', ?, ?)`,
      ).run(kofiInstallments, now, now);
    }

    // 3. Scholarship / Bursary / Waiver log
    const waiverCount = (db.prepare(`SELECT COUNT(*) as c FROM fee_waivers WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (waiverCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO fee_waivers (id, school_id, invoice_id, student_id, waiver_type, amount_ghs, percentage_off, reason, approved_by, status, created_at)
         VALUES ('fwaiv_aks_1', 'sch_accra_ridge', 'inv_stu_aks_02', 'stu_aks_02', 'Sibling Discount', 150, 8.8, '10% Tuition sibling discount approved for Osei household (2 wards enrolled).', 'Mrs. Akosua Mensah', 'active', ?)`,
      ).run(now);
    }

    // 4. Bank & Mobile Money Statement Lines
    const bankCount = (db.prepare(`SELECT COUNT(*) as c FROM bank_statement_lines WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (bankCount === 0) {
      const lines = [
        ['bsl_aks_1', 'sch_accra_ridge', isoDateOffset(-12), 'MTN MoMo', 'MTN-99481022', 'MOMO SETTLEMENT CDX-AKS-0101-T1', 1750, 0, 'matched', 'fpay_aks_1', null],
        ['bsl_aks_2', 'sch_accra_ridge', isoDateOffset(-8), 'GCB Bank', 'GCB-TRF-88210', 'INWARD COUNTER DEPOSIT ASANTE EMMANUEL', 1200, 0, 'unmatched', null, null],
        ['bsl_aks_3', 'sch_accra_ridge', isoDateOffset(-3), 'Ecobank Ghana', 'ECO-CHQ-99214', 'UNKNOWN PARENT WIRE REF TERM 1', 1750, 0, 'unmatched', null, null],
        ['bsl_aks_4', 'sch_accra_ridge', isoDateOffset(-20), 'GCB Bank', 'ECG-2026-881', 'DIRECT DEBIT ECG PREPAID & SOLAR', 0, 1420, 'matched', null, 'exp_aks_1'],
      ];
      for (const b of lines) {
        db.prepare(
          `INSERT OR IGNORE INTO bank_statement_lines (id, school_id, statement_date, channel, external_ref, description, credit_ghs, debit_ghs, match_status, matched_payment_id, matched_expense_id, imported_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Mr. Kwame Boateng', ?)`,
        ).run(...b, now);
      }
    }

    // 5. Recurring Expenses Schedule
    const recCount = (db.prepare(`SELECT COUNT(*) as c FROM recurring_expenses WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (recCount === 0) {
      const recRows = [
        ['recexp_aks_1', 'sch_accra_ridge', 'Campus Compound Lease & Rates', 'Rent & Lease', 'Accra Ridge Property Trust', 2400, 'Monthly', 'Bank Transfer', isoDateOffset(5), isoDateOffset(-25)],
        ['recexp_aks_2', 'sch_accra_ridge', 'MTN Fiber & Telecel Campus Internet', 'Utilities', 'MTN Business Ghana', 680, 'Monthly', 'MTN MoMo', isoDateOffset(2), isoDateOffset(-28)],
        ['recexp_aks_3', 'sch_accra_ridge', 'ECG Grid Top-up & Solar SLA', 'Utilities', 'ECG & Solar Microgrid Ops', 1400, 'Monthly', 'Bank Transfer', isoDateOffset(10), isoDateOffset(-20)],
      ];
      for (const r of recRows) {
        db.prepare(
          `INSERT OR IGNORE INTO recurring_expenses (id, school_id, title, category, vendor, amount_ghs, frequency, payment_method, next_due_date, last_posted_date, is_active, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'Mr. Kwame Boateng', ?)`,
        ).run(...r, now);
      }
    }

    // 6. Petty Cash Ledger
    const pcCount = (db.prepare(`SELECT COUNT(*) as c FROM petty_cash_entries WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (pcCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO petty_cash_entries (id, school_id, entry_date, entry_type, voucher_no, custodian, payee, category, description, amount_ghs, balance_after_ghs, receipt_ref, recorded_by, created_at)
         VALUES
         ('pce_aks_1', 'sch_accra_ridge', ?, 'top_up', 'PCV-001', 'Mr. Kwame Boateng', 'Bursar Imprest Float', 'Admin & Regulatory', 'Monthly petty cash float replenishment from GCB account', 1500, 1500, 'GCB-IMPREST-09', 'Mr. Kwame Boateng', ?),
         ('pce_aks_2', 'sch_accra_ridge', ?, 'disbursement', 'PCV-002', 'Mr. Kwame Boateng', 'Dispatch Rider & Stationer', 'Supplies', 'Exam chalk, whiteboard markers & courier postage to WAEC office', 220, 1280, 'RCPT-4491', 'Mr. Kwame Boateng', ?),
         ('pce_aks_3', 'sch_accra_ridge', ?, 'disbursement', 'PCV-003', 'Mr. Kwame Boateng', 'Campus Plumber', 'Maintenance & Repairs', 'Emergency washroom tap washer & PVC seal replacement', 165, 1115, 'RCPT-4508', 'Mr. Kwame Boateng', ?)`,
      ).run(
        isoDateOffset(-15),
        isoDateOffset(-15) + 'T08:30:00.000Z',
        isoDateOffset(-9),
        isoDateOffset(-9) + 'T13:15:00.000Z',
        isoDateOffset(-4),
        isoDateOffset(-4) + 'T15:00:00.000Z',
      );
    }

    // 7. Multi-Level Expense Requisitions (Bursar -> Proprietor >= GHS 2,500)
    const reqCount = (db.prepare(`SELECT COUNT(*) as c FROM expense_requisitions WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (reqCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO expense_requisitions (
           id, school_id, requester_id, requester_name, department, category, vendor, description, amount_ghs, urgency,
           status, requires_proprietor, bursar_reviewed_by, bursar_reviewed_at, proprietor_approved_by, proprietor_approved_at,
           disbursed_by, disbursed_at, disbursement_method, voucher_ref, rejection_reason, created_at
         ) VALUES
         ('exreq_aks_1', 'sch_accra_ridge', 'usr_aks_admin', 'Mr. Daniel Osei-Mensah', 'ICT & Campus Power', 'Maintenance & Repairs', 'SunGrid Ghana Ltd', '2x 200Ah Lithium Inverter Battery Replacements for ICT & Server Rack', 3400, 'urgent', 'pending_proprietor', 1, 'Mr. Kwame Boateng', ?, NULL, NULL, NULL, NULL, 'Bank Transfer', 'REQ-AKS-2026-014', '', ?),
         ('exreq_aks_2', 'sch_accra_ridge', 'usr_aks_teacher', 'Mr. Kojo Appiah', 'Science & STEM Dept', 'Learning Materials', 'MedLab & EduSupplies Accra', 'BECE Science Practical Beakers, Litmus Strips & Bunsen Burners', 850, 'normal', 'pending_bursar', 0, NULL, NULL, NULL, NULL, NULL, NULL, 'MTN MoMo', 'REQ-AKS-2026-015', '', ?)`,
      ).run(isoDateOffset(-1) + 'T16:00:00.000Z', isoDateOffset(-2) + 'T10:00:00.000Z', isoDateOffset(-1) + 'T09:20:00.000Z');
    }

    // 8. Departmental & Category Termly Budgets
    const bdgCount = (db.prepare(`SELECT COUNT(*) as c FROM bursary_budgets WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (bdgCount === 0) {
      const budgets = [
        ['bdg_aks_1', 'sch_accra_ridge', '2026/2027', 'Term 1', 'Human Resources & Teaching', 'Payroll', 26000, 26000, 'allocated', 'Covers 5 full-time staff net payroll + statutory SSNIT/PAYE'],
        ['bdg_aks_2', 'sch_accra_ridge', '2026/2027', 'Term 1', 'Campus Operations', 'Utilities', 3200, 3200, 'allocated', 'ECG grid, solar maintenance & fiber internet'],
        ['bdg_aks_3', 'sch_accra_ridge', '2026/2027', 'Term 1', 'Canteen & Boarding', 'Feeding & Canteen', 4000, 4000, 'allocated', 'KG & Primary hot meal termly allocation'],
        ['bdg_aks_4', 'sch_accra_ridge', '2026/2027', 'Term 1', 'Academics & Library', 'Learning Materials', 2800, 3500, 'requested', 'HOD requested +GHS 700 uplift for Cambridge Checkpoint mock booklets'],
        ['bdg_aks_5', 'sch_accra_ridge', '2026/2027', 'Term 1', 'Facilities & Transport', 'Maintenance & Repairs', 2200, 2200, 'allocated', 'Classroom fans, plumbing & painting'],
        ['bdg_aks_6', 'sch_accra_ridge', '2026/2027', 'Term 1', 'Facilities & Transport', 'Transport', 1800, 1800, 'allocated', 'School shuttle fuel & periodic servicing'],
        ['bdg_aks_7', 'sch_accra_ridge', '2026/2027', 'Term 1', 'Administration & Regulatory', 'Admin & Regulatory', 1500, 1500, 'allocated', 'GES inspection, DPA compliance & stationeries'],
      ];
      for (const b of budgets) {
        db.prepare(
          `INSERT OR IGNORE INTO bursary_budgets (id, school_id, fiscal_year, term, department, category, allocated_ghs, requested_ghs, request_status, notes, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Mr. Kwame Boateng', ?)`,
        ).run(...b, now);
      }
    }

    // 9. Procurement Vendors, Inventory Stock & Purchase Requisitions
    const vendCount = (db.prepare(`SELECT COUNT(*) as c FROM procurement_vendors WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (vendCount === 0) {
      const vendors = [
        ['vnd_aks_1', 'sch_accra_ridge', 'Aki-Ola & Cambridge Textbooks', 'Learning Materials', 'Mr. Yaw Ofori', '0244108822', 'orders@akiolabooks.gh', 'GRA-C004192881', 'GCB 10411800921', 'Net 14 Days', 'CNT-AKS-2026-01', isoDateOffset(240), 5],
        ['vnd_aks_2', 'sch_accra_ridge', 'Ridge Kitchen & Agro Supplies', 'Feeding & Canteen', 'Madam Grace Mensah', '0552901122', 'supply@ridgeagro.gh', 'GRA-C008812440', 'Ecobank 0021983301', 'Cash on Delivery / 7 Days', 'CNT-AKS-2026-02', isoDateOffset(180), 5],
        ['vnd_aks_3', 'sch_accra_ridge', 'SunGrid Ghana Ltd', 'Maintenance & Repairs', 'Engr. Kojo Owusu', '0209114455', 'projects@sungrid.gh', 'GRA-C009912334', 'Stanbic 90400018291', '50% PO / 50% GRN', 'CNT-AKS-2026-03', isoDateOffset(300), 4],
      ];
      for (const v of vendors) {
        db.prepare(
          `INSERT OR IGNORE INTO procurement_vendors (id, school_id, vendor_name, category, contact_person, phone, email, tin_number, bank_account, payment_terms, contract_ref, contract_expiry, rating, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        ).run(...v, now);
      }
    }

    const invCount = (db.prepare(`SELECT COUNT(*) as c FROM inventory_items WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (invCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO inventory_items (id, school_id, sku, item_name, category, quantity_on_hand, reorder_level, unit, unit_cost_ghs, preferred_vendor_id, low_stock_triggered, last_restocked_at, updated_at)
         VALUES
         ('invt_aks_1', 'sch_accra_ridge', 'SKU-A4-PAP', 'Double-A A4 Printing Paper (Cartons)', 'Supplies', 6, 12, 'Cartons', 260, 'vnd_aks_1', 1, ?, ?),
         ('invt_aks_2', 'sch_accra_ridge', 'SKU-MRK-BX', 'Whiteboard Dry-Erase Markers (Box of 12)', 'Learning Materials', 28, 10, 'Boxes', 45, 'vnd_aks_1', 0, ?, ?)`,
      ).run(isoDateOffset(-30), now, isoDateOffset(-14), now);
    }

    const prCount = (db.prepare(`SELECT COUNT(*) as c FROM procurement_requisitions WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (prCount === 0) {
      const sampleQuotes = JSON.stringify([
        {vendorId: 'vnd_aks_1', vendorName: 'Aki-Ola & Cambridge Textbooks', unitPriceGhs: 255, totalPriceGhs: 5100, leadDays: 2, notes: 'Free delivery to Accra Ridge store', selected: false},
        {vendorId: 'vnd_aks_3', vendorName: 'SunGrid Ghana Ltd', unitPriceGhs: 270, totalPriceGhs: 5400, leadDays: 4, notes: 'Includes binder clip bonus pack', selected: false},
      ]);
      db.prepare(
        `INSERT OR IGNORE INTO procurement_requisitions (
           id, school_id, pr_number, department, item_name, category, quantity, unit, estimated_unit_ghs, estimated_total_ghs,
           linked_inventory_id, status, quotes_json, selected_vendor_id, selected_vendor_name, po_number, po_issued_at,
           grn_number, received_by, received_at, delivery_notes, vendor_invoice_no, vendor_invoice_amount_ghs, invoice_paid,
           requested_by, approved_by, approved_at, created_at
         ) VALUES
         ('pr_aks_1', 'sch_accra_ridge', 'PR-AKS-2026-011', 'Admin & Exam Printing', 'Double-A A4 Printing Paper (Cartons)', 'Supplies', 20, 'Cartons', 260, 5200, 'invt_aks_1', 'pending_approval', ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '', NULL, NULL, 0, 'Mr. Daniel Osei-Mensah', NULL, NULL, ?)`,
      ).run(sampleQuotes, now);
    }

    // 10. GRA Tax Filing, SSNIT & Audit Readiness Compliance Tasks
    const compCount = (db.prepare(`SELECT COUNT(*) as c FROM gra_compliance_tasks WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (compCount === 0) {
      const tasks = [
        ['comp_aks_1', 'sch_accra_ridge', 'gra_reminder', 'GRA Monthly PAYE Withholding Return (October 2026)', 'Ghana Revenue Authority (GRA)', isoDateOffset(7), '2026-10 PAYE', 'GRA-PAYE-202610', 815, 'pending', 'Due by 15th of following month via GRA Taxpayers Portal.'],
        ['comp_aks_2', 'sch_accra_ridge', 'statutory_filing', 'SSNIT Tier 1 (13.5%) & Tier 2 (5%) Contribution Schedule', 'SSNIT & NPRA Trustees', isoDateOffset(6), '2026-10 SSNIT', 'SSNIT-AKS-1026', 2534.5, 'in_progress', 'Contribution schedule exported from approved October payroll run.'],
        ['comp_aks_3', 'sch_accra_ridge', 'audit_checklist', 'Term 1 Bank & Mobile Money Three-Way Reconciliation Sign-Off', 'External School Auditors', isoDateOffset(12), 'Term 1 2026/2027', 'AUD-REC-T1', 0, 'in_progress', 'Match remaining 2 bank/MoMo lines in Bank Recon tab.'],
        ['comp_aks_4', 'sch_accra_ridge', 'statutory_filing', 'GRA September 2026 PAYE Remittance & Receipt Archival', 'Ghana Revenue Authority (GRA)', isoDateOffset(-14), '2026-09 PAYE', 'GRA-RCP-991042', 815, 'filed', 'Filed & cleared on GRA e-Services; receipt archived for auditors.'],
      ];
      for (const t of tasks) {
        db.prepare(
          `INSERT OR IGNORE INTO gra_compliance_tasks (id, school_id, task_type, title, authority, due_date, period_label, reference_no, amount_ghs, status, notes, completed_by, completed_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
        ).run(...t, now);
      }
    }

    // 11. Cross-Hub Communications (Proprietor Escalation + Parent Fee Reminder)
    const commCount = (db.prepare(`SELECT COUNT(*) as c FROM bursary_communications WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (commCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO bursary_communications (
           id, school_id, channel_type, target_id, target_name, subject, message, delivery_channel, amount_ghs,
           status, sender_id, sender_name, sender_role, reply_note, replied_by, replied_at, created_at
         ) VALUES
         ('bcomm_aks_1', 'sch_accra_ridge', 'proprietor_escalation', 'exreq_aks_1', 'Mrs. Akosua Mensah (Proprietor)', 'Urgent Sign-Off Needed: Solar Inverter Battery Replacement (GHS 3,400)', 'ICT & Server room inverter banks dropped below 40% backup runtime. Two vendor quotes vetted; awaiting Proprietor sign-off in Accounts or Executive Hub.', 'Direct Hub Line', 3400, 'open', 'usr_aks_bursar', 'Mr. Kwame Boateng', 'bursar', '', NULL, NULL, ?),
         ('bcomm_aks_2', 'sch_accra_ridge', 'parent_fee_reminder', 'stu_aks_04', 'Mrs. Patience Bonsu (Parent of Esi Mensah-Bonsu)', 'Term 1 Tuition Balance Reminder (60+ Days Overdue)', 'Dear Mrs. Bonsu, Esi’s Term 1 balance of GHS 1,750.00 is overdue. Kindly remit via MoMo Ref CDX-AKS-0104-T1 or contact the Bursar office to arrange an installment plan.', 'Parent Hub + SMS', 1750, 'sent', 'usr_aks_bursar', 'Mr. Kwame Boateng', 'bursar', '', NULL, NULL, ?)`,
      ).run(isoDateOffset(-1) + 'T16:15:00.000Z', isoDateOffset(-2) + 'T10:00:00.000Z');
    }
  }

  const kumasiExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_kumasi_royal'`).get();
  if (kumasiExists) {
    const krsPayCount = (db.prepare(`SELECT COUNT(*) as c FROM fee_payments WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsPayCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO fee_payments (id, school_id, invoice_id, student_id, channel, reference_code, receipt_number, amount_ghs, entry_type, reason, payer_name, payer_phone, bank_reconciled, recorded_by, paid_at)
         VALUES
         ('fpay_krs_1', 'sch_kumasi_royal', 'inv_stu_krs_01', 'stu_krs_01', 'Telecel Cash', 'TLC-88120411', 'RCP-KRS-2001', 2950, 'payment', 'Full SHS 1 boarding & tuition', 'Oheneba Prempeh', '0244778811', 1, 'Mr. Kofi Mensah', ?),
         ('fpay_krs_2', 'sch_kumasi_royal', 'inv_stu_krs_02', 'stu_krs_02', 'Bank Transfer', 'GCB-KRS-3302', 'RCP-KRS-2002', 1500, 'payment', 'Part fee payment', 'Mrs. Lydia Kuffour', '0558223344', 1, 'Mr. Kofi Mensah', ?)`,
      ).run(isoDateOffset(-7) + 'T09:00:00.000Z', isoDateOffset(-4) + 'T11:00:00.000Z');
    }
  }
}

export function seedDemoData(db: Database.Database): void {
  const existing = db.prepare('SELECT COUNT(*) as c FROM schools').get() as {c: number};
  if (existing.c > 0) {
    ensureDemoBackfill(db);
    return;
  }

  const now = new Date().toISOString();
  const today = new Date().toISOString().slice(0, 10);

  const accraPalette = ensureAccessiblePalette('#14532D', '#B45309');
  const kumasiPalette = ensureAccessiblePalette('#7F1D1D', '#A16207');

  // School 1: Accra Ridge Preparatory & JHS (Dual Track: Ghana + Cambridge)
  db.prepare(
    `INSERT INTO schools (id, code, name, motto, levels_json, curriculum_track, region, district, logo_url, palette_json, grading_preset, grading_config_json, active_term, academic_year, momo_merchant_code, bank_name, bank_account_name, bank_account_number, bank_branch, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'sch_accra_ridge',
    'AKS',
    'Accra Ridge Preparatory & JHS',
    'Knowledge, Integrity & Service',
    JSON.stringify(['KG', 'Primary', 'JHS']),
    'Dual Track (Ghana + International)',
    'Greater Accra',
    'Accra Metropolitan',
    '/src/assets/images/crest_accra_ridge_1796091395014.jpg',
    JSON.stringify(accraPalette),
    'bece',
    JSON.stringify(GRADING_PRESETS.bece),
    'Term 1',
    '2026/2027',
    'MTN-884210',
    'GCB Bank PLC',
    'Accra Ridge Preparatory & JHS',
    '1041130048921',
    'High Street Branch, Accra',
    now,
  );

  // School 2: Kumasi Royal Senior High (SHS)
  db.prepare(
    `INSERT INTO schools (id, code, name, motto, levels_json, curriculum_track, region, district, logo_url, palette_json, grading_preset, grading_config_json, active_term, academic_year, momo_merchant_code, bank_name, bank_account_name, bank_account_number, bank_branch, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'sch_kumasi_royal',
    'KRS',
    'Kumasi Royal Senior High',
    'Discipline & Academic Excellence',
    JSON.stringify(['SHS']),
    'Ghana National (NaCCA / BECE / WASSCE)',
    'Ashanti',
    'Kumasi Metropolitan',
    '/src/assets/images/crest_kumasi_royal_1796091396549.jpg',
    JSON.stringify(kumasiPalette),
    'wassce',
    JSON.stringify(GRADING_PRESETS.wassce),
    'Term 1',
    '2026/2027',
    'TLC-440192',
    'Ecobank Ghana PLC',
    'Kumasi Royal Senior High',
    '1441002918442',
    'Adum Main Branch, Kumasi',
    now,
  );

  // Users across all 7 School Sections (Proprietor, Head/Principal, Admin/IT Office, Accounts/Bursary, Teaching Staff, Parent, Student)
  const demoPassHash = hashPassword('Demo#Ghana2026');
  const users = [
    ['usr_aks_owner', 'sch_accra_ridge', 'proprietor@accraridge.edu.gh', '0244112200', 'Mrs. Akosua Mensah', 'proprietor', '[]', '[]'],
    ['usr_aks_principal', 'sch_accra_ridge', 'principal@accraridge.edu.gh', '0244112209', 'Mr. Samuel K. Boateng', 'head_principal', '[]', '[]'],
    ['usr_aks_admin', 'sch_accra_ridge', 'admin@accraridge.edu.gh', '0244112208', 'Mr. Daniel Osei-Mensah', 'school_admin', '[]', '[]'],
    ['usr_aks_bursar', 'sch_accra_ridge', 'bursar@accraridge.edu.gh', '0244112201', 'Mr. Kwame Boateng', 'bursar', '[]', '[]'],
    ['usr_aks_teacher', 'sch_accra_ridge', 'teacher@accraridge.edu.gh', '0553112202', 'Mr. Kojo Appiah', 'teacher', JSON.stringify(['cls_aks_jhs2', 'cls_aks_p5']), '[]'],
    ['usr_aks_parent', 'sch_accra_ridge', 'parent@accraridge.edu.gh', '0208112203', 'Madam Abena Osei', 'parent', '[]', JSON.stringify(['stu_aks_01', 'stu_aks_02'])],
    ['usr_aks_student_ama', 'sch_accra_ridge', 'ama.osei@accraridge.edu.gh', '0208112299', 'Ama Osei (JHS 2A)', 'student', JSON.stringify(['cls_aks_jhs2']), JSON.stringify(['stu_aks_01'])],
    ['usr_aks_student_esi', 'sch_accra_ridge', 'esi.bonsu@accraridge.edu.gh', '0549012299', 'Esi Mensah-Bonsu (Fee Hold)', 'student', JSON.stringify(['cls_aks_jhs2']), JSON.stringify(['stu_aks_04'])],
    ['usr_krs_owner', 'sch_kumasi_royal', 'proprietor@kumasiroyal.edu.gh', '0244998800', 'Dr. Yaw Adu-Gyamfi', 'proprietor', '[]', '[]'],
    ['usr_krs_principal', 'sch_kumasi_royal', 'principal@kumasiroyal.edu.gh', '0244998809', 'Mrs. Grace Osei-Tutu', 'head_principal', '[]', '[]'],
    ['usr_krs_admin', 'sch_kumasi_royal', 'admin@kumasiroyal.edu.gh', '0244998808', 'Mr. Kwabena Boateng', 'school_admin', '[]', '[]'],
    ['usr_krs_bursar', 'sch_kumasi_royal', 'bursar@kumasiroyal.edu.gh', '0244998801', 'Mr. Kofi Mensah', 'bursar', '[]', '[]'],
    ['usr_krs_teacher', 'sch_kumasi_royal', 'teacher@kumasiroyal.edu.gh', '0277998802', 'Ms. Efua Sarpong', 'teacher', JSON.stringify(['cls_krs_shs1']), '[]'],
    ['usr_krs_parent', 'sch_kumasi_royal', 'parent@kumasiroyal.edu.gh', '0244778811', 'Oheneba Prempeh', 'parent', '[]', JSON.stringify(['stu_krs_01'])],
    ['usr_krs_student', 'sch_kumasi_royal', 'nana.prempeh@kumasiroyal.edu.gh', '0244778899', 'Nana Prempeh (SHS 1)', 'student', JSON.stringify(['cls_krs_shs1']), JSON.stringify(['stu_krs_01'])],
  ];
  for (const u of users) {
    db.prepare(
      `INSERT INTO users (id, school_id, email, phone, full_name, role, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(u[0], u[1], u[2], u[3], u[4], u[5], demoPassHash, u[6], u[7], now);
  }

  // Classes (Accra Ridge runs both GES and International tracks)
  const classes = [
    ['cls_aks_kg2', 'sch_accra_ridge', 'KG 2 Sunshine', 'KG', 'International', 'A', 'usr_aks_teacher', '2026/2027'],
    ['cls_aks_p5', 'sch_accra_ridge', 'Basic 5 Gold', 'Primary', 'International', 'Gold', 'usr_aks_teacher', '2026/2027'],
    ['cls_aks_jhs2', 'sch_accra_ridge', 'JHS 2A', 'JHS', 'GES', 'A', 'usr_aks_teacher', '2026/2027'],
    ['cls_krs_shs1', 'sch_kumasi_royal', 'SHS 1 Science A', 'SHS', 'GES', 'Science', 'usr_krs_teacher', '2026/2027'],
    ['cls_krs_shs2', 'sch_kumasi_royal', 'SHS 2 General Arts', 'SHS', 'GES', 'Arts', 'usr_krs_teacher', '2026/2027'],
  ];
  for (const c of classes) {
    db.prepare(`INSERT INTO classes (id, school_id, name, level, curriculum, stream, teacher_id, academic_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(...c);
  }

  // Fee Structures
  const feeStructures = [
    ['fs_aks_kg', 'sch_accra_ridge', 'KG', 'Term 1', '2026/2027', 850, 80, 350, 70, 1350],
    ['fs_aks_pri', 'sch_accra_ridge', 'Primary', 'Term 1', '2026/2027', 1100, 100, 380, 120, 1700],
    ['fs_aks_jhs', 'sch_accra_ridge', 'JHS', 'Term 1', '2026/2027', 1450, 120, 0, 180, 1750],
    ['fs_krs_shs', 'sch_kumasi_royal', 'SHS', 'Term 1', '2026/2027', 1950, 150, 600, 250, 2950],
  ];
  for (const fsRow of feeStructures) {
    db.prepare(
      `INSERT INTO fee_structures (id, school_id, level, term, academic_year, tuition_ghs, pta_ghs, feeding_ghs, ict_lab_ghs, total_ghs)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(...fsRow);
  }

  // Students for School 1
  const aksStudents = [
    ['stu_aks_01', 'cls_aks_jhs2', '0101', 'Ama', 'Osei', 'F', '2012-04-14', 'Nkrumah House', 'Madam Abena Osei', '0208112203', 'parent@accraridge.edu.gh', 'Mother', 1750, 1750],
    ['stu_aks_02', 'cls_aks_p5', '0102', 'Kofi', 'Osei', 'M', '2015-08-21', 'Nkrumah House', 'Madam Abena Osei', '0208112203', 'parent@accraridge.edu.gh', 'Mother', 1700, 1000],
    ['stu_aks_03', 'cls_aks_jhs2', '0103', 'Kwabena', 'Asante', 'M', '2012-01-09', 'Guggisberg House', 'Mr. Emmanuel Asante', '0244321908', 'easante@gmail.com', 'Father', 1750, 1200],
    ['stu_aks_04', 'cls_aks_jhs2', '0104', 'Esi', 'Mensah-Bonsu', 'F', '2012-06-30', 'Aggrey House', 'Mrs. Patience Bonsu', '0549012233', 'pbonsu@yahoo.com', 'Mother', 1750, 0],
    ['stu_aks_05', 'cls_aks_jhs2', '0105', 'Yaw', 'Tetteh', 'M', '2011-11-18', 'Aggrey House', 'Mr. Daniel Tetteh', '0277456112', 'dtetteh@accra.gh', 'Father', 1750, 1750],
    ['stu_aks_06', 'cls_aks_kg2', '0106', 'Adjoa', 'Agyemang', 'F', '2020-02-12', 'Sunshine House', 'Ms. Grace Agyemang', '0501224499', 'grace.agyemang@gmail.com', 'Mother', 1350, 800],
  ];

  for (const s of aksStudents) {
    const momoRef = generateMomoRef('AKS', String(s[2]), 'Term 1');
    const due = Number(s[12]);
    const paid = Number(s[13]);
    const balance = due - paid;
    const invStatus = balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

    const curriculumOverride = s[0] === 'stu_aks_03' ? 'International' : null;
    db.prepare(
      `INSERT INTO students (id, school_id, class_id, curriculum_override, student_code, momo_ref, first_name, last_name, gender, dob, house, guardian_name, guardian_phone, guardian_email, guardian_relationship, dpa_consent_sms, dpa_consent_photo, dpa_consent_updated_at, status, version, updated_at)
       VALUES (?, 'sch_accra_ridge', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 'active', 1, ?)`,
    ).run(s[0], s[1], curriculumOverride, s[2], momoRef, s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10], s[11], now, now);

    db.prepare(
      `INSERT INTO fee_invoices (id, school_id, student_id, term, academic_year, momo_ref, amount_due_ghs, amount_paid_ghs, balance_ghs, status, updated_at)
       VALUES (?, 'sch_accra_ridge', ?, 'Term 1', '2026/2027', ?, ?, ?, ?, ?, ?)`,
    ).run(`inv_${s[0]}`, s[0], momoRef, due, paid, balance, invStatus, now);
  }

  // Students for School 2 (Kumasi Royal SHS - strictly isolated)
  const krsStudents = [
    ['stu_krs_01', 'cls_krs_shs1', '2001', 'Nana', 'Prempeh', 'M', '2009-03-19', 'Opoku Ware House', 'Oheneba Prempeh', '0244778811', 'oprempeh@kumasi.gh', 'Father', 2950, 2950],
    ['stu_krs_02', 'cls_krs_shs1', '2002', 'Abena', 'Kuffour', 'F', '2009-07-05', 'Yaa Asantewaa House', 'Mrs. Lydia Kuffour', '0558223344', 'lkuffour@kumasi.gh', 'Mother', 2950, 1500],
    ['stu_krs_03', 'cls_krs_shs2', '2003', 'Kwadwo', 'Owusu-Ansah', 'M', '2008-09-12', 'Osei Tutu House', 'Mr. Samuel Owusu', '0209117766', 'sowusu@ashanti.gh', 'Father', 2950, 0],
  ];

  for (const s of krsStudents) {
    const momoRef = generateMomoRef('KRS', String(s[2]), 'Term 1');
    const due = Number(s[12]);
    const paid = Number(s[13]);
    const balance = due - paid;
    const invStatus = balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

    db.prepare(
      `INSERT INTO students (id, school_id, class_id, student_code, momo_ref, first_name, last_name, gender, dob, house, guardian_name, guardian_phone, guardian_email, guardian_relationship, dpa_consent_sms, dpa_consent_photo, dpa_consent_updated_at, status, version, updated_at)
       VALUES (?, 'sch_kumasi_royal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, 'active', 1, ?)`,
    ).run(s[0], s[1], s[2], momoRef, s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10], s[11], now, now);

    db.prepare(
      `INSERT INTO fee_invoices (id, school_id, student_id, term, academic_year, momo_ref, amount_due_ghs, amount_paid_ghs, balance_ghs, status, updated_at)
       VALUES (?, 'sch_kumasi_royal', ?, 'Term 1', '2026/2027', ?, ?, ?, ?, ?, ?)`,
    ).run(`inv_${s[0]}`, s[0], momoRef, due, paid, balance, invStatus, now);
  }

  // MoMo Transactions for School 1 (including one unmatched suspense transaction for Bursar testing!)
  const momoSeed = [
    ['momo_aks_1', 'sch_accra_ridge', 'MTN MoMo', 'MTN-99481022', 'CDX-AKS-0101-T1', '0208112203', 1750, 'stu_aks_01', 'inv_stu_aks_01', 'auto_matched', 'Full Term 1 settlement'],
    ['momo_aks_2', 'sch_accra_ridge', 'Telecel Cash', 'TLC-55102931', 'CDX-AKS-0102-T1', '0208112203', 1000, 'stu_aks_02', 'inv_stu_aks_02', 'partial', 'Part payment for Basic 5 fees'],
    ['momo_aks_3', 'sch_accra_ridge', 'AT Money', 'ATM-77231004', 'CDX-AKS-0103-T1', '0244321908', 1200, 'stu_aks_03', 'inv_stu_aks_03', 'partial', 'AT Money part payment'],
    ['momo_aks_4', 'sch_accra_ridge', 'MTN MoMo', 'MTN-99481999', 'CDX-AKS-0105-T1', '0277456112', 1750, 'stu_aks_05', 'inv_stu_aks_05', 'auto_matched', 'Full Term 1 settlement'],
    ['momo_aks_5', 'sch_accra_ridge', 'MTN MoMo', 'MTN-99482501', 'AKS-ESI-FEES', '0549012233', 900, null, null, 'unmatched_suspense', 'Parent typed student name instead of CDX-AKS-0104-T1'],
  ];
  for (const m of momoSeed) {
    db.prepare(
      `INSERT INTO momo_transactions (id, school_id, provider, external_tx_id, momo_ref, payer_phone, amount_ghs, matched_student_id, matched_invoice_id, match_status, notes, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], now);
  }

  // MoMo Transactions for School 2
  db.prepare(
    `INSERT INTO momo_transactions (id, school_id, provider, external_tx_id, momo_ref, payer_phone, amount_ghs, matched_student_id, matched_invoice_id, match_status, notes, received_at)
     VALUES ('momo_krs_1', 'sch_kumasi_royal', 'Telecel Cash', 'TLC-88120411', 'CDX-KRS-2001-T1', '0244778811', 2950, 'stu_krs_01', 'inv_stu_krs_01', 'auto_matched', 'Full SHS boarding & tuition', ?)`,
  ).run(now);

  // Attendance for today
  const attSeed = [
    ['att_1', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', today, 'present', '', 'Mr. Kojo Appiah'],
    ['att_2', 'sch_accra_ridge', 'stu_aks_03', 'cls_aks_jhs2', today, 'present', '', 'Mr. Kojo Appiah'],
    ['att_3', 'sch_accra_ridge', 'stu_aks_04', 'cls_aks_jhs2', today, 'late', 'Arrived 7:40 AM (trotro traffic)', 'Mr. Kojo Appiah'],
    ['att_4', 'sch_accra_ridge', 'stu_aks_05', 'cls_aks_jhs2', today, 'present', '', 'Mr. Kojo Appiah'],
    ['att_5', 'sch_kumasi_royal', 'stu_krs_01', 'cls_krs_shs1', today, 'present', '', 'Ms. Efua Sarpong'],
  ];
  for (const a of attSeed) {
    db.prepare(
      `INSERT INTO attendance (id, school_id, student_id, class_id, date, status, note, recorded_by, version, client_updated_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], now, now);
  }

  // Grades for JHS 2A (BECE 1-9) & SHS 1 (WASSCE A1-F9)
  const gradeSeed = [
    ['grd_1', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Core Mathematics', 'Term 1', '2026/2027', 88, 84, 85.2, '1', 'Highest', 'Strong algebraic reasoning.', 'Mr. Kojo Appiah'],
    ['grd_2', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'English Language', 'Term 1', '2026/2027', 82, 79, 79.9, '2', 'Higher', 'Clear essay structure.', 'Mr. Kojo Appiah'],
    ['grd_3', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Integrated Science', 'Term 1', '2026/2027', 90, 86, 87.2, '1', 'Highest', 'Consistent lab performance.', 'Mr. Kojo Appiah'],
    ['grd_4', 'sch_accra_ridge', 'stu_aks_01', 'cls_aks_jhs2', 'Social Studies', 'Term 1', '2026/2027', 78, 72, 73.8, '2', 'Higher', 'Active class participation.', 'Mr. Kojo Appiah'],
    ['grd_5', 'sch_accra_ridge', 'stu_aks_03', 'cls_aks_jhs2', 'Core Mathematics', 'Term 1', '2026/2027', 72, 66, 67.8, '3', 'High', 'Needs more practice on geometry.', 'Mr. Kojo Appiah'],
    ['grd_6', 'sch_accra_ridge', 'stu_aks_04', 'cls_aks_jhs2', 'Core Mathematics', 'Term 1', '2026/2027', 60, 54, 55.8, '4', 'High Average', 'Steady progress this term.', 'Mr. Kojo Appiah'],
    ['grd_7', 'sch_accra_ridge', 'stu_aks_05', 'cls_aks_jhs2', 'Core Mathematics', 'Term 1', '2026/2027', 48, 39, 41.7, '7', 'Low', 'Attending remedial clinic.', 'Mr. Kojo Appiah'],
    ['grd_8', 'sch_kumasi_royal', 'stu_krs_01', 'cls_krs_shs1', 'Elective Physics', 'Term 1', '2026/2027', 84, 78, 79.8, 'A1', 'Excellent', 'Outstanding mechanics mastery.', 'Ms. Efua Sarpong'],
  ];
  for (const g of gradeSeed) {
    db.prepare(
      `INSERT INTO grades (id, school_id, student_id, class_id, subject, term, academic_year, class_score, exam_score, total_score, grade_letter, grade_remark, teacher_remark, recorded_by, version, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).run(...g, now);
  }

  // Weekly Parent Reports
  db.prepare(
    `INSERT INTO weekly_reports (id, school_id, student_id, week_label, channel, summary_text, attendance_rate, avg_score, fee_balance_ghs, delivery_status, created_at, sent_at)
     VALUES ('wr_1', 'sch_accra_ridge', 'stu_aks_01', 'Week 8 · Term 1', 'WhatsApp', 'Accra Ridge: Ama Osei (JHS 2A) — Attendance 100%, Avg 81.5% (BECE Grade 1-2), Fee Balance GHS 0.00. Keep it up!', 100, 81.5, 0, 'delivered', ?, ?)`,
  ).run(now, now);

  // P2 Timetable, Homework, Lesson Notes, Learning Resources
  const slots = [
    ['tt_1', 'sch_accra_ridge', 'cls_aks_jhs2', 'Monday', '08:00', '09:00', 'Core Mathematics', 'Mr. Kojo Appiah', 'JHS Block Rm 2'],
    ['tt_2', 'sch_accra_ridge', 'cls_aks_jhs2', 'Monday', '09:00', '10:00', 'Integrated Science', 'Ms. Sarah Quarshie', 'Science Lab'],
    ['tt_3', 'sch_accra_ridge', 'cls_aks_jhs2', 'Tuesday', '08:00', '09:00', 'English Language', 'Mr. Kojo Appiah', 'JHS Block Rm 2'],
    ['tt_4', 'sch_kumasi_royal', 'cls_krs_shs1', 'Monday', '07:30', '09:00', 'Elective Physics', 'Ms. Efua Sarpong', 'Physics Lab 1'],
  ];
  for (const sl of slots) {
    db.prepare(`INSERT INTO timetable_slots (id, school_id, class_id, day_of_week, start_time, end_time, subject, teacher_name, room) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...sl);
  }

  db.prepare(
    `INSERT INTO homework_assignments (id, school_id, class_id, subject, title, instructions, due_date, created_by, created_at)
     VALUES ('hw_1', 'sch_accra_ridge', 'cls_aks_jhs2', 'Core Mathematics', 'Linear Equations & Word Problems', 'Solve Exercise 4B numbers 1 to 10 in your exercise book. Show all working.', ?, 'Mr. Kojo Appiah', ?)`,
  ).run(today, now);

  db.prepare(
    `INSERT INTO lesson_notes (id, school_id, class_id, subject, week_number, strand, sub_strand, content, status, author_name, updated_at)
     VALUES ('ln_1', 'sch_accra_ridge', 'cls_aks_jhs2', 'Core Mathematics', 8, 'Algebra', 'Simultaneous Linear Equations', 'Objective: Learners solve 2-variable linear equations using elimination and substitution. Starter: Market price word problem in cedis.', 'approved', 'Mr. Kojo Appiah', ?)`,
  ).run(now);

  db.prepare(
    `INSERT INTO learning_resources (id, school_id, level, subject, title, summary, size_kb, offline_ready, content_markdown)
     VALUES ('res_1', 'sch_accra_ridge', 'JHS', 'Core Mathematics', 'BECE Algebraic Expressions Quick Sheet', 'Low-data 14KB offline summary covering factorization, linear equations, and past BECE worked examples.', 14, 1, '### Key Formulas\n1. Difference of two squares: a^2 - b^2 = (a - b)(a + b)\n2. Gradient of a line: m = (y2 - y1) / (x2 - x1)\n\n### Worked BECE Practice\nSolve 3x - 7 = 2x + 5 -> x = 12.')`,
  ).run();

  db.prepare(
    `INSERT INTO learning_resources (id, school_id, level, subject, title, summary, size_kb, offline_ready, content_markdown)
     VALUES ('res_2', 'sch_kumasi_royal', 'SHS', 'Elective Physics', 'WASSCE Projectile Motion Summary', 'Compact 18KB offline handout on range, maximum height, and time of flight.', 18, 1, '### Equations\n- Time of flight: T = 2u sin(theta) / g\n- Maximum height: H = u^2 sin^2(theta) / (2g)')`,
  ).run();

  // Library Books Catalog (GES & International)
  const librarySeed = [
    ['lib_aks_1', 'sch_accra_ridge', '978-1108437189', 'Cambridge IGCSE Mathematics Core & Extended', 'Karen Morrison & Nick Hamshaw', 'Textbook', 'International', 'JHS', 'Cambridge IGCSE Mathematics', 14, 13, 'INT-M1'],
    ['lib_aks_2', 'sch_accra_ridge', '978-9988642105', 'NaCCA Basic 8 Integrated Science Learner Book', 'GES Curriculum Panel', 'Textbook', 'GES', 'JHS', 'Integrated Science', 25, 25, 'GES-S2'],
    ['lib_aks_3', 'sch_accra_ridge', '978-0198390114', 'Oxford International Primary English Stage 5', 'Izabella Hearn', 'Textbook', 'International', 'Primary', 'English Language', 18, 18, 'INT-E1'],
    ['lib_aks_4', 'sch_accra_ridge', '978-9988551022', 'BECE Past Questions & Marking Schemes (2018-2025)', 'Aki-Ola Publications', 'Past Papers', 'GES', 'JHS', 'Core Mathematics', 20, 20, 'GES-P1'],
    ['lib_aks_5', 'sch_accra_ridge', '978-0385474542', 'Things Fall Apart (Literature Reader)', 'Chinua Achebe', 'Storybook', 'GES', 'JHS', 'English Language', 12, 12, 'LIT-A4'],
    ['lib_krs_1', 'sch_kumasi_royal', '978-9988802141', 'WASSCE Elective Physics Practicals & Theory', 'Dr. K. Boateng', 'Textbook', 'GES', 'SHS', 'Elective Physics', 30, 30, 'SHS-P1'],
  ];
  for (const b of librarySeed) {
    db.prepare(
      `INSERT INTO library_books (id, school_id, isbn, title, author, category, curriculum, level, subject, total_copies, available_copies, shelf_code, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(...b, now);
  }

  const dueSoon = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO library_loans (id, school_id, book_id, student_id, borrowed_at, due_date, returned_at, status, issued_by)
     VALUES ('loan_aks_1', 'sch_accra_ridge', 'lib_aks_1', 'stu_aks_03', ?, ?, NULL, 'borrowed', 'Mr. Kojo Appiah')`,
  ).run(today, dueSoon);

  // Sample real-time student restriction (Esi Mensah-Bonsu has GHS 1,750 unpaid balance)
  db.prepare(
    `INSERT INTO student_restrictions (id, school_id, student_id, category, reason, block_portal, block_grades, block_library, block_homework, is_active, restricted_by_id, restricted_by_name, restricted_by_role, created_at, updated_at, lifted_at)
     VALUES ('rst_aks_01', 'sch_accra_ridge', 'stu_aks_04', 'fees_arrears', 'Term 1 tuition balance GHS 1,750.00 outstanding. Settle via MoMo ref CDX-AKS-0104-T1 to restore report card & library access.', 0, 1, 1, 0, 1, 'usr_aks_bursar', 'Mr. Kwame Boateng', 'bursar', ?, ?, NULL)`,
  ).run(now, now);

  // Initial immutable audit log entries
  appendAuditLog(db, {
    schoolId: 'sch_accra_ridge',
    actorId: 'usr_aks_owner',
    actorName: 'Mrs. Akosua Mensah',
    actorRole: 'proprietor',
    action: 'school.initialized',
    entityType: 'school',
    entityId: 'sch_accra_ridge',
    details: {name: 'Accra Ridge Preparatory & JHS', gradingPreset: 'bece'},
  });

  appendAuditLog(db, {
    schoolId: 'sch_kumasi_royal',
    actorId: 'usr_krs_owner',
    actorName: 'Dr. Yaw Adu-Gyamfi',
    actorRole: 'proprietor',
    action: 'school.initialized',
    entityType: 'school',
    entityId: 'sch_kumasi_royal',
    details: {name: 'Kumasi Royal Senior High', gradingPreset: 'wassce'},
  });

  seedParentHubDemoData(db);
  seedProprietorHubDemoData(db);
  seedTeachersHubDemoData(db);
  seedBursaryHubDemoData(db);
  seedAdminHubDemoData(db);
}

export function seedAdminHubDemoData(db: Database.Database): void {
  const now = new Date().toISOString();

  const accraExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_accra_ridge'`).get();
  if (accraExists) {
    // 1. Multi-Campus Branches for Accra Ridge
    const branchCount = (db.prepare(`SELECT COUNT(*) as c FROM school_branches WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (branchCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO school_branches (id, school_id, code, name, campus_type, address, phone, head_user_id, capacity, is_primary, is_active, created_at)
         VALUES
         ('brn_aks_main', 'sch_accra_ridge', 'AKS-MAIN', 'Accra Ridge Main Campus (Osu/Ridge)', 'Main Campus', '14 Ridge Road, Accra Metropolitan', '0244112209', 'usr_aks_principal', 450, 1, 1, ?),
         ('brn_aks_annex', 'sch_accra_ridge', 'AKS-ANX', 'Cantonments Early Years & Primary Annex', 'Annex Campus', '8 Switchback Lane, Cantonments, Accra', '0244112208', 'usr_aks_admin', 240, 0, 1, ?)`,
      ).run(now, now);

      // Assign hierarchy reporting lines, designations, departments, permissions & branches to existing users
      const staffUpdates: Array<[string, string, string, string | null, string, string[]]> = [
        ['usr_aks_owner', 'Proprietor', 'Board & Governance', null, 'brn_aks_main', ['manage_staff_hr', 'approve_workflows', 'manage_automations']],
        ['usr_aks_principal', 'Head / Principal / Director', 'Executive Leadership', 'usr_aks_owner', 'brn_aks_main', ['manage_admissions', 'manage_staff_hr', 'approve_workflows', 'manage_facilities', 'manage_discipline', 'view_counsellor_notes', 'view_clinic_records', 'manage_exams', 'manage_curriculum']],
        ['usr_aks_admin', 'Administrator / IT Office', 'Administration & IT', 'usr_aks_principal', 'brn_aks_main', ['manage_admissions', 'manage_staff_hr', 'approve_workflows', 'manage_facilities', 'manage_discipline', 'manage_it_security', 'view_counsellor_notes', 'view_clinic_records', 'manage_transport_gate', 'manage_automations']],
        ['usr_aks_bursar', 'Accountant / Bursar', 'Accounts & Procurement', 'usr_aks_owner', 'brn_aks_main', ['approve_workflows']],
        ['usr_aks_teacher', 'Head of Department', 'STEM & Mathematics', 'usr_aks_principal', 'brn_aks_main', ['manage_exams', 'manage_curriculum']],
      ];
      for (const [uid, desig, dept, repTo, brId, perms] of staffUpdates) {
        db.prepare(
          `UPDATE users SET designation = ?, department = ?, reports_to_user_id = ?, branch_id = ?, permissions_json = ? WHERE id = ? AND COALESCE(designation, '') = ''`,
        ).run(desig, dept, repTo, brId, JSON.stringify(perms), uid);
      }

      db.prepare(`UPDATE classes SET branch_id = 'brn_aks_annex', capacity = 28 WHERE id IN ('cls_aks_kg2', 'cls_aks_p5') AND branch_id IS NULL`).run();
      db.prepare(`UPDATE classes SET branch_id = 'brn_aks_main', capacity = 36 WHERE id = 'cls_aks_jhs2' AND branch_id IS NULL`).run();
      db.prepare(`UPDATE students SET branch_id = 'brn_aks_annex' WHERE class_id IN ('cls_aks_kg2', 'cls_aks_p5') AND branch_id IS NULL`).run();
      db.prepare(`UPDATE students SET branch_id = 'brn_aks_main' WHERE class_id = 'cls_aks_jhs2' AND branch_id IS NULL`).run();
    }

    // 2. Admissions Applications (Draft, Interview Scheduled, Offered, Waitlisted)
    const admCount = (db.prepare(`SELECT COUNT(*) as c FROM admission_applications WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (admCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO admission_applications (
          id, school_id, branch_id, application_no, step_completed, status,
          first_name, last_name, gender, dob, previous_school, target_level, target_class_id,
          curriculum_preference, programme, guardian_name, guardian_phone, guardian_email, guardian_relationship,
          emergency_contact_name, emergency_contact_phone, medical_conditions, special_needs,
          documents_json, duplicate_warning, interview_date, interview_time, interview_venue,
          assessment_score, decision_note, offer_letter_issued_at, registration_fee_ghs, fee_payment_status,
          fee_payment_channel, fee_receipt_no, consent_photo, consent_data, consent_trips, consent_signature,
          created_at, updated_at
        ) VALUES
        ('adm_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'ADM-AKS-2026-014', 4, 'interview_scheduled',
         'Nana Kwame', 'Boadi', 'M', '2013-05-11', 'St. Theresa Roman School', 'JHS', 'cls_aks_jhs2',
         'GES', '', 'Mrs. Akua Boadi', '0244881122', 'akua.boadi@gmail.com', 'Mother',
         'Mr. Yaw Boadi', '0209113344', 'None declared', 'None',
         ?, '', ?, '10:00', 'Admissions Office · Ridge Main',
         NULL, 'Birth certificate & JHS 1 transcript verified.', NULL, 200, 'paid',
         'MTN MoMo', 'RCP-ADM-9014', 1, 1, 1, 'Akua Boadi (Digital)', ?, ?),
        ('adm_aks_2', 'sch_accra_ridge', 'brn_aks_annex', 'ADM-AKS-2026-015', 4, 'offered',
         'Sena', 'Klu', 'F', '2016-09-22', 'Morning Star Montessori', 'Primary', 'cls_aks_p5',
         'International', '', 'Dr. Selorm Klu', '0554223311', 'selorm.klu@yahoo.com', 'Father',
         'Mrs. Eyram Klu', '0243118899', 'Mild peanut allergy (EpiPen in clinic)', 'Dietary allergy plan',
         ?, '', ?, '09:00', 'Cantonments Annex Panel Rm',
         84, 'Passed Cambridge Stage 5 Mathematics & English readiness assessment.', ?, 200, 'paid',
         'Bank Transfer', 'RCP-ADM-9015', 1, 1, 1, 'Dr. Selorm Klu', ?, ?),
        ('adm_aks_3', 'sch_accra_ridge', 'brn_aks_annex', 'ADM-AKS-2026-016', 2, 'draft',
         'Kwadwo', 'Baah', 'M', '2020-03-14', 'Home Care', 'KG', 'cls_aks_kg2',
         'International', '', 'Madam Afia Baah', '0277665544', 'afia.baah@gmail.com', 'Mother',
         'Mr. Kwesi Baah', '0241009988', 'None', 'None',
         ?, '', '', '', '',
         NULL, 'Saved draft at step 2 awaiting passport photo upload.', NULL, 150, 'unpaid',
         '', '', 0, 1, 0, '', ?, ?)`,
      ).run(
        JSON.stringify({birthCert: 'Verified', idCard: 'Verified', previousResults: 'Verified', passportPhoto: 'Uploaded'}),
        isoDateOffset(3),
        now,
        now,
        JSON.stringify({birthCert: 'Verified', idCard: 'Verified', previousResults: 'Verified', passportPhoto: 'Uploaded'}),
        isoDateOffset(-3),
        isoDateOffset(-1),
        now,
        now,
        JSON.stringify({birthCert: 'Uploaded', idCard: 'Pending', previousResults: 'N/A', passportPhoto: 'Pending'}),
        now,
        now,
      );
    }

    // 3. Facilities & Assets + Maintenance Work Orders
    const facCount = (db.prepare(`SELECT COUNT(*) as c FROM facility_assets WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (facCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO facility_assets (id, school_id, branch_id, asset_code, name, asset_type, location, capacity, condition_status, assigned_to, serial_or_tag, last_inspection_date, updated_at)
         VALUES
         ('ast_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'RM-JHS2A', 'JHS Block Room 2 (Smart Classroom)', 'Room', 'Main Campus Ground Floor', 38, 'operational', 'Mr. Kojo Appiah', 'BLDG-A-102', ?, ?),
         ('ast_aks_2', 'sch_accra_ridge', 'brn_aks_main', 'LAB-ICT1', 'ICT & Robotics Lab 1 (32 Workstations)', 'Lab', 'Main Campus Block B', 32, 'operational', 'Mr. Daniel Osei-Mensah', 'LAB-ICT-001', ?, ?),
         ('ast_aks_3', 'sch_accra_ridge', 'brn_aks_main', 'LAB-SCI1', 'Integrated Science Practical Lab', 'Lab', 'Main Campus Block B', 30, 'maintenance_due', 'Ms. Sarah Quarshie', 'LAB-SCI-001', ?, ?),
         ('ast_aks_4', 'sch_accra_ridge', 'brn_aks_annex', 'BUS-GR04', 'Coaster School Bus 04 (Airport–Cantonments)', 'Vehicle', 'Cantonments Transport Bay', 33, 'operational', 'Driver Kwesi Badu', 'GR-4482-24', ?, ?)`,
      ).run(isoDateOffset(-15), now, isoDateOffset(-7), now, isoDateOffset(-45), now, isoDateOffset(-5), now);

      db.prepare(
        `INSERT OR IGNORE INTO maintenance_work_orders (id, school_id, branch_id, asset_id, asset_name, title, priority, reported_by, assigned_technician, status, estimated_cost_ghs, resolution_note, created_at)
         VALUES
         ('wo_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'ast_aks_3', 'Integrated Science Practical Lab', 'Replace 2 faulty fume hood exhaust switches & water tap valve', 'high', 'Ms. Sarah Quarshie', 'SunGrid Facilities Team', 'in_progress', 680, 'Parts ordered from Makola Hardware.', ?),
         ('wo_aks_2', 'sch_accra_ridge', 'brn_aks_main', 'ast_aks_2', 'ICT & Robotics Lab 1 (32 Workstations)', 'UPS battery check on Switch Rack 2', 'medium', 'Mr. Daniel Osei-Mensah', 'IT Support Desk', 'open', 450, '', ?)`,
      ).run(now, now);
    }

    // 4. Unified Inbox, Approvals & Discipline Log
    const msgCount = (db.prepare(`SELECT COUNT(*) as c FROM admin_unified_messages WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (msgCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO admin_unified_messages (id, school_id, branch_id, channel, recipient_group, recipient_name, recipient_contact, template_name, subject, body, status, sender_name, created_at)
         VALUES
         ('umsg_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'WhatsApp', 'Parents · JHS 2A', 'Madam Abena Osei', '0208112203', 'Term Open Day Reminder', 'Parent-Teacher Open Day Confirmation', 'Dear Madam Abena, your JHS 2A & Basic 5 conference slots are confirmed for Friday at 9:00 AM.', 'delivered', 'Mr. Daniel Osei-Mensah', ?),
         ('umsg_aks_2', 'sch_accra_ridge', 'brn_aks_main', 'Email', 'All Teaching Staff', 'Academic Staff Group', 'staff@accraridge.edu.gh', 'Exam Mark Window Notice', 'Mid-Term Mark Entry Deadline', 'Please finalize continuous assessment marks before Friday 4:00 PM for HOD moderation.', 'sent', 'Mr. Samuel K. Boateng', ?)`,
      ).run(isoDateOffset(-1) + 'T10:30:00.000Z', now);
    }

    const wfCount = (db.prepare(`SELECT COUNT(*) as c FROM admin_approval_workflows WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (wfCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO admin_approval_workflows (id, school_id, branch_id, request_type, title, requester_id, requester_name, requester_role, department, summary, amount_ghs, route_chain_json, current_step, status, created_at)
         VALUES
         ('wf_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'certificate', 'Official Transfer & BECE Character Testimonial — Kwabena Asante', 'usr_aks_teacher', 'Mr. Kojo Appiah', 'teacher', 'JHS 2A', 'Requested embossed character certificate for inter-school STEM scholarship.', 0, '["Admin / IT Office","Head / Principal"]', 'Head / Principal', 'pending', ?),
         ('wf_aks_2', 'sch_accra_ridge', 'brn_aks_annex', 'purchase', 'Cantonments Annex Interactive Projector Bulb Replacement', 'usr_aks_admin', 'Mr. Daniel Osei-Mensah', 'school_admin', 'Facilities & IT', 'Urgent replacement bulb for Basic 5 Gold smart board.', 1250, '["Head / Principal","Bursar","Proprietor"]', 'Head / Principal', 'in_review', ?)`,
      ).run(now, now);
    }

    const discCount = (db.prepare(`SELECT COUNT(*) as c FROM discipline_incidents WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (discCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO discipline_incidents (id, school_id, branch_id, student_id, category, severity, title, description, action_taken, escalated_to, parent_notified, parent_notified_at, status, recorded_by, incident_date, created_at)
         VALUES
         ('disc_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'stu_aks_05', 'Attendance', 'minor', 'Repeated Morning Assembly Lateness (3x in 2 weeks)', 'Arrived after 7:50 AM on three occasions without gate note.', 'Counsellor check-in scheduled; parent reminded via Parent Hub.', 'Class / Form Teacher', 1, ?, 'under_review', 'Mr. Kojo Appiah', ?, ?)`,
      ).run(isoDateOffset(-1), isoDateOffset(-1), now);
    }

    // 5. Staff HR Profiles, Vacancies, Candidates & Appraisals
    const hrCount = (db.prepare(`SELECT COUNT(*) as c FROM staff_hr_profiles WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (hrCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO staff_hr_profiles (id, school_id, user_id, employee_code, qualifications, contract_type, contract_start_date, contract_end_date, certifications_json, onboarding_json, offboarding_json, annual_leave_balance, last_check_in_at, last_check_in_method, last_check_in_geo, updated_at)
         VALUES
         ('hr_aks_1', 'sch_accra_ridge', 'usr_aks_teacher', 'EMP-AKS-012', 'B.Ed Mathematics (UCC), NTC Licensed Teacher', 'Full-Time', '2022-09-01', '', ?, ?, ?, 16, ?, 'QR Gate Badge', 'Accra Ridge Main Gate (5.5600, -0.1870)', ?),
         ('hr_aks_2', 'sch_accra_ridge', 'usr_aks_admin', 'EMP-AKS-004', 'BSc Information Technology (UG), Certified Data Protection Officer', 'Full-Time', '2021-01-10', '', ?, ?, ?, 18, ?, 'Biometric / Office Console', 'Main Campus Admin Block', ?),
         ('hr_aks_3', 'sch_accra_ridge', 'usr_aks_principal', 'EMP-AKS-002', 'M.Ed Educational Leadership (UEW), GES Principal Certificate', 'Full-Time', '2020-08-15', '', ?, ?, ?, 20, ?, 'QR Gate Badge', 'Accra Ridge Main Gate', ?)`,
      ).run(
        JSON.stringify([{name: 'NTC Teaching License', issuer: 'National Teaching Council', expiryDate: isoDateOffset(25)}, {name: 'First Aid & Child Safeguarding', issuer: 'Ghana Red Cross', expiryDate: isoDateOffset(190)}]),
        JSON.stringify([{label: 'NTC Certificate Verified', completed: true}, {label: 'Safeguarding & Act 843 NDA Signed', completed: true}, {label: 'Staff Laptop & Portal Issued', completed: true}]),
        JSON.stringify([{label: 'Exit Interview Completed', completed: false}, {label: 'Return Devices & Keys', completed: false}]),
        now,
        now,
        JSON.stringify([{name: 'Act 843 Data Privacy Practitioner', issuer: 'Data Protection Commission GH', expiryDate: isoDateOffset(140)}]),
        JSON.stringify([{label: 'Admin Credentials & 2FA Enrolled', completed: true}, {label: 'SSNIT & TIN Verified', completed: true}]),
        JSON.stringify([{label: 'Revoke SysAdmin Keys', completed: false}]),
        now,
        now,
        JSON.stringify([{name: 'GES Leadership Accreditation', issuer: 'Ministry of Education', expiryDate: isoDateOffset(365)}]),
        JSON.stringify([{label: 'Board Mandate Signed', completed: true}]),
        JSON.stringify([{label: 'Handover Board Docket', completed: false}]),
        now,
        now,
      );

      db.prepare(
        `INSERT OR IGNORE INTO recruitment_vacancies (id, school_id, branch_id, title, department, designation, employment_type, status, closing_date, created_at)
         VALUES
         ('vac_aks_1', 'sch_accra_ridge', 'brn_aks_annex', 'Cambridge Primary Science & STEM Educator', 'Primary Academics', 'Teacher / Lecturer', 'Full-Time', 'interviewing', ?, ?),
         ('vac_aks_2', 'sch_accra_ridge', 'brn_aks_main', 'Registered School Nurse (Day Clinic)', 'Learner Health & Welfare', 'School Nurse / Health Officer', 'Full-Time', 'open', ?, ?)`,
      ).run(isoDateOffset(14), now, isoDateOffset(21), now);

      db.prepare(
        `INSERT OR IGNORE INTO recruitment_candidates (id, school_id, vacancy_id, candidate_name, email, phone, qualification_summary, interview_score, stage, notes, created_at)
         VALUES
         ('cand_aks_1', 'sch_accra_ridge', 'vac_aks_1', 'Ms. Beatrice Owusu-Bempah', 'beatrice.ob@gmail.com', '0245889911', 'B.Ed Science Education (KNUST), 4 yrs Cambridge Primary experience', 88, 'interviewed', 'Strong micro-teaching demo lesson.', ?),
         ('cand_aks_2', 'sch_accra_ridge', 'vac_aks_2', 'Nurse Priscilla Tettey', 'ptettey.rn@gmail.com', '0504332211', 'BSc Nursing (UG), NMC Ghana PIN Active, Paediatric First Aid', NULL, 'shortlisted', 'Invited for panel interview next Tuesday.', ?)`,
      ).run(now, now);

      db.prepare(
        `INSERT OR IGNORE INTO staff_appraisals (id, school_id, staff_user_id, review_period, goals_summary, observation_notes, feedback_360_summary, overall_score, rating, reviewer_name, reviewed_at)
         VALUES
         ('apr_aks_1', 'sch_accra_ridge', 'usr_aks_teacher', 'Term 1 · 2026/2027', 'Lift JHS 2A Core Maths pass rate above 90% and lead Robotics Makers Club.', 'Observed active problem-solving and crisp differentiation for mixed-ability learners.', 'Parents praise weekly responsiveness; HOD notes timely mark submission.', 91, 'Outstanding', 'Mr. Samuel K. Boateng', ?)`,
      ).run(now);
    }

    // 6. Specialist Desks (Exams, Curriculum, Front Office, IT Tickets, Counsellor, Nurse, Transport/Security)
    const examCount = (db.prepare(`SELECT COUNT(*) as c FROM exam_timetable_entries WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (examCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO exam_timetable_entries (id, school_id, branch_id, class_id, subject, exam_date, start_time, end_time, hall_name, invigilator_name, mark_entry_status, created_at)
         VALUES
         ('exm_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'cls_aks_jhs2', 'Core Mathematics (BECE Mock)', ?, '08:30', '10:30', 'Main Assembly Hall', 'Mr. Kojo Appiah', 'open', ?),
         ('exm_aks_2', 'sch_accra_ridge', 'brn_aks_annex', 'cls_aks_p5', 'Cambridge Stage 5 Mathematics', ?, '09:00', '10:15', 'Cantonments Annex Rm 5', 'Ms. Sarah Quarshie', 'moderated', ?)`,
      ).run(isoDateOffset(28), now, isoDateOffset(29), now);

      db.prepare(
        `INSERT OR IGNORE INTO curriculum_map_entries (id, school_id, level, curriculum, subject, standard_code, strand_title, term_label, pacing_weeks, coverage_status, coordinator_note)
         VALUES
         ('cur_aks_1', 'sch_accra_ridge', 'JHS', 'GES', 'Core Mathematics', 'NaCCA-B8.2.1', 'Algebraic Expressions & Simultaneous Equations', 'Term 1', 'Weeks 5–8', 'completed', 'Aligned with BECE Paper 2 rubric.'),
         ('cur_aks_2', 'sch_accra_ridge', 'Primary', 'International', 'Integrated Science', 'CAIE-5Bp.02', 'Plant Reproduction & Photosynthesis Investigation', 'Term 1', 'Weeks 7–10', 'in_progress', 'Lab apparatus checked with store keeper.')`,
      ).run();

      db.prepare(
        `INSERT OR IGNORE INTO front_office_visitors (id, school_id, branch_id, visitor_name, phone, organization, purpose, host_staff_name, badge_number, check_in_at, status)
         VALUES ('vis_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'Inspector Emmanuel K. Dapaah', '0244601122', 'GES Accra Metro Directorate', 'Term 1 Routine Quality & Safeguarding Inspection', 'Mr. Samuel K. Boateng', 'VST-014', ?, 'on_site')`,
      ).run(now);

      db.prepare(
        `INSERT OR IGNORE INTO front_office_enquiries (id, school_id, branch_id, entry_type, contact_name, contact_channel, subject, summary, status, recorded_by, created_at)
         VALUES
         ('enq_aks_1', 'sch_accra_ridge', 'brn_aks_annex', 'enquiry', 'Mrs. Akosua Bempong', 'Phone Call', 'Basic 3 Transfer Inquiry for Term 2', 'Requested tuition schedule & assessment date; emailed prospectus.', 'open', 'Front Office Desk', ?),
         ('enq_aks_2', 'sch_accra_ridge', 'brn_aks_main', 'minutes', 'Leadership Weekly Ops Meeting', 'Internal Minutes', 'Monday Morning Ops & Gate Security Review', 'Agreed to expand Cantonments bus pick-up window by 10 mins.', 'archived', 'Mr. Daniel Osei-Mensah', ?)`,
      ).run(now, now);

      db.prepare(
        `INSERT OR IGNORE INTO it_helpdesk_tickets (id, school_id, branch_id, ticket_no, category, priority, subject, description, requester_name, assigned_to, status, created_at)
         VALUES
         ('it_aks_1', 'sch_accra_ridge', 'brn_aks_main', 'TKT-1042', 'Network', 'high', 'JHS Block Wi-Fi Access Point Intermittent', 'Teachers on 2nd floor experienced brief disconnects during attendance sync.', 'Mr. Kojo Appiah', 'Mr. Daniel Osei-Mensah', 'in_progress', ?),
         ('it_aks_2', 'sch_accra_ridge', 'brn_aks_annex', 'TKT-1043', 'Portal Access', 'medium', 'Reset Parent Portal 2FA Recovery Code', 'Guardian changed phone handset and requested fresh backup code.', 'Madam Abena Osei', 'IT Support Desk', 'open', ?)`,
      ).run(now, now);

      db.prepare(
        `INSERT OR IGNORE INTO counsellor_case_notes (id, school_id, student_id, case_category, risk_level, summary, referral_to, next_check_in_date, counsellor_name, created_at)
         VALUES ('cns_aks_1', 'sch_accra_ridge', 'stu_aks_05', 'Academic Stress', 'moderate', 'Learner feeling anxious ahead of BECE algebra clinic; paired with peer study buddy and morning routine check-in.', 'Class / Form Teacher & Parent', ?, 'Counsellor Grace Mensah', ?)`,
      ).run(isoDateOffset(6), now);

      db.prepare(
        `INSERT OR IGNORE INTO nurse_clinic_visits (id, school_id, branch_id, student_id, visit_date, symptoms, allergy_alert, vaccination_note, treatment_given, parent_notified, nurse_name, created_at)
         VALUES ('nrs_aks_1', 'sch_accra_ridge', 'brn_aks_annex', 'stu_aks_02', ?, 'Mild playground scrape on left knee', 'No known drug allergies', 'Routine immunizations up to date', 'Cleaned with antiseptic, dressed with sterile gauze; rested 15 mins.', 1, 'Nurse Mabel Ofori', ?)`,
      ).run(isoDateOffset(-1), now);

      db.prepare(
        `INSERT OR IGNORE INTO transport_gate_logs (id, school_id, branch_id, log_type, route_or_gate_name, vehicle_or_badge, driver_or_officer, students_count, status, notes, logged_at)
         VALUES
         ('trn_aks_1', 'sch_accra_ridge', 'brn_aks_annex', 'bus_route', 'Route A · East Legon -> Cantonments -> Ridge', 'BUS-GR-4482-24', 'Driver Kwesi Badu', 26, 'completed', 'Morning arrival 7:28 AM; all 26 pupils checked off.', ?),
         ('trn_aks_2', 'sch_accra_ridge', 'brn_aks_main', 'gate_security', 'Main Pedestrian & Visitor Gate', 'GATE-LOG-AM', 'Officer Ibrahim Moro', 0, 'on_schedule', 'Morning gate secured at 7:45 AM; 1 GES visitor badged.', ?)`,
      ).run(now, now);
    }

    // 7. Automation Engine Rules & Security Privacy Policy
    const autoCount = (db.prepare(`SELECT COUNT(*) as c FROM automation_rules WHERE school_id = 'sch_accra_ridge'`).get() as {c: number}).c;
    if (autoCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO automation_rules (id, school_id, name, trigger_event, condition_summary, action_type, target_channel_or_role, is_enabled, trigger_count, last_triggered_at, last_result)
         VALUES
         ('auto_aks_1', 'sch_accra_ridge', 'Overdue Tuition -> Auto Reminder & Account Flag', 'fee_overdue', 'Invoice overdue > 14 days with balance > GHS 0', 'send_reminder', 'Parent Hub + Bursar', 1, 2, ?, 'Flagged 2 overdue accounts for parent reminder'),
         ('auto_aks_2', 'sch_accra_ridge', 'Low Attendance Watch -> Counsellor & Parent Alert', 'attendance_low', 'Learner attendance falls below 80% over recent sessions', 'notify_role', 'Guidance Counsellor & Parent', 1, 1, ?, 'Notified Welfare Desk on attendance dip'),
         ('auto_aks_3', 'sch_accra_ridge', 'Expiring Staff License -> HR Alert (30 Days)', 'cert_expiring', 'NTC / First Aid certification expires within 30 days', 'create_task', 'Admin / HR Desk', 1, 1, ?, 'Queued renewal reminder for EMP-AKS-012'),
         ('auto_aks_4', 'sch_accra_ridge', 'Low Inventory Stock -> Store Reorder Trigger', 'low_stock', 'Item quantity on hand <= reorder threshold', 'notify_role', 'Procurement / Store Keeper', 1, 1, ?, 'Verified Double-A A4 paper low stock trigger')`,
      ).run(isoDateOffset(-1), isoDateOffset(-2), isoDateOffset(-1), isoDateOffset(-1));

      db.prepare(
        `INSERT OR IGNORE INTO school_security_policies (school_id, require_2fa_for_staff, sso_provider, data_retention_months, act_843_dpo_name, lms_plugins_json, preferred_language, high_contrast_default, last_backup_at, open_api_webhooks_count)
         VALUES ('sch_accra_ridge', 1, 'Google Workspace', 84, 'Mr. Daniel Osei-Mensah (Admin / IT)', '["Attendance Sync","MTN MoMo & Bank Recon","Live Video Rooms","Google Workspace SSO"]', 'English', 0, ?, 2)`,
      ).run(isoDateOffset(-1));
    }
  }

  // Seed basic branch & security policy for Kumasi Royal as well
  const kumasiExists = db.prepare(`SELECT 1 FROM schools WHERE id = 'sch_kumasi_royal'`).get();
  if (kumasiExists) {
    const krsBranchCount = (db.prepare(`SELECT COUNT(*) as c FROM school_branches WHERE school_id = 'sch_kumasi_royal'`).get() as {c: number}).c;
    if (krsBranchCount === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO school_branches (id, school_id, code, name, campus_type, address, phone, head_user_id, capacity, is_primary, is_active, created_at)
         VALUES
         ('brn_krs_main', 'sch_kumasi_royal', 'KRS-MAIN', 'Adum Academic Campus', 'Main Campus', 'Adum Ridge, Kumasi', '0244998809', 'usr_krs_principal', 600, 1, 1, ?),
         ('brn_krs_board', 'sch_kumasi_royal', 'KRS-BRD', 'Science & Boarding Wing', 'Boarding Campus', 'Nhyiaeso Estate, Kumasi', '0244998808', 'usr_krs_admin', 420, 0, 1, ?)`,
      ).run(now, now);

      db.prepare(`UPDATE users SET designation = 'Proprietor', department = 'Board & Governance', branch_id = 'brn_krs_main' WHERE id = 'usr_krs_owner' AND COALESCE(designation, '') = ''`).run();
      db.prepare(`UPDATE users SET designation = 'Head / Principal / Director', department = 'Executive Leadership', reports_to_user_id = 'usr_krs_owner', branch_id = 'brn_krs_main' WHERE id = 'usr_krs_principal' AND COALESCE(designation, '') = ''`).run();
      db.prepare(`UPDATE users SET designation = 'Administrator / IT Office', department = 'Administration & IT', reports_to_user_id = 'usr_krs_principal', branch_id = 'brn_krs_board' WHERE id = 'usr_krs_admin' AND COALESCE(designation, '') = ''`).run();
      db.prepare(`UPDATE users SET designation = 'Accountant / Bursar', department = 'Accounts & Procurement', reports_to_user_id = 'usr_krs_owner', branch_id = 'brn_krs_main' WHERE id = 'usr_krs_bursar' AND COALESCE(designation, '') = ''`).run();
      db.prepare(`UPDATE users SET designation = 'Teacher / Lecturer', department = 'Elective Science', reports_to_user_id = 'usr_krs_principal', branch_id = 'brn_krs_main' WHERE id = 'usr_krs_teacher' AND COALESCE(designation, '') = ''`).run();
      db.prepare(`UPDATE classes SET branch_id = 'brn_krs_main', capacity = 40 WHERE school_id = 'sch_kumasi_royal' AND branch_id IS NULL`).run();
      db.prepare(`UPDATE students SET branch_id = 'brn_krs_main' WHERE school_id = 'sch_kumasi_royal' AND branch_id IS NULL`).run();
    }

    db.prepare(
      `INSERT OR IGNORE INTO school_security_policies (school_id, require_2fa_for_staff, sso_provider, data_retention_months, act_843_dpo_name, lms_plugins_json, preferred_language, high_contrast_default, last_backup_at, open_api_webhooks_count)
       VALUES ('sch_kumasi_royal', 1, 'None', 84, 'Mr. Kwabena Boateng (Admin / IT)', '["WASSCE Mark Moderation","Telecel Cash Recon","Boarding Gate Logs"]', 'English', 0, ?, 1)`,
    ).run(isoDateOffset(-2));
  }
}
