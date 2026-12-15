export const backupTables = [
  'categories','assets','equipment','equipment_revisions','equipment_publications','equipment_aliases',
  'specification_rows','content_items','content_images','video_links','reference_documents',
  'reference_versions','reference_publications','footnotes','correction_requests','equipment_daily_views',
  'site_settings','equipment_assets','reference_asset_checks','pdf_generation_jobs','pdf_generated_files',
  'insight_categories','insight_posts','insight_assets','insight_suggestions',
  'insight_revisions','insight_publications','asset_removals',
  'measurement_models','measurement_model_revisions','measurement_model_publications',
  'measurement_model_files','measurement_model_assets',
  'measurement_org_units','measurement_lookup_values','measurement_devices',
  'measurement_schedules','measurement_device_events','measurement_audit_log',
  'measurement_projects','measurement_project_targets','measurement_calibration_events',
  'measurement_certificates','measurement_event_certificates','measurement_project_files',
  'measurement_import_receipts',
  'equipment_revision_departments',
] as const
export const backupVersion = 1
export const backupSchema = 14
export const backupLimit = 8 * 1024 ** 2
export type BackupRow = Record<string,string|number|null>
export interface BackupManifest {
  version: number; schema: number; createdAt: string;
  tables: Record<string,BackupRow[]>;
  files: {key:string;size:number;sha256:string;data:string}[];
}
