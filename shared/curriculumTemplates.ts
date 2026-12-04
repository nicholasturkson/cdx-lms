import type {
  ClassCurriculum,
  GradingPreset,
  SchoolLevel,
  TeacherAssessmentType,
} from './types';

export type CurriculumFrameworkId =
  | 'ges_nacca_primary'
  | 'ges_ccp_bece'
  | 'ges_shs_wassce'
  | 'cambridge_international'
  | 'british_national'
  | 'ib_continuum'
  | 'american_common_core'
  | 'tvet_ctvet_cbt';

export interface CurriculumLessonSectionDef {
  key: string;
  label: string;
  durationHint: string;
  placeholder: string;
  required: boolean;
  helperText: string;
}

export interface CurriculumAssessmentOptionDef {
  value: TeacherAssessmentType;
  subtype: string;
  label: string;
  bucket: 'A' | 'B';
  defaultMaxScore: number;
  defaultWeightPct: number;
  guidance: string;
}

export interface CurriculumProgrammeDef {
  id: string;
  label: string;
  shortLabel: string;
  category: 'SHS Programme' | 'CTVET Trade' | 'Subject Group' | 'Academic Pathway';
  description: string;
  coreSubjects: string[];
  electiveSubjects: string[];
}

export interface CurriculumClassLevelDef {
  id: string;
  label: string;
  stageGroup: string;
  schoolLevel: SchoolLevel;
  defaultClassName: string;
  equivalentSpan: string;
  defaultSubjects: string[];
  programmeSelectorLabel?: string;
  programmeStructureRule?: string;
  programmes?: CurriculumProgrammeDef[];
}

export interface CurriculumTemplateDefinition {
  id: CurriculumFrameworkId;
  name: string;
  shortName: string;
  authority: string;
  classCurriculum: ClassCurriculum;
  gradingPreset: Exclude<GradingPreset, 'custom'>;
  applicableLevels: string;
  lessonPlanStructureSummary: string;
  syllabusCodeLabel: string;
  syllabusCodeExample: string;
  strandLabel: string;
  strandPlaceholder: string;
  subStrandLabel: string;
  subStrandPlaceholder: string;
  objectivesLabel: string;
  objectivesPlaceholder: string;
  materialsLabel: string;
  materialsPlaceholder: string;
  assessmentLabel: string;
  assessmentPlaceholder: string;
  sections: CurriculumLessonSectionDef[];
  guideChecklist: string[];
  classCatalog?: CurriculumClassLevelDef[];
  starterDefaults: {
    syllabusCode: string;
    strand: string;
    subStrand: string;
    objectives: string;
    materials: string;
    assessmentPlan: string;
    sectionValues: Record<string, string>;
  };
  assessmentRule: {
    summary: string;
    bucketALabel: string;
    bucketAWeightPct: number;
    bucketAMaxDisplay: number;
    bucketBLabel: string;
    bucketBWeightPct: number;
    bucketBMaxDisplay: number;
    practicalMapsToBucketAOnly: boolean;
    requireBucketAPassFloorPct: number | null;
    calculationFormulaText: string;
    scaleReference: string;
    options: CurriculumAssessmentOptionDef[];
  };
}

export const CURRICULUM_FRAMEWORKS: CurriculumTemplateDefinition[] = [
  {
    id: 'ges_nacca_primary',
    name: 'Ghana NaCCA Standards-Based (KG & Primary B1–B6)',
    shortName: 'NaCCA KG / Primary',
    authority: 'NaCCA / Ministry of Education Ghana (Current Standards-Based)',
    classCurriculum: 'GES',
    gradingPreset: 'nacca',
    applicableLevels: 'KG 1–2 & Primary B1–B6',
    lessonPlanStructureSummary:
      '3-Phase NaCCA Lesson Plan: Phase 1 Starter (Preparing the Brain) → Phase 2 Main (New Learning & SBA) → Phase 3 Plenary & Reflections',
    syllabusCodeLabel: 'Content Standard & Indicator Code',
    syllabusCodeExample: 'B5.1.2.1 / B5.1.2.1.1',
    strandLabel: 'NaCCA Strand',
    strandPlaceholder: 'e.g. Number / Reading & Comprehension',
    subStrandLabel: 'Sub-Strand',
    subStrandPlaceholder: 'e.g. Fractions & Decimal Equivalence',
    objectivesLabel: 'Performance Indicator (Learners will be able to...)',
    objectivesPlaceholder: 'B5.1.2.1.1: Compare and order unit fractions using concrete manipulatives.',
    materialsLabel: 'Teaching & Learning Resources (T.L.R.s)',
    materialsPlaceholder: 'Fraction strips, counters, Cuisenaire rods, NaCCA workbook',
    assessmentLabel: 'SBA / Formative Assessment Strategy',
    assessmentPlaceholder: 'Think-Pair-Share oral checks + 5-item differentiated worksheet',
    sections: [
      {
        key: 'core_competencies',
        label: 'Core Competencies & Cross-Cutting Values',
        durationHint: 'NaCCA Tag',
        placeholder: 'e.g. Critical Thinking & Problem Solving (CP), Communication & Collaboration (CC), Digital Literacy (DL)',
        required: true,
        helperText: 'Tag the specific NaCCA competencies developed during the lesson.',
      },
      {
        key: 'phase_1_starter',
        label: 'Phase 1: Starter (Preparing the Brain)',
        durationHint: '10 mins',
        placeholder: 'Engage learners with a mental math chant, picture prompt, or RPK recall activity...',
        required: true,
        helperText: 'Brief mental warm-up connecting Relevant Previous Knowledge (RPK) to today’s indicator.',
      },
      {
        key: 'phase_2_main',
        label: 'Phase 2: Main (New Learning & Differentiated Tasks)',
        durationHint: '35 mins',
        placeholder: 'Demonstrate with T.L.R.s, guide small-group exploration, and provide tiered practice (Support / Core / Challenge)...',
        required: true,
        helperText: 'Learner-centered modeling, group tasks, and differentiated classroom SBA checkpoints.',
      },
      {
        key: 'phase_3_plenary',
        label: 'Phase 3: Plenary / Reflections & Homework Link',
        durationHint: '15 mins',
        placeholder: 'Summarize key concept, gather learner reflection ("What I learned today"), and assign SBA take-home task...',
        required: true,
        helperText: 'Consolidate understanding and capture quick formative check before dismissal.',
      },
    ],
    guideChecklist: [
      'Align Content Standard (B1–B6) and Performance Indicator codes directly to the current NaCCA Subject Curriculum.',
      'Include explicit Core Competencies (CP, CC, DL, CI, CG, PL) and concrete T.L.R.s.',
      'Follow the 3-Phase NaCCA timing: Starter (10m) → Main Learning & SBA (35m) → Plenary/Reflection (15m).',
    ],
    starterDefaults: {
      syllabusCode: 'B5.1.3.1.1',
      strand: 'Number',
      subStrand: 'Equivalent Fractions',
      objectives: 'Identify and generate equivalent fractions using fraction walls and number lines.',
      materials: 'Cardboard fraction strips, coloured markers, laminated number lines',
      assessmentPlan: 'Peer-checked 4-item exit card + group fraction matching task (SBA)',
      sectionValues: {
        core_competencies: 'Critical Thinking & Problem Solving (CP), Communication & Collaboration (CC), Personal Development (PL)',
        phase_1_starter: '5-minute mental warm-up: Fold A4 paper into halves and quarters; ask learners to name shaded equal parts.',
        phase_2_main: 'Model 1/2 = 2/4 = 4/8 on the board using fraction strips. Put learners in mixed-ability groups of 4 to discover 3 equivalent pairs and justify why numerator and denominator scale equally.',
        phase_3_plenary: 'Each group presents one discovery. Learners complete a 3-question exit ticket and take home 4 workbook practice items.',
      },
    },
    assessmentRule: {
      summary: '50% School-Based Assessment (SBA / Classwork / Projects / Quizzes) + 50% End-of-Term Examination',
      bucketALabel: 'SBA Classwork & Projects',
      bucketAWeightPct: 50,
      bucketAMaxDisplay: 50,
      bucketBLabel: 'End-of-Term Assessment',
      bucketBWeightPct: 50,
      bucketBMaxDisplay: 50,
      practicalMapsToBucketAOnly: false,
      requireBucketAPassFloorPct: null,
      calculationFormulaText: 'SBA scaled to /50 (50%) + End-of-Term Exam scaled to /50 (50%) = Total /100 -> NaCCA HP/P/AP/D/E',
      scaleReference: 'HP (80–100) · P (68–79) · AP (54–67) · D (40–53) · E (<40)',
      options: [
        {
          value: 'assignment',
          subtype: 'NaCCA SBA Class Exercise',
          label: 'SBA Class Exercise / Worksheet (50% SBA Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 30,
          guidance: 'Feeds the 50% Continuous SBA bucket (scaled to /50).',
        },
        {
          value: 'practical',
          subtype: 'NaCCA Group Project / Portfolio',
          label: 'Group Project / Manipulative Task (50% SBA Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 40,
          guidance: 'Hands-on classroom project feeding the 50% SBA bucket.',
        },
        {
          value: 'quiz',
          subtype: 'NaCCA Mid-Term Checkpoint',
          label: 'Mid-Term SBA Quiz (50% SBA Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 30,
          guidance: 'Short proficiency quiz feeding the 50% SBA bucket.',
        },
        {
          value: 'exam',
          subtype: 'NaCCA End-of-Term Assessment',
          label: 'End-of-Term Assessment (50% Exam Bucket)',
          bucket: 'B',
          defaultMaxScore: 50,
          defaultWeightPct: 100,
          guidance: 'Scaled out of 50 to combine with 50-mark SBA.',
        },
      ],
    },
  },
  {
    id: 'ges_ccp_bece',
    name: 'Ghana GES Common Core Programme / BECE (JHS B7–B9)',
    shortName: 'GES CCP / BECE (JHS)',
    authority: 'NaCCA / GES Common Core Programme & WAEC BECE',
    classCurriculum: 'GES',
    gradingPreset: 'bece',
    applicableLevels: 'JHS 1–3 (Basic 7 – Basic 9)',
    lessonPlanStructureSummary:
      '3-Phase CCP Lesson Plan: Phase 1 Starter → Phase 2 Main Learning & Exemplar Activities → Phase 3 Plenary & BECE Practice',
    syllabusCodeLabel: 'CCP Content Standard & Exemplar Code',
    syllabusCodeExample: 'B8.2.1.1 / B8.2.1.1.2',
    strandLabel: 'CCP Strand',
    strandPlaceholder: 'e.g. Algebra & Relations / Physical Science',
    subStrandLabel: 'Sub-Strand',
    subStrandPlaceholder: 'e.g. Linear Equations & Inequalities',
    objectivesLabel: 'CCP Indicator & Exemplars',
    objectivesPlaceholder: 'B8.2.1.1.2: Solve linear equations in one variable and interpret solutions in context.',
    materialsLabel: 'Teaching & Learning Materials (T.L.M.s)',
    materialsPlaceholder: 'Algebra tiles, grid boards, CCP Teacher Resource Pack, past BECE item bank',
    assessmentLabel: 'SBA & Exemplar Verification',
    assessmentPlaceholder: '2 worked board checks + 5 BECE-style short-response problems',
    sections: [
      {
        key: 'core_competencies',
        label: 'CCP Core Competencies & Pedagogical Approach',
        durationHint: 'CCP Tag',
        placeholder: 'e.g. Critical Thinking (CP), Creativity & Innovation (CI), Digital Literacy (DL), Cultural Identity (CG)',
        required: true,
        helperText: 'Specify the CCP core competencies and inquiry strategy.',
      },
      {
        key: 'phase_1_starter',
        label: 'Phase 1: Starter (Hook & RPK Activation)',
        durationHint: '10 mins',
        placeholder: 'Real-world contextual scenario or quick 3-question diagnostic recall...',
        required: true,
        helperText: 'Activate prior JHS knowledge with an engaging Ghanaian context prompt.',
      },
      {
        key: 'phase_2_main',
        label: 'Phase 2: Main Learning, Exemplars & Guided Practice',
        durationHint: '35 mins',
        placeholder: 'Explicit modeling of CCP exemplars, collaborative pair-work, and scaffolded problem solving...',
        required: true,
        helperText: 'Teach core exemplars systematically and circulate to support differentiated learners.',
      },
      {
        key: 'phase_3_plenary',
        label: 'Phase 3: Plenary, Misconception Review & Homework',
        durationHint: '10 mins',
        placeholder: 'Debrief common errors, complete 5-minute exit check, and assign BECE prep worksheet...',
        required: true,
        helperText: 'Check mastery against the CCP indicator and set SBA follow-up work.',
      },
    ],
    guideChecklist: [
      'Use current Basic 7–9 Common Core Programme (CCP) Strand, Sub-Strand, Content Standard, and Exemplar codes.',
      'Ensure Phase 2 addresses both conceptual understanding and BECE application questions.',
      'Remember JHS grading follows 30% Continuous SBA + 70% End-of-Term/BECE Exam on the 1–9 Stanine scale.',
    ],
    starterDefaults: {
      syllabusCode: 'B8.3.1.1.1',
      strand: 'Geometry & Measurement',
      subStrand: 'Pythagoras Theorem',
      objectives: 'Derive and apply the Pythagorean relationship to calculate missing side lengths of right-angled triangles.',
      materials: 'Geoboards, 1cm grid paper, ruler, CCP JHS 2 Teacher Guide',
      assessmentPlan: '3 differentiated right-triangle word problems + oral proof check',
      sectionValues: {
        core_competencies: 'Critical Thinking & Problem Solving (CP), Creativity & Innovation (CI), Communication (CC)',
        phase_1_starter: 'Display a ladder leaning against a school wall and ask learners how carpenters verify a 90-degree corner using a 3-4-5 rope.',
        phase_2_main: 'Guide pairs to construct squares on the legs of 3-4-5 and 5-12-13 triangles on grid paper, verify a² + b² = c², and solve 4 applied problems.',
        phase_3_plenary: 'Review the common mistake of adding instead of subtracting when finding a shorter leg; issue 5-minute exit check.',
      },
    },
    assessmentRule: {
      summary: '30% Continuous Assessment (SBA) + 70% End-of-Term / BECE Mock Examination',
      bucketALabel: 'SBA Continuous Assessment',
      bucketAWeightPct: 30,
      bucketAMaxDisplay: 100,
      bucketBLabel: 'Terminal / BECE Exam',
      bucketBWeightPct: 70,
      bucketBMaxDisplay: 100,
      practicalMapsToBucketAOnly: false,
      requireBucketAPassFloorPct: null,
      calculationFormulaText: 'Weighted SBA Avg (30%) + Terminal / BECE Exam (70%) = Total % -> Stanine Grade 1 (Highest) – 9 (Lowest)',
      scaleReference: '1 (>=80) · 2 (70–79) · 3 (60–69) · 4 (55–59) · 5 (50–54) · 6 (45–49) · 7 (40–44) · 8–9 (<40)',
      options: [
        {
          value: 'assignment',
          subtype: 'CCP Classwork / SBA Task',
          label: 'CCP Classwork / Homework Task (30% SBA Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 30,
          guidance: 'Feeds the 30% Continuous SBA bucket.',
        },
        {
          value: 'quiz',
          subtype: 'CCP Topic Test / SBA Quiz',
          label: 'Topic Quiz / Diagnostic Test (30% SBA Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 40,
          guidance: 'Feeds the 30% Continuous SBA bucket.',
        },
        {
          value: 'practical',
          subtype: 'CCP Project / Lab Investigation',
          label: 'Project / Practical SBA Task (30% SBA Pool)',
          bucket: 'A',
          defaultMaxScore: 30,
          defaultWeightPct: 30,
          guidance: 'Feeds the 30% Continuous SBA bucket.',
        },
        {
          value: 'exam',
          subtype: 'BECE Format Terminal Exam',
          label: 'Terminal / BECE Trial Exam (70% Exam Bucket)',
          bucket: 'B',
          defaultMaxScore: 100,
          defaultWeightPct: 100,
          guidance: 'Carries 70% weight in the GES JHS / BECE calculation.',
        },
      ],
    },
  },
  {
    id: 'ges_shs_wassce',
    name: 'Ghana SHS Curriculum / WAEC WASSCE (SHS 1–3)',
    shortName: 'GES SHS / WASSCE',
    authority: 'GES / NaCCA SHS Curriculum & WAEC WASSCE Syllabus',
    classCurriculum: 'GES',
    gradingPreset: 'wassce',
    applicableLevels: 'SHS 1 – SHS 3 (Core & Electives)',
    lessonPlanStructureSummary:
      '4-Stage SHS / WASSCE Lesson Plan: Introduction & R.P.K. → Core Presentation → WASSCE Past-Paper Application → Evaluation & Summary',
    syllabusCodeLabel: 'WAEC / SHS Syllabus Objective Code',
    syllabusCodeExample: 'SHS2.M3.2 / WAEC Sec. 4',
    strandLabel: 'SHS Unit / Section',
    strandPlaceholder: 'e.g. Calculus / Chemical Bonding & Stoichiometry',
    subStrandLabel: 'Specific Topic',
    subStrandPlaceholder: 'e.g. First Principles & Chain Rule Differentiation',
    objectivesLabel: 'Specific Behavioral Objectives',
    objectivesPlaceholder: 'By the end of the lesson, students will be able to apply the chain rule to composite algebraic functions.',
    materialsLabel: 'Teaching & Learning Resources (T.L.R.s)',
    materialsPlaceholder: 'WAEC past paper compilation, scientific calculators, lab apparatus, chart sheets',
    assessmentLabel: 'Formative & WASSCE Readiness Check',
    assessmentPlaceholder: '2 Paper 1 objective items + 1 structured Paper 2 WASSCE essay question',
    sections: [
      {
        key: 'rpk',
        label: 'Relevant Previous Knowledge (R.P.K.) & Entry Check',
        durationHint: 'Pre-Check',
        placeholder: 'Prerequisite concepts mastered in earlier SHS topics and 3-minute diagnostic question...',
        required: true,
        helperText: 'Establish exact prior concepts required before introducing the SHS topic.',
      },
      {
        key: 'stage_intro',
        label: 'Stage 1: Introduction & Conceptual Framing',
        durationHint: '8 mins',
        placeholder: 'Connect R.P.K. to real-world engineering, economics, or science contexts...',
        required: true,
        helperText: 'Bridge prior knowledge to today’s specific WAEC objectives.',
      },
      {
        key: 'stage_presentation',
        label: 'Stage 2: Core Presentation & Worked Derivations',
        durationHint: '22 mins',
        placeholder: 'Step-by-step derivations, clear method steps, and chief examiner pitfalls to avoid...',
        required: true,
        helperText: 'Highlight formal definitions, proofs, and WAEC marking-scheme expectations.',
      },
      {
        key: 'stage_application',
        label: 'Stage 3: Guided Practice & WASSCE Application',
        durationHint: '20 mins',
        placeholder: 'Timed Paper 1 & Paper 2 past-question drills with peer/teacher rubric feedback...',
        required: true,
        helperText: 'Prepare students for both objective speed and full method-mark presentation.',
      },
      {
        key: 'stage_evaluation',
        label: 'Stage 4: Evaluation, Summary & Take-Home Assignment',
        durationHint: '10 mins',
        placeholder: 'Recap key theorems/formulas and assign targeted WASSCE structured homework...',
        required: true,
        helperText: 'Verify mastery of every stated objective before ending the period.',
      },
    ],
    guideChecklist: [
      'State measurable Specific Objectives tied to current MoE SHS & WAEC WASSCE examination syllabi.',
      'Flag WAEC Chief Examiner pitfalls and full method-mark steps during Stage 2 & Stage 3.',
      'SHS grading computes 30% Continuous Assessment (Assignments, Labs, Mid-Term) + 70% WASSCE Exam (A1–F9).',
    ],
    starterDefaults: {
      syllabusCode: 'SHS2.CORE.4.2',
      strand: 'Quadratic Functions & Equations',
      subStrand: 'Nature of Roots & Discriminant',
      objectives: 'Determine the nature of roots using b² - 4ac and find unknown constants for equal or real roots.',
      materials: 'WAEC Past Papers (2018–2025), Graph projector, Casio fx-991ES reference',
      assessmentPlan: '1 timed WASSCE Paper 2 problem + 3 Paper 1 objective checks',
      sectionValues: {
        rpk: 'Students can already factorize quadratic expressions and apply the general quadratic formula.',
        stage_intro: 'Compare graphs of y = x² - 4, y = x², and y = x² + 3 to motivate why curves intersect the x-axis twice, once, or never.',
        stage_presentation: 'Derive the role of Δ = b² - 4ac inside the quadratic formula; classify Δ > 0, Δ = 0, and Δ < 0 with WAEC precision.',
        stage_application: 'Solve 3 graduated WASSCE past questions finding parameter k for equal roots; highlight sign-error traps.',
        stage_evaluation: '3-minute cold-call discriminant classification quiz + 4-item WASSCE homework assignment.',
      },
    },
    assessmentRule: {
      summary: '30% Continuous Assessment (CA) + 70% End-of-Term / WASSCE Format Examination',
      bucketALabel: 'Continuous Assessment (CA)',
      bucketAWeightPct: 30,
      bucketAMaxDisplay: 100,
      bucketBLabel: 'WASSCE / Terminal Exam',
      bucketBWeightPct: 70,
      bucketBMaxDisplay: 100,
      practicalMapsToBucketAOnly: false,
      requireBucketAPassFloorPct: null,
      calculationFormulaText: 'CA Weighted Avg (30%) + WASSCE Trial Exam (70%) = Total % -> A1 (>=75) through C6 (50) to F9 (<40)',
      scaleReference: 'A1 (>=75) · B2 (70–74) · B3 (65–69) · C4–C6 (50–64) · D7–E8 (40–49) · F9 (<40)',
      options: [
        {
          value: 'assignment',
          subtype: 'SHS Problem Set / Essay',
          label: 'Structured Essay / Problem Set (30% CA Pool)',
          bucket: 'A',
          defaultMaxScore: 25,
          defaultWeightPct: 30,
          guidance: 'Feeds the 30% SHS Continuous Assessment bucket.',
        },
        {
          value: 'quiz',
          subtype: 'WASSCE Paper 1 Speed Test',
          label: 'Mid-Term / Paper 1 MCQ Quiz (30% CA Pool)',
          bucket: 'A',
          defaultMaxScore: 40,
          defaultWeightPct: 40,
          guidance: 'Feeds the 30% SHS Continuous Assessment bucket.',
        },
        {
          value: 'practical',
          subtype: 'SHS Lab Practical / SBA',
          label: 'Laboratory Practical / Fieldwork (30% CA Pool)',
          bucket: 'A',
          defaultMaxScore: 50,
          defaultWeightPct: 30,
          guidance: 'Feeds the 30% SHS Continuous Assessment bucket.',
        },
        {
          value: 'exam',
          subtype: 'WASSCE Paper 1 & 2 Exam',
          label: 'Terminal / WASSCE Trial Exam (70% Exam Bucket)',
          bucket: 'B',
          defaultMaxScore: 100,
          defaultWeightPct: 100,
          guidance: 'Carries 70% weight under WAEC/GES SHS grading.',
        },
      ],
    },
  },
  {
    id: 'cambridge_international',
    name: 'Cambridge International (Primary / Checkpoint / IGCSE / A-Level)',
    shortName: 'Cambridge International',
    authority: 'Cambridge Assessment International Education (CAIE)',
    classCurriculum: 'International',
    gradingPreset: 'cambridge_igcse',
    applicableLevels: 'Cambridge Primary · Lower Secondary · IGCSE · AS/A-Level',
    lessonPlanStructureSummary:
      'Cambridge Inquiry Flow: Retrieval Starter → WALT/WILF Modeling → Collaborative Past-Paper Inquiry → AfL Plenary',
    syllabusCodeLabel: 'Cambridge Syllabus / Learning Objective Code',
    syllabusCodeExample: '0580 E2.5 / 0862 8Ae.03',
    strandLabel: 'Cambridge Topic / Unit',
    strandPlaceholder: 'e.g. Algebra & Sequences / Energetics & Bonding',
    subStrandLabel: 'Sub-Topic / Syllabus Focus',
    subStrandPlaceholder: 'e.g. Simultaneous Equations & Graphical Solutions',
    objectivesLabel: 'WALT (Learning Intentions) & WILF (Success Criteria)',
    objectivesPlaceholder: 'WALT: Solve simultaneous linear equations algebraically & graphically. WILF: Accurate elimination & coordinate check.',
    materialsLabel: 'Cambridge Resources & Differentiation Tools',
    materialsPlaceholder: 'Cambridge Learner Book, past paper extract (0580/22), graphing grid, scaffold cards',
    assessmentLabel: 'Assessment for Learning (AfL) & Paper Focus',
    assessmentPlaceholder: 'Mini-whiteboard hinge question + Cambridge Paper 2/4 extended check',
    sections: [
      {
        key: 'walt_wilf',
        label: 'Learning Intentions (WALT) & Success Criteria (WILF)',
        durationHint: 'CAIE Focus',
        placeholder: 'Clear "We Are Learning To" objective and tiered "What I Am Looking For" Core vs Extended criteria...',
        required: true,
        helperText: 'Specify Core vs Extended syllabus expectations clearly.',
      },
      {
        key: 'vocabulary_diff',
        label: 'Academic Vocabulary & Differentiation (Support / Core / Extension)',
        durationHint: 'Inclusive Plan',
        placeholder: 'Key terms, EAL sentence frames, Support scaffold tasks, and IGCSE Extended stretch problems...',
        required: true,
        helperText: 'Document how Support, Core, and Extended/Gifted learners access the objective.',
      },
      {
        key: 'starter_retrieval',
        label: 'Stage 1: Retrieval Starter & Hinge Question',
        durationHint: '10 mins',
        placeholder: 'Spaced retrieval from prior topics + quick diagnostic check before main modeling...',
        required: true,
        helperText: 'Identify misconceptions early via a mini-whiteboard or diagnostic hinge item.',
      },
      {
        key: 'direct_inquiry',
        label: 'Stage 2: Explicit Modeling & Collaborative Past-Paper Inquiry',
        durationHint: '35 mins',
        placeholder: 'Worked examples aligned to Cambridge mark schemes followed by structured pair/group investigation...',
        required: true,
        helperText: 'Embed command words (Calculate, Explain, Deduce, Show that) from CAIE mark schemes.',
      },
      {
        key: 'afl_plenary',
        label: 'Stage 3: AfL Plenary & Self-Assessment vs WILF',
        durationHint: '10 mins',
        placeholder: 'Learners traffic-light their confidence against WILF and complete a 1-mark/3-mark exit check...',
        required: true,
        helperText: 'Close the loop on Success Criteria and preview next lesson.',
      },
    ],
    guideChecklist: [
      'Anchor every lesson with explicit Cambridge Syllabus Codes (e.g. 0580, 0862, 0620) and command-word rigor.',
      'Differentiate cleanly across Support, Core, and Extended tiers using WALT / WILF.',
      'Cambridge grading weights 40% Coursework & Topic Progress Checks + 60% Summative Exam Papers (A*–G / U).',
    ],
    starterDefaults: {
      syllabusCode: '0580 E2.5',
      strand: 'Algebra & Graphs',
      subStrand: 'Linear Simultaneous Equations',
      objectives: 'WALT: Solve linear simultaneous equations by elimination and interpret intersection points. WILF: Correct sign alignment & verification.',
      materials: 'Cambridge IGCSE 0580 Extended Workbook, Past Paper 0580/42 extracts, mini-whiteboards',
      assessmentPlan: 'Hinge elimination check + Paper 2 style 4-mark exit question',
      sectionValues: {
        walt_wilf: 'WALT: Solve 2-variable linear systems cleanly. WILF: Match coefficients accurately, check both equations, and justify graphical meaning.',
        vocabulary_diff: 'Terms: Coefficient, Elimination, Intersection, Simultaneous. Support: Guided step prompts; Extension: Fractional & 3-step word problem modeling.',
        starter_retrieval: '3-question starter on rearranging y = mx + c and substituting negative integers.',
        direct_inquiry: 'Model elimination when coefficients differ; pairs tackle 4 graduated past-paper items and peer-mark using CAIE M1/A1 method/accuracy marks.',
        afl_plenary: 'Learners complete a 4-mark past-paper exit card and mark self-confidence against WILF.',
      },
    },
    assessmentRule: {
      summary: '40% Coursework & Formative Progress Checks + 60% Summative Paper Examinations',
      bucketALabel: 'Coursework & Topic Checks',
      bucketAWeightPct: 40,
      bucketAMaxDisplay: 100,
      bucketBLabel: 'Summative Paper Exam',
      bucketBWeightPct: 60,
      bucketBMaxDisplay: 100,
      practicalMapsToBucketAOnly: false,
      requireBucketAPassFloorPct: null,
      calculationFormulaText: 'Coursework & Topic Checks (40%) + Summative Exam Papers (60%) = Total % -> A* (>=90), A (80), B (70), C (60)...',
      scaleReference: 'A* (>=90) · A (80–89) · B (70–79) · C (60–69) · D (50–59) · E (40–49) · F–G (20–39) · U (<20)',
      options: [
        {
          value: 'assignment',
          subtype: 'Cambridge Coursework Task',
          label: 'Coursework / Structured Assignment (40% Pool)',
          bucket: 'A',
          defaultMaxScore: 30,
          defaultWeightPct: 35,
          guidance: 'Feeds the 40% Cambridge Coursework & Formative bucket.',
        },
        {
          value: 'quiz',
          subtype: 'Cambridge Topic Progress Check',
          label: 'Topic Progress Check / Paper 1 Drill (40% Pool)',
          bucket: 'A',
          defaultMaxScore: 25,
          defaultWeightPct: 35,
          guidance: 'Feeds the 40% Cambridge Coursework & Formative bucket.',
        },
        {
          value: 'practical',
          subtype: 'IGCSE Practical / Investigation',
          label: 'Lab Practical / Paper 5–6 Investigation (40% Pool)',
          bucket: 'A',
          defaultMaxScore: 40,
          defaultWeightPct: 30,
          guidance: 'Feeds the 40% Cambridge Coursework & Formative bucket.',
        },
        {
          value: 'exam',
          subtype: 'Cambridge Summative Paper Exam',
          label: 'Summative Paper Exam (60% Exam Bucket)',
          bucket: 'B',
          defaultMaxScore: 100,
          defaultWeightPct: 100,
          guidance: 'Weighted at 60% for Cambridge Checkpoint / IGCSE term grading.',
        },
      ],
    },
  },
  {
    id: 'british_national',
    name: 'British National Curriculum (EYFS & Key Stages 1–4)',
    shortName: 'British EYFS / KS',
    authority: 'UK Department for Education (DfE) Statutory Framework',
    classCurriculum: 'International',
    gradingPreset: 'british_eyfs',
    applicableLevels: 'EYFS · Key Stage 1 · Key Stage 2 · Key Stage 3–4',
    lessonPlanStructureSummary:
      'UK Mastery Cycle: Do Now Retrieval → "I Do / We Do / You Do" Modeling → Independent Challenge → Mini-Plenary & AfL',
    syllabusCodeLabel: 'DfE National Curriculum / EYFS Code',
    syllabusCodeExample: 'KS2-MA-5N2 / EYFS-ELG-11',
    strandLabel: 'Area of Learning / Subject Strand',
    strandPlaceholder: 'e.g. Number & Place Value / Literacy Phonics',
    subStrandLabel: 'Curriculum Focus',
    subStrandPlaceholder: 'e.g. Rounding & Multi-Step Reasoning',
    objectivesLabel: 'Learning Objective (LO) & Steps to Success',
    objectivesPlaceholder: 'LO: To solve multi-step reasoning problems involving fractions and decimals.',
    materialsLabel: 'Classroom Provision & Manipulatives',
    materialsPlaceholder: 'Place value counters, White Rose reasoning cards, EAL visual word mats',
    assessmentLabel: 'Live AfL & Evidence Gathering',
    assessmentPlaceholder: 'Cold-call questioning, live green-pen feedback, continuous observation log',
    sections: [
      {
        key: 'lo_success',
        label: 'Learning Objective (LO) & Steps to Success',
        durationHint: 'DfE Target',
        placeholder: 'Clear WALT/LO statement and 3–4 bulleted Steps to Success for learners...',
        required: true,
        helperText: 'Keep Steps to Success concrete and child-friendly.',
      },
      {
        key: 'scaffolding_sen',
        label: 'Adaptive Scaffolding, Vocabulary & SEN/EAL Provision',
        durationHint: 'Inclusion',
        placeholder: 'Tier 2/3 vocabulary, concrete-pictorial-abstract (CPA) scaffolds, and SEN/EAL adaptations...',
        required: true,
        helperText: 'Aligns with UK Teachers’ Standards (Adaptive Teaching & SEND).',
      },
      {
        key: 'do_now_ido',
        label: 'Phase 1: Do Now Retrieval & "I Do / We Do" Modeling',
        durationHint: '22 mins',
        placeholder: '5-minute Do Now recap + teacher narrated worked example (I Do) + guided whiteboard practice (We Do)...',
        required: true,
        helperText: 'Check whole-class readiness before releasing pupils to independent work.',
      },
      {
        key: 'you_do_mastery',
        label: 'Phase 2: "You Do" Mastery Practice & Deepening Challenge',
        durationHint: '25 mins',
        placeholder: 'Fluency tasks progressing into "Prove It / Explain Why" greater-depth reasoning...',
        required: true,
        helperText: 'Supports Working Towards (WTS), Expected (EXS), and Greater Depth (GDS).',
      },
      {
        key: 'mini_plenary',
        label: 'Phase 3: Mini-Plenary, Live Feedback & Next Steps',
        durationHint: '13 mins',
        placeholder: 'Spotlight a misconception, peer review against Steps to Success, and log mastery evidence...',
        required: true,
        helperText: 'Inform tomorrow’s intervention group immediately.',
      },
    ],
    guideChecklist: [
      'Structure mastery around Concrete-Pictorial-Abstract (CPA) and "I Do / We Do / You Do".',
      'Embed explicit SEND/EAL scaffolding and Greater Depth (GDS) reasoning stretches.',
      'British EYFS/KS weights 60% Ongoing Mastery & Observation Evidence + 40% Termly Attainment Check (GDS / EXS / WTS / BLW).',
    ],
    starterDefaults: {
      syllabusCode: 'KS2-MA-5F8',
      strand: 'Number — Fractions, Decimals & Percentages',
      subStrand: 'Equivalent Fractions & Percentages',
      objectives: 'LO: To convert between simple fractions, decimals, and percentages using reasoning models.',
      materials: '100-bead strings, hundred squares, Steps to Success desk cards',
      assessmentPlan: 'Live mini-whiteboard hinge check + 3 fluency & 2 reasoning mastery items',
      sectionValues: {
        lo_success: 'LO: Relate percentages to parts per hundred. Steps: (1) Represent on 100-square (2) Write as /100 (3) Simplify fraction & decimal.',
        scaffolding_sen: 'Vocab: Per cent, Equivalent, Hundredth, Simplify. EAL/SEN: Pre-shaded 100-grids & dual-coded anchor chart.',
        do_now_ido: 'Do Now: 4 quick ×10/÷10 items. I Do: Model shading 25/100 = 1/4 = 0.25 = 25%. We Do: Class solves 3/10 and 4/5 on mini-whiteboards.',
        you_do_mastery: 'Fluency ladder (6 items) followed by "Always, Sometimes, Never" Greater Depth challenge.',
        mini_plenary: 'Analyze common error (writing 0.4 as 4% instead of 40%) and log pupil evidence tags.',
      },
    },
    assessmentRule: {
      summary: '60% Ongoing Classroom Mastery & Observation + 40% Termly Attainment Check',
      bucketALabel: 'Classroom Mastery & Observation',
      bucketAWeightPct: 60,
      bucketAMaxDisplay: 100,
      bucketBLabel: 'Termly Attainment Check',
      bucketBWeightPct: 40,
      bucketBMaxDisplay: 100,
      practicalMapsToBucketAOnly: false,
      requireBucketAPassFloorPct: null,
      calculationFormulaText: 'Classroom Mastery & Observation (60%) + Termly Attainment Check (40%) = Total % -> GDS (>=80) / EXS (60) / WTS (40) / BLW (<40)',
      scaleReference: 'GDS (>=80 Greater Depth) · EXS (60–79 Expected) · WTS (40–59 Working Towards) · BLW (<40 Below)',
      options: [
        {
          value: 'assignment',
          subtype: 'Mastery Book / Fluency Task',
          label: 'Classroom Mastery Task / Evidence (60% Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 40,
          guidance: 'Feeds the 60% Ongoing Mastery & Observation bucket.',
        },
        {
          value: 'practical',
          subtype: 'EYFS/KS Observation & Practical',
          label: 'Practical / Continuous Observation Log (60% Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 35,
          guidance: 'Feeds the 60% Ongoing Mastery & Observation bucket.',
        },
        {
          value: 'quiz',
          subtype: 'Weekly Phonics / Arithmetic Check',
          label: 'Formative Fluency Check (60% Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 25,
          guidance: 'Feeds the 60% Ongoing Mastery & Observation bucket.',
        },
        {
          value: 'exam',
          subtype: 'Termly Standardized Attainment Check',
          label: 'Termly Standardized Check (40% Bucket)',
          bucket: 'B',
          defaultMaxScore: 100,
          defaultWeightPct: 100,
          guidance: 'Weighted at 40% alongside 60% continuous classroom mastery.',
        },
      ],
    },
  },
  {
    id: 'ib_continuum',
    name: 'IB Continuum (PYP / MYP / DP)',
    shortName: 'IB Continuum',
    authority: 'International Baccalaureate Organization (IBO)',
    classCurriculum: 'International',
    gradingPreset: 'ib_myp',
    applicableLevels: 'IB PYP · IB MYP · IB Diploma Programme',
    lessonPlanStructureSummary:
      'IB Inquiry Cycle: Tuning In & Provocation → Finding & Sorting Out → Going Further (Student Agency) → Conclusions & Action',
    syllabusCodeLabel: 'IB Unit / Criterion Objective Code',
    syllabusCodeExample: 'MYP-SCI-C2 / PYP-UOI-04',
    strandLabel: 'Unit of Inquiry / MYP Key Concept',
    strandPlaceholder: 'e.g. Systems, Change & Sustainability',
    subStrandLabel: 'Global Context / Transdisciplinary Theme',
    subStrandPlaceholder: 'e.g. Globalization & Sustainability / How the World Works',
    objectivesLabel: 'Statement of Inquiry & Factual/Conceptual Questions',
    objectivesPlaceholder: 'Statement: Mathematical models reveal patterns that guide sustainable resource decisions.',
    materialsLabel: 'Provocations, Primary Sources & Inquiry Tools',
    materialsPlaceholder: 'Case study datasets, digital probes, IB Criterion A–D rubric strips',
    assessmentLabel: 'Criterion-Related Formative Evidence',
    assessmentPlaceholder: 'MYP Criterion B/C rubric peer feedback + inquiry journal reflection',
    sections: [
      {
        key: 'inquiry_statement',
        label: 'Statement of Inquiry, Key/Related Concepts & Global Context',
        durationHint: 'IB Frame',
        placeholder: 'Key Concept + Related Concepts + Global Context woven into the Statement of Inquiry and Debatable Question...',
        required: true,
        helperText: 'Core conceptual anchor for MYP/PYP/DP inquiry units.',
      },
      {
        key: 'atl_profile',
        label: 'ATL (Approaches to Learning) Skills & Learner Profile',
        durationHint: 'IB Profile',
        placeholder: 'e.g. ATL: Research & Critical Thinking; Learner Profile: Inquirers, Thinkers, Principled...',
        required: true,
        helperText: 'Identify explicit ATL skill indicators taught and practiced in this session.',
      },
      {
        key: 'tuning_finding',
        label: 'Phase 1: Tuning In Provocation & Finding/Sorting Out',
        durationHint: '25 mins',
        placeholder: 'Open-ended provocation stimulus (See-Think-Wonder) leading into structured source/data investigation...',
        required: true,
        helperText: 'Spark authentic student questions before structured investigation.',
      },
      {
        key: 'going_further',
        label: 'Phase 2: Going Further — Student Agency & Transfer',
        durationHint: '20 mins',
        placeholder: 'Students choose inquiry pathways, test hypotheses, or connect findings across disciplines...',
        required: true,
        helperText: 'Promote voice, choice, and conceptual transfer.',
      },
      {
        key: 'reflection_action',
        label: 'Phase 3: Making Conclusions, Reflection & Action',
        durationHint: '10 mins',
        placeholder: 'Synthesize back to the Statement of Inquiry and record Criterion reflection in learner portfolio...',
        required: true,
        helperText: 'Connect inquiry back to IB Criteria and responsible action.',
      },
    ],
    guideChecklist: [
      'Ground the plan in a Statement of Inquiry, Global Context, and explicit ATL Skills.',
      'Center student voice and open provocation before direct conceptual synthesis.',
      'IB grades 50% Criterion Formative & Internal Assessments + 50% Summative Criterion Exams on the 1–7 IB scale.',
    ],
    starterDefaults: {
      syllabusCode: 'MYP-MATH-C1',
      strand: 'Relationships & Logic',
      subStrand: 'Globalization & Sustainability — Linear Modeling',
      objectives: 'Statement of Inquiry: Modeling linear relationships enables communities to forecast sustainable water consumption.',
      materials: 'Regional rainfall & consumption dataset, Desmos graphing tool, Criterion D modeling rubric',
      assessmentPlan: 'Criterion D real-life reflection check + ATL peer feedback',
      sectionValues: {
        inquiry_statement: 'Key Concept: Relationships | Related: Models, Quantity | Debatable Question: When does a simple linear model stop reflecting reality?',
        atl_profile: 'ATL: Thinking (Transfer) & Communication; Learner Profile: Inquirers & Knowledgeable.',
        tuning_finding: 'Provocation: Compare two cities’ 5-year water reservoir graphs (See-Think-Wonder). Groups sort trend tables into constant vs variable rates.',
        going_further: 'Student teams build a linear model for Accra water demand, predict 2030 usage, and evaluate model limitations.',
        reflection_action: 'Gallery walk critique using Criterion D descriptors; exit reflection on conservation choices.',
      },
    },
    assessmentRule: {
      summary: '50% Criterion-Based Tasks & Internal Assessments + 50% Summative Criterion Exams',
      bucketALabel: 'Criterion A–D Tasks & IA',
      bucketAWeightPct: 50,
      bucketAMaxDisplay: 100,
      bucketBLabel: 'Summative Criterion Exam',
      bucketBWeightPct: 50,
      bucketBMaxDisplay: 100,
      practicalMapsToBucketAOnly: false,
      requireBucketAPassFloorPct: null,
      calculationFormulaText: 'Criterion Tasks & IA (50%) + Summative Criterion Exam (50%) = Total % -> IB Scale 7 (>=88) down to 1 (<25)',
      scaleReference: '7 (>=88) · 6 (78–87) · 5 (68–77) · 4 (55–67 Passing) · 3 (42–54) · 2 (25–41) · 1 (<25)',
      options: [
        {
          value: 'assignment',
          subtype: 'IB Criterion A/B Inquiry Essay',
          label: 'Criterion A/B Inquiry Task (50% Formative Pool)',
          bucket: 'A',
          defaultMaxScore: 32,
          defaultWeightPct: 40,
          guidance: 'Assessed on IB Criteria and weighted into the 50% formative bucket.',
        },
        {
          value: 'practical',
          subtype: 'IB Criterion C/D Investigation / IA',
          label: 'Criterion C/D Investigation / Lab IA (50% Pool)',
          bucket: 'A',
          defaultMaxScore: 32,
          defaultWeightPct: 40,
          guidance: 'Internal assessment / investigation feeding the 50% formative bucket.',
        },
        {
          value: 'quiz',
          subtype: 'IB Conceptual Knowledge Check',
          label: 'Concept Knowledge Check (50% Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 20,
          guidance: 'Quick conceptual check feeding the 50% formative bucket.',
        },
        {
          value: 'exam',
          subtype: 'IB Summative Criterion Exam',
          label: 'Summative Criterion Exam (50% Exam Bucket)',
          bucket: 'B',
          defaultMaxScore: 100,
          defaultWeightPct: 100,
          guidance: 'Weighted at 50% alongside Criterion formative & IA work.',
        },
      ],
    },
  },
  {
    id: 'american_common_core',
    name: 'American Curriculum (Common Core / NGSS / AP — 5E Model)',
    shortName: 'American / AP (5E)',
    authority: 'Common Core State Standards (CCSS) / NGSS / College Board AP',
    classCurriculum: 'International',
    gradingPreset: 'american_gpa',
    applicableLevels: 'Elementary · Middle School · High School / AP',
    lessonPlanStructureSummary:
      'UbD & 5E Instructional Model: Engage (Hook) → Explore (Discovery) → Explain (Synthesis) → Elaborate (Transfer) → Evaluate (Exit Ticket)',
    syllabusCodeLabel: 'CCSS / NGSS / AP Standard Code',
    syllabusCodeExample: 'CCSS.MATH.8.EE.C.8 / HS-PS1-2',
    strandLabel: 'Instructional Unit / Domain',
    strandPlaceholder: 'e.g. Expressions & Equations / Matter & Energy',
    subStrandLabel: 'Lesson Focus & Phenomenon',
    subStrandPlaceholder: 'e.g. Systems of Linear Equations & Break-Even Analysis',
    objectivesLabel: 'Learning Targets ("I Can" Statements)',
    objectivesPlaceholder: 'I can formulate and solve a system of two linear equations to compare two real-world pricing plans.',
    materialsLabel: 'Anchor Texts, Manipulatives & EdTech',
    materialsPlaceholder: 'Desmos Activity Builder, lab stations, graphic organizer, AP rubric packet',
    assessmentLabel: 'Standards-Aligned Exit Ticket & Formative Check',
    assessmentPlaceholder: '2-item standards mastery exit slip scored on 4-point proficiency rubric',
    sections: [
      {
        key: 'essential_question',
        label: 'Essential Question & Academic Language',
        durationHint: 'UbD Anchor',
        placeholder: 'Overarching Essential Question + Tier 2/3 Academic Vocabulary & Discourse Prompts...',
        required: true,
        helperText: 'Understanding by Design (UbD) framing for enduring understanding.',
      },
      {
        key: 'engage_explore',
        label: '5E Steps 1–2: Engage (Hook) & Explore (Discovery)',
        durationHint: '20 mins',
        placeholder: 'Engage with a puzzling phenomenon or video hook; students explore data/patterns before formal formulas...',
        required: true,
        helperText: 'Let students notice patterns collaboratively before lecturing.',
      },
      {
        key: 'explain_elaborate',
        label: '5E Steps 3–4: Explain (Synthesis) & Elaborate (Transfer)',
        durationHint: '25 mins',
        placeholder: 'Formalize vocabulary & procedure from student findings, then apply to a novel transfer scenario...',
        required: true,
        helperText: 'Connect student discovery to rigorous Common Core / AP standard procedures.',
      },
      {
        key: 'evaluate_exit',
        label: '5E Step 5: Evaluate (Exit Ticket & Reteach Grouping)',
        durationHint: '10 mins',
        placeholder: 'Individual standards-aligned exit ticket used to group next-day bellwork interventions...',
        required: true,
        helperText: 'Immediate standards mastery check.',
      },
    ],
    guideChecklist: [
      'Cite the exact CCSS, NGSS, or AP Course Framework standard code and write student-facing "I Can" targets.',
      'Follow the 5E Instructional sequence (Engage, Explore, Explain, Elaborate, Evaluate).',
      'US grading splits 50% Formative Classwork/Labs/Quizzes + 50% Unit Exams & Finals on a 4.0 GPA Letter scale.',
    ],
    starterDefaults: {
      syllabusCode: 'CCSS.MATH.8.EE.C.8',
      strand: 'Expressions & Equations',
      subStrand: 'Break-Even Systems Modeling',
      objectives: 'I can represent two competing mobile data plans as linear equations and find their exact break-even point.',
      materials: 'Graphing notebooks, Desmos tablet activity, 5E student handout',
      assessmentPlan: '2-question CCSS Exit Ticket + peer discourse checklist',
      sectionValues: {
        essential_question: 'Essential Question: How do mathematical intersections help consumers make smarter financial choices? Vocab: System, Solution, Break-even, Slope.',
        engage_explore: 'Engage: Present two real Ghana data bundles (fixed fee vs pay-per-GB). Explore: Pairs fill comparison tables for 1GB–10GB and sketch graphs.',
        explain_elaborate: 'Explain: Define the intersection coordinate as the simultaneous solution. Elaborate: Students advise a traveler needing 8GB/month.',
        evaluate_exit: 'Evaluate: 5-minute 2-item exit ticket finding the intersection of y = 2x + 10 and y = 4x.',
      },
    },
    assessmentRule: {
      summary: '50% Formative Classwork, Labs & Quizzes + 50% Unit Tests & Semester Finals (4.0 GPA)',
      bucketALabel: 'Formative Classwork & Labs',
      bucketAWeightPct: 50,
      bucketAMaxDisplay: 100,
      bucketBLabel: 'Unit Exam & Semester Final',
      bucketBWeightPct: 50,
      bucketBMaxDisplay: 100,
      practicalMapsToBucketAOnly: false,
      requireBucketAPassFloorPct: null,
      calculationFormulaText: 'Formative Classwork & Quizzes (50%) + Summative Unit/Final Exams (50%) = Total % -> Letter Grade & 4.0 GPA',
      scaleReference: 'A (>=93 · 4.0) · A- (90) · B+ (87) · B (83 · 3.0) · B- (80) · C+ (75) · C (70 · 2.0) · D (60) · F (<60)',
      options: [
        {
          value: 'assignment',
          subtype: 'Classwork / Homework Set',
          label: 'Standards Practice / Homework (50% Formative Pool)',
          bucket: 'A',
          defaultMaxScore: 20,
          defaultWeightPct: 30,
          guidance: 'Feeds the 50% US Formative Classwork bucket.',
        },
        {
          value: 'quiz',
          subtype: 'Standards Mastery Quiz',
          label: 'Standards Exit / Weekly Quiz (50% Formative Pool)',
          bucket: 'A',
          defaultMaxScore: 25,
          defaultWeightPct: 40,
          guidance: 'Feeds the 50% US Formative Classwork bucket.',
        },
        {
          value: 'practical',
          subtype: 'NGSS Lab / Performance Task',
          label: 'Lab / Performance Task (50% Formative Pool)',
          bucket: 'A',
          defaultMaxScore: 30,
          defaultWeightPct: 30,
          guidance: 'Feeds the 50% US Formative Classwork bucket.',
        },
        {
          value: 'exam',
          subtype: 'Unit Test / Semester Final',
          label: 'Unit Exam / Semester Final (50% Summative Bucket)',
          bucket: 'B',
          defaultMaxScore: 100,
          defaultWeightPct: 100,
          guidance: 'Carries 50% weight in the American GPA calculation.',
        },
      ],
    },
  },
  {
    id: 'tvet_ctvet_cbt',
    name: 'Ghana CTVET / TVET Competency-Based Training (CBT)',
    shortName: 'TVET / CTVET CBT',
    authority: 'Commission for TVET (CTVET Ghana) National Qualifications Framework',
    classCurriculum: 'TVET/Vocational',
    gradingPreset: 'tvet_cbt',
    applicableLevels: 'TVET / Technical & Vocational Institutes (NTVETQF)',
    lessonPlanStructureSummary:
      'CTVET CBT Workshop Plan: Safety & PPE Briefing → Trade Demo → Supervised Practical Station Execution → Portfolio Evidence Sign-Off',
    syllabusCodeLabel: 'CTVET Unit Standard & PC Code',
    syllabusCodeExample: 'CBT-ELC-L2-04 / PC 2.1',
    strandLabel: 'Trade Area / Occupational Unit',
    strandPlaceholder: 'e.g. Electrical Installation / Fashion & Garment / Catering',
    subStrandLabel: 'Specific Competency / Job Task',
    subStrandPlaceholder: 'e.g. Domestic Ring Final Circuit & Fault Testing',
    objectivesLabel: 'Performance Criteria & Underpinning Knowledge',
    objectivesPlaceholder: 'Trainee must safely terminate, insulate, and continuity-test a 13A ring socket circuit to IET/CTVET tolerances.',
    materialsLabel: 'Tools, Machinery & Consumables List',
    materialsPlaceholder: '2.5mm² twin & earth cable, multimeter, insulated drivers, socket boxes, lockout tags',
    assessmentLabel: 'Competency Observation Checklist & Evidence',
    assessmentPlaceholder: 'Direct practical observation rubric (Pass/Resit steps) + 5 oral trade-theory questions',
    sections: [
      {
        key: 'performance_criteria',
        label: 'Occupational Standard Performance Criteria & Range Statement',
        durationHint: 'CTVET Spec',
        placeholder: 'Exact measurable tolerances, workmanship standards, and equipment range required for competence...',
        required: true,
        helperText: 'Defines exact binary/rubric criteria needed to prove workplace readiness.',
      },
      {
        key: 'ppe_ohs',
        label: 'Workshop PPE & Occupational Health & Safety (OHS) Protocol',
        durationHint: 'Mandatory OHS',
        placeholder: 'Required PPE (insulated boots, safety goggles, gloves), hazard controls, and emergency shut-off check...',
        required: true,
        helperText: 'Safety compliance is mandatory prior to tool issue.',
      },
      {
        key: 'cbt_safety_demo',
        label: 'Steps 1–2: Safety Briefing, Tool Issue & Trade Demonstration',
        durationHint: '20 mins',
        placeholder: 'Conduct PPE roll-call, inspect tools, and demonstrate step-by-step trade technique with underpinning theory...',
        required: true,
        helperText: 'Explain BOTH how to perform the task and why each safety/technical step matters.',
      },
      {
        key: 'cbt_station_practice',
        label: 'Step 3: Supervised Practical Station Execution & Observation',
        durationHint: '30 mins',
        placeholder: 'Trainees execute the job sheet at bench stations while facilitator records competency checklist observations...',
        required: true,
        helperText: 'Core 60% hands-on Competency-Based Training observation window.',
      },
      {
        key: 'cbt_evidence_debrief',
        label: 'Step 4: Evidence Portfolio Sign-Off, Tool Return & Debrief',
        durationHint: '10 mins',
        placeholder: 'Inspect finished workpieces against tolerances, sign learner portfolio logbook, and clean/return workshop tools...',
        required: true,
        helperText: 'Log practical evidence toward CTVET CM/C/DC/NYC certification.',
      },
    ],
    guideChecklist: [
      'Specify exact CTVET Occupational Unit Code, Performance Criteria tolerances, and mandatory PPE/OHS controls.',
      'Dedicate at least 60% of session and assessment weight to hands-on practical bench/workshop competency.',
      'CRITICAL TVET RULE: Practical Competency carries 60% weight & Trade Theory carries 40% — learners scoring <50% in Practical are marked NYC (Practical Resit Required).',
    ],
    starterDefaults: {
      syllabusCode: 'CBT-ELC-L2-04',
      strand: 'Domestic Electrical Installation',
      subStrand: 'Ring Final Socket Termination & Continuity Test',
      objectives: 'Safely strip, terminate, and verify polarity & ring continuity on a 3-socket training board within CTVET zero-bare-copper tolerance.',
      materials: 'Training boards, 2.5mm² PVC cable, 13A twin sockets, digital multimeter, insulated toolkits',
      assessmentPlan: '10-point Practical Observation Checklist (60%) + 5-item Oral/Written Trade Theory (40%)',
      sectionValues: {
        performance_criteria: 'PC 2.1: Conductor insulation stripped cleanly without nicking copper; PC 2.2: Correct L/N/E polarity verified; PC 2.3: Continuity reading < 0.5Ω.',
        ppe_ohs: 'Safety boots, safety spectacles, insulated screwdrivers, and zero-live-circuit lockout tag verified before bench power.',
        cbt_safety_demo: '10m PPE & hazard briefing -> 10m step-by-step live termination & multimeter zeroing demonstration.',
        cbt_station_practice: 'Trainees work at Stations 1–8 completing 3-socket board wiring; instructor scores torque, polarity, and neatness.',
        cbt_evidence_debrief: 'Verify continuity readings, sign trainee CBT logbooks, return tools cleanly, and assign resit clinic if <50% practical.',
      },
    },
    assessmentRule: {
      summary: '60% Practical Workshop Competency + 40% Trade Theory & Oral Verification (Practical >=50% Mandatory)',
      bucketALabel: 'Practical Competency (60%)',
      bucketAWeightPct: 60,
      bucketAMaxDisplay: 100,
      bucketBLabel: 'Trade Theory & Oral (40%)',
      bucketBWeightPct: 40,
      bucketBMaxDisplay: 100,
      practicalMapsToBucketAOnly: true,
      requireBucketAPassFloorPct: 50,
      calculationFormulaText: 'Practical Assessments (60%) + Trade Theory Assignments/Quizzes/Exams (40%) [Practical <50% -> NYC] -> CM (>=80) / C (65) / DC (50) / NYC (<50)',
      scaleReference: 'CM (>=80 Merit) · C (65–79 Competent) · DC (50–64 Developing) · NYC (<50 or Practical <50% Resit)',
      options: [
        {
          value: 'practical',
          subtype: 'CTVET Workshop Practical Observation',
          label: 'Workshop Practical / Job Sheet (60% Practical Bucket)',
          bucket: 'A',
          defaultMaxScore: 100,
          defaultWeightPct: 60,
          guidance: 'Feeds directly into the mandatory 60% Practical Competency bucket.',
        },
        {
          value: 'assignment',
          subtype: 'Trade Blueprint / Theory Job Sheet',
          label: 'Trade Theory Job Sheet / Blueprint (40% Theory Bucket)',
          bucket: 'B',
          defaultMaxScore: 30,
          defaultWeightPct: 30,
          guidance: 'In CTVET CBT, written theory assignments feed the 40% Trade Theory bucket.',
        },
        {
          value: 'quiz',
          subtype: 'Safety & Underpinning Knowledge Check',
          label: 'OHS & Underpinning Knowledge Quiz (40% Theory Bucket)',
          bucket: 'B',
          defaultMaxScore: 30,
          defaultWeightPct: 30,
          guidance: 'In CTVET CBT, theory quizzes feed the 40% Trade Theory bucket.',
        },
        {
          value: 'exam',
          subtype: 'CTVET Trade Theory & Oral Exam',
          label: 'Final Trade Theory & Oral Exam (40% Theory Bucket)',
          bucket: 'B',
          defaultMaxScore: 100,
          defaultWeightPct: 40,
          guidance: 'Feeds the 40% Trade Theory bucket alongside practical competency.',
        },
      ],
    },
  },
];

const GES_SHS_CORE_SUBJECTS = [
  'English Language',
  'Core Mathematics',
  'Integrated Science',
  'Social Studies',
  'Computing & Robotics',
  'Physical Education & Health (PEH)',
  'Religious & Moral Education (RME)',
];

const GES_SHS_PROGRAMMES: CurriculumProgrammeDef[] = [
  {
    id: 'shs_general_science',
    label: 'General Science (STEM & Medicine)',
    shortLabel: 'General Science',
    category: 'SHS Programme',
    description:
      'Mandatory Core subjects + Pure/Applied Sciences & Elective Mathematics (WAEC WASSCE 7–9 examination subjects).',
    coreSubjects: GES_SHS_CORE_SUBJECTS,
    electiveSubjects: [
      'Elective Physics',
      'Elective Chemistry',
      'Elective Biology',
      'Elective Mathematics',
      'Additional Mathematics',
      'Geography',
      'Computer Science / ICT',
      'Engineering Science',
      'Biomedical Science',
    ],
  },
  {
    id: 'shs_general_arts',
    label: 'General Arts (Humanities, Social Sciences & Languages)',
    shortLabel: 'General Arts',
    category: 'SHS Programme',
    description:
      'Core subjects paired with Humanities, Economics, Governance, Literature, or Languages electives.',
    coreSubjects: GES_SHS_CORE_SUBJECTS,
    electiveSubjects: [
      'Economics',
      'Government',
      'Geography',
      'History',
      'Literature-in-English',
      'Christian Religious Studies (CRS)',
      'Islamic Religious Studies (IRS)',
      'French',
      'Ghanaian Language (Twi / Ga / Ewe)',
      'Elective Mathematics',
    ],
  },
  {
    id: 'shs_business',
    label: 'Business (Accounting, Commerce & Secretarial)',
    shortLabel: 'Business',
    category: 'SHS Programme',
    description:
      'Core subjects + Financial Accounting, Costing, Business Management, and Economics.',
    coreSubjects: GES_SHS_CORE_SUBJECTS,
    electiveSubjects: [
      'Financial Accounting',
      'Business Management',
      'Cost Accounting',
      'Economics',
      'Elective Mathematics',
      'Business Mathematics & Principles of Costing',
      'Typewriting & Clerical Office Duties',
    ],
  },
  {
    id: 'shs_visual_arts',
    label: 'Visual Arts (Studio Art, Design & Crafts)',
    shortLabel: 'Visual Arts',
    category: 'SHS Programme',
    description:
      'Core subjects + General Knowledge in Art (mandatory programme core) and 2D/3D Studio specializations.',
    coreSubjects: GES_SHS_CORE_SUBJECTS,
    electiveSubjects: [
      'General Knowledge in Art (GKA)',
      'Graphic Design',
      'Picture Making',
      'Sculpture',
      'Ceramics',
      'Textiles',
      'Leatherwork',
      'Basketry',
      'Jewellery',
      'Economics',
    ],
  },
  {
    id: 'shs_home_economics',
    label: 'Home Economics (Food, Textiles & Management-in-Living)',
    shortLabel: 'Home Economics',
    category: 'SHS Programme',
    description:
      'Core subjects + Management-in-Living paired with Nutrition, Textiles, Biology, or GKA.',
    coreSubjects: GES_SHS_CORE_SUBJECTS,
    electiveSubjects: [
      'Management-in-Living',
      'Food & Nutrition',
      'Clothing & Textiles',
      'General Knowledge in Art (GKA)',
      'Elective Biology',
      'Elective Chemistry',
      'Economics',
    ],
  },
  {
    id: 'shs_agricultural_science',
    label: 'Agricultural Science (Crop, Animal & Agribusiness)',
    shortLabel: 'Agricultural Science',
    category: 'SHS Programme',
    description:
      'Core subjects + General Agriculture, Animal/Crop Husbandry, Chemistry, and Physics.',
    coreSubjects: GES_SHS_CORE_SUBJECTS,
    electiveSubjects: [
      'General Agriculture',
      'Animal Husbandry',
      'Crop Husbandry & Horticulture',
      'Fisheries & Forestry',
      'Elective Chemistry',
      'Elective Physics',
      'Elective Mathematics',
    ],
  },
  {
    id: 'shs_technical_shts',
    label: 'Technical / SHTS & Applied STEM Track',
    shortLabel: 'Technical / SHTS',
    category: 'SHS Programme',
    description:
      'For Senior High Technical & STEM Schools: Technical Drawing / DCT + Applied Engineering & Trade electives.',
    coreSubjects: GES_SHS_CORE_SUBJECTS,
    electiveSubjects: [
      'Technical Drawing',
      'Design & Communication Technology (DCT)',
      'Applied Electricity',
      'Electronics',
      'Building Construction',
      'Woodwork',
      'Metalwork',
      'Auto Mechanics',
      'Robotics & Engineering Science',
      'Elective Physics',
      'Elective Mathematics',
    ],
  },
];

const CTVET_GENERIC_CORE = [
  'English Language (CTVET)',
  'Mathematics (CTVET)',
  'Integrated Science (CTVET)',
  'ICT (Generic Core)',
  'Entrepreneurship',
  'Social Studies',
  'Technical Drawing',
];

function buildCtvetTradeProgrammes(stage: 'L1' | 'L2' | 'L3'): CurriculumProgrammeDef[] {
  const levelLabel = stage === 'L1' ? 'Certificate I Yr 1' : stage === 'L2' ? 'Certificate I Yr 2' : 'Certificate II';
  return [
    {
      id: 'tvet_electrical_solar',
      label: `Electrical & Renewable Energy Technology (${levelLabel})`,
      shortLabel: 'Electrical & Solar',
      category: 'CTVET Trade',
      description: 'CTVET 7 Generic Core subjects + 60% Practical Electrical Installation & Solar PV competencies.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['Applied Electrical Installation', 'Basic Circuit Theory & Wiring', 'OHS & Electrical Hand Tools']
          : stage === 'L2'
            ? ['Domestic & Industrial Wiring CBT', 'Solar PV & Renewable Installation', 'Electrical Machines & Controls']
            : ['Three-Phase Power & Motor Control', 'Industrial Switchgear & PLC Basics', 'Trade Portfolio & Attachment'],
    },
    {
      id: 'tvet_welding_mechanical',
      label: `Welding, Fabrication & Mechanical Fitting (${levelLabel})`,
      shortLabel: 'Welding & Mechanical',
      category: 'CTVET Trade',
      description: 'CTVET Generic Core + Practical Arc/MIG/TIG Welding, Sheet Metal & CNC Fabrication.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['Welding & Fabrication Practice', 'Sheet Metal Layout & Cutting', 'Workshop Safety & Trade Math']
          : stage === 'L2'
            ? ['Arc & MIG Welding Competency', 'Pipe Welding & Metallurgy', 'Lathe & Milling Operations']
            : ['Structural Steel & CNC Fabrication', 'Non-Destructive Weld Testing (NDT)', 'Trade Portfolio & Attachment'],
    },
    {
      id: 'tvet_automotive',
      label: `Automotive Engineering & Diagnostics (${levelLabel})`,
      shortLabel: 'Automotive Tech',
      category: 'CTVET Trade',
      description: 'CTVET Generic Core + Vehicle Engine, Chassis, Auto-Electrical & OBD Diagnostics.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['Engine Systems & Maintenance', 'Suspension, Steering & Brakes', 'Workshop Tools & Bench Practice']
          : stage === 'L2'
            ? ['Automobile Mechanics & Diagnostics', 'Auto-Electrical & Ignition Systems', 'Powertrain & Transmission']
            : ['EFI & Electronic Engine Management', 'Hybrid / Diesel Diagnostics CBT', 'Trade Portfolio & Attachment'],
    },
    {
      id: 'tvet_construction_plumbing',
      label: `Building Construction, Carpentry & Plumbing (${levelLabel})`,
      shortLabel: 'Construction & Plumbing',
      category: 'CTVET Trade',
      description: 'CTVET Generic Core + Masonry/Concreting, Carpentry & Joinery, Plumbing & Gas Tech.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['Blocklaying & Concreting Basics', 'Carpentry & Joinery Hand Skills', 'Basic Plumbing & Pipe Fitting']
          : stage === 'L2'
            ? ['Structural Masonry & Plastering', 'Cabinet Making & Roofing Carpentry', 'Plumbing & Gas Technology CBT']
            : ['Architectural AutoCAD & Site Supervision', 'Quantity Estimation & Tendering', 'Trade Portfolio & Attachment'],
    },
    {
      id: 'tvet_ict_software',
      label: `ICT, Software & Hardware Networking (${levelLabel})`,
      shortLabel: 'ICT & Software',
      category: 'CTVET Trade',
      description: 'CTVET Generic Core + Computer Hardware, Structured Cabling & Software Engineering CBT.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['ICT & Hardware Maintenance', 'Operating Systems & Office Automation', 'Basic Electronics & Logic']
          : stage === 'L2'
            ? ['Web & Database Application Dev', 'LAN Switching & Structured Cabling', 'Microcontroller & Embedded Practice']
            : ['Software & Network Engineering CBT', 'Cybersecurity & Cloud Operations', 'Trade Portfolio & Attachment'],
    },
    {
      id: 'tvet_hospitality_catering',
      label: `Hospitality, Catering & Culinary Arts (${levelLabel})`,
      shortLabel: 'Hospitality & Catering',
      category: 'CTVET Trade',
      description: 'CTVET Generic Core + Culinary Production, Food Hygiene, Pastry & Hotel Operations.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['Hospitality & Catering Operations', 'Food Hygiene & Kitchen Safety (HACCP)', 'Basic Cookery Methods']
          : stage === 'L2'
            ? ['Culinary Arts & Menu Planning', 'Pastry, Bakery & Confectionery', 'Food & Beverage Service']
            : ['Institutional & Hotel Management', 'Event Catering & Food Costing', 'Trade Portfolio & Attachment'],
    },
    {
      id: 'tvet_fashion_cosmetology',
      label: `Fashion Design, Garment & Cosmetology (${levelLabel})`,
      shortLabel: 'Fashion & Cosmetology',
      category: 'CTVET Trade',
      description: 'CTVET Generic Core + Pattern Drafting, Garment Making, Textiles & Beauty Culture.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['Fashion Design & Garment Construction', 'Hand & Machine Sewing Basics', 'Cosmetology & Salon Hygiene']
          : stage === 'L2'
            ? ['Pattern Drafting & Tailoring', 'Textile Print & Dye Design', 'Hair Styling & Skin Therapy']
            : ['Couture & Production Merchandising', 'Enterprise & Salon Business Management', 'Trade Portfolio & Attachment'],
    },
    {
      id: 'tvet_hvac_agri',
      label: `Refrigeration/HVAC & Agro-Processing (${levelLabel})`,
      shortLabel: 'HVAC & Agribusiness',
      category: 'CTVET Trade',
      description: 'CTVET Generic Core + Refrigeration/HVAC Servicing or Post-Harvest Value Chain Tech.',
      coreSubjects: CTVET_GENERIC_CORE,
      electiveSubjects:
        stage === 'L1'
          ? ['Thermodynamics & Piping Basics', 'General Agriculture & Tooling', 'Cold Chain Safety']
          : stage === 'L2'
            ? ['Refrigeration & HVAC Servicing', 'Post-Harvest & Agro-Processing Tech', 'Greenhouse & Irrigation Controls']
            : ['Commercial Chiller & VRF Diagnostics', 'Agribusiness Value Chain Enterprise', 'Trade Portfolio & Attachment'],
    },
  ];
}

const IB_MYP_SUBJECT_GROUPS: CurriculumProgrammeDef[] = [
  {
    id: 'ib_myp_g1_lang_lit',
    label: 'Group 1: Language & Literature',
    shortLabel: 'G1 Language & Lit',
    category: 'Subject Group',
    description: 'MYP Mother-Tongue / First Language analytical reading, media critique, and literary inquiry.',
    coreSubjects: ['MYP Approaches to Learning (ATL)', 'MYP Interdisciplinary Unit (IDU)'],
    electiveSubjects: ['MYP English Language & Literature', 'World Literature & Rhetoric', 'Media & Literary Criticism'],
  },
  {
    id: 'ib_myp_g2_lang_acq',
    label: 'Group 2: Language Acquisition',
    shortLabel: 'G2 Language Acquisition',
    category: 'Subject Group',
    description: 'Phased additional language learning (Phases 1–6) developing intercultural fluency.',
    coreSubjects: ['MYP Approaches to Learning (ATL)'],
    electiveSubjects: ['MYP French Acquisition (Phases 1–6)', 'MYP Spanish Acquisition', 'MYP Arabic / Mandarin Acquisition'],
  },
  {
    id: 'ib_myp_g3_ind_soc',
    label: 'Group 3: Individuals & Societies',
    shortLabel: 'G3 Individuals & Soc.',
    category: 'Subject Group',
    description: 'Humanities & Social Inquiry integrating History, Geography, Economics, and Global Politics.',
    coreSubjects: ['MYP Interdisciplinary Unit (IDU)'],
    electiveSubjects: ['MYP Integrated Humanities', 'World History', 'Geography & Sustainability', 'Global Politics & Economics'],
  },
  {
    id: 'ib_myp_g4_sciences',
    label: 'Group 4: Sciences',
    shortLabel: 'G4 Sciences',
    category: 'Subject Group',
    description: 'Criterion-based experimental investigation across Integrated or Modular Biology, Chemistry & Physics.',
    coreSubjects: ['MYP Approaches to Learning (ATL)'],
    electiveSubjects: ['MYP Integrated Sciences', 'MYP Biology', 'MYP Chemistry', 'MYP Physics', 'Environmental Systems'],
  },
  {
    id: 'ib_myp_g5_mathematics',
    label: 'Group 5: Mathematics',
    shortLabel: 'G5 Mathematics',
    category: 'Subject Group',
    description: 'MYP Standard and Extended Mathematics focusing on reasoning, patterns, and Criterion D real-life modeling.',
    coreSubjects: ['MYP Approaches to Learning (ATL)'],
    electiveSubjects: ['MYP Standard Mathematics', 'MYP Extended Mathematics'],
  },
  {
    id: 'ib_myp_g6_arts',
    label: 'Group 6: Arts (Visual & Performing)',
    shortLabel: 'G6 Arts',
    category: 'Subject Group',
    description: 'Process-journal studio creation & performance across Visual Arts, Music, and Theatre.',
    coreSubjects: ['MYP Arts Process Journal'],
    electiveSubjects: ['MYP Visual Arts', 'MYP Music', 'MYP Theatre & Drama', 'MYP Media Arts'],
  },
  {
    id: 'ib_myp_g7_phe',
    label: 'Group 7: Physical & Health Education (PHE)',
    shortLabel: 'G7 Physical & Health',
    category: 'Subject Group',
    description: 'Holistic physical literacy, athletic coaching, tactical analysis, and personal wellbeing.',
    coreSubjects: ['MYP Health & Wellbeing'],
    electiveSubjects: ['MYP Physical & Health Education', 'Sports Science & Movement', 'Coaching & Athletics'],
  },
  {
    id: 'ib_myp_g8_design_proj',
    label: 'Group 8: Design & MYP Personal / Community Project',
    shortLabel: 'G8 Design & Projects',
    category: 'Subject Group',
    description: 'IB Design Cycle inquiry + statutory Community Project (MYP 3) / Personal Project (MYP 5).',
    coreSubjects: ['MYP Personal / Community Project', 'MYP Interdisciplinary Unit (IDU)'],
    electiveSubjects: ['MYP Digital Design', 'MYP Product Design', 'MYP Robotics & Systems Design'],
  },
];

const IB_DP_CORE = [
  'Theory of Knowledge (TOK)',
  'Extended Essay (EE)',
  'Creativity, Activity, Service (CAS)',
];

const IB_DP_SUBJECT_GROUPS: CurriculumProgrammeDef[] = [
  {
    id: 'ib_dp_g1',
    label: 'DP Group 1: Studies in Language & Literature',
    shortLabel: 'Group 1: Lang & Lit',
    category: 'Subject Group',
    description: 'Mandatory DP Core (TOK, EE, CAS) + Higher/Standard Level Literature & Language.',
    coreSubjects: IB_DP_CORE,
    electiveSubjects: ['IB DP English A: Literature (HL/SL)', 'IB DP English A: Language & Literature (HL/SL)'],
  },
  {
    id: 'ib_dp_g2',
    label: 'DP Group 2: Language Acquisition',
    shortLabel: 'Group 2: Lang Acquisition',
    category: 'Subject Group',
    description: 'Mandatory DP Core + Second Language Acquisition (Language B HL/SL or Ab Initio SL).',
    coreSubjects: IB_DP_CORE,
    electiveSubjects: ['IB DP French B (HL/SL)', 'IB DP Spanish B (HL/SL)', 'IB DP French / Mandarin Ab Initio (SL)'],
  },
  {
    id: 'ib_dp_g3',
    label: 'DP Group 3: Individuals & Societies',
    shortLabel: 'Group 3: Humanities',
    category: 'Subject Group',
    description: 'Mandatory DP Core + Economics, Business Management, History, Psychology, or Global Politics.',
    coreSubjects: IB_DP_CORE,
    electiveSubjects: ['IB DP Economics (HL/SL)', 'IB DP Business Management (HL/SL)', 'IB DP History (HL/SL)', 'IB DP Psychology (HL/SL)', 'IB DP Global Politics'],
  },
  {
    id: 'ib_dp_g4',
    label: 'DP Group 4: Experimental & Computer Sciences',
    shortLabel: 'Group 4: Sciences',
    category: 'Subject Group',
    description: 'Mandatory DP Core + Lab Science Internal Assessments (Physics, Chemistry, Biology, CS, ESS).',
    coreSubjects: IB_DP_CORE,
    electiveSubjects: ['IB DP Physics (HL/SL)', 'IB DP Chemistry (HL/SL)', 'IB DP Biology (HL/SL)', 'IB DP Computer Science (HL/SL)', 'IB DP Environmental Systems (SL)'],
  },
  {
    id: 'ib_dp_g5',
    label: 'DP Group 5: Mathematics (AA / AI)',
    shortLabel: 'Group 5: Mathematics',
    category: 'Subject Group',
    description: 'Mandatory DP Core + Analysis & Approaches (pure STEM) or Applications & Interpretation (modeling/stats).',
    coreSubjects: IB_DP_CORE,
    electiveSubjects: ['IB DP Math: Analysis & Approaches (HL/SL)', 'IB DP Math: Applications & Interpretation (HL/SL)'],
  },
  {
    id: 'ib_dp_g6',
    label: 'DP Group 6: The Arts (or 2nd Science/Humanities)',
    shortLabel: 'Group 6: The Arts',
    category: 'Subject Group',
    description: 'Mandatory DP Core + Visual Arts, Music, Theatre, or Film.',
    coreSubjects: IB_DP_CORE,
    electiveSubjects: ['IB DP Visual Arts (HL/SL)', 'IB DP Music (HL/SL)', 'IB DP Theatre (HL/SL)', 'IB DP Film (HL/SL)'],
  },
];

const UK_KS3_CORE = ['KS3 English Language & Literature', 'KS3 Mathematics', 'KS3 Science'];

const UK_KS3_PATHWAYS: CurriculumProgrammeDef[] = [
  {
    id: 'uk_ks3_core_stem',
    label: 'Core Statutory & Computing Track (KS3)',
    shortLabel: 'Core & Computing',
    category: 'Academic Pathway',
    description: 'DfE Compulsory Core (English, Maths, Science) + Statutory Computing, Citizenship & PSHE.',
    coreSubjects: UK_KS3_CORE,
    electiveSubjects: ['KS3 Computing & Algorithms', 'Citizenship & PSHE', 'Religious Education (RE)', 'Physical Education'],
  },
  {
    id: 'uk_ks3_humanities_mfl',
    label: 'Humanities & Modern Foreign Languages (EBacc Foundation)',
    shortLabel: 'Humanities & MFL',
    category: 'Academic Pathway',
    description: 'DfE Compulsory Core + Statutory History, Geography & Modern Foreign Languages.',
    coreSubjects: UK_KS3_CORE,
    electiveSubjects: ['KS3 History', 'KS3 Geography', 'KS3 French (MFL)', 'KS3 Spanish (MFL)'],
  },
  {
    id: 'uk_ks3_design_arts',
    label: 'Design & Technology and Creative Arts',
    shortLabel: 'Design & Arts',
    category: 'Academic Pathway',
    description: 'DfE Compulsory Core + Design & Technology (Materials/Food), Art & Design, Music & Drama.',
    coreSubjects: UK_KS3_CORE,
    electiveSubjects: ['Design & Technology (Workshop)', 'Food Preparation & Nutrition', 'Art & Design', 'Music', 'Drama'],
  },
];

const UK_KS4_CORE = [
  'GCSE English Language',
  'GCSE English Literature',
  'GCSE Mathematics',
  'GCSE Combined Science',
  'Physical Education (Statutory)',
  'Citizenship & PSHE',
];

const UK_KS4_PATHWAYS: CurriculumProgrammeDef[] = [
  {
    id: 'uk_ks4_triple_stem',
    label: 'Triple Science & STEM GCSE Pathway',
    shortLabel: 'Triple Science / STEM',
    category: 'Academic Pathway',
    description: 'Compulsory GCSE Core + Separate Physics, Chemistry, Biology, Further Maths & Computer Science.',
    coreSubjects: UK_KS4_CORE,
    electiveSubjects: ['GCSE Physics', 'GCSE Chemistry', 'GCSE Biology', 'GCSE Further Mathematics', 'GCSE Computer Science', 'GCSE Design & Technology'],
  },
  {
    id: 'uk_ks4_ebacc_hum',
    label: 'EBacc Humanities & Modern Languages Pathway',
    shortLabel: 'EBacc Humanities',
    category: 'Academic Pathway',
    description: 'Compulsory GCSE Core + English Baccalaureate History, Geography & Modern Languages.',
    coreSubjects: UK_KS4_CORE,
    electiveSubjects: ['GCSE History', 'GCSE Geography', 'GCSE French', 'GCSE Spanish', 'GCSE Religious Studies'],
  },
  {
    id: 'uk_ks4_business_tech',
    label: 'Business, Economics & Digital Enterprise',
    shortLabel: 'Business & Digital',
    category: 'Academic Pathway',
    description: 'Compulsory GCSE Core + GCSE Business, Economics, Computer Science & BTEC Digital IT.',
    coreSubjects: UK_KS4_CORE,
    electiveSubjects: ['GCSE Business Studies', 'GCSE Economics', 'GCSE Computer Science', 'BTEC Digital Information Technology'],
  },
  {
    id: 'uk_ks4_creative_arts',
    label: 'Creative, Expressive & Performing Arts',
    shortLabel: 'Creative Arts',
    category: 'Academic Pathway',
    description: 'Compulsory GCSE Core + Fine Art, Music, Drama, Media Studies & Food Prep.',
    coreSubjects: UK_KS4_CORE,
    electiveSubjects: ['GCSE Art & Design', 'GCSE Music', 'GCSE Drama', 'GCSE Media Studies', 'GCSE Food Preparation & Nutrition'],
  },
];

const UK_KS5_PATHWAYS: CurriculumProgrammeDef[] = [
  {
    id: 'uk_ks5_stem',
    label: 'Sixth Form STEM, Engineering & Medicine (A-Level)',
    shortLabel: 'STEM & Medicine',
    category: 'Academic Pathway',
    description: '3–4 Specialist A-Level subjects + Extended Project Qualification (EPQ).',
    coreSubjects: ['Extended Project Qualification (EPQ)'],
    electiveSubjects: ['A-Level Mathematics', 'A-Level Further Mathematics', 'A-Level Physics', 'A-Level Chemistry', 'A-Level Biology', 'A-Level Computer Science'],
  },
  {
    id: 'uk_ks5_econ_fin',
    label: 'Economics, Finance & Commerce (A-Level)',
    shortLabel: 'Economics & Finance',
    category: 'Academic Pathway',
    description: 'Economics, Business, Accounting & Mathematics preparation for degree pathways + EPQ.',
    coreSubjects: ['Extended Project Qualification (EPQ)'],
    electiveSubjects: ['A-Level Economics', 'A-Level Business', 'A-Level Accounting', 'A-Level Mathematics', 'A-Level Politics'],
  },
  {
    id: 'uk_ks5_hum_law',
    label: 'Humanities, Law & Social Sciences (A-Level)',
    shortLabel: 'Humanities & Law',
    category: 'Academic Pathway',
    description: 'Law, History, English Literature, Geography, Psychology & Languages + EPQ.',
    coreSubjects: ['Extended Project Qualification (EPQ)'],
    electiveSubjects: ['A-Level English Literature', 'A-Level History', 'A-Level Law', 'A-Level Geography', 'A-Level Psychology', 'A-Level French'],
  },
  {
    id: 'uk_ks5_arts',
    label: 'Creative Arts, Design & Media Portfolio (A-Level)',
    shortLabel: 'Arts & Portfolio',
    category: 'Academic Pathway',
    description: 'Fine Art, Graphic Design, Product Design, Theatre & Music + EPQ.',
    coreSubjects: ['Extended Project Qualification (EPQ)'],
    electiveSubjects: ['A-Level Fine Art', 'A-Level Design & Technology', 'A-Level Media Studies', 'A-Level Drama & Theatre', 'A-Level Music'],
  },
];

const CAM_LS_CORE = [
  'Cambridge Lower Secondary English',
  'Cambridge Lower Secondary Mathematics',
  'Cambridge Lower Secondary Science',
];

const CAM_LS_GROUPS: CurriculumProgrammeDef[] = [
  {
    id: 'cam_ls_stem',
    label: 'Core Checkpoint & STEM Inquiry (Stages 7–9)',
    shortLabel: 'Core & STEM',
    category: 'Academic Pathway',
    description: 'Cambridge Core Checkpoint subjects + Computing & Global Perspectives.',
    coreSubjects: CAM_LS_CORE,
    electiveSubjects: ['Cambridge Computing', 'Global Perspectives (Lower Sec)', 'STEM Investigation'],
  },
  {
    id: 'cam_ls_hum_arts',
    label: 'Humanities, Languages & Creative Arts (Stages 7–9)',
    shortLabel: 'Humanities & Arts',
    category: 'Academic Pathway',
    description: 'Cambridge Core Checkpoint + History, Geography, Modern Languages & Art/Music.',
    coreSubjects: CAM_LS_CORE,
    electiveSubjects: ['Cambridge History', 'Cambridge Geography', 'French (Cambridge Lower Sec)', 'Art & Design', 'Digital Literacy'],
  },
];

const CAM_IGCSE_ICE_GROUPS: CurriculumProgrammeDef[] = [
  {
    id: 'cam_igcse_g1',
    label: 'Cambridge ICE Group I: Languages',
    shortLabel: 'Group I: Languages',
    category: 'Subject Group',
    description: 'First & Second Languages required for the Cambridge ICE Diploma.',
    coreSubjects: ['IGCSE English Language (0500)'],
    electiveSubjects: ['English as a Second Language (0510)', 'Literature in English (0475)', 'French (0520)', 'Spanish (0530)'],
  },
  {
    id: 'cam_igcse_g2',
    label: 'Cambridge ICE Group II: Humanities & Social Sciences',
    shortLabel: 'Group II: Humanities',
    category: 'Subject Group',
    description: 'Economics, Geography, History, Global Perspectives & Sociology syllabi.',
    coreSubjects: ['IGCSE Global Perspectives (0457)'],
    electiveSubjects: ['IGCSE Economics (0455)', 'IGCSE Geography (0460)', 'IGCSE History (0470)', 'IGCSE Sociology (0495)'],
  },
  {
    id: 'cam_igcse_g3',
    label: 'Cambridge ICE Group III: Experimental Sciences',
    shortLabel: 'Group III: Sciences',
    category: 'Subject Group',
    description: 'Separate Physics/Chemistry/Biology or Co-ordinated Sciences (Double Award).',
    coreSubjects: ['IGCSE Co-ordinated Sciences (0654)'],
    electiveSubjects: ['IGCSE Physics (0625)', 'IGCSE Chemistry (0620)', 'IGCSE Biology (0610)', 'IGCSE Combined Science (0653)', 'Environmental Management (0680)'],
  },
  {
    id: 'cam_igcse_g4',
    label: 'Cambridge ICE Group IV: Mathematics',
    shortLabel: 'Group IV: Mathematics',
    category: 'Subject Group',
    description: 'Core, Extended, International, and Additional Mathematics syllabi.',
    coreSubjects: ['IGCSE Mathematics Core/Extended (0580)'],
    electiveSubjects: ['IGCSE Extended Mathematics (0580)', 'IGCSE International Mathematics (0607)', 'IGCSE Additional Mathematics (0606)'],
  },
  {
    id: 'cam_igcse_g5',
    label: 'Cambridge ICE Group V: Creative, Technical & Vocational',
    shortLabel: 'Group V: Tech & Commerce',
    category: 'Subject Group',
    description: 'Computer Science, ICT, Business Studies, Accounting, Art & Design, and Design & Tech.',
    coreSubjects: ['IGCSE Computer Science (0478)'],
    electiveSubjects: ['IGCSE Information & Comm. Tech (0417)', 'IGCSE Business Studies (0450)', 'IGCSE Accounting (0452)', 'IGCSE Art & Design (0400)', 'IGCSE Design & Technology (0445)'],
  },
];

const CAM_ALEVEL_PATHWAYS: CurriculumProgrammeDef[] = [
  {
    id: 'cam_al_stem',
    label: 'Cambridge AICE / A-Level Sciences & Computing',
    shortLabel: 'Sciences & Math',
    category: 'Academic Pathway',
    description: 'Specialist Cambridge AS/A-Level STEM subjects + English General Paper / Global Perspectives.',
    coreSubjects: ['English General Paper (8021)', 'Cambridge Global Perspectives & Research (9239)'],
    electiveSubjects: ['A-Level Mathematics (9709)', 'A-Level Further Mathematics (9231)', 'A-Level Physics (9702)', 'A-Level Chemistry (9701)', 'A-Level Biology (9700)', 'A-Level Computer Science (9618)'],
  },
  {
    id: 'cam_al_commerce',
    label: 'Cambridge AS/A-Level Commerce, Economics & Accounting',
    shortLabel: 'Commerce & Economics',
    category: 'Academic Pathway',
    description: 'Specialist Economics, Business, Accounting & Mathematics + AICE Core.',
    coreSubjects: ['English General Paper (8021)', 'Cambridge Global Perspectives & Research (9239)'],
    electiveSubjects: ['A-Level Economics (9708)', 'A-Level Business (9609)', 'A-Level Accounting (9706)', 'A-Level Mathematics (9709)'],
  },
  {
    id: 'cam_al_humanities',
    label: 'Cambridge AS/A-Level Humanities, Law & Literature',
    shortLabel: 'Humanities & Law',
    category: 'Academic Pathway',
    description: 'History, Law, Literature, Geography & Psychology + AICE Core.',
    coreSubjects: ['English General Paper (8021)', 'Cambridge Global Perspectives & Research (9239)'],
    electiveSubjects: ['A-Level History (9489)', 'A-Level Law (9084)', 'A-Level Literature in English (9695)', 'A-Level Geography (9696)', 'A-Level Psychology (9990)'],
  },
];

const US_HS_CORE = [
  'High School English Language Arts (ELA)',
  'College Prep Mathematics',
  'NGSS Lab Science',
  'US & World History / Government',
  'Physical & Health Education',
];

const US_HS_PATHWAYS: CurriculumProgrammeDef[] = [
  {
    id: 'us_hs_stem',
    label: 'STEM, Engineering & AP Sciences Concentration',
    shortLabel: 'STEM & AP Science',
    category: 'Academic Pathway',
    description: 'High School Graduation Core + Honors/AP Calculus, Physics, Chemistry, Biology & CS.',
    coreSubjects: US_HS_CORE,
    electiveSubjects: ['AP Calculus AB / BC', 'AP Statistics', 'AP Physics 1 / C', 'AP Chemistry', 'AP Biology', 'AP Computer Science A', 'AP Computer Science Principles'],
  },
  {
    id: 'us_hs_humanities',
    label: 'Humanities, Social Studies & AP Seminar Track',
    shortLabel: 'Humanities & AP',
    category: 'Academic Pathway',
    description: 'Graduation Core + AP English Language/Lit, AP Histories, Government, Psychology & World Languages.',
    coreSubjects: US_HS_CORE,
    electiveSubjects: ['AP English Language & Composition', 'AP English Literature', 'AP US History', 'AP World History', 'AP US Government & Politics', 'AP Psychology', 'Spanish / French III–IV'],
  },
  {
    id: 'us_hs_business_cte',
    label: 'Business, Economics & Career/Tech Education (CTE)',
    shortLabel: 'Business & CTE',
    category: 'Academic Pathway',
    description: 'Graduation Core + AP Macroeconomics/Microeconomics, Financial Accounting, Entrepreneurship & Digital Media.',
    coreSubjects: US_HS_CORE,
    electiveSubjects: ['AP Macroeconomics', 'AP Microeconomics', 'Financial Accounting', 'Entrepreneurship & Marketing (CTE)', 'Digital Media & Graphic Design'],
  },
];

export const CURRICULUM_CLASS_CATALOG: Record<CurriculumFrameworkId, CurriculumClassLevelDef[]> = {
  ges_nacca_primary: [
    {
      id: 'nacca_nursery_1',
      label: 'Nursery 1',
      stageGroup: 'Early Years (Nursery)',
      schoolLevel: 'Nursery',
      defaultClassName: 'Nursery 1',
      equivalentSpan: 'Age 2–3 · Pre-KG Foundation',
      defaultSubjects: [
        'Pre-Literacy & Rhymes',
        'Pre-Numeracy & Shapes',
        'Creative Arts & Motor Play',
        'Environmental & Health Habits',
      ],
    },
    {
      id: 'nacca_nursery_2',
      label: 'Nursery 2',
      stageGroup: 'Early Years (Nursery)',
      schoolLevel: 'Nursery',
      defaultClassName: 'Nursery 2',
      equivalentSpan: 'Age 3–4 · Pre-KG Readiness',
      defaultSubjects: [
        'Phonics & Picture Reading',
        'Number Readiness (1–20)',
        'Creative Arts & Craft',
        'Our World & Social Habits',
      ],
    },
    {
      id: 'nacca_kg_1',
      label: 'KG 1',
      stageGroup: 'Kindergarten (KG 1–2)',
      schoolLevel: 'KG',
      defaultClassName: 'KG 1',
      equivalentSpan: 'NaCCA Early Grade KG 1',
      defaultSubjects: [
        'Language & Literacy',
        'Numeracy',
        'Our World & Our People (OWOP)',
        'Creative Arts',
        'Physical Development',
      ],
    },
    {
      id: 'nacca_kg_2',
      label: 'KG 2',
      stageGroup: 'Kindergarten (KG 1–2)',
      schoolLevel: 'KG',
      defaultClassName: 'KG 2',
      equivalentSpan: 'NaCCA Early Grade KG 2',
      defaultSubjects: [
        'Language & Literacy',
        'Numeracy',
        'Our World & Our People (OWOP)',
        'Creative Arts',
        'Pre-Computing & Play',
      ],
    },
    ...([1, 2, 3] as const).map((n) => ({
      id: `nacca_b${n}`,
      label: `Basic ${n} (Primary ${n})`,
      stageGroup: 'Lower Primary (B1–B3)',
      schoolLevel: 'Primary' as SchoolLevel,
      defaultClassName: `Basic ${n}`,
      equivalentSpan: `NaCCA Primary B${n}`,
      defaultSubjects: [
        'English Language',
        'Mathematics',
        'Integrated Science',
        'Our World & Our People (OWOP)',
        'Ghanaian Language',
        'Creative Arts & Design',
        'Religious & Moral Education (RME)',
        'Computing (ICT)',
        'Physical & Health Education',
      ],
    })),
    ...([4, 5, 6] as const).map((n) => ({
      id: `nacca_b${n}`,
      label: `Basic ${n} (Primary ${n})`,
      stageGroup: 'Upper Primary (B4–B6)',
      schoolLevel: 'Primary' as SchoolLevel,
      defaultClassName: `Basic ${n}`,
      equivalentSpan: `NaCCA Primary B${n}`,
      defaultSubjects: [
        'English Language',
        'Mathematics',
        'Integrated Science',
        'Our World & Our People (OWOP)',
        'Computing (ICT)',
        'Creative Arts & Design',
        'Ghanaian Language',
        'French',
        'Religious & Moral Education (RME)',
        'Physical & Health Education',
      ],
    })),
  ],
  ges_ccp_bece: [
    {
      id: 'ccp_jhs_1',
      label: 'JHS 1 (Basic 7)',
      stageGroup: 'Common Core JHS (B7–B9)',
      schoolLevel: 'JHS',
      defaultClassName: 'JHS 1',
      equivalentSpan: 'GES CCP Basic 7',
      defaultSubjects: [
        'Core Mathematics',
        'English Language',
        'Integrated Science',
        'Social Studies',
        'Career Technology',
        'Creative Arts & Design',
        'Computing',
        'Ghanaian Language',
        'French',
        'Religious & Moral Education (RME)',
      ],
    },
    {
      id: 'ccp_jhs_2',
      label: 'JHS 2 (Basic 8)',
      stageGroup: 'Common Core JHS (B7–B9)',
      schoolLevel: 'JHS',
      defaultClassName: 'JHS 2',
      equivalentSpan: 'GES CCP Basic 8',
      defaultSubjects: [
        'Core Mathematics',
        'English Language',
        'Integrated Science',
        'Social Studies',
        'Career Technology',
        'Creative Arts & Design',
        'Computing',
        'Ghanaian Language',
        'French',
        'Religious & Moral Education (RME)',
      ],
    },
    {
      id: 'ccp_jhs_3',
      label: 'JHS 3 (Basic 9 · BECE)',
      stageGroup: 'Common Core JHS (B7–B9)',
      schoolLevel: 'JHS',
      defaultClassName: 'JHS 3',
      equivalentSpan: 'GES CCP Basic 9 · BECE Candidate',
      defaultSubjects: [
        'Core Mathematics',
        'English Language',
        'Integrated Science',
        'Social Studies',
        'Career Technology',
        'Creative Arts & Design',
        'Computing',
        'Ghanaian Language',
        'French',
        'Religious & Moral Education (RME)',
      ],
    },
  ],
  ges_shs_wassce: [
    {
      id: 'shs_1',
      label: 'SHS 1',
      stageGroup: 'Senior High (SHS 1–3)',
      schoolLevel: 'SHS',
      defaultClassName: 'SHS 1',
      equivalentSpan: 'WAEC SHS Year 1 · Programme Core & Electives',
      programmeSelectorLabel: 'SHS Programme',
      programmeStructureRule: 'GES/NaCCA SHS Rule: Mandatory Core Subjects + 3–4 Programme-Specific Electives (7–9 WASSCE Subjects).',
      programmes: GES_SHS_PROGRAMMES,
      defaultSubjects: [
        ...GES_SHS_CORE_SUBJECTS,
        'Elective Physics',
        'Elective Chemistry',
        'Elective Biology',
        'Elective Mathematics',
        'Economics',
        'Government',
        'Financial Accounting',
        'General Knowledge in Art (GKA)',
      ],
    },
    {
      id: 'shs_2',
      label: 'SHS 2',
      stageGroup: 'Senior High (SHS 1–3)',
      schoolLevel: 'SHS',
      defaultClassName: 'SHS 2',
      equivalentSpan: 'WAEC SHS Year 2 · Programme Core & Electives',
      programmeSelectorLabel: 'SHS Programme',
      programmeStructureRule: 'GES/NaCCA SHS Rule: Mandatory Core Subjects (incl. Year 2 Computing/Robotics) + 3–4 Programme Electives.',
      programmes: GES_SHS_PROGRAMMES,
      defaultSubjects: [
        ...GES_SHS_CORE_SUBJECTS,
        'Elective Physics',
        'Elective Chemistry',
        'Elective Biology',
        'Elective Mathematics',
        'Economics',
        'Geography',
        'Financial Accounting',
        'Cost Accounting',
      ],
    },
    {
      id: 'shs_3',
      label: 'SHS 3 (WASSCE Candidates)',
      stageGroup: 'Senior High (SHS 1–3)',
      schoolLevel: 'SHS',
      defaultClassName: 'SHS 3',
      equivalentSpan: 'WAEC WASSCE Final Year · Programme Tracks',
      programmeSelectorLabel: 'SHS Programme',
      programmeStructureRule: 'WASSCE Candidate Rule: Examine 7–9 subjects spanning Core + Chosen SHS Programme Electives.',
      programmes: GES_SHS_PROGRAMMES,
      defaultSubjects: [
        ...GES_SHS_CORE_SUBJECTS,
        'Elective Physics',
        'Elective Chemistry',
        'Elective Biology',
        'Elective Mathematics',
        'Economics',
        'Government',
        'Literature-in-English',
        'Financial Accounting',
        'General Knowledge in Art (GKA)',
      ],
    },
  ],
  cambridge_international: [
    {
      id: 'cam_nursery',
      label: 'Cambridge Early Years · Nursery',
      stageGroup: 'Cambridge Early Years',
      schoolLevel: 'Nursery',
      defaultClassName: 'Cambridge Nursery',
      equivalentSpan: 'Nursery Equiv. · Age 3–4',
      defaultSubjects: [
        'Communication & Early Literacy',
        'Mathematical Thinking',
        'Creative Expression',
        'Understanding the World',
      ],
    },
    {
      id: 'cam_kg',
      label: 'Cambridge Early Years · Reception (KG)',
      stageGroup: 'Cambridge Early Years',
      schoolLevel: 'KG',
      defaultClassName: 'Cambridge Reception',
      equivalentSpan: 'KG Equiv. · Age 4–5',
      defaultSubjects: [
        'Cambridge Early Years English',
        'Early Mathematics',
        'Creative Arts & Play',
        'Understanding the World',
      ],
    },
    ...([1, 2, 3, 4, 5, 6] as const).map((s) => ({
      id: `cam_stage_${s}`,
      label: `Cambridge Primary · Stage ${s} (Year ${s})`,
      stageGroup: 'Cambridge Primary (Stages 1–6)',
      schoolLevel: 'Primary' as SchoolLevel,
      defaultClassName: `Cambridge Stage ${s}`,
      equivalentSpan: `Primary B${s} Equiv.${s === 6 ? ' · Primary Checkpoint' : ''}`,
      defaultSubjects: [
        'Cambridge Primary English',
        'Cambridge Primary Mathematics',
        'Cambridge Primary Science',
        'Cambridge Computing',
        'Global Perspectives',
        'Art & Design',
        'Physical Education',
      ],
    })),
    ...([7, 8, 9] as const).map((s) => ({
      id: `cam_stage_${s}`,
      label: `Cambridge Lower Secondary · Stage ${s} (Year ${s})${s === 9 ? ' · Checkpoint' : ''}`,
      stageGroup: 'Cambridge Lower Secondary (Stages 7–9)',
      schoolLevel: 'JHS' as SchoolLevel,
      defaultClassName: `Cambridge Stage ${s}`,
      equivalentSpan: `JHS ${s - 6} Equiv.`,
      programmeSelectorLabel: 'Subject Grouping',
      programmeStructureRule: 'Cambridge Lower Secondary: Checkpoint Core (English, Math, Science) + Specialist STEM or Humanities.',
      programmes: CAM_LS_GROUPS,
      defaultSubjects: [
        ...CAM_LS_CORE,
        'Cambridge Computing',
        'Global Perspectives (Lower Sec)',
        'Cambridge History',
        'Cambridge Geography',
      ],
    })),
    {
      id: 'cam_igcse_y10',
      label: 'Cambridge IGCSE · Year 10 (SHS 1 Equiv.)',
      stageGroup: 'Cambridge Upper Secondary (IGCSE)',
      schoolLevel: 'SHS',
      defaultClassName: 'IGCSE Year 10',
      equivalentSpan: 'SHS 1 Equiv.',
      programmeSelectorLabel: 'IGCSE / ICE Subject Group',
      programmeStructureRule: 'Cambridge IGCSE ICE Diploma spans 5 Subject Groups (Languages, Humanities, Sciences, Math, Creative/Tech).',
      programmes: CAM_IGCSE_ICE_GROUPS,
      defaultSubjects: [
        'IGCSE English Language (0500)',
        'IGCSE Mathematics Core/Extended (0580)',
        'IGCSE Physics (0625)',
        'IGCSE Chemistry (0620)',
        'IGCSE Biology (0610)',
        'IGCSE Computer Science (0478)',
        'IGCSE Economics (0455)',
        'IGCSE Business Studies (0450)',
      ],
    },
    {
      id: 'cam_igcse_y11',
      label: 'Cambridge IGCSE · Year 11 (SHS 2 Equiv.)',
      stageGroup: 'Cambridge Upper Secondary (IGCSE)',
      schoolLevel: 'SHS',
      defaultClassName: 'IGCSE Year 11',
      equivalentSpan: 'SHS 2 Equiv.',
      programmeSelectorLabel: 'IGCSE / ICE Subject Group',
      programmeStructureRule: 'Cambridge IGCSE ICE Diploma spans 5 Subject Groups (Languages, Humanities, Sciences, Math, Creative/Tech).',
      programmes: CAM_IGCSE_ICE_GROUPS,
      defaultSubjects: [
        'IGCSE English Language (0500)',
        'IGCSE Extended Mathematics (0580)',
        'IGCSE Additional Mathematics (0606)',
        'IGCSE Co-ordinated Sciences (0654)',
        'IGCSE Computer Science (0478)',
        'IGCSE Economics (0455)',
        'IGCSE Global Perspectives (0457)',
      ],
    },
    {
      id: 'cam_alevel_y12_13',
      label: 'Cambridge AS & A-Level · Year 12–13 (SHS 3 Equiv.)',
      stageGroup: 'Cambridge Advanced (AS / A-Level)',
      schoolLevel: 'SHS',
      defaultClassName: 'Cambridge A-Level',
      equivalentSpan: 'SHS 3 / Sixth Form Equiv.',
      programmeSelectorLabel: 'A-Level / AICE Pathway',
      programmeStructureRule: 'Cambridge AS & A-Level: 3–4 specialist subjects within chosen degree pathway + General Paper / Global Perspectives.',
      programmes: CAM_ALEVEL_PATHWAYS,
      defaultSubjects: [
        'English General Paper (8021)',
        'A-Level Mathematics (9709)',
        'A-Level Physics (9702)',
        'A-Level Chemistry (9701)',
        'A-Level Biology (9700)',
        'A-Level Computer Science (9618)',
        'A-Level Economics (9708)',
      ],
    },
  ],
  british_national: [
    {
      id: 'brit_eyfs_nursery',
      label: 'EYFS · Nursery (Age 3–4)',
      stageGroup: 'EYFS (Early Years Foundation Stage)',
      schoolLevel: 'Nursery',
      defaultClassName: 'EYFS Nursery',
      equivalentSpan: 'Nursery Equiv.',
      defaultSubjects: [
        'Communication & Language',
        'EYFS Phonics & Early Reading',
        'Early Mathematics',
        'Expressive Arts & Design',
        'Understanding the World',
      ],
    },
    {
      id: 'brit_eyfs_reception',
      label: 'EYFS · Reception (KG Equiv.)',
      stageGroup: 'EYFS (Early Years Foundation Stage)',
      schoolLevel: 'KG',
      defaultClassName: 'EYFS Reception',
      equivalentSpan: 'KG Equiv.',
      defaultSubjects: [
        'EYFS Literacy & Phonics',
        'EYFS Number Mastery',
        'Expressive Arts & Design',
        'Personal, Social & Emotional Dev.',
      ],
    },
    ...([1, 2] as const).map((y) => ({
      id: `brit_ks1_y${y}`,
      label: `Key Stage 1 · Year ${y}`,
      stageGroup: 'Key Stage 1 (Years 1–2)',
      schoolLevel: 'Primary' as SchoolLevel,
      defaultClassName: `Year ${y} (KS1)`,
      equivalentSpan: `KS1 · Primary B${y} Equiv.`,
      defaultSubjects: [
        'KS1 English & Phonics',
        'KS1 Mathematics',
        'KS1 Science',
        'Computing',
        'History & Geography',
        'Art & Design',
      ],
    })),
    ...([3, 4, 5, 6] as const).map((y) => ({
      id: `brit_ks2_y${y}`,
      label: `Key Stage 2 · Year ${y}${y === 6 ? ' (SATs)' : ''}`,
      stageGroup: 'Key Stage 2 (Years 3–6)',
      schoolLevel: 'Primary' as SchoolLevel,
      defaultClassName: `Year ${y} (KS2)`,
      equivalentSpan: `KS2 · Primary B${y} Equiv.`,
      defaultSubjects: [
        'KS2 English (Reading & SPaG)',
        'KS2 Mathematics',
        'KS2 Science',
        'Computing',
        'History',
        'Geography',
        'Languages (French)',
      ],
    })),
    ...([7, 8, 9] as const).map((y) => ({
      id: `brit_ks3_y${y}`,
      label: `Key Stage 3 · Year ${y} (JHS ${y - 6} Equiv.)`,
      stageGroup: 'Key Stage 3 (Years 7–9)',
      schoolLevel: 'JHS' as SchoolLevel,
      defaultClassName: `Year ${y} (KS3)`,
      equivalentSpan: `KS3 · JHS ${y - 6} Equiv.`,
      programmeSelectorLabel: 'KS3 Curriculum Area',
      programmeStructureRule: 'DfE Key Stage 3: Compulsory Core (English, Maths, Science) + Statutory Foundation & EBacc Areas.',
      programmes: UK_KS3_PATHWAYS,
      defaultSubjects: [
        ...UK_KS3_CORE,
        'KS3 Computing & Algorithms',
        'KS3 History',
        'KS3 Geography',
        'Design & Technology (Workshop)',
      ],
    })),
    {
      id: 'brit_ks4_y10',
      label: 'Key Stage 4 · Year 10 (GCSE / SHS 1 Equiv.)',
      stageGroup: 'Key Stage 4 (GCSE Years 10–11)',
      schoolLevel: 'SHS',
      defaultClassName: 'Year 10 (KS4 GCSE)',
      equivalentSpan: 'KS4 · SHS 1 Equiv.',
      programmeSelectorLabel: 'KS4 GCSE / EBacc Pathway',
      programmeStructureRule: 'DfE Key Stage 4: Statutory GCSE Core + Entitlement Option Blocks (Triple Science, EBacc, Business, Arts).',
      programmes: UK_KS4_PATHWAYS,
      defaultSubjects: [
        ...UK_KS4_CORE,
        'GCSE Physics',
        'GCSE Chemistry',
        'GCSE Biology',
        'GCSE Computer Science',
        'GCSE Business Studies',
        'GCSE History',
      ],
    },
    {
      id: 'brit_ks4_y11',
      label: 'Key Stage 4 · Year 11 (GCSE / SHS 2 Equiv.)',
      stageGroup: 'Key Stage 4 (GCSE Years 10–11)',
      schoolLevel: 'SHS',
      defaultClassName: 'Year 11 (KS4 GCSE)',
      equivalentSpan: 'KS4 · SHS 2 Equiv.',
      programmeSelectorLabel: 'KS4 GCSE / EBacc Pathway',
      programmeStructureRule: 'DfE Key Stage 4: Statutory GCSE Core + Entitlement Option Blocks (Triple Science, EBacc, Business, Arts).',
      programmes: UK_KS4_PATHWAYS,
      defaultSubjects: [
        ...UK_KS4_CORE,
        'GCSE Further Mathematics',
        'GCSE Physics',
        'GCSE Chemistry',
        'GCSE Biology',
        'GCSE Computer Science',
        'GCSE Economics',
      ],
    },
    {
      id: 'brit_ks5_y12_13',
      label: 'Key Stage 5 · Year 12–13 Sixth Form (SHS 3 Equiv.)',
      stageGroup: 'Key Stage 5 (Sixth Form A-Level)',
      schoolLevel: 'SHS',
      defaultClassName: 'Year 12–13 (KS5)',
      equivalentSpan: 'KS5 · SHS 3 Equiv.',
      programmeSelectorLabel: 'Sixth Form A-Level Track',
      programmeStructureRule: 'Key Stage 5 (Sixth Form): Specialize in 3–4 A-Level subjects aligned to university pathway + EPQ.',
      programmes: UK_KS5_PATHWAYS,
      defaultSubjects: [
        'Extended Project Qualification (EPQ)',
        'A-Level Mathematics',
        'A-Level Physics',
        'A-Level Chemistry',
        'A-Level Biology',
        'A-Level Computer Science',
        'A-Level Economics',
      ],
    },
  ],
  ib_continuum: [
    {
      id: 'ib_pyp_nursery',
      label: 'IB PYP Early Years · Nursery',
      stageGroup: 'IB PYP Early Years',
      schoolLevel: 'Nursery',
      defaultClassName: 'IB PYP Nursery',
      equivalentSpan: 'Nursery Equiv.',
      defaultSubjects: [
        'Unit of Inquiry (UOI)',
        'Early Language Exploration',
        'Early Numeracy Inquiry',
        'Arts & Movement',
      ],
    },
    {
      id: 'ib_pyp_kg',
      label: 'IB PYP Early Years · Kindergarten',
      stageGroup: 'IB PYP Early Years',
      schoolLevel: 'KG',
      defaultClassName: 'IB PYP KG',
      equivalentSpan: 'KG Equiv.',
      defaultSubjects: [
        'Unit of Inquiry (UOI)',
        'PYP Language',
        'PYP Mathematics',
        'Visual & Performing Arts',
      ],
    },
    ...([1, 2, 3, 4, 5, 6] as const).map((p) => ({
      id: `ib_pyp_${p}`,
      label: `IB PYP ${p} (Primary ${p} Equiv.)`,
      stageGroup: 'IB Primary Years Programme (PYP 1–6)',
      schoolLevel: 'Primary' as SchoolLevel,
      defaultClassName: `IB PYP ${p}`,
      equivalentSpan: `Primary B${p} Equiv.`,
      defaultSubjects: [
        'Transdisciplinary Unit of Inquiry (UOI)',
        'IB PYP Language',
        'IB PYP Mathematics',
        'IB PYP Science & Social Studies',
        'World Languages (French)',
        'Arts & PSPE',
      ],
    })),
    ...([1, 2, 3] as const).map((m) => ({
      id: `ib_myp_${m}`,
      label: `IB MYP ${m} (JHS ${m} Equiv.)`,
      stageGroup: 'IB Middle Years Programme (MYP 1–3)',
      schoolLevel: 'JHS' as SchoolLevel,
      defaultClassName: `IB MYP ${m}`,
      equivalentSpan: `JHS ${m} Equiv.`,
      programmeSelectorLabel: 'IB MYP Subject Group (1–8)',
      programmeStructureRule: 'IB MYP spans 8 required Subject Groups + ATL Skills & Interdisciplinary Units (Community Project in MYP 3).',
      programmes: IB_MYP_SUBJECT_GROUPS,
      defaultSubjects: [
        'MYP English Language & Literature',
        'MYP Standard Mathematics',
        'MYP Integrated Sciences',
        'MYP Integrated Humanities',
        'MYP Digital Design',
        'MYP French Acquisition (Phases 1–6)',
      ],
    })),
    ...([4, 5] as const).map((m) => ({
      id: `ib_myp_${m}`,
      label: `IB MYP ${m} (SHS ${m - 3} Equiv.)`,
      stageGroup: 'IB Middle Years Programme (MYP 4–5)',
      schoolLevel: 'SHS' as SchoolLevel,
      defaultClassName: `IB MYP ${m}`,
      equivalentSpan: `SHS ${m - 3} Equiv.`,
      programmeSelectorLabel: 'IB MYP Subject Group (1–8)',
      programmeStructureRule: 'IB MYP 4–5: 8 Subject Groups with specialization options + compulsory MYP Personal Project (Yr 5).',
      programmes: IB_MYP_SUBJECT_GROUPS,
      defaultSubjects: [
        'MYP English Language & Literature',
        'MYP Extended Mathematics',
        'MYP Biology',
        'MYP Chemistry',
        'MYP Physics',
        'MYP Integrated Humanities',
        'MYP Personal / Community Project',
      ],
    })),
    {
      id: 'ib_dp_1_2',
      label: 'IB Diploma Programme · DP 1–2 (SHS 3 Equiv.)',
      stageGroup: 'IB Diploma Programme (DP 1–2)',
      schoolLevel: 'SHS',
      defaultClassName: 'IB Diploma (DP)',
      equivalentSpan: 'SHS 3 / Pre-University Equiv.',
      programmeSelectorLabel: 'IB DP Subject Group (1–6)',
      programmeStructureRule: 'IB Diploma: 1 subject from each of Groups 1–6 (3 HL + 3 SL) alongside mandatory DP Core (TOK, Extended Essay, CAS).',
      programmes: IB_DP_SUBJECT_GROUPS,
      defaultSubjects: [
        ...IB_DP_CORE,
        'IB DP English A: Literature (HL/SL)',
        'IB DP Math: Analysis & Approaches (HL/SL)',
        'IB DP Physics (HL/SL)',
        'IB DP Chemistry (HL/SL)',
        'IB DP Biology (HL/SL)',
        'IB DP Economics (HL/SL)',
      ],
    },
  ],
  american_common_core: [
    {
      id: 'us_prek3',
      label: 'Pre-K 3 (Nursery)',
      stageGroup: 'Early Childhood (Pre-K / KG)',
      schoolLevel: 'Nursery',
      defaultClassName: 'Pre-K 3 Nursery',
      equivalentSpan: 'Nursery Equiv.',
      defaultSubjects: [
        'Early Literacy & Storytime',
        'Counting & Pattern Play',
        'Sensory Arts & Discovery',
      ],
    },
    {
      id: 'us_kg',
      label: 'Pre-K 4 / Kindergarten',
      stageGroup: 'Early Childhood (Pre-K / KG)',
      schoolLevel: 'KG',
      defaultClassName: 'Kindergarten (US)',
      equivalentSpan: 'KG Equiv.',
      defaultSubjects: [
        'ELA Phonics & Foundations',
        'Common Core K Math',
        'NGSS Science Discovery',
        'Social Studies & Art',
      ],
    },
    ...([1, 2, 3, 4, 5, 6] as const).map((g) => ({
      id: `us_grade_${g}`,
      label: `Grade ${g} (Elementary · Primary ${g} Equiv.)`,
      stageGroup: 'Elementary School (Grades 1–6)',
      schoolLevel: 'Primary' as SchoolLevel,
      defaultClassName: `Grade ${g}`,
      equivalentSpan: `Primary B${g} Equiv.`,
      defaultSubjects: [
        `Grade ${g} English Language Arts (ELA)`,
        `Grade ${g} Common Core Math`,
        `Grade ${g} NGSS Science`,
        'Social Studies',
        'Computer Science & Art',
      ],
    })),
    ...([7, 8] as const).map((g) => ({
      id: `us_grade_${g}`,
      label: `Grade ${g} (Middle · JHS ${g - 6} Equiv.)`,
      stageGroup: 'Middle School (Grades 7–8)',
      schoolLevel: 'JHS' as SchoolLevel,
      defaultClassName: `Grade ${g}`,
      equivalentSpan: `JHS ${g - 6} Equiv.`,
      defaultSubjects: [
        `Grade ${g} ELA`,
        g === 7 ? 'Pre-Algebra (CCSS 7)' : 'Algebra I (CCSS 8)',
        'NGSS Physical & Life Science',
        'World History & Civics',
        'STEM & Coding',
      ],
    })),
    {
      id: 'us_grade_9',
      label: 'Grade 9 (High School Freshman · JHS 3 Equiv.)',
      stageGroup: 'High School / AP (Grades 9–12)',
      schoolLevel: 'JHS',
      defaultClassName: 'Grade 9',
      equivalentSpan: 'Freshman · JHS 3 Equiv.',
      programmeSelectorLabel: 'High School Concentration',
      programmeStructureRule: 'US High School Credit System: Graduation Core + Honors/AP or CTE Concentration Electives.',
      programmes: US_HS_PATHWAYS,
      defaultSubjects: [
        ...US_HS_CORE,
        'Geometry / Honors Algebra I',
        'AP Computer Science Principles',
      ],
    },
    {
      id: 'us_grade_10',
      label: 'Grade 10 (High School Sophomore · SHS 1 Equiv.)',
      stageGroup: 'High School / AP (Grades 9–12)',
      schoolLevel: 'SHS',
      defaultClassName: 'Grade 10',
      equivalentSpan: 'SHS 1 Equiv.',
      programmeSelectorLabel: 'High School Concentration',
      programmeStructureRule: 'US High School Credit System: Graduation Core + Honors/AP or CTE Concentration Electives.',
      programmes: US_HS_PATHWAYS,
      defaultSubjects: [
        ...US_HS_CORE,
        'Algebra II / Geometry',
        'AP Computer Science Principles',
        'AP World History',
      ],
    },
    {
      id: 'us_grade_11',
      label: 'Grade 11 (High School Junior · SHS 2 Equiv.)',
      stageGroup: 'High School / AP (Grades 9–12)',
      schoolLevel: 'SHS',
      defaultClassName: 'Grade 11',
      equivalentSpan: 'SHS 2 Equiv.',
      programmeSelectorLabel: 'High School / AP Track',
      programmeStructureRule: 'US High School Credit System: Graduation Core + AP / Honors Concentration Courses.',
      programmes: US_HS_PATHWAYS,
      defaultSubjects: [
        ...US_HS_CORE,
        'Pre-Calculus / Honors Algebra II',
        'AP English Language & Composition',
        'AP Physics 1 / C',
        'AP Chemistry',
      ],
    },
    {
      id: 'us_grade_12',
      label: 'Grade 12 (Senior / AP · SHS 3 Equiv.)',
      stageGroup: 'High School / AP (Grades 9–12)',
      schoolLevel: 'SHS',
      defaultClassName: 'Grade 12 (AP)',
      equivalentSpan: 'SHS 3 Equiv.',
      programmeSelectorLabel: 'Senior AP / CTE Track',
      programmeStructureRule: 'Senior Year GPA & AP Capstone: Core Credits + AP STEM, Humanities, or Business/CTE.',
      programmes: US_HS_PATHWAYS,
      defaultSubjects: [
        ...US_HS_CORE,
        'AP Calculus AB / BC',
        'AP English Literature',
        'AP Physics 1 / C',
        'AP Macroeconomics',
        'AP Computer Science A',
      ],
    },
  ],
  tvet_ctvet_cbt: [
    {
      id: 'tvet_pre_voc',
      label: 'Pre-Vocational Exploratory (JHS B7–B9 Career Tech)',
      stageGroup: 'Foundation Career Tech (JHS)',
      schoolLevel: 'JHS',
      defaultClassName: 'JHS Career Tech Bay',
      equivalentSpan: 'JHS 1–3 Pre-TVET Track',
      defaultSubjects: [
        'Career Technology (Pre-Technical)',
        'Home Economics & Catering Craft',
        'Basic Electronics & Hand Tools',
        'Technical Drawing & CAD Basics',
      ],
    },
    {
      id: 'tvet_level_1',
      label: 'CTVET NTVETQF Level 1 (Year 1 / SHS 1 Equiv.)',
      stageGroup: 'CTVET Certificate I–II (Technical SHS)',
      schoolLevel: 'TVET',
      defaultClassName: 'TVET Year 1 (CTVET L1)',
      equivalentSpan: 'SHS 1 Vocational Equiv.',
      programmeSelectorLabel: 'CTVET Trade Programme',
      programmeStructureRule: 'CTVET CBT Rule: 7 Generic Core Subjects + Trade Practical Specialization (60% Workshop Competency >=50% Pass Floor).',
      programmes: buildCtvetTradeProgrammes('L1'),
      defaultSubjects: [
        ...CTVET_GENERIC_CORE,
        'Applied Electrical Installation',
        'Welding & Fabrication Practice',
        'Fashion Design & Garment Construction',
        'Hospitality & Catering Operations',
        'ICT & Hardware Maintenance',
      ],
    },
    {
      id: 'tvet_level_2',
      label: 'CTVET NTVETQF Level 2 (Year 2 / SHS 2 Equiv.)',
      stageGroup: 'CTVET Certificate I–II (Technical SHS)',
      schoolLevel: 'TVET',
      defaultClassName: 'TVET Year 2 (CTVET L2)',
      equivalentSpan: 'SHS 2 Vocational Equiv.',
      programmeSelectorLabel: 'CTVET Trade Programme',
      programmeStructureRule: 'CTVET CBT Rule: Generic Core + Intermediate Trade CBT Competencies & Industrial Safety.',
      programmes: buildCtvetTradeProgrammes('L2'),
      defaultSubjects: [
        ...CTVET_GENERIC_CORE,
        'Domestic & Industrial Wiring CBT',
        'Arc & MIG Welding Competency',
        'Pattern Drafting & Tailoring',
        'Culinary Arts & Menu Planning',
        'Solar PV & Renewable Installation',
        'Automobile Mechanics & Diagnostics',
      ],
    },
    {
      id: 'tvet_level_3_4',
      label: 'CTVET NTVETQF Level 3–4 (Final Year / SHS 3 Equiv.)',
      stageGroup: 'CTVET National Certificate II',
      schoolLevel: 'TVET',
      defaultClassName: 'TVET Year 3 (CTVET L3)',
      equivalentSpan: 'SHS 3 Technical Finalist',
      programmeSelectorLabel: 'CTVET Trade Programme',
      programmeStructureRule: 'CTVET National Certificate II: Generic Core + Trade Portfolio, Industrial Attachment & Mastery Assessment.',
      programmes: buildCtvetTradeProgrammes('L3'),
      defaultSubjects: [
        ...CTVET_GENERIC_CORE,
        'Three-Phase Power & Motor Control',
        'Structural Steel & CNC Fabrication',
        'Refrigeration & HVAC Servicing',
        'Software & Network Engineering CBT',
        'Trade Portfolio & Attachment',
      ],
    },
  ],
};

for (const fw of CURRICULUM_FRAMEWORKS) {
  fw.classCatalog = CURRICULUM_CLASS_CATALOG[fw.id];
}

export function getCurriculumClassLevels(frameworkId: CurriculumFrameworkId): CurriculumClassLevelDef[] {
  return CURRICULUM_CLASS_CATALOG[frameworkId] ?? [];
}

export function getProgrammesForClassLevel(
  frameworkId: CurriculumFrameworkId,
  classLevelId?: string | null,
): CurriculumProgrammeDef[] {
  const levels = getCurriculumClassLevels(frameworkId);
  const found = levels.find((l) => l.id === classLevelId);
  return found?.programmes ?? [];
}

export function resolveProgrammeForClass(
  frameworkId: CurriculumFrameworkId,
  classLevelId?: string | null,
  programmeIdOrName?: string | null,
): CurriculumProgrammeDef | undefined {
  const progs = getProgrammesForClassLevel(frameworkId, classLevelId);
  if (progs.length === 0) return undefined;
  const query = (programmeIdOrName ?? '').trim().toLowerCase();
  if (!query) return progs[0];
  return (
    progs.find(
      (p) =>
        p.id.toLowerCase() === query ||
        p.label.toLowerCase() === query ||
        p.shortLabel.toLowerCase() === query ||
        p.label.toLowerCase().includes(query) ||
        query.includes(p.shortLabel.toLowerCase()),
    ) ?? progs[0]
  );
}

export function getProgrammeSubjectBreakdown(
  frameworkId: CurriculumFrameworkId,
  classLevelId?: string | null,
  programmeIdOrName?: string | null,
): {
  programme?: CurriculumProgrammeDef;
  coreSubjects: string[];
  electiveSubjects: string[];
  allSubjects: string[];
} {
  const levels = getCurriculumClassLevels(frameworkId);
  const levelDef = levels.find((l) => l.id === classLevelId) ?? levels[0];
  if (!levelDef) {
    return {coreSubjects: [], electiveSubjects: [], allSubjects: []};
  }
  const prog = resolveProgrammeForClass(frameworkId, levelDef.id, programmeIdOrName);
  if (!prog) {
    return {
      coreSubjects: levelDef.defaultSubjects,
      electiveSubjects: [],
      allSubjects: levelDef.defaultSubjects,
    };
  }
  const seen = new Set<string>();
  const allSubjects: string[] = [];
  for (const s of [...prog.coreSubjects, ...prog.electiveSubjects]) {
    if (!seen.has(s.toLowerCase())) {
      seen.add(s.toLowerCase());
      allSubjects.push(s);
    }
  }
  return {
    programme: prog,
    coreSubjects: prog.coreSubjects,
    electiveSubjects: prog.electiveSubjects,
    allSubjects,
  };
}

export function getCurriculumSubjectsForClassLevel(
  frameworkId: CurriculumFrameworkId,
  classLevelId?: string | null,
  programmeIdOrName?: string | null,
): string[] {
  const levels = getCurriculumClassLevels(frameworkId);
  if (levels.length === 0) return [];
  const found = levels.find((l) => l.id === classLevelId) ?? levels[0];
  if (programmeIdOrName && found.programmes?.length) {
    return getProgrammeSubjectBreakdown(frameworkId, found.id, programmeIdOrName).allSubjects;
  }
  return found.defaultSubjects;
}

export const CURRICULUM_FRAMEWORK_MAP: Record<CurriculumFrameworkId, CurriculumTemplateDefinition> =
  CURRICULUM_FRAMEWORKS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<CurriculumFrameworkId, CurriculumTemplateDefinition>,
  );

export const VALID_CURRICULUM_FRAMEWORK_IDS = CURRICULUM_FRAMEWORKS.map((f) => f.id);

export function isCurriculumFrameworkId(value: unknown): value is CurriculumFrameworkId {
  return typeof value === 'string' && value in CURRICULUM_FRAMEWORK_MAP;
}

export function resolveCurriculumFramework(params: {
  explicitFramework?: string | null;
  classCurriculum?: ClassCurriculum | string | null;
  classLevel?: SchoolLevel | string | null;
  schoolCurriculumTrack?: string | null;
  schoolPreset?: GradingPreset | string | null;
}): CurriculumFrameworkId {
  if (isCurriculumFrameworkId(params.explicitFramework)) {
    return params.explicitFramework;
  }

  const clsCurr = params.classCurriculum ?? '';
  const level = params.classLevel ?? '';
  const track = (params.schoolCurriculumTrack ?? '').toLowerCase();
  const preset = params.schoolPreset ?? '';

  if (clsCurr === 'TVET/Vocational' || level === 'TVET' || preset === 'tvet_cbt' || track.includes('tvet')) {
    return 'tvet_ctvet_cbt';
  }

  if (clsCurr === 'International') {
    if (preset === 'british_eyfs' || track.includes('british')) return 'british_national';
    if (preset === 'ib_myp' || track.includes('ib ')) return 'ib_continuum';
    if (preset === 'american_gpa' || track.includes('american')) return 'american_common_core';
    return 'cambridge_international';
  }

  if (clsCurr === 'GES') {
    if (level === 'Nursery' || level === 'KG' || level === 'Primary') return 'ges_nacca_primary';
    if (level === 'SHS') return 'ges_shs_wassce';
    if (level === 'JHS') return 'ges_ccp_bece';
    if (preset === 'nacca') return 'ges_nacca_primary';
    if (preset === 'wassce') return 'ges_shs_wassce';
    return 'ges_ccp_bece';
  }

  // Fallback purely from school preset/track if class metadata is absent
  if (preset === 'nacca') return 'ges_nacca_primary';
  if (preset === 'wassce') return 'ges_shs_wassce';
  if (preset === 'cambridge_igcse') return 'cambridge_international';
  if (preset === 'british_eyfs') return 'british_national';
  if (preset === 'ib_myp') return 'ib_continuum';
  if (preset === 'american_gpa') return 'american_common_core';
  if (preset === 'tvet_cbt') return 'tvet_ctvet_cbt';
  return 'ges_ccp_bece';
}

export function resolveBucketForAssessment(
  frameworkId: CurriculumFrameworkId,
  assessmentType: TeacherAssessmentType,
): 'A' | 'B' {
  const def = CURRICULUM_FRAMEWORK_MAP[frameworkId];
  if (def.assessmentRule.practicalMapsToBucketAOnly) {
    // TVET / CTVET CBT: Practical Competency = Bucket A (60%); Theory (assignment/quiz/exam) = Bucket B (40%)
    return assessmentType === 'practical' ? 'A' : 'B';
  }
  // Academic curricula: CA / Coursework / Mastery / Formative (assignment/quiz/practical) = Bucket A; Exam = Bucket B
  return assessmentType === 'exam' ? 'B' : 'A';
}

export function compileLessonSectionsToContent(
  frameworkId: CurriculumFrameworkId,
  sections: Record<string, string>,
  fallbackContent = '',
): string {
  const tpl = CURRICULUM_FRAMEWORK_MAP[frameworkId];
  const parts: string[] = [];
  for (const sec of tpl.sections) {
    const val = (sections[sec.key] ?? '').trim();
    if (val) {
      parts.push(`[${sec.label} (${sec.durationHint})]\n${val}`);
    }
  }
  if (parts.length > 0) {
    return parts.join('\n\n');
  }
  return fallbackContent.trim();
}
