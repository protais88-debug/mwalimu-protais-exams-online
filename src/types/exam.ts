export type Language = 'rw' | 'en';

export type QuestionType =
  | 'single'
  | 'multiple'
  | 'true_false'
  | 'fill_gaps'
  | 'matching'
  | 'open_ended';

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export type StudentAnswerValue = number | number[] | string[] | string;

export interface Question {
  id: string;
  type?: QuestionType;
  prompt: string;
  options: string[];
  correctIndex: number;
  correctIndices?: number[];
  allowMultiple?: boolean;
  gapAnswers?: string[];
  matchingPairs?: MatchingPair[];
  sampleAnswer?: string;
  points: number;
}

export interface StudentQuestion {
  id: string;
  type?: QuestionType;
  prompt: string;
  options: string[];
  allowMultiple?: boolean;
  gapCount?: number;
  matchingLeft?: string[];
  matchingRightOptions?: string[];
  points: number;
}

export interface Exam {
  code: string;
  title: string;
  subject: string;
  teacherName: string;
  instructions: string;
  durationMinutes: number;
  passMarkPercent: number;
  isActive: boolean;
  isPermanent?: boolean;
  allowRetake: boolean;
  showResultsImmediately: boolean;
  requireCamera?: boolean;
  lockBrowserTab?: boolean;
  maxTabSwitches?: number;
  questions: Question[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicExamSummary {
  code: string;
  title: string;
  subject: string;
  teacherName: string;
  durationMinutes: number;
  passMarkPercent: number;
  questionCount: number;
  totalPoints: number;
  isActive: boolean;
  requireCamera?: boolean;
  lockBrowserTab?: boolean;
}

export interface StudentExamPaper {
  code: string;
  title: string;
  subject: string;
  teacherName: string;
  instructions: string;
  durationMinutes: number;
  passMarkPercent: number;
  showResultsImmediately: boolean;
  requireCamera?: boolean;
  lockBrowserTab?: boolean;
  maxTabSwitches?: number;
  questions: StudentQuestion[];
  totalPoints: number;
}

export interface ProctoringViolation {
  type: 'tab_switch' | 'window_blur' | 'fullscreen_exit' | 'camera_lost' | 'copy_attempt';
  timestamp: string;
}

export interface ProctoringSummary {
  cameraRequired: boolean;
  cameraActive: boolean;
  tabLockEnabled: boolean;
  tabSwitchCount: number;
  fullscreenExitCount: number;
  copyAttemptCount: number;
  autoSubmittedReason?: string;
  violations: ProctoringViolation[];
  snapshots: string[];
}

export interface SubmissionAnswerDetail {
  questionId: string;
  questionType?: QuestionType;
  prompt: string;
  options: string[];
  selectedIndex: number | null;
  selectedIndices?: number[];
  correctIndex: number;
  correctIndices?: number[];
  allowMultiple?: boolean;
  gapAnswers?: string[];
  studentGapAnswers?: string[];
  matchingPairs?: MatchingPair[];
  studentMatches?: string[];
  openEndedText?: string;
  sampleAnswer?: string;
  needsManualGrading?: boolean;
  isCorrect: boolean;
  pointsEarned: number;
  maxPoints: number;
}

export interface Submission {
  id: string;
  examCode: string;
  examTitle: string;
  studentName: string;
  score: number;
  totalPoints: number;
  percentage: number;
  passed: boolean;
  hasPendingManualGrading?: boolean;
  timeSpentSeconds: number;
  submittedAt: string;
  proctoring?: ProctoringSummary;
  details: SubmissionAnswerDetail[];
}

export interface EnterExamResponse {
  status: 'ready' | 'already_submitted';
  exam?: StudentExamPaper;
  previousSubmission?: Submission;
}

export interface PassMarkSettings {
  defaultPassMarkPercent: number;
  enforceGlobalPassMark: boolean;
  googleSiteVerification?: string;
  publicAppUrl?: string;
}
