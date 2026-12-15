/** Static description of the KGL language: capabilities, groups and settings. */

export interface CapabilityInfo {
  /** true when `match` and `exclude` are allowed */
  takesMatch: boolean;
  /** true when effect `ask` is allowed */
  canAsk: boolean;
  /** true when, with no rule, the client applies its own permission rules */
  ungoverned: boolean;
}

export const CAPABILITIES: Record<string, CapabilityInfo> = {
  fs_read: { takesMatch: true, canAsk: true, ungoverned: true },
  fs_write: { takesMatch: true, canAsk: true, ungoverned: true },
  shell: { takesMatch: true, canAsk: true, ungoverned: true },
  web_search: { takesMatch: false, canAsk: true, ungoverned: true },
  web_fetch: { takesMatch: true, canAsk: true, ungoverned: true },
  mcp: { takesMatch: true, canAsk: true, ungoverned: true },
  sandbox_network: { takesMatch: true, canAsk: false, ungoverned: false },
  model_use: { takesMatch: true, canAsk: false, ungoverned: false },
  apikey_create: { takesMatch: false, canAsk: false, ungoverned: false },
  messaging_channel: { takesMatch: true, canAsk: false, ungoverned: false },
  messaging: { takesMatch: false, canAsk: false, ungoverned: false },
  permission_mode: { takesMatch: true, canAsk: false, ungoverned: false },
  cron: { takesMatch: false, canAsk: false, ungoverned: false },
  network_egress: { takesMatch: true, canAsk: false, ungoverned: false },
  browser_use: { takesMatch: false, canAsk: false, ungoverned: false },
  tailnet_origin: { takesMatch: false, canAsk: false, ungoverned: false },
  theme_install: { takesMatch: false, canAsk: false, ungoverned: false },
};

/** Groups: all > builtin > filesystem. Value is the set of capabilities covered. */
export const GROUPS: Record<string, string[]> = {
  filesystem: ['fs_read', 'fs_write'],
  builtin: ['fs_read', 'fs_write', 'shell', 'web_search', 'web_fetch', 'mcp', 'sandbox_network'],
  all: Object.keys(CAPABILITIES),
};

export function isCapabilityOrGroup(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(CAPABILITIES, name) || Object.prototype.hasOwnProperty.call(GROUPS, name);
}

/** Capabilities a rule on `name` (capability or group) covers. */
export function coveredCapabilities(name: string): string[] {
  if (Object.prototype.hasOwnProperty.call(GROUPS, name)) return GROUPS[name];
  return [name];
}

export type SettingType = 'boolean' | 'string' | 'number' | 'enum';

export interface SettingInfo {
  type: SettingType;
  values?: string[];
  /** emit enum values unquoted, as in the KGL docs */
  bare?: boolean;
  /** whether `!locked` may be used (default true) */
  lockable?: boolean;
  /** whether `!replace` may be used */
  replaceable?: boolean;
}

const bool: SettingInfo = { type: 'boolean' };
const str: SettingInfo = { type: 'string' };
const en = (values: string[], bare = false): SettingInfo => ({ type: 'enum', values, bare });

export const SETTINGS: Record<string, SettingInfo> = {
  default_model: { type: 'string', replaceable: true },
  'model_governance.enabled': bool,
  'cloud_sessions.enabled': bool,
  'device_code_sign_in.enabled': bool,
  'web_tools.enabled': bool,
  'mcp_tools.enabled': bool,
  'sandbox.required': str,
  'sandbox.fs_mode': en(['allow', 'block']),
  'sandbox.network_mode': en(['default_allowed', 'common_dependencies', 'default_blocked']),
  mcp_registry_url: str,
  usage_dashboard: bool,
  'prompt_logging.enabled': bool,
  'prompt_logging.destination': str,
  'user_activity_report.enabled': bool,
  'user_activity_report.csv_export': bool,
  'user_activity_report.csv_destination': str,
  'user_activity_report.otel_export': bool,
  'user_activity_report.otel_secret_arn': str,
  'user_activity_report.otel_protocol': en(['grpc', 'http/protobuf'], true),
  'user_activity_report.otel_temporality': en(['Delta', 'Cumulative'], true),
  'user_activity_report.otel_private_mode': en(['privatelink', 'lattice'], true),
  'user_activity_report.otel_endpoint_service_name': str,
  'user_activity_report.otel_endpoint_service_region': str,
  'user_activity_report.otel_resource_configuration_arn': str,
  'user_activity_report.otel_collector_hostname': str,
  'realtime_event_export.enabled': bool,
  'realtime_event_export.secret_arn': str,
  'realtime_event_export.private_mode': en(['privatelink', 'lattice'], true),
  'realtime_event_export.endpoint_service_name': str,
  'realtime_event_export.endpoint_service_region': str,
  'realtime_event_export.resource_configuration_arn': str,
  'realtime_event_export.collector_hostname': str,
  crew_sandbox_min_level: en(['off', 'standard', 'cc', 'strict'], true),
  'credit_pool.usage_limit': { type: 'number', lockable: false },
};

export function settingInfo(key: string): SettingInfo | undefined {
  return Object.prototype.hasOwnProperty.call(SETTINGS, key) ? SETTINGS[key] : undefined;
}

/** Settings that, when true, require another setting to be present. */
export const SETTING_REQUIREMENTS: Array<{ key: string; requires: string }> = [
  { key: 'prompt_logging.enabled', requires: 'prompt_logging.destination' },
  { key: 'user_activity_report.csv_export', requires: 'user_activity_report.csv_destination' },
  { key: 'user_activity_report.otel_export', requires: 'user_activity_report.otel_secret_arn' },
];
