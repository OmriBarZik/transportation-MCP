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
