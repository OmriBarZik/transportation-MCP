import type {
  TranslatedText,
  ServiceAlert,
  InformedEntity,
} from "./sources/service-alerts.types.ts";

/** Arguments of get_service_alerts. */
export type GetServiceAlertsProps = {
  stop_code?: string;
  line_ref?: string;
  line?: string;
  operator?: string;
  /** Include alerts whose period has not started yet. */
  include_upcoming?: boolean;
  limit?: number;
};

export type InLanguageProps = { text: TranslatedText; language: string };

export type IsUpcomingProps = { serviceAlert: ServiceAlert; at: Date };

export type EntityMatchesProps = { entity: InformedEntity; args: GetServiceAlertsProps };

export type FormatProps = { alerts: ServiceAlert[]; args: GetServiceAlertsProps; at: Date };
