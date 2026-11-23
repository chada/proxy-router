import { createApp } from "./app";
import { pruneSyncLogs, syncAllRuleSets } from "./engine/pipeline";
import { syncAllProxySources } from "./engine/subscriptions";

const app = createApp();

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    console.log(
      JSON.stringify({
        message: "cron_sync_started",
        cron: controller.cron,
        scheduledTime: new Date(controller.scheduledTime).toISOString(),
      })
    );
    ctx.waitUntil(
      Promise.all([
        syncAllRuleSets(env, "cron"),
        syncAllProxySources(env),
        pruneSyncLogs(env, 500),
      ]).then(([ruleResults, proxyResults]) => {
        console.log(
          JSON.stringify({
            message: "cron_sync_completed",
            rulesTotal: ruleResults.length,
            rulesSucceeded: ruleResults.filter((r) => r.status === "ok").length,
            proxiesTotal: proxyResults.length,
            proxiesSucceeded: proxyResults.filter((r) => r.status === "ok").length,
          })
        );
      })
    );
  },
} satisfies ExportedHandler<Env>;
