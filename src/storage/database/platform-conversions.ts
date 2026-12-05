import { LINK_PLATFORMS, type LinkPlatform, type LinkSurface, type PlatformConversions } from "@/lib/platform-links";
import { openLocalDatabase } from "./local-client";

export function recordPlatformExposure(planId: string, platform: LinkPlatform): void {
  openLocalDatabase().prepare(`
    INSERT INTO platform_link_exposures (plan_id, platform) VALUES (?, ?)
    ON CONFLICT (plan_id, platform) DO NOTHING
  `).run(planId, platform);
}

export function recordPlatformClick(planId: string, platform: LinkPlatform, surface: LinkSurface, eventId: string): void {
  const db = openLocalDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    recordPlatformExposure(planId, platform);
    db.prepare(`
      INSERT INTO platform_link_clicks (event_id, plan_id, platform, surface) VALUES (?, ?, ?, ?)
      ON CONFLICT (event_id) DO NOTHING
    `).run(eventId, planId, platform, surface);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function readPlatformConversions(): PlatformConversions {
  const windowDays = 90;
  const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();
  const rows = openLocalDatabase().prepare(`
    WITH per_plan AS (
      SELECT e.platform, COUNT(c.event_id) AS clicks,
        COUNT(CASE WHEN c.surface = 'card' THEN 1 END) AS card_clicks,
        COUNT(CASE WHEN c.surface = 'article' THEN 1 END) AS article_clicks
      FROM platform_link_exposures e
      LEFT JOIN platform_link_clicks c ON c.plan_id = e.plan_id AND c.platform = e.platform
      WHERE e.exposed_at >= ?
      GROUP BY e.platform, e.plan_id
    )
    SELECT platform, COUNT(*) AS exposed_plans,
      COUNT(CASE WHEN clicks > 0 THEN 1 END) AS clicked_plans,
      SUM(clicks) AS clicks, SUM(card_clicks) AS card_clicks, SUM(article_clicks) AS article_clicks
    FROM per_plan
    GROUP BY platform
  `).all(cutoff);

  return {
    windowDays,
    platforms: LINK_PLATFORMS.map((platform) => {
      const row = rows.find((item) => item.platform === platform);
      return {
        platform,
        exposedPlans: Number(row?.exposed_plans ?? 0),
        clickedPlans: Number(row?.clicked_plans ?? 0),
        clicks: Number(row?.clicks ?? 0),
        cardClicks: Number(row?.card_clicks ?? 0),
        articleClicks: Number(row?.article_clicks ?? 0),
      };
    }),
  };
}
