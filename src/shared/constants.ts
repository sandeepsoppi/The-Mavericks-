export const CAMPUS_LOCATIONS = [
  'Science Hall — Level 1 Lobby',
  'Science Hall — Level 2 Restroom',
  'Science Hall — Lab 208',
  'Main Library — Level 1 Commons',
  'Main Library — Level 3 Quiet Zone',
  'Engineering Block A — Corridor 3',
  'Engineering Block B — Workshop',
  'Student Union — East Entrance',
  'Student Union — Cafeteria Patio',
  'Business Building — Room 204',
  'Lecture Center — Auditorium B',
  'Central Quad — West Walkway',
  'Central Quad — North Steps',
  'North Residence — Wing C Lounge',
  'South Parking Structure — Stairwell 1',
  'Campus Rec Center — Gym Entrance',
  'Outdoor Grounds / Other',
] as const;

export const ISSUE_CATEGORIES = [
  'Plumbing',
  'Electrical',
  'Lighting',
  'Safety',
  'HVAC',
  'Cleaning',
  'Furniture',
  'Accessibility',
  'IT / Network',
  'Grounds',
  'Other',
] as const;

export const DEPARTMENTS = [
  'Plumbing & Utilities',
  'Electrical Engineering Ops',
  'Grounds & Civil Maintenance',
  'Building Maintenance',
  'HVAC & Mechanical Systems',
  'Custodial Services',
  'Campus Accessibility & Facilities',
  'Campus IT Network Desk',
  'Campus Safety & Security',
] as const;

export const SEVERITY_LABELS: Record<number, { label: string; hint: string }> = {
  1: { label: 'Low', hint: 'Minor cosmetic issue' },
  2: { label: 'Moderate', hint: 'Routine maintenance' },
  3: { label: 'Elevated', hint: 'Impacts daily use' },
  4: { label: 'High', hint: 'Safety or access risk' },
  5: { label: 'Critical', hint: 'Immediate hazard' },
};

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];
export type IssueStatus = 'open' | 'in_progress' | 'fixed';

export interface TriageDraft {
  category: string;
  severity: number;
  department: string;
  title: string;
  complaint: string;
}

export interface AiFixCheckResult {
  fixed: boolean;
  confidence: number;
  reason: string;
  durationMs?: number;
  checkedAt?: string;
}

export interface IssueRecord {
  id: string;
  title: string;
  complaint: string;
  category: string;
  severity: number;
  department: string;
  location: string;
  note: string;
  photoUrl: string;
  afterPhotoUrl: string | null;
  status: IssueStatus;
  voteCount: number;
  aiTriaged: boolean;
  aiDurationMs: number | null;
  aiFixCheck?: AiFixCheckResult | null;
  createdAt: string;
  updatedAt: string;
  hasVoted?: boolean;
}

export interface StatusHistoryEntry {
  id: string;
  issueId: string;
  fromStatus: IssueStatus | null;
  toStatus: IssueStatus;
  changedBy: 'student' | 'staff';
  note: string;
  createdAt: string;
}

export interface IssueDetailRecord extends IssueRecord {
  history: StatusHistoryEntry[];
}

export const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024; // 20 MB client guard
export const MAX_COMPRESSED_BYTES = 500 * 1024; // 500 KB target ceiling
export const MAX_IMAGE_DIMENSION = 1280; // 1280px max edge
export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
