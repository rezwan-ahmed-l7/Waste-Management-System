import { Timestamp } from 'firebase/firestore';

export type UserRoleName =
  | 'participant'
  | 'cleaner'
  | 'volunteer'
  | 'waste_manager'
  | 'admin'
  | 'super_admin';

// Legacy waste categories preserved for historical contribution/inventory compatibility
export type WasteCategory =
  | 'Plastic'
  | 'Paper'
  | 'Metal'
  | 'Glass'
  | 'Organic'
  | 'E-waste'
  | 'Other';

// Operational 3-category BAUST waste segregation taxonomy
export type WasteCategoryCode =
  | 'organic_compostable'
  | 'recyclable'
  | 'non_recyclable';

export type AccountStatus = 'active' | 'suspended' | 'pending_verification';
export type StationOperatingStatus = 'open' | 'busy' | 'maintenance' | 'closed';
export type SubmissionStatus = 'submitted' | 'cancelled';
export type VerificationStatus = 'pending' | 'verified' | 'rejected' | 'flagged';
export type ContributionStatus =
  | 'pending_volunteer_verification'
  | 'pending_admin_review'
  | 'rejected_by_volunteer'
  | 'approved'
  | 'rejected_by_admin'
  | 'returned_for_reverification';
export type ContributionActionType =
  | 'submitted'
  | 'volunteer_verified'
  | 'volunteer_rejected'
  | 'admin_approved'
  | 'admin_rejected'
  | 'admin_returned'
  | 'soft_deleted'
  | 'restored';
export type VolunteerStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type ShiftStatus = 'scheduled' | 'active' | 'completed' | 'cancelled';
export type AttendanceStatus = 'checked_in' | 'checked_out' | 'absent';
export type ClaimStatus = 'pending' | 'approved' | 'rejected' | 'fulfilled';
export type LedgerTransactionType = 'earn' | 'spend' | 'refund' | 'adjustment';
export type LedgerReferenceType = 'contribution' | 'reward_claim' | 'admin_adjustment';
export type AnnouncementAudience = 'all' | 'participants' | 'cleaners' | 'volunteers' | 'staff';
export type AnnouncementStatus = 'published' | 'draft' | 'archived';
export type TicketCategory = 'contribution' | 'rewards' | 'station' | 'account' | 'other';
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type IncidentType = 'overflow' | 'contamination' | 'equipment' | 'safety' | 'other';
export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'open' | 'investigating' | 'resolved';
export type HandoverStatus = 'pending' | 'completed' | 'cancelled';
export type RoundingMode = 'round' | 'floor' | 'ceil';
export type PlatformStatus = 'operational' | 'maintenance';
export type LanguageCode = 'en' | 'bn';

export interface DemoMetadata {
  is_demo_seed: boolean;
  dataset_id?: string;
  seed_version?: number;
}

export interface ContributionActionEvent {
  action: ContributionActionType;
  actor_uid: string;
  actor_name: string;
  actor_role: string;
  status_after: ContributionStatus;
  note?: string;
  verified_weight?: number;
  waste_category?: WasteCategory;
  points_awarded?: number;
  timestamp_iso: string;
}

export interface VolunteerReviewEvent {
  decision: 'applied' | 'reapplied' | 'approved' | 'rejected' | 'suspended';
  reviewed_by: string;
  reviewed_by_name: string;
  reason?: string;
  previous_rejection_reason?: string;
  assigned_station_ids?: string[];
  timestamp_iso: string;
}

export type NotificationCategory =
  | 'volunteer_apps'
  | 'contributions'
  | 'rewards'
  | 'governance'
  | 'announcements'
  | 'tasks'
  | 'attendance'
  | 'issues'
  | 'maintenance'
  | 'collection'
  | 'system';

export type NotificationType =
  | 'volunteer_application_submitted'
  | 'volunteer_application_reapplied'
  | 'volunteer_reapplication_submitted'
  | 'volunteer_application_approved'
  | 'volunteer_application_rejected'
  | 'volunteer_role_suspended'
  | 'volunteer_suspended'
  | 'contribution_submitted'
  | 'contribution_verified'
  | 'contribution_verified_by_volunteer'
  | 'contribution_rejected_by_volunteer'
  | 'contribution_approved'
  | 'contribution_rejected'
  | 'contribution_rejected_by_admin'
  | 'contribution_returned'
  | 'contribution_returned_for_reverification'
  | 'reward_claim_submitted'
  | 'reward_claim_approved'
  | 'reward_claim_rejected'
  | 'reward_claim_fulfilled'
  | 'role_changed'
  | 'admin_privilege_changed'
  | 'super_admin_privilege_changed'
  | 'account_suspended'
  | 'account_reactivated'
  | 'system_config_updated'
  | 'system_config_changed'
  | 'announcement_published'
  | 'cleaning_task_assigned'
  | 'cleaning_task_verified'
  | 'cleaning_task_reassigned'
  | 'cleaning_task_rejected'
  | 'maintenance_task_assigned'
  | 'maintenance_task_completed'
  | 'maintenance_task_verified'
  | 'issue_reported'
  | 'issue_reported_zone'
  | 'issue_assigned'
  | 'issue_reassigned'
  | 'issue_resolved'
  | 'issue_verified'
  | 'issue_reopened'
  | 'attendance_window_opened'
  | 'attendance_window_closed'
  | 'attendance_corrected'
  | 'waste_collection_logged'
  | 'waste_collection_verified'
  | 'collection_verified'
  | 'admin_notice';

export interface AppNotification extends DemoMetadata {
  id: string;
  recipient_uid: string;
  recipient_role?: string;
  actor_uid: string;
  actor_name?: string;
  category: NotificationCategory;
  type: NotificationType;
  title: string;
  title_bn?: string;
  message: string;
  message_bn?: string;
  target_portal: 'participant' | 'cleaner' | 'volunteer' | 'admin' | 'public';
  target_tab?: string;
  related_id?: string;
  related_collection?: string;
  related_document_id?: string;
  zone_id?: string;
  related_report_id?: string;
  related_task_id?: string;
  related_record_type?: string;
  is_read: boolean;
  read_at?: Timestamp;
  created_at: Timestamp;
}

export interface StaffDirectory {
  id: string;
  admin_uids: string[];
  super_admin_uids: string[];
  updated_by: string;
  updated_at: Timestamp;
}

export interface University extends DemoMetadata {
  id: string;
  name: string;
  short_name: string;
  location: string;
  campus: string;
  is_active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface UserProfile extends DemoMetadata {
  uid: string;
  full_name: string;
  email: string;
  phone?: string;
  university_id: string;
  department: string;
  student_id?: string;
  profile_photo_url?: string;
  account_status: AccountStatus;
  email_verified: boolean;
  total_points: number;
  total_verified_weight: number;
  approved_contributions_count?: number;
  points_updated_at?: Timestamp;
  last_claim_id?: string;
  team_id?: string;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface UserRoleDoc {
  uid: string;
  roles: UserRoleName[];
  assigned_station_ids: string[];
  assigned_zones: string[];
  assigned_by: string;
  updated_at: Timestamp;
}

export interface Team extends DemoMetadata {
  id: string;
  name: string;
  description?: string;
  university_id: string;
  leader_uid: string;
  member_uids: string[];
  total_verified_weight: number;
  total_points: number;
  approved_contributions_count?: number;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface Station extends DemoMetadata {
  id: string;
  name: string;
  code: string;
  university_id: string;
  location_name: string;
  latitude: number;
  longitude: number;
  accepted_categories: WasteCategory[];
  operating_status: StationOperatingStatus;
  assigned_volunteer_uids: string[];
  is_demo_coordinates: boolean;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface Contribution extends DemoMetadata {
  id: string;
  participant_uid: string;
  participant_name_snapshot: string;
  university_id: string;
  department?: string;
  team_id?: string;
  station_id: string;
  waste_category: WasteCategory;
  verified_category?: WasteCategory;
  estimated_weight: number;
  claimed_weight?: number;
  verified_weight: number;
  unit: 'kg';
  description?: string;
  evidence_url?: string;
  submission_status: SubmissionStatus;
  verification_status: VerificationStatus;
  status?: ContributionStatus;
  verified_by?: string;
  verified_by_name?: string;
  verification_notes?: string;
  submitted_at: Timestamp;
  verified_at?: Timestamp;
  approved_by?: string;
  approved_by_name?: string;
  approved_at?: Timestamp;
  rejected_by?: string;
  rejected_by_name?: string;
  rejected_at?: Timestamp;
  rejection_reason?: string;
  returned_by?: string;
  returned_by_name?: string;
  returned_at?: Timestamp;
  return_reason?: string;
  action_history?: ContributionActionEvent[];
  points_awarded: number;
  is_deleted: boolean;
  deleted_at?: Timestamp;
  deleted_by?: string;
  deletion_reason?: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface VolunteerProfile extends DemoMetadata {
  id: string;
  uid: string;
  display_name: string;
  email?: string;
  university_id: string;
  department?: string;
  student_id?: string;
  phone?: string;
  motivation?: string;
  preferred_station_id?: string;
  assigned_station_ids: string[];
  assigned_zones: string[];
  volunteer_status: VolunteerStatus;
  availability: string;
  reviewed_by?: string;
  reviewed_by_name?: string;
  reviewed_at?: Timestamp;
  rejection_reason?: string;
  review_history?: VolunteerReviewEvent[];
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface Shift extends DemoMetadata {
  id: string;
  station_id: string;
  station_name?: string;
  university_id: string;
  volunteer_uids: string[];
  start_time: Timestamp;
  end_time: Timestamp;
  shift_status: ShiftStatus;
  created_by: string;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AttendanceRecord extends DemoMetadata {
  id: string;
  volunteer_uid: string;
  volunteer_name?: string;
  shift_id: string;
  station_id: string;
  check_in?: Timestamp;
  check_out?: Timestamp;
  attendance_status: AttendanceStatus;
  recorded_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface RewardCatalogItem extends DemoMetadata {
  id: string;
  name: string;
  description: string;
  points_required: number;
  available_quantity: number;
  image_url?: string;
  is_active: boolean;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface RewardClaim extends DemoMetadata {
  id: string;
  participant_uid: string;
  participant_name?: string;
  reward_id: string;
  reward_name?: string;
  points_spent: number;
  claim_status: ClaimStatus;
  claimed_at: Timestamp;
  processed_by?: string;
  processed_at?: Timestamp;
  notes?: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface RewardLedgerEntry extends DemoMetadata {
  id: string;
  participant_uid: string;
  transaction_type: LedgerTransactionType;
  points: number;
  reference_type: LedgerReferenceType;
  reference_id: string;
  description: string;
  approved_by?: string;
  approved_by_name?: string;
  created_at: Timestamp;
}

export interface Announcement extends DemoMetadata {
  id: string;
  title: string;
  content: string;
  audience: AnnouncementAudience;
  published_by: string;
  published_at: Timestamp;
  status: AnnouncementStatus;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SupportTicket extends DemoMetadata {
  id: string;
  created_by: string;
  creator_name?: string;
  subject: string;
  description: string;
  category: TicketCategory;
  status: TicketStatus;
  assigned_to?: string;
  resolution_notes?: string;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface IncidentReport extends DemoMetadata {
  id: string;
  reported_by: string;
  reporter_name?: string;
  station_id: string;
  station_name?: string;
  incident_type: IncidentType;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  resolved_by?: string;
  resolution_notes?: string;
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface InventoryItem extends DemoMetadata {
  id: string;
  station_id: string;
  station_name?: string;
  waste_category: WasteCategory;
  current_weight: number;
  unit: 'kg';
  last_updated_by: string;
  updated_at: Timestamp;
}

export interface HandoverRecord extends DemoMetadata {
  id: string;
  station_id: string;
  station_name?: string;
  waste_category: WasteCategory;
  weight: number;
  unit: 'kg';
  received_by: string;
  handed_over_by: string;
  handover_status: HandoverStatus;
  handover_date: Timestamp;
  notes?: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AuditLogEntry {
  id: string;
  actor_uid: string;
  actor_email?: string;
  target_uid?: string;
  action: string;
  entity_type: string;
  entity_id: string;
  related_document_id?: string;
  old_value?: string;
  new_value?: string;
  reason?: string;
  description: string;
  timestamp: Timestamp;
  metadata?: Record<string, string | number | boolean>;
}

export interface PublicLeaderboardEntry extends DemoMetadata {
  id: string;
  participant_uid: string;
  display_name: string;
  university_id: string;
  department?: string;
  team_id?: string;
  team_name?: string;
  points: number;
  verified_weight: number;
  verified_count?: number;
  points_updated_at?: Timestamp;
  updated_at: Timestamp;
}

export interface PublicStats {
  total_participants: number;
  total_volunteers: number;
  total_verified_weight: number;
  total_contributions: number;
  total_points_awarded: number;
  total_recycled_weight: number;
  total_stations: number;
  demo_participants?: number;
  demo_volunteers?: number;
  demo_verified_weight?: number;
  demo_contributions?: number;
  demo_points_awarded?: number;
  demo_recycled_weight?: number;
  updated_at: Timestamp;
}

export interface SystemConfig {
  active_dataset: string;
  seed_version: number;
  demo_seeded: boolean;
  platform_status: PlatformStatus;
  points_per_kg: Record<WasteCategory, number>;
  rounding_mode: RoundingMode;
  updated_at: Timestamp;
}

export interface QrToken {
  id: string;
  station_id: string;
  station_code?: string;
  created_by: string;
  is_active: boolean;
  expires_at?: Timestamp;
  created_at: Timestamp;
}

// ============================================================================
// BAUST CAMPUS CLEANING & WASTE MANAGEMENT OPERATIONAL MODELS
// ============================================================================

export interface CampusZone {
  id: string;
  zone_code: string;
  name: string;
  name_bn?: string;
  description: string;
  description_bn?: string;
  has_floors: boolean;
  latitude?: number | null;
  longitude?: number | null;
  is_approximate_coords: boolean;
  proposed_cleaner_slots: number;
  assigned_cleaner_uids: string[];
  active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  created_by: string;
  updated_by: string;
}

export interface CampusBuilding {
  id: string;
  building_code: string;
  name: string;
  name_bn?: string;
  zone_id: string;
  floor_count: number;
  description?: string;
  latitude?: number | null;
  longitude?: number | null;
  is_approximate_coords: boolean;
  active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  created_by: string;
  updated_by: string;
}

export interface CampusFloor {
  id: string;
  floor_code: string;
  floor_number: number;
  name: string;
  name_bn?: string;
  zone_id: string;
  building_id: string;
  assigned_cleaner_uids: string[];
  active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  created_by: string;
  updated_by: string;
}

export interface CampusArea {
  id: string;
  area_code: string;
  name: string;
  name_bn?: string;
  zone_id: string;
  building_id?: string | null;
  floor_id?: string | null;
  description: string;
  assigned_cleaner_uids: string[];
  active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  created_by: string;
  updated_by: string;
}

export type DustbinStatus =
  | 'active'
  | 'damaged'
  | 'missing'
  | 'under_maintenance'
  | 'inactive';

export type BinCompartmentMode = 'single' | 'multi';

export interface BinCompartment {
  compartment_code: string;
  label: string;
  label_bn?: string;
  waste_category_code: WasteCategoryCode;
}

export interface Dustbin {
  id: string;
  bin_code: string;
  zone_id: string;
  building_id?: string | null;
  floor_id?: string | null;
  area_id?: string | null;
  location_description: string;
  location_description_bn?: string;
  compartment_mode: BinCompartmentMode;
  compartments: BinCompartment[];
  status: DustbinStatus;
  active: boolean;
  notes?: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  created_by: string;
  updated_by: string;
}

export interface CampusWasteCategory {
  id: string;
  code: WasteCategoryCode;
  name: string;
  name_bn: string;
  description: string;
  description_bn: string;
  examples: string;
  examples_bn: string;
  handling_note: string;
  handling_note_bn: string;
  sort_order: number;
  active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  created_by: string;
  updated_by: string;
}

export type AssignmentType =
  | 'primary_zone'
  | 'floor_assignment'
  | 'temporary_duty'
  | 'collection_verification_duty';

export interface CleanerAssignment {
  id: string;
  slot_label?: string;
  cleaner_uid: string | null;
  cleaner_name_snapshot?: string;
  zone_id: string;
  building_id?: string | null;
  floor_ids: string[];
  area_ids: string[];
  assignment_type: AssignmentType;
  collection_verification_duty: boolean;
  active: boolean;
  start_date: string; // YYYY-MM-DD
  end_date?: string | null;
  notes?: string;
  created_by: string;
  updated_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type ScheduleRoundType = 'morning' | 'midday' | 'afternoon' | 'custom';

export interface CleaningSchedule {
  id: string;
  code: string;
  name: string;
  name_bn: string;
  round_type: ScheduleRoundType;
  description: string;
  description_bn: string;
  start_time: string; // HH:mm
  due_time: string; // HH:mm
  includes_floor_sweeping: boolean;
  checklist_templates: string[];
  checklist_templates_bn: string[];
  applicable_zone_ids: string[];
  days_of_week: number[]; // 0=Sun..6=Sat
  start_date?: string | null;
  end_date?: string | null;
  requires_verification: boolean;
  active: boolean;
  created_by: string;
  updated_by: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type CleaningTaskCategory =
  | 'morning_cleaning'
  | 'midday_cleaning'
  | 'afternoon_cleaning'
  | 'bin_cleaning'
  | 'floor_sweeping'
  | 'litter_collection'
  | 'waste_transfer'
  | 'maintenance'
  | 'garden_maintenance'
  | 'lawn_maintenance'
  | 'tree_trimming'
  | 'inspection'
  | 'other';

export type CleaningTaskStatus =
  | 'scheduled'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'verified'
  | 'rejected_for_correction'
  | 'cancelled';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface TaskChecklistItem {
  id: string;
  label: string;
  label_bn?: string;
  bin_id?: string;
  bin_code?: string;
  completed: boolean;
  completed_at_iso?: string;
}

export interface CleaningTask {
  id: string;
  title: string;
  title_bn?: string;
  description: string;
  task_category: CleaningTaskCategory;
  round_type?: ScheduleRoundType;
  includes_floor_sweeping: boolean;
  zone_id: string;
  building_id?: string | null;
  floor_ids: string[];
  area_ids: string[];
  bin_ids: string[];
  assigned_cleaner_uid: string;
  assigned_cleaner_name?: string;
  schedule_id?: string | null;
  task_date: string; // YYYY-MM-DD
  start_time: string; // HH:mm
  due_time: string; // HH:mm
  priority: TaskPriority;
  status: CleaningTaskStatus;
  requires_verification: boolean;
  checklist: TaskChecklistItem[];
  completion_notes?: string;
  cancellation_reason?: string;
  verification_notes?: string;
  verification_status?: 'pending' | 'verified' | 'rejected';
  created_by: string;
  completed_by?: string;
  verified_by?: string;
  started_at?: Timestamp;
  completed_at?: Timestamp;
  verified_at?: Timestamp;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type AttendanceShiftType = 'morning' | 'midday' | 'afternoon' | 'custom';
export type CampusAttendanceStatus = 'pending' | 'present' | 'late' | 'absent' | 'excused';

export interface AttendanceWindow {
  id: string;
  date: string; // YYYY-MM-DD
  shift: AttendanceShiftType;
  title: string;
  title_bn?: string;
  opening_time: string; // HH:mm
  closing_time: string; // HH:mm
  late_threshold: string; // HH:mm
  applicable_zone_ids: string[];
  applicable_cleaner_uids: string[];
  status: 'scheduled' | 'open' | 'closed';
  created_by: string;
  updated_by: string;
  opened_at?: Timestamp;
  closed_at?: Timestamp;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AttendanceCorrectionEvent {
  previous_status: CampusAttendanceStatus;
  next_status: CampusAttendanceStatus;
  corrected_by: string;
  corrected_by_name?: string;
  reason: string;
  timestamp_iso: string;
}

export interface CampusAttendanceRecord {
  id: string;
  cleaner_uid: string;
  cleaner_name?: string;
  window_id: string;
  date: string; // YYYY-MM-DD
  shift: AttendanceShiftType;
  zone_id?: string;
  status: CampusAttendanceStatus;
  submitted_at?: Timestamp;
  notes?: string;
  corrected_by?: string;
  correction_reason?: string;
  correction_history: AttendanceCorrectionEvent[];
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type IssueReportType =
  | 'overflowing_bin'
  | 'litter'
  | 'damaged_bin'
  | 'missing_bin'
  | 'cleanliness_issue'
  | 'spill'
  | 'garden_lawn_issue'
  | 'other';

export type IssueReportStatus =
  | 'open'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'verified'
  | 'closed'
  | 'reopened';

export interface IssueActionEvent {
  action: string;
  actor_uid: string;
  actor_name: string;
  status_after: IssueReportStatus;
  note?: string;
  timestamp_iso: string;
}

export interface IssueReport {
  id: string;
  zone_id: string;
  building_id?: string | null;
  floor_id?: string | null;
  area_id?: string | null;
  bin_id?: string | null;
  bin_code?: string | null;
  issue_type: IssueReportType;
  description: string;
  reporter_uid?: string | null;
  reporter_name?: string | null;
  is_anonymous: boolean;
  priority: TaskPriority;
  status: IssueReportStatus;
  assigned_cleaner_uids: string[];
  unassigned_for_admin: boolean;
  due_date?: string | null;
  resolution_notes?: string;
  admin_notes?: string;
  resolved_by?: string;
  resolved_at?: Timestamp;
  verified_by?: string;
  verified_at?: Timestamp;
  action_history: IssueActionEvent[];
  is_deleted: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type WasteQuantityUnit = 'kg' | 'bags' | 'containers' | 'estimated_volume';
export type CollectionVerificationStatus = 'pending' | 'verified' | 'flagged';

export interface CollectionChecklistState {
  assigned_bins_checked: boolean;
  waste_collected: boolean;
  category_recorded: boolean;
  transferred_to_collection_point: boolean;
  entry_submitted: boolean;
}

export interface WasteCollectionRecord {
  id: string;
  cleaner_uid: string;
  cleaner_name?: string;
  zone_id: string;
  date: string; // YYYY-MM-DD
  round: ScheduleRoundType;
  collection_time: string; // HH:mm
  waste_category_code: WasteCategoryCode;
  quantity?: number | null;
  unit: WasteQuantityUnit;
  destination_collection_point: string;
  notes?: string;
  checklist: CollectionChecklistState;
  submission_status: 'submitted';
  verification_status: CollectionVerificationStatus;
  submitted_by: string;
  verified_by?: string;
  verified_by_name?: string;
  verification_notes?: string;
  verifier_assignment_id?: string;
  submitted_at: Timestamp;
  verified_at?: Timestamp;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CollectionPointTransfer {
  id: string;
  transfer_date: string; // YYYY-MM-DD
  waste_category_code: WasteCategoryCode;
  quantity: number;
  unit: WasteQuantityUnit;
  destination: string;
  transfer_notes?: string;
  responsible_uid: string;
  responsible_name: string;
  verified_by?: string;
  verified_at?: Timestamp;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type MaintenanceTaskType =
  | 'tree_trimming'
  | 'lawn_maintenance'
  | 'garden_maintenance'
  | 'leaf_collection'
  | 'outdoor_litter_collection'
  | 'walkway_cleaning'
  | 'bin_repair'
  | 'bin_replacement'
  | 'missing_bin_investigation'
  | 'drain_water_issue'
  | 'general_campus_maintenance'
  | 'other';

export type MaintenanceTaskStatus =
  | 'scheduled'
  | 'assigned'
  | 'in_progress'
  | 'completed'
  | 'verified'
  | 'rejected_for_correction'
  | 'cancelled'
  | 'requires_authorized_personnel';

export interface MaintenanceTask {
  id: string;
  title: string;
  task_type: MaintenanceTaskType;
  zone_id: string;
  area_id?: string | null;
  bin_id?: string | null;
  assigned_cleaner_uid?: string | null;
  assigned_cleaner_name?: string;
  due_date: string; // YYYY-MM-DD
  priority: TaskPriority;
  instructions: string;
  requires_authorized_personnel: boolean;
  requires_verification: boolean;
  status: MaintenanceTaskStatus;
  completion_notes?: string;
  verification_notes?: string;
  created_by: string;
  completed_by?: string;
  verified_by?: string;
  started_at?: Timestamp;
  completed_at?: Timestamp;
  verified_at?: Timestamp;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CampusSystemSettings {
  id: string;
  campus_name: string;
  default_collection_point: string;
  normal_tasks_require_verification: boolean;
  maintenance_tasks_require_verification: boolean;
  allow_anonymous_issue_reports: boolean;
  campus_initialized: boolean;
  initialized_at?: Timestamp;
  updated_by: string;
  updated_at: Timestamp;
}
