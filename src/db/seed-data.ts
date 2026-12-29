export interface SampleIssueSeed {
  id: string;
  title: string;
  complaint: string;
  category: string;
  severity: number;
  department: string;
  location: string;
  note: string;
  photoUrl: string;
  status: 'open' | 'in_progress' | 'fixed';
  voteCount: number;
  aiTriaged: boolean;
  aiDurationMs: number;
  hoursAgo: number;
}

// 10 fictional sample campus issues spanning all categories and severities.
// Uses the 4 generated campus photos for key visual slots; remaining slots use
// empty string photoUrl handled by SnapFix's styled typographic fallback card.
export const SAMPLE_ISSUES: SampleIssueSeed[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Active pipe leak under sink in Science Hall restroom',
    complaint:
      'Water is dripping continuously from the P-trap beneath the second-floor restroom sink, forming a slippery puddle across the tile floor. Please isolate the valve and repair the joint promptly to avoid a slip hazard.',
    category: 'Plumbing',
    severity: 5,
    department: 'Plumbing & Utilities',
    location: 'Science Hall — Level 2 Restroom',
    note: 'Puddle growing toward doorway since morning lab.',
    photoUrl: '/src/assets/images/issue_leaking_pipe_1798523239646.jpg',
    status: 'open',
    voteCount: 18,
    aiTriaged: true,
    aiDurationMs: 2410,
    hoursAgo: 2,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    title: 'Loose cracked wall outlet beside library study desk',
    complaint:
      'The electrical outlet faceplate next to the quiet study table has cracked and pulled away from the wall box, leaving wiring partially visible. Immediate lock-out and electrician repair is recommended.',
    category: 'Electrical',
    severity: 5,
    department: 'Electrical Engineering Ops',
    location: 'Main Library — Level 3 Quiet Zone',
    note: 'Desk closest to the north window.',
    photoUrl: '/src/assets/images/issue_damaged_outlet_1798523242051.jpg',
    status: 'in_progress',
    voteCount: 24,
    aiTriaged: true,
    aiDurationMs: 1980,
    hoursAgo: 9,
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    title: 'Raised cracked concrete slab on main quad walkway',
    complaint:
      'A section of the concrete sidewalk outside the brick academic wing has heaved upward by roughly two inches, creating a tripping hazard for pedestrians and wheelchair users.',
    category: 'Safety',
    severity: 4,
    department: 'Grounds & Civil Maintenance',
    location: 'Central Quad — West Walkway',
    note: 'Two students nearly tripped between classes.',
    photoUrl: '/src/assets/images/issue_cracked_walkway_1798523240794.jpg',
    status: 'open',
    voteCount: 15,
    aiTriaged: true,
    aiDurationMs: 2630,
    hoursAgo: 18,
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    title: 'Hallway ceiling light fixture out outside Lecture Hall 301',
    complaint:
      'The center recessed fluorescent fixture outside Lecture Hall 301 is completely dark and should be replaced to maintain consistent corridor visibility during evening classes.',
    category: 'Lighting',
    severity: 2,
    department: 'Electrical Engineering Ops',
    location: 'Engineering Block A — Corridor 3',
    note: 'Noticed after the 6 PM seminar.',
    photoUrl: '/src/assets/images/issue_broken_light_1798523240297.jpg',
    status: 'open',
    voteCount: 7,
    aiTriaged: true,
    aiDurationMs: 1820,
    hoursAgo: 26,
  },
  {
    id: '00000000-0000-4000-8000-000000000005',
    title: 'Automatic door opener unresponsive at Student Union',
    complaint:
      'The push-button accessibility actuator at the east glass entrance fails to trigger the door latch, requiring manual force to open.',
    category: 'Accessibility',
    severity: 4,
    department: 'Campus Accessibility & Facilities',
    location: 'Student Union — East Entrance',
    note: 'Pressing the pad makes a faint click with no movement.',
    photoUrl: '',
    status: 'in_progress',
    voteCount: 19,
    aiTriaged: true,
    aiDurationMs: 2150,
    hoursAgo: 35,
  },
  {
    id: '00000000-0000-4000-8000-000000000006',
    title: 'Air conditioning stuck blowing warm air in Seminar 204',
    complaint:
      'Room temperature stays uncomfortably warm despite the wall thermostat being set to 21°C. Airflow feels weak from the supply vents.',
    category: 'HVAC',
    severity: 3,
    department: 'HVAC & Mechanical Systems',
    location: 'Business Building — Room 204',
    note: 'Issue persists through afternoon lectures.',
    photoUrl: '',
    status: 'open',
    voteCount: 11,
    aiTriaged: true,
    aiDurationMs: 2340,
    hoursAgo: 44,
  },
  {
    id: '00000000-0000-4000-8000-000000000007',
    title: 'Wobbly front row desk leg in Auditorium B',
    complaint:
      'The third desk from the left aisle rocks sharply whenever leaning forward to write, risking spilled drinks or injury during exams.',
    category: 'Furniture',
    severity: 2,
    department: 'Building Maintenance',
    location: 'Lecture Center — Auditorium B',
    note: 'Fastener under the right bracket appears loose.',
    photoUrl: '',
    status: 'fixed',
    voteCount: 6,
    aiTriaged: true,
    aiDurationMs: 1750,
    hoursAgo: 68,
  },
  {
    id: '00000000-0000-4000-8000-000000000008',
    title: 'Overflowing recycling bins near Cafeteria Patio',
    complaint:
      'Both aluminum and mixed-paper bins next to the outdoor seating area are completely full with loose litter blowing across the walkway.',
    category: 'Cleaning',
    severity: 2,
    department: 'Custodial Services',
    location: 'Student Union — Cafeteria Patio',
    note: 'Peak lunch rush spilled over onto the bench.',
    photoUrl: '',
    status: 'fixed',
    voteCount: 9,
    aiTriaged: true,
    aiDurationMs: 1640,
    hoursAgo: 79,
  },
  {
    id: '00000000-0000-4000-8000-000000000009',
    title: 'Weak Wi-Fi dropouts in Dormitory Wing C study lounge',
    complaint:
      'The ceiling access point displays a solid amber indicator and devices disconnect every few minutes during evening study sessions.',
    category: 'IT / Network',
    severity: 3,
    department: 'Campus IT Network Desk',
    location: 'North Residence — Wing C Lounge',
    note: 'Other floors appear unaffected.',
    photoUrl: '',
    status: 'open',
    voteCount: 14,
    aiTriaged: false,
    aiDurationMs: 0,
    hoursAgo: 92,
  },
  {
    id: '00000000-0000-4000-8000-000000000010',
    title: 'Loose wooden handrail bolt on South Parking stairwell',
    complaint:
      'The upper bracket of the steel-and-wood handrail moves roughly an inch when gripped descending between levels 2 and 1.',
    category: 'Safety',
    severity: 4,
    department: 'Building Maintenance',
    location: 'South Parking Structure — Stairwell 1',
    note: 'Stairwell used heavily before 8 AM classes.',
    photoUrl: '',
    status: 'in_progress',
    voteCount: 12,
    aiTriaged: true,
    aiDurationMs: 2290,
    hoursAgo: 120,
  },
];
