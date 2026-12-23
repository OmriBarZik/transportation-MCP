import type {
  TranslatedText,
  ServiceAlert,
  InformedEntity,
} from "./sources/service-alerts.types.ts";

/** Arguments of get_service_alerts. */
export type GetServiceAlertsArgs = {
  stop_code?: string;
  line_ref?: string;
  line?: string;
  operator?: string;
  /** Include alerts whose period has not started yet. */
  include_upcoming?: boolean;
  limit?: number;
};

export type InLanguageOptions = { text: TranslatedText; language: string };

export type IsUpcomingOptions = { serviceAlert: ServiceAlert; at: Date };

export type EntityMatchesOptions = { entity: InformedEntity; args: GetServiceAlertsArgs };

export type FormatAlertsOptions = { alerts: ServiceAlert[]; args: GetServiceAlertsArgs; at: Date };
