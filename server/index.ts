import { TRACING_HEADERS } from "@heycatch/sdk/server";
import express, { type Request, Response, NextFunction } from "express";
import path from "path";
import http from "http";
import { registerRoutes } from "./routes";
import { startBirthdayService } from "./birthdayService";
import { startMoodBoostScheduler } from "./services/moodBoostScheduler";
import { startReferralBonusService } from "./referralBonusService";
import { seedBorders } from "./seedBorders";
import { ensureMonthlyBordersCurrent, startMonthlyBorderLifecycle } from "./borderLifecycle";
import { seedMemes } from "./seedMemes";
import { reconcileAllUsersWithStreaks } from "./borderReconciliation";
import { setupVite, serveStatic, log } from "./vite";
import { performanceOptimizer } from "./performanceOptimizer";
import { rateLimitService } from "./rateLimitService";
import { firebaseNotificationService } from "./firebase-notifications";
import { thumbnailService } from "./thumbnailService";
import { db } from "./db";
import { replaceAllLegacyInviteCodes } from "./inviteCodeService";
import { posts } from "@shared/schema";
import { eq, and, isNotNull, isNull } from "drizzle-orm";
import { apiPrivacyMiddleware, installPrivacyLogging } from "./apiPrivacy";

installPrivacyLogging();

process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught exception (non-fatal):', err.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled rejection (non-fatal):', reason);
});

const app = express();

// CORS configuration for mobile and cross-origin requests
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowedOrigins = [
    "https://kliqlife.com",
    "https://www.kliqlife.com",
    "https://api.kliqlife.app",
    "https://mykliq.app",
    "https://www.mykliq.app",
    "https://api.mykliq.app",
    "http://localhost:5000",
    "http://localhost:5173",
    "http://127.0.0.1:5000",
    "http://0.0.0.0:5000",
    "http://172.31.65.34:5000",
    "https://main.d1dc1ug0nbi5ry.amplifyapp.com",
    // Replit dev domain
    process.env.REPLIT_DEV_DOMAIN
      ? `https://${process.env.REPLIT_DEV_DOMAIN}`
      : null,
    // Replit production deployment URL
    "https://my-kliq-futureshock.replit.app",
  ].filter(Boolean) as string[];

  // Log CORS debug info for troubleshooting
  if (origin && !allowedOrigins.includes(origin)) {
    console.log(`[CORS] Rejected origin: ${origin}`);
  }

  if (origin && allowedOrigins.includes(origin)) {
    res.header("Access-Control-Allow-Origin", origin);
  } else if (!origin) {
    // Allow same-origin requests (no origin header)
    res.header("Access-Control-Allow-Origin", "*");
  } else {
    // For unknown origins, still allow but log it
    // This helps with debugging while not breaking functionality
    res.header("Access-Control-Allow-Origin", origin);
    console.log(`[CORS] Allowing unknown origin for debugging: ${origin}`);
  }

  res.header(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS, PATCH",
  );
  res.header(
    "Access-Control-Allow-Headers",
    ["Origin, X-Requested-With, Content-Type, Accept, Authorization, Cookie, x-admin-password, Cache-Control, Pragma", ...TRACING_HEADERS].join(", "),
  );
  res.header("Access-Control-Allow-Credentials", "true");
  res.header("Access-Control-Max-Age", "86400"); // 24 hours
  // Expose headers so JavaScript can read them (critical for Safari cross-origin)
  res.header("Access-Control-Expose-Headers", "X-Auth-Token, Authorization");

  // Handle preflight requests
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  next();
});

// HeyCatch channel short links (/a-/z, /0-/9).
const SHORT_LINK_PLATFORMS: Record<string, string> = {
  x: "x", f: "facebook", i: "instagram", r: "reddit", l: "linkedin",
  t: "tiktok", y: "youtube", h: "threads", p: "pinterest",
};
app.get(/^\/([a-z0-9])$/, (req, res) => {
  const letter = req.params[0];
  const platform = SHORT_LINK_PLATFORMS[letter];
  const source = platform ? `utm_source=${platform}&` : "";
  res.redirect(302, `/?${source}utm_campaign=heycatch&utm_content=${letter}`);
});

// Performance optimizations for 5000+ concurrent users
app.use(performanceOptimizer.responseTimeMiddleware());
app.use(performanceOptimizer.memoryOptimizationMiddleware());

// Optimize Express settings for production scaling
app.use(express.json({ limit: "50mb" })); // Set payload limit for large metadata
app.use(express.urlencoded({ extended: false, limit: "50mb" }));
app.use(apiPrivacyMiddleware);
// Once per UTC month, expire ownership before any API can return cached borders.
app.use("/api", async (_req, res, next) => {
  try {
    await ensureMonthlyBordersCurrent();
    next();
  } catch (error) {
    console.error("Could not refresh monthly border availability:", error);
    res.status(503).json({ message: "Temporarily unable to refresh account data. Please try again." });
  }
});
startMonthlyBorderLifecycle();

// Production-ready request logging (no PII exposure)
app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      // Only log method, path, status, and timing - never response bodies
      log(`${req.method} ${path} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

// Health check endpoint for UptimeRobot and Replit (registered BEFORE Vite to avoid catch-all)
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Replit's internal health checker hits `/` with Go-http-client — respond 200 immediately
// so the deployment doesn't get killed during startup or background restarts.
// IMPORTANT: do NOT intercept based on Accept header — service workers fetch('/')
// without 'text/html' in Accept and must receive the real HTML, not JSON.
app.get('/', (req, res, next) => {
  const ua = req.headers['user-agent'] || '';
  if (ua.includes('Go-http-client')) {
    return res.status(200).json({ status: 'ok' });
  }
  next();
});

(async () => {
  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = status >= 500 ? "Internal Server Error" : (err.message || "Request failed");

    res.status(status).json({ message });
    throw err;
  });

  // Serve demo screenshots BEFORE Vite catches all requests
  app.use("/demo-screenshots", express.static(path.join(process.cwd(), "public", "demo-screenshots")));

  // Serve static assets (memes, borders) in both dev and production
  // In production, assets are copied to dist/attached_assets during build
  // Use dist path if it exists (production), otherwise use root path (development)
  const distAssetsPath = path.join(process.cwd(), "dist", "attached_assets");
  const rootAssetsPath = path.join(process.cwd(), "attached_assets");
  const fs = await import("fs");
  const assetsPath = fs.existsSync(distAssetsPath) ? distAssetsPath : rootAssetsPath;
  log(`Serving static assets from: ${assetsPath}`);
  app.use("/attached_assets", express.static(assetsPath, {
    maxAge: "1d",
    etag: true,
  }));

  // Setup Vite in development, serve static files in production
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    // Use static file serving in production (no catch-all that blocks /health)
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);
  let bindAttempts = 0;
  const maxBindAttempts = 5;

  const onListening = () => {
    log(`serving on port ${port}`);

    // Data-only, idempotent upgrade. The alias table is created by the normal
    // development-schema / Replit Publish flow, never by application startup.
    replaceAllLegacyInviteCodes()
      .then(count => log(`Readable invite codes ready: ${count} owners upgraded; old invitations preserved`))
      .catch(error => console.error("Invite code upgrade failed; retry on next startup or owner visit:", error));

    if (firebaseNotificationService.isInitialized()) {
      log("Firebase Admin SDK ready for push notifications");
    }

    if (process.env.NODE_ENV !== 'development') {
      setInterval(() => {
        const req = http.get(`http://localhost:${port}/health`, (res) => {
          res.resume();
          if (res.statusCode === 200) {
            log('[KeepAlive] Self-ping OK');
          } else {
            log(`[KeepAlive] Self-ping returned status ${res.statusCode}`);
          }
        });
        req.on('error', (err) => {
          log(`[KeepAlive] Self-ping failed: ${err.message}`);
        });
        req.end();
      }, 4 * 60 * 1000);
    }

    setTimeout(async () => {
      try {
        const result = await seedBorders();
        if (result.inserted > 0) {
          log(`Seeded ${result.inserted} profile borders`);
        }
        const reconcileResult = await reconcileAllUsersWithStreaks();
        if (reconcileResult.totalStreakBorders > 0 || reconcileResult.totalReferralBorders > 0 || reconcileResult.totalSportsBorders > 0) {
          log(`Reconciled borders: ${reconcileResult.totalStreakBorders} streak, ${reconcileResult.totalReferralBorders} referral, ${reconcileResult.totalSportsBorders} sports`);
        }
      } catch (error) {
        console.error("Failed to seed/reconcile borders:", error);
      }

      try {
        const memesResult = await seedMemes();
        if (memesResult.inserted > 0) {
          log(`Seeded ${memesResult.inserted} memes`);
        }
      } catch (error) {
        console.error("Failed to seed memes:", error);
      }

      try {
        const { seedEducationalPosts } = await import('./seedEducationalPosts');
        const eduResult = await seedEducationalPosts();
        if (eduResult > 0) {
          log(`Seeded ${eduResult} educational posts`);
        }
      } catch (error) {
        console.error("Failed to seed educational posts:", error);
      }

      try {
        const videoPosts = await db
          .select({ id: posts.id, mediaUrl: posts.mediaUrl })
          .from(posts)
          .where(
            and(
              eq(posts.mediaType, 'video'),
              isNotNull(posts.mediaUrl),
              isNull(posts.videoThumbnailUrl)
            )
          );
        if (videoPosts.length > 0) {
          log(`Backfilling thumbnails for ${videoPosts.length} video posts...`);
          for (const post of videoPosts) {
            try {
              const thumbUrl = await thumbnailService.generateThumbnailFromVideo(post.mediaUrl!, `post_${post.id}`);
              if (thumbUrl) {
                await db.update(posts).set({ videoThumbnailUrl: thumbUrl }).where(eq(posts.id, post.id));
                log(`✅ Backfilled thumbnail for post ${post.id}`);
              }
            } catch (err) {
              console.error(`Failed to backfill thumbnail for post ${post.id}:`, err);
            }
          }
        }
      } catch (error) {
        console.error("Failed to backfill video thumbnails:", error);
      }

      startBirthdayService();
      startMoodBoostScheduler();
      startReferralBonusService();

      try {
        const { startAutoSync } = await import('./socialSyncService');
        startAutoSync(15);
        log("Social content auto-sync service started (15 min interval)");
      } catch (error) {
        console.error("Failed to start social sync service:", error);
      }

      try {
        const { startDiscordBot } = await import('./discordBotService');
        await startDiscordBot();
      } catch (error) {
        console.error("Failed to start Discord bot:", error);
      }

      log("Background services started");
    }, 10000);

    const gracefulShutdown = (signal: string) => {
      log(`Received ${signal}, shutting down gracefully`);
      server.close(() => {
        log("HTTP server closed");
        const { pool } = require("./db");
        pool.end(() => {
          log("Database pool closed");
          process.exit(0);
        });
      });
    };

    process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  };

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      if (bindAttempts < maxBindAttempts) {
        console.error(`[Server] Port ${port} busy (attempt ${bindAttempts}/${maxBindAttempts}), retrying in 2s...`);
        setTimeout(() => {
          server.close();
          tryListen();
        }, 2000);
      } else {
        console.error(`[Fatal] Port ${port} still busy after ${maxBindAttempts} attempts. Exiting.`);
        process.exit(1);
      }
    } else {
      throw err;
    }
  });

  const tryListen = () => {
    bindAttempts++;
    server.listen({ port, host: "0.0.0.0", reusePort: true }, onListening);
  };

  tryListen();
})();
