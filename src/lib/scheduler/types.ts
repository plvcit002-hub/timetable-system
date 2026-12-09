/**
 * Pure, framework-independent types for the scheduling engine.
 * Times are expressed in minutes from midnight. Days: 1=Mon … 7=Sun.
 */
export type LearningType = "theory" | "practice" | "activity";
export type SlotKind = "teach" | "break" | "blocked" | "special";

export interface SlotIn {
  id: string;
  day: number;
  period: number;
  start: number;
  end: number;
  kind: SlotKind;
  label?: string;
}

export interface BuildingIn {
  id: string;
  code: string;
  name: string;
  x: number; // metres
  y: number; // metres
}

export interface RoomIn {
  id: string;
  code: string;
  name: string;
  buildingId: string | null;
  roomType: string;
  capacity: number;
  equipment: string[];
  allowedSubjectCodes: string[];
  active: boolean;
}

export interface TimeWindow {
  day: number;
  start: number;
  end: number;
}

export interface TeacherIn {
  id: string;
  code: string;
  name: string;
  departmentId: string | null;
  minHours: number;
  maxHours: number;
  targetHours: number;
  active: boolean;
  subjectIds: string[];
  /** subjectId -> study-plan codes this teacher may teach the subject for (empty/missing = any plan) */
  planRestrictions?: Record<string, string[]>;
  /** subjectId -> preference 1..5 (5 = most preferred) */
  preferences?: Record<string, number>;
  unavailable: TimeWindow[];
}

export interface GroupIn {
  id: string;
  code: string;
  name: string;
  departmentId: string | null;
  level: string;
  size: number;
  planCode?: string | null;
}

export interface SubjectIn {
  id: string;
  code: string;
  name: string;
  departmentId: string | null;
  learningType: LearningType;
  hoursPerWeek: number;
  /** theory part of hoursPerWeek (optional; used to separate a theory hour from a practical block) */
  theoryHours?: number;
  sessionsPerWeek: number;
  hoursPerSession: number;
  requiresConsecutive: boolean;
  minConsecutiveHours: number;
  preferredConsecutiveHours: number;
  requiredRoomType: string | null;
  requiredEquipment: string[];
  allowedRoomCodes: string[];
  requiresRoom: boolean;
}

export interface SectionIn {
  id: string;
  code: string;
  subjectId: string;
  groupId: string | null;
  /** fixed teacher; when null the engine chooses among qualified teachers */
  teacherId: string | null;
  /** fixed room (e.g. a group's designated activity area); null = engine chooses */
  roomId?: string | null;
  size?: number;
}

export interface StudentIn {
  id: string;
  code: string;
  groupId: string | null;
}

export interface EnrollmentIn {
  studentId: string;
  sectionId: string;
}

/** Already-scheduled occupancy outside the current scope (e.g. published items of other departments). */
export interface FixedItemIn {
  sectionId: string;
  hours: number;
  teacherId: string | null;
  roomId: string | null;
  groupId: string | null;
  studentIds: string[];
  day: number;
  start: number;
  end: number;
}

export interface Weights {
  workload: number;
  gap: number;
  building: number;
  resource: number;
  distribution: number;
}

export interface Settings {
  seed: number;
  candidates: number;
  weights: Weights;
  activity: { day: number; start: number; end: number; reserveForAll: boolean };
  passingMinutes: number;
  walkSpeed: number; // metres per minute
  travelHard: boolean;
  maxDailyHoursGroup: number;
  /** a teaching day of a group should have at least this many hours (soft, part of the gap score) */
  minDailyHoursGroup: number;
  /** hard: every group that has classes must have a class covering each of these windows (e.g. Wednesday 13:00–14:00 before the activity) */
  mustFill: { day: number; start: number; end: number }[];
  maxDailyHoursTeacher: number;
  preferredStart: number;
  preferredEnd: number;
  /** SA iterations per candidate; 0 = automatic */
  iterations: number;
  timeLimitMs: number;
}

export interface ProblemInput {
  slots: SlotIn[];
  buildings: BuildingIn[];
  rooms: RoomIn[];
  teachers: TeacherIn[];
  groups: GroupIn[];
  subjects: SubjectIn[];
  sections: SectionIn[];
  students: StudentIn[];
  enrollments: EnrollmentIn[];
  fixed: FixedItemIn[];
  settings: Settings;
}

export interface ScheduledItem {
  sectionId: string;
  meetingNo: number;
  teacherId: string | null;
  roomId: string | null;
  day: number;
  start: number;
  end: number;
  slotIds: string[];
}

export interface Issue {
  code: string;
  severity: "error" | "warning";
  message: string;
  suggestion?: string;
  refs?: Record<string, string | number | undefined>;
}

export interface Scores {
  workload: number;
  gap: number;
  building: number;
  resource: number;
  distribution: number;
  overall: number;
}

export interface Metrics {
  totalGapHours: number;
  buildingTransitions: number;
  totalWalkMinutes: number;
  avgRoomFit: number;
  sameDayRepeats: number;
  teacherOverloadDays: number;
  groupDaysWithClasses: number;
}

export interface TeacherLoad {
  teacherId: string;
  code: string;
  name: string;
  departmentId: string | null;
  hours: number;
  minHours: number;
  maxHours: number;
  targetHours: number;
}

export interface CheckSummary {
  code: string;
  label: string;
  checked: number;
  failed: number;
}

export interface ValidationReport {
  violations: Issue[];
  checks: CheckSummary[];
  hardViolations: number;
}

export interface CandidateResult {
  candidateNo: number;
  seed: number;
  items: ScheduledItem[];
  teacherAssignment: Record<string, string | null>;
  unplaced: Issue[];
  scores: Scores;
  metrics: Metrics;
  workloadBefore: TeacherLoad[];
  workloadAfter: TeacherLoad[];
  validation: ValidationReport;
  feasible: boolean;
  stats: { constructionIterations: number; saIterations: number; timeMs: number; stoppedByTime: boolean };
}

export interface ProgressEvent {
  stage: "analyze" | "precheck" | "search" | "balance" | "verify" | "score" | "done" | "failed";
  percent: number;
  message: string;
  candidate?: number;
}

export type ProgressFn = (e: ProgressEvent) => void;

export const DEFAULT_SETTINGS: Settings = {
  seed: 12345,
  candidates: 3,
  weights: { workload: 30, gap: 25, building: 25, resource: 10, distribution: 10 },
  activity: { day: 3, start: 14 * 60, end: 16 * 60, reserveForAll: true },
  passingMinutes: 10,
  walkSpeed: 70,
  travelHard: true,
  maxDailyHoursGroup: 8,
  minDailyHoursGroup: 4,
  mustFill: [{ day: 3, start: 13 * 60, end: 14 * 60 }],
  maxDailyHoursTeacher: 6,
  preferredStart: 8 * 60,
  preferredEnd: 16 * 60,
  iterations: 0,
  timeLimitMs: 45_000,
};

export const DAY_NAMES_TH = ["", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
