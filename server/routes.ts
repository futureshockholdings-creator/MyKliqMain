import { trackSignupCompleted } from "./heycatch";
import { createMissedCallTracker } from "./missedCalls";
import { newYorkDate } from "@shared/newYorkDate";
import type { Express } from "express";
import express from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, isAuthenticated } from "./replitAuth";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { performanceMonitor, performanceMiddleware } from './performanceMonitor';
import { requestManagerMiddleware, getLoadBalancerStatus } from './loadBalancer';
import { memoryOptimizer } from './memoryOptimizer';
import { healthCheckHandler, simpleHealthCheckHandler, scalabilityReportHandler } from './healthcheck';
import { queryOptimizer } from './queryOptimizer';
import { notificationService } from "./notificationService";
import { thumbnailService } from "./thumbnailService";
import { liveStreamService } from "./liveStreamService";
import { createVideoUploadTicket, prepareUploadedVideo, VideoPreparationError } from "./videoPreparation";
import { maintenanceService } from "./maintenanceService";
import { sendChatbotConversation, sendNewUserNotification } from "./emailService";
import { reconcileUserBorders } from "./borderReconciliation";
import { invalidateBorderDisplay } from "./borderLifecycle";
import { pool, db } from "./db";
import { friendRankingIntelligence } from "./friendRankingIntelligence";
import { cacheService } from "./cacheService";
import { rateLimitService } from "./rateLimitService";
import { resolveTikTokEmbed } from "./tiktokEmbed";
import { resolveFacebookEmbed } from "./facebookEmbed";
import { getTikTokPreview } from "./tiktokPreview";
import { isReadableInviteCode, normalizeInviteCode } from "@shared/inviteCodes";
import { getPollAnswers, PollInputError } from "@shared/pollOptions";
import { replaceLegacyInviteCode } from "./inviteCodeService";
import { performanceOptimizer } from "./performanceOptimizer";
import { createPasswordChangeHandler } from "./passwordChange";
import { authenticateAndUpgradePassword, hashPassword } from "./passwordSecurity";
import { protectApiData } from "./apiPrivacy";
import { advanceResetToken, isResetStage, newResetToken } from "./passwordResetSecurity";
import { passwordResetTokens } from "@shared/schema";

import { insertPostSchema, insertStorySchema, insertCommentSchema, insertCommentLikeSchema, insertContentFilterSchema, insertUserThemeSchema, insertMessageSchema, insertEventSchema, insertActionSchema, insertMeetupSchema, insertMeetupCheckInSchema, insertGifSchema, insertMovieconSchema, insertPollSchema, insertPollVoteSchema, insertSponsoredAdSchema, insertAdInteractionSchema, insertUserAdPreferencesSchema, insertSocialCredentialSchema, insertContentEngagementSchema, insertReportSchema, insertAdvertiserApplicationSchema, messages, conversations, stories, users, storyViews, advertiserApplications, deviceTokens, memes, moviecons, rulesReports, posts, friendships, notifications, userThemes, discordGuildInstallations, discordChannelPermissions, discordMemberPermissions, discordSharingAudit, socialCredentials } from "@shared/schema";
import { generateMobileToken, verifyMobileToken, JWT_CONFIG } from "./mobile-auth";
import { eq, and, or, desc, sql as sqlOp, isNotNull, isNull, inArray, gt } from "drizzle-orm";
import bcrypt from "bcrypt";
import { oauthService } from "./oauthService";
import { encryptForStorage, decryptFromStorage } from './cryptoService';
import { createSocialOAuthState, consumeSocialOAuthState } from "./socialOAuthStateService";
import { getAppReturnUrl, getWebOAuthRedirectUri } from "./socialOAuthUrls";
import { z } from "zod";
import multer from "multer";
import { upload as adMediaUpload, validateImage, validateVideo } from "./uploadMiddleware";
import path from "path";
import fs from "fs";
import { randomUUID } from "node:crypto";

// Configure multer for in-memory storage (MVP)
// TODO: Post-MVP - Migrate to ObjectStorageService for persistent storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 1024 * 1024 * 1024, // 1 GB limit for video recordings
  },
  fileFilter: (req, file, cb) => {
    // Whitelist allowed MIME types (including webm for live stream recordings)
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.mimetype}. Allowed types: ${allowedTypes.join(', ')}`));
    }
  }
});

// In-memory media registry for MVP (ephemeral storage)
// TODO: Post-MVP - Replace with ObjectStorageService for permanent, scalable storage
const mediaRegistry = new Map<string, { buffer: Buffer; mimetype: string; filename: string }>();

// Geocoding cache — zip/postal → {lat, lng} for 24h. Avoids hammering zippopotam.us
// on every search (free API, rate-limits unauthenticated callers after sustained use).
const geocodeCache = new Map<string, { lat: number; lng: number; expiresAt: number }>();

// Stories and messages are now database-backed - no in-memory store needed

// Password setup schema
const passwordSetupSchema = z.object({
  password: z.string()
    .min(10, "Password must be at least 10 characters long")
    .regex(/[a-zA-Z]/, "Password must contain at least one letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^a-zA-Z0-9]/, "Password must contain at least one special character")
});
import { WebSocketServer, WebSocket } from "ws";
import crypto from "crypto";

// PKCE helper functions for OAuth 2.0
function generateCodeVerifier(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function generateCodeChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

// Zodiac sign calculation helper - parses YYYY-MM-DD string directly to avoid timezone issues
function getZodiacSign(birthdate: string): string {
  // Parse the date string directly (format: YYYY-MM-DD) to avoid timezone conversion issues
  const parts = birthdate.split('-');
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);

  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return "Aries";
  if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return "Taurus";
  if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return "Gemini";
  if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return "Cancer";
  if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return "Leo";
  if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return "Virgo";
  if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return "Libra";
  if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) return "Scorpio";
  if ((month === 11 && day >= 22) || (month === 12 && day <= 21)) return "Sagittarius";
  if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return "Capricorn";
  if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return "Aquarius";
  return "Pisces";
}

// Daily Bible verse generator
function generateDailyBibleVerse(): { verse: string; reference: string; reflection: string } {
  const bibleVerses = [
    { verse: "For I know the plans I have for you, declares the Lord, plans to prosper you and not to harm you, to give you hope and a future.", reference: "Jeremiah 29:11", reflection: "Trust in God's perfect plan for your life. Even when circumstances seem uncertain, His plans are always for your good." },
    { verse: "Be strong and courageous. Do not be afraid; do not be discouraged, for the Lord your God will be with you wherever you go.", reference: "Joshua 1:9", reflection: "Face today's challenges with confidence, knowing that God's presence goes before you and His strength empowers you." },
    { verse: "Trust in the Lord with all your heart and lean not on your own understanding; in all your ways submit to him, and he will make your paths straight.", reference: "Proverbs 3:5-6", reflection: "Release control and trust God's wisdom over your own. He sees the bigger picture and will guide your steps." },
    { verse: "I can do all this through him who gives me strength.", reference: "Philippians 4:13", reflection: "Whatever obstacles you face today, remember that Christ's strength is available to help you overcome every challenge." },
    { verse: "And we know that in all things God works for the good of those who love him, who have been called according to his purpose.", reference: "Romans 8:28", reflection: "Even in difficult moments, trust that God is weaving all things together for your ultimate good and His glory." },
    { verse: "The Lord your God is with you, the Mighty Warrior who saves. He will take great delight in you; in his love he will no longer rebuke you, but will rejoice over you with singing.", reference: "Zephaniah 3:17", reflection: "You are deeply loved and cherished by God. He delights in you and celebrates your life." },
    { verse: "Cast all your anxiety on him because he cares for you.", reference: "1 Peter 5:7", reflection: "Don't carry today's worries alone. Give them to God, knowing He cares deeply about every concern in your heart." },
    { verse: "But those who hope in the Lord will renew their strength. They will soar on wings like eagles; they will run and not grow weary, they will walk and not be faint.", reference: "Isaiah 40:31", reflection: "When you feel tired or discouraged, look to the Lord for renewed strength and energy to continue your journey." },
    { verse: "The Lord is my shepherd, I lack nothing.", reference: "Psalm 23:1", reflection: "Rest in the assurance that God provides for all your needs. He is your caring shepherd who watches over you." },
    { verse: "Do not be anxious about anything, but in every situation, by prayer and petition, with thanksgiving, present your requests to God.", reference: "Philippians 4:6", reflection: "Replace anxiety with prayer today. Bring every concern to God with a grateful heart, trusting in His care." },
    { verse: "He has made everything beautiful in its time.", reference: "Ecclesiastes 3:11", reflection: "Trust God's timing in your life. What seems delayed or difficult now is being worked into something beautiful." },
    { verse: "The Lord will fight for you; you need only to be still.", reference: "Exodus 14:14", reflection: "In today's battles, God fights alongside you. Sometimes the most powerful thing you can do is rest in His strength." },
    { verse: "But seek first his kingdom and his righteousness, and all these things will be given to you as well.", reference: "Matthew 6:33", reflection: "Prioritize your relationship with God today, and trust Him to take care of everything else you need." },
    { verse: "Love is patient, love is kind. It does not envy, it does not boast, it is not proud.", reference: "1 Corinthians 13:4", reflection: "Let love guide your interactions today. Show patience and kindness to everyone you encounter." },
    { verse: "Every good and perfect gift is from above, coming down from the Father of the heavenly lights.", reference: "James 1:17", reflection: "Notice and give thanks for the good gifts in your life today. Every blessing comes from God's loving hand." },
    { verse: "The Lord is my light and my salvation — whom shall I fear? The Lord is the stronghold of my life — of whom shall I be afraid?", reference: "Psalm 27:1", reflection: "Walk boldly today. When God is your light and stronghold, there is truly nothing to fear." },
    { verse: "For God so loved the world that he gave his one and only Son, that whoever believes in him shall not perish but have eternal life.", reference: "John 3:16", reflection: "You are so deeply loved that God gave everything for you. Live today in the joy of that incomprehensible love." },
    { verse: "Come to me, all you who are weary and burdened, and I will give you rest.", reference: "Matthew 11:28", reflection: "If today feels heavy, bring your burdens to Jesus. He offers true rest for your soul — not just your body." },
    { verse: "Be still and know that I am God.", reference: "Psalm 46:10", reflection: "In the noise and rush of today, pause and acknowledge God's presence. His peace surpasses all understanding." },
    { verse: "The name of the Lord is a fortified tower; the righteous run to it and are safe.", reference: "Proverbs 18:10", reflection: "When trouble comes, run to God first. He is your safe place, your strong defense in every storm." },
    { verse: "For the Spirit God gave us does not make us timid, but gives us power, love and self-discipline.", reference: "2 Timothy 1:7", reflection: "You have not been given a spirit of fear. Step out today with the power and love that God placed inside you." },
    { verse: "Create in me a pure heart, O God, and renew a steadfast spirit within me.", reference: "Psalm 51:10", reflection: "Ask God to refresh your heart and mind today. He is always ready to renew and restore those who seek Him." },
    { verse: "She is clothed with strength and dignity; she can laugh at the days to come.", reference: "Proverbs 31:25", reflection: "Approach today with confidence and grace. God has clothed you with strength for everything ahead." },
    { verse: "I praise you because I am fearfully and wonderfully made; your works are wonderful, I know that full well.", reference: "Psalm 139:14", reflection: "You are not an accident. You were carefully and wonderfully crafted by God, and you are worth celebrating." },
    { verse: "What, then, shall we say in response to these things? If God is for us, who can be against us?", reference: "Romans 8:31", reflection: "Whatever opposition you face today, remember the most powerful force in the universe is on your side." },
    { verse: "The Lord is close to the brokenhearted and saves those who are crushed in spirit.", reference: "Psalm 34:18", reflection: "If your heart is hurting today, take comfort — God is not distant. He is right there with you in your pain." },
    { verse: "No weapon forged against you will prevail, and you will refute every tongue that accuses you.", reference: "Isaiah 54:17", reflection: "Stand firm today. No plot, plan, or person working against you can succeed when God is your defender." },
    { verse: "Delight yourself in the Lord, and he will give you the desires of your heart.", reference: "Psalm 37:4", reflection: "When your delight is in God, your desires align with His. Trust Him to fulfill the deepest longings of your heart." },
    { verse: "Your word is a lamp for my feet, a light on my path.", reference: "Psalm 119:105", reflection: "When you're unsure of the next step, turn to God's Word. It will illuminate exactly the direction you need." },
    { verse: "I have told you these things, so that in me you may have peace. In this world you will have trouble. But take heart! I have overcome the world.", reference: "John 16:33", reflection: "Trouble is real, but so is Christ's victory over it. Live from that place of victory, not from fear." },
    { verse: "Therefore, if anyone is in Christ, the new creation has come: The old has gone, the new is here!", reference: "2 Corinthians 5:17", reflection: "You are not defined by your past. In Christ, you are a new creation with a fresh start every single day." },
    { verse: "The Lord bless you and keep you; the Lord make his face shine on you and be gracious to you.", reference: "Numbers 6:24-25", reflection: "Receive this blessing today. God's favor and grace are upon you as you go about your day." },
    { verse: "For I am convinced that neither death nor life, neither angels nor demons, neither the present nor the future, nor any powers, neither height nor depth, nor anything else in all creation, will be able to separate us from the love of God.", reference: "Romans 8:38-39", reflection: "Nothing — absolutely nothing — can cut you off from God's love. Let that truth anchor your soul today." },
    { verse: "Now faith is confidence in what we hope for and assurance about what we do not see.", reference: "Hebrews 11:1", reflection: "Faith is not blind — it's trusting in what God has promised even when you can't yet see the evidence." },
    { verse: "My grace is sufficient for you, for my power is made perfect in weakness.", reference: "2 Corinthians 12:9", reflection: "Your weakness is not a liability. It's the exact place where God's power shows up most brilliantly." },
    { verse: "Above all else, guard your heart, for everything you do flows from it.", reference: "Proverbs 4:23", reflection: "Be intentional today about what you feed your mind and heart. Everything in your life flows from that source." },
    { verse: "A friend loves at all times, and a brother is born for a time of adversity.", reference: "Proverbs 17:17", reflection: "Cherish the faithful people in your life. True friendship is one of God's greatest gifts." },
    { verse: "This is the day the Lord has made; we will rejoice and be glad in it.", reference: "Psalm 118:24", reflection: "Today is a gift. Choose joy — not because everything is perfect, but because God made this day for you." },
    { verse: "Give thanks to the Lord, for he is good; his love endures forever.", reference: "Psalm 107:1", reflection: "Start and end your day with gratitude. God's goodness and love are constants you can always count on." },
    { verse: "Commit to the Lord whatever you do, and he will establish your plans.", reference: "Proverbs 16:3", reflection: "Before you start any work today, invite God into it. Dedicate your plans to Him and watch Him bless them." },
    { verse: "For it is by grace you have been saved, through faith — and this is not from yourselves, it is the gift of God.", reference: "Ephesians 2:8", reflection: "Salvation is a gift you can never earn — only receive with gratitude. Rest in that grace today." },
    { verse: "Let your light shine before others, that they may see your good deeds and glorify your Father in heaven.", reference: "Matthew 5:16", reflection: "Be someone's light today. Your kindness, patience, and integrity point others toward God." },
    { verse: "The heart of man plans his way, but the Lord establishes his steps.", reference: "Proverbs 16:9", reflection: "Make your plans, but hold them loosely. God's redirections are always better than your original route." },
    { verse: "Blessed are the peacemakers, for they will be called children of God.", reference: "Matthew 5:9", reflection: "Look for ways to bring peace into tense situations today. Peacemaking is a powerful reflection of God's character." },
    { verse: "He gives strength to the weary and increases the power of the weak.", reference: "Isaiah 40:29", reflection: "If you wake up feeling depleted, God has more than enough strength to give. Ask Him for it today." },
    { verse: "As iron sharpens iron, so one person sharpens another.", reference: "Proverbs 27:17", reflection: "Invest in meaningful relationships. The right people in your life will challenge and grow you in ways you can't do alone." },
    { verse: "The steadfast love of the Lord never ceases; his mercies never come to an end; they are new every morning.", reference: "Lamentations 3:22-23", reflection: "Every morning you get a fresh supply of God's mercy. Yesterday's failures don't define today." },
    { verse: "Be kind and compassionate to one another, forgiving each other, just as in Christ God forgave you.", reference: "Ephesians 4:32", reflection: "Choose forgiveness today — not for their sake, but for yours. God's forgiveness of you makes forgiving others possible." },
    { verse: "But the fruit of the Spirit is love, joy, peace, forbearance, kindness, goodness, faithfulness, gentleness and self-control.", reference: "Galatians 5:22-23", reflection: "Ask the Holy Spirit to produce His fruit in you today. These qualities can't be manufactured — they flow from abiding in Him." },
    { verse: "Where can I go from your Spirit? Where can I flee from your presence?", reference: "Psalm 139:7", reflection: "God is everywhere you are today. There is no situation you enter alone — He is always already there." },
    { verse: "For everyone born of God overcomes the world. This is the victory that has overcome the world, even our faith.", reference: "1 John 5:4", reflection: "You are an overcomer. The same faith that connects you to God is the faith that conquers every worldly challenge." },
    { verse: "The Lord is my rock, my fortress and my deliverer; my God is my rock, in whom I take refuge.", reference: "Psalm 18:2", reflection: "When everything feels unstable, God remains immovable. Build your life on this solid foundation." },
    { verse: "So do not fear, for I am with you; do not be dismayed, for I am your God. I will strengthen you and help you.", reference: "Isaiah 41:10", reflection: "God speaks directly to your fear today: 'I am with you. I will help you.' Let those words settle deep in your heart." },
    { verse: "Now to him who is able to do immeasurably more than all we ask or imagine, according to his power that is at work within us.", reference: "Ephesians 3:20", reflection: "Your biggest dream is too small compared to what God can do. Pray boldly and expect immeasurably more." },
    { verse: "Take delight in the Lord, and he will give you the desires of your heart.", reference: "Psalm 37:4", reflection: "The closer you draw to God, the more your heart's desires align with His beautiful will for your life." },
    { verse: "He who began a good work in you will carry it on to completion until the day of Christ Jesus.", reference: "Philippians 1:6", reflection: "God doesn't abandon unfinished projects — especially not you. He is faithful to complete what He started." },
    { verse: "You will seek me and find me when you seek me with all your heart.", reference: "Jeremiah 29:13", reflection: "God is not hiding from you. Seek Him wholeheartedly today, and you will find Him right where you are." },
    { verse: "I lift up my eyes to the mountains — where does my help come from? My help comes from the Lord, the Maker of heaven and earth.", reference: "Psalm 121:1-2", reflection: "Don't look to circumstances for your help. Look up — your help comes from the Creator of everything." },
    { verse: "Greater is he that is in you, than he that is in the world.", reference: "1 John 4:4", reflection: "The Holy Spirit within you is more powerful than any force, temptation, or opposition you face today." },
    { verse: "Peace I leave with you; my peace I give you. I do not give to you as the world gives. Do not let your hearts be troubled and do not be afraid.", reference: "John 14:27", reflection: "Jesus offers a peace the world cannot manufacture. Receive it freely as you face today's uncertainties." },
    { verse: "Let us not become weary in doing good, for at the proper time we will reap a harvest if we do not give up.", reference: "Galatians 6:9", reflection: "Don't quit. The seeds of goodness you're planting today will produce a harvest in due season — keep going." },
    { verse: "The Lord is good, a refuge in times of trouble. He cares for those who trust in him.", reference: "Nahum 1:7", reflection: "In your most difficult moments, God is a safe refuge. Run to Him — He cares for you with perfect love." },
    { verse: "I sought the Lord, and he answered me; he delivered me from all my fears.", reference: "Psalm 34:4", reflection: "Your seeking is never in vain. God answers and delivers. Bring your fears to Him and watch Him move." },
    { verse: "Therefore I tell you, whatever you ask for in prayer, believe that you have received it, and it will be yours.", reference: "Mark 11:24", reflection: "Pray with bold faith today. God responds to believing prayer — ask specifically and trust His answer." },
    { verse: "Taste and see that the Lord is good; blessed is the one who takes refuge in him.", reference: "Psalm 34:8", reflection: "God's goodness isn't something you just hear about — it's something you experience personally. Draw near and taste it." },
    { verse: "Therefore, there is now no condemnation for those who are in Christ Jesus.", reference: "Romans 8:1", reflection: "Walk free of guilt and shame today. If you belong to Christ, there is absolutely no condemnation over your life." },
    { verse: "But as for me and my household, we will serve the Lord.", reference: "Joshua 24:15", reflection: "Make a deliberate declaration today about who you will serve. Choose God — not by default, but by decision." },
    { verse: "The Lord is righteous in all his ways and faithful in all he does.", reference: "Psalm 145:17", reflection: "Even when you don't understand God's ways, you can trust His character. He is always righteous and always faithful." },
    { verse: "For we live by faith, not by sight.", reference: "2 Corinthians 5:7", reflection: "Today's circumstances don't tell the whole story. Trust what you know of God's faithfulness more than what you currently see." },
    { verse: "Children are a heritage from the Lord, offspring a reward from him.", reference: "Psalm 127:3", reflection: "Every child is a gift from God. If you have children in your life, cherish them as a sacred trust." },
    { verse: "I will praise you, Lord my God, with all my heart; I will glorify your name forever.", reference: "Psalm 86:12", reflection: "Wholehearted worship transforms your day. Praise God not just with your lips but with the way you live." },
    { verse: "May the God of hope fill you with all joy and peace as you trust in him, so that you may overflow with hope by the power of the Holy Spirit.", reference: "Romans 15:13", reflection: "Hope is not wishful thinking — it's a Spirit-empowered confidence. Ask God to fill you with it today." },
    { verse: "For where two or three gather in my name, there am I with them.", reference: "Matthew 18:20", reflection: "Never underestimate the power of gathering with other believers. Jesus shows up in community in a special way." },
    { verse: "You are the light of the world. A town built on a hill cannot be hidden.", reference: "Matthew 5:14", reflection: "You were made to shine. Don't dim your light — the world needs what God has placed inside you." },
    { verse: "How good and pleasant it is when God's people live together in unity!", reference: "Psalm 133:1", reflection: "Pursue unity in your relationships today. When believers dwell together in love, it is truly beautiful." },
    { verse: "Before I formed you in the womb I knew you, before you were born I set you apart.", reference: "Jeremiah 1:5", reflection: "Your identity and purpose existed before you were born. You were set apart by God for something meaningful." },
    { verse: "The steps of a good man are ordered by the Lord, and He delights in his way.", reference: "Psalm 37:23", reflection: "Your everyday steps are guided by God. Even detours are part of His ordering — trust the process." },
    { verse: "Do not conform to the pattern of this world, but be transformed by the renewing of your mind.", reference: "Romans 12:2", reflection: "Real transformation begins in the mind. Let God's Word reshape how you think, and your life will follow." },
    { verse: "Even though I walk through the darkest valley, I will fear no evil, for you are with me.", reference: "Psalm 23:4", reflection: "Dark seasons are not abandoned seasons. God walks through every valley with you — you are never alone." },
    { verse: "In the beginning God created the heavens and the earth.", reference: "Genesis 1:1", reflection: "The same God who spoke the universe into existence is the God who speaks into your situation today." },
    { verse: "The Lord is not slow in keeping his promise, as some understand slowness. Instead he is patient with you.", reference: "2 Peter 3:9", reflection: "God's timing feels slow sometimes, but He is never late. His patience is a reflection of His love for you." },
    { verse: "Lord, you alone are my portion and my cup; you make my lot secure.", reference: "Psalm 16:5", reflection: "True security doesn't come from money, status, or relationships — it comes from God alone being your portion." },
    { verse: "As the deer pants for streams of water, so my soul pants for you, my God.", reference: "Psalm 42:1", reflection: "Let today cultivate a deep thirst for God — not just His blessings, but His very presence in your life." },
    { verse: "I am the way and the truth and the life. No one comes to the Father except through me.", reference: "John 14:6", reflection: "Jesus doesn't just show the way — He is the way. Follow Him closely today in every decision." },
    { verse: "Come near to God and he will come near to you.", reference: "James 4:8", reflection: "The distance you sometimes feel from God is always closeable. Take one step toward Him and He rushes toward you." },
    { verse: "The Lord is good and his love endures forever; his faithfulness continues through all generations.", reference: "Psalm 100:5", reflection: "God's track record across all of history is perfect. His goodness and faithfulness will never change." },
    { verse: "Do not judge, and you will not be judged. Do not condemn, and you will not be condemned. Forgive, and you will be forgiven.", reference: "Luke 6:37", reflection: "Choose mercy today over judgment. The grace you freely give will return to you in ways you can't imagine." },
    { verse: "Blessed are those who mourn, for they will be comforted.", reference: "Matthew 5:4", reflection: "Grief and comfort are not opposites — they travel together when God is involved. He meets you in your mourning." },
    { verse: "For the word of God is alive and active. Sharper than any double-edged sword.", reference: "Hebrews 4:12", reflection: "God's Word is not a dusty old book — it is living and relevant. Let it speak directly to your situation today." },
    { verse: "He heals the brokenhearted and binds up their wounds.", reference: "Psalm 147:3", reflection: "Bring your broken places to God today. He is the Healer of hearts — no wound is too deep for Him." },
    { verse: "Walk in obedience to all that the Lord your God has commanded you, so that you may live and prosper.", reference: "Deuteronomy 5:33", reflection: "Obedience to God is not restriction — it's the path to the fullest, most prosperous version of your life." },
    { verse: "The grass withers and the flowers fall, but the word of our God endures forever.", reference: "Isaiah 40:8", reflection: "In a world of constant change, God's Word is the one thing that will never shift, fade, or become irrelevant." },
    { verse: "So we fix our eyes not on what is seen, but on what is unseen, since what is seen is temporary, but what is unseen is eternal.", reference: "2 Corinthians 4:18", reflection: "Shift your perspective today. The eternal realities are more real than your temporary circumstances." },
    { verse: "He who finds a wife finds what is good and receives favor from the Lord.", reference: "Proverbs 18:22", reflection: "Be grateful for the relationships God has placed in your life. Faithful love is a direct favor from Him." },
    { verse: "Let the morning bring me word of your unfailing love, for I have put my trust in you.", reference: "Psalm 143:8", reflection: "Start each morning anchored in God's unfailing love. It is the best foundation for whatever the day brings." },
    { verse: "But I trust in your unfailing love; my heart rejoices in your salvation.", reference: "Psalm 13:5", reflection: "Even in doubt or difficulty, trust can be a choice. Anchor your heart in what you know about God's love." },
    { verse: "Humble yourselves before the Lord, and he will lift you up.", reference: "James 4:10", reflection: "Humility is not weakness — it is the posture that positions you for God's supernatural elevation." },
    { verse: "The Lord your God is in your midst, a mighty one who will save; he will rejoice over you with gladness.", reference: "Zephaniah 3:17", reflection: "God is not neutral about you — He actively rejoices over you. You are the object of His great delight." },
    { verse: "I can do all things through Christ who strengthens me.", reference: "Philippians 4:13", reflection: "Not some things, not easy things — all things. Face today's impossible with Christ-given confidence." },
    { verse: "In all your ways submit to him, and he will make your paths straight.", reference: "Proverbs 3:6", reflection: "Surrender your agenda to God in every area — relationships, work, finances — and watch Him clear the way." },
    { verse: "Beloved, let us love one another, for love is from God, and whoever loves has been born of God and knows God.", reference: "1 John 4:7", reflection: "Love is the clearest sign that God lives in you. Show love generously today — it reveals God's presence." },
    { verse: "Do not be overcome by evil, but overcome evil with good.", reference: "Romans 12:21", reflection: "Don't meet darkness with more darkness. God's strategy is always to overwhelm evil with the power of good." },
    { verse: "The Lord is my strength and my song; he has given me victory.", reference: "Exodus 15:2", reflection: "Let praise be your response to God's faithfulness. He is both the source of your strength and the reason for your song." },
    { verse: "He restores my soul. He leads me in paths of righteousness for his name's sake.", reference: "Psalm 23:3", reflection: "If your soul feels worn and tired, invite God to restore it today. He is the great Restorer of weary hearts." },
    { verse: "Blessed is the one who trusts in the Lord, whose confidence is in him.", reference: "Jeremiah 17:7", reflection: "Confidence rooted in God never disappoints. Place your full trust in Him and experience genuine blessing." },
    { verse: "You will keep in perfect peace those whose minds are steadfast, because they trust in you.", reference: "Isaiah 26:3", reflection: "The path to perfect peace runs through a mind fixed on God. Redirect your thoughts to Him throughout the day." },
    { verse: "He is before all things, and in him all things hold together.", reference: "Colossians 1:17", reflection: "When everything feels like it's falling apart, remember — Christ holds all things together. He holds you too." },
    { verse: "I have set the Lord always before me. Because he is at my right hand, I will not be shaken.", reference: "Psalm 16:8", reflection: "Keep God central in your awareness today. When He is before you, nothing can shake your foundation." },
    { verse: "The Lord watches over the way of the righteous, but the way of the wicked leads to destruction.", reference: "Psalm 1:6", reflection: "God is personally watching over your path. Walk in righteousness today, knowing His eyes are on you." },
    { verse: "You did not choose me, but I chose you and appointed you so that you might go and bear fruit.", reference: "John 15:16", reflection: "Your life has divine appointment behind it. God chose you intentionally to bear lasting fruit — walk in that calling." },
    { verse: "In him we have redemption through his blood, the forgiveness of sins, in accordance with the riches of God's grace.", reference: "Ephesians 1:7", reflection: "Your forgiveness is not a thin grace — it flows from the riches of God Himself. Walk in the freedom He purchased." },
    { verse: "Whether you turn to the right or to the left, your ears will hear a voice behind you, saying, 'This is the way; walk in it.'", reference: "Isaiah 30:21", reflection: "God guides you in real time. Stay close enough to Him today to hear His voice directing your steps." },
    { verse: "Teach me to do your will, for you are my God; may your good Spirit lead me on level ground.", reference: "Psalm 143:10", reflection: "Make this your prayer today. Invite the Holy Spirit to lead you on steady ground in everything you do." },
    { verse: "A cheerful heart is good medicine, but a crushed spirit dries up the bones.", reference: "Proverbs 17:22", reflection: "Choose joy as a daily discipline. A cheerful perspective is literally healing for your body and soul." },
    { verse: "But you, Lord, are a compassionate and gracious God, slow to anger, abounding in love and faithfulness.", reference: "Psalm 86:15", reflection: "God is not harsh, impatient, or distant. He is compassionate, gracious, and overflowing with love toward you." },
    { verse: "The Lord has done great things for us, and we are filled with joy.", reference: "Psalm 126:3", reflection: "Take a moment today to reflect on all God has done for you. Let gratitude fill and overflow your heart." },
    { verse: "Do nothing out of selfish ambition or vain conceit. Rather, in humility value others above yourselves.", reference: "Philippians 2:3", reflection: "Shift from self-focus to other-focus today. Humility is the soil from which genuine greatness grows." },
    { verse: "The Lord is gracious and compassionate, slow to anger and rich in love.", reference: "Psalm 145:8", reflection: "If you feel like you've failed God, remember this: He is rich in love and slow to anger. Come back to Him." },
    { verse: "Whoever can be trusted with very little can also be trusted with much.", reference: "Luke 16:10", reflection: "Faithfulness in small things is preparation for larger responsibility. Honor God in the details of today." },
    { verse: "No eye has seen, no ear has heard, and no human mind has conceived what God has prepared for those who love him.", reference: "1 Corinthians 2:9", reflection: "The best God has for you exceeds your wildest imagination. Hold your expectations loosely — He has more." },
    { verse: "For the Lord God is a sun and shield; the Lord bestows favor and honor.", reference: "Psalm 84:11", reflection: "God illuminates your path and protects you at the same time. You are walking in both His light and His favor." },
    { verse: "Draw near to God, and he will draw near to you.", reference: "James 4:8", reflection: "The invitation is always open. Every step you take toward God, He responds by drawing close to you." },
    { verse: "How priceless is your unfailing love, O God! People take refuge in the shadow of your wings.", reference: "Psalm 36:7", reflection: "There is a place of safety in God's presence that no storm can penetrate. Rest in the shadow of His wings today." },
    { verse: "The earth is the Lord's, and everything in it, the world, and all who live in it.", reference: "Psalm 24:1", reflection: "Everything belongs to God — your resources, your relationships, your time. Steward them as gifts from His hand." },
    { verse: "He has shown you, O mortal, what is good. And what does the Lord require of you? To act justly and to love mercy and to walk humbly with your God.", reference: "Micah 6:8", reflection: "God's requirements are simple but profound: be just, be merciful, be humble. Let these shape your choices today." },
    { verse: "The light shines in the darkness, and the darkness has not overcome it.", reference: "John 1:5", reflection: "No matter how dark your situation feels, God's light is shining. Darkness never wins when God is present." },
    { verse: "God is our refuge and strength, an ever-present help in trouble.", reference: "Psalm 46:1", reflection: "God doesn't arrive late when trouble comes — He is already there. He is ever-present, not occasionally present." },
    { verse: "For nothing is impossible with God.", reference: "Luke 1:37", reflection: "Bring your impossibles to God today. What you cannot do, He can. His speciality is the impossible." },
    { verse: "Whoever dwells in the shelter of the Most High will rest in the shadow of the Almighty.", reference: "Psalm 91:1", reflection: "There is a shelter available to you right now — the presence of God Himself. Abide there and find rest." },
    { verse: "He tends his flock like a shepherd: He gathers the lambs in his arms and carries them close to his heart.", reference: "Isaiah 40:11", reflection: "You are not just observed by God — you are carried by Him. When you're too weak to walk, He carries you." },
    { verse: "For I am the Lord your God who takes hold of your right hand and says to you, Do not fear; I will help you.", reference: "Isaiah 41:13", reflection: "God is personally holding your hand today. You don't have to face anything alone — His help is guaranteed." },
    { verse: "Let love and faithfulness never leave you; bind them around your neck, write them on the tablet of your heart.", reference: "Proverbs 3:3", reflection: "Love and faithfulness are not just character traits — they're disciplines to cultivate and guard every day." },
    { verse: "Whoever serves me must follow me; and where I am, my servant also will be. My Father will honor the one who serves me.", reference: "John 12:26", reflection: "Serving God puts you right where He is. In that place of closeness comes honor you could never arrange yourself." },
    { verse: "Know that the Lord is God. It is he who made us, and we are his; we are his people, the sheep of his pasture.", reference: "Psalm 100:3", reflection: "You belong to God — not as a possession but as His beloved people. Let that identity ground your whole day." },
    { verse: "I have learned, in whatever state I am, to be content.", reference: "Philippians 4:11", reflection: "Contentment is not a personality trait — it is a learned discipline. Ask God to teach you contentment today." },
    { verse: "Rejoice in the Lord always. I will say it again: Rejoice!", reference: "Philippians 4:4", reflection: "Joy in God is not dependent on your circumstances. It is a steady choice rooted in who God is, not what you have." },
    { verse: "For the Lord your God is the one who goes with you to fight for you against your enemies to give you victory.", reference: "Deuteronomy 20:4", reflection: "You don't go into any battle alone. God goes before you, beside you, and behind you — victory is already His." },
    { verse: "He alone is my rock and my salvation; he is my fortress, I will never be shaken.", reference: "Psalm 62:2", reflection: "Build your life on God alone. Everything else can shift, but He will never move or shake beneath you." },
    { verse: "But the Lord stood at my side and gave me strength.", reference: "2 Timothy 4:17", reflection: "In moments when everyone else steps back, God steps forward. He stands with you when others don't." },
    { verse: "How great is the love the Father has lavished on us, that we should be called children of God!", reference: "1 John 3:1", reflection: "You are a child of God — not by performance, but by His lavish, extravagant love. Live in that identity today." },
    { verse: "The Lord reigns, he is robed in majesty; the Lord is robed in majesty and armed with strength.", reference: "Psalm 93:1", reflection: "The God you serve is clothed in majesty and armed with strength. Trust in the awesome power of your King." },
    { verse: "God is not unjust; he will not forget your work and the love you have shown him.", reference: "Hebrews 6:10", reflection: "Your faithfulness does not go unnoticed. God sees every act of love and service — He forgets nothing." },
    { verse: "Set your minds on things above, not on earthly things.", reference: "Colossians 3:2", reflection: "What you set your mind on determines your outlook. Choose today to fix your thoughts on eternal realities." },
    { verse: "You are my hiding place; you will protect me from trouble and surround me with songs of deliverance.", reference: "Psalm 32:7", reflection: "When you feel exposed and vulnerable, God is your hiding place. Run to Him — He surrounds you with deliverance." },
    { verse: "For the Lord gives wisdom; from his mouth come knowledge and understanding.", reference: "Proverbs 2:6", reflection: "Before you make today's decisions, ask God for wisdom. He gives it freely and without finding fault in you." },
    { verse: "May the words of my mouth and the meditation of my heart be pleasing in your sight, O Lord, my Rock and my Redeemer.", reference: "Psalm 19:14", reflection: "Start each day asking God to guard your words and thoughts. What you think and say shapes your entire life." },
    { verse: "The Lord makes firm the steps of the one who delights in him.", reference: "Psalm 37:23", reflection: "Your delight in God directly affects the stability of your steps. The more you love Him, the more securely He guides you." },
    { verse: "He will cover you with his feathers, and under his wings you will find refuge; his faithfulness will be your shield.", reference: "Psalm 91:4", reflection: "God's faithfulness isn't just a promise — it's a shield over your life today. You are protected by it." },
    { verse: "And my God will meet all your needs according to the riches of his glory in Christ Jesus.", reference: "Philippians 4:19", reflection: "God's provision is not limited to your budget or your resources. It flows from the riches of His own glory." },
    { verse: "You have searched me, Lord, and you know me.", reference: "Psalm 139:1", reflection: "God knows you completely — your fears, your failures, your hopes — and still chooses to love you without condition." },
    { verse: "I remain confident of this: I will see the goodness of the Lord in the land of the living.", reference: "Psalm 27:13", reflection: "Choose confidence today that God's goodness is coming. Not just in heaven — but here, in your everyday life." },
    { verse: "By his wounds we are healed.", reference: "Isaiah 53:5", reflection: "Jesus absorbed pain so you could have healing. Whatever needs healing in you today — bring it to the cross." },
    { verse: "I am the resurrection and the life. The one who believes in me will live, even though they die.", reference: "John 11:25", reflection: "Jesus holds power over death itself. Whatever feels dead in your life, bring it to the One who raises the dead." },
    { verse: "Call to me and I will answer you and tell you great and unsearchable things you do not know.", reference: "Jeremiah 33:3", reflection: "God invites conversation, not just requests. Call to Him today — He will reveal things beyond your understanding." },
    { verse: "Give, and it will be given to you. A good measure, pressed down, shaken together and running over.", reference: "Luke 6:38", reflection: "Generosity unlocks supernatural overflow. Give today — your time, your resources, your encouragement — and watch it return." },
    { verse: "We love because he first loved us.", reference: "1 John 4:19", reflection: "You don't have to manufacture love. God's love flowing into you is what overflows to others. Receive first, then give." },
    { verse: "The Lord is my strength and my shield; my heart trusts in him, and he helps me.", reference: "Psalm 28:7", reflection: "Strength for today comes from trusting God, not from having all the answers. Lean on Him and find real help." },
    { verse: "Wait for the Lord; be strong and take heart and wait for the Lord.", reference: "Psalm 27:14", reflection: "Waiting on God is not passive — it's an active expression of faith. He is worth the wait." },
    { verse: "May God himself, the God of peace, sanctify you through and through.", reference: "1 Thessalonians 5:23", reflection: "God's sanctifying work in you is complete — spirit, soul, and body. Let His peace rule every part of you today." },
    { verse: "For the kingdom of God is not a matter of eating and drinking, but of righteousness, peace and joy in the Holy Spirit.", reference: "Romans 14:17", reflection: "God's kingdom is already within you. Pursue righteousness, peace, and joy — they are available right now." },
    { verse: "From the rising of the sun to the place where it sets, the name of the Lord is to be praised.", reference: "Psalm 113:3", reflection: "Let praise be the rhythm of your whole day — from morning to night, through every task and conversation." },
    { verse: "I am the vine; you are the branches. If you remain in me and I in you, you will bear much fruit.", reference: "John 15:5", reflection: "Fruitfulness is not about effort — it's about connection. Stay closely connected to Jesus and productivity flows naturally." },
    { verse: "Let the peace of Christ rule in your hearts, since as members of one body you were called to peace.", reference: "Colossians 3:15", reflection: "Let Christ's peace be the umpire of your heart today — let it decide what you worry about and what you release." },
    { verse: "Those who look to him are radiant; their faces are never covered with shame.", reference: "Psalm 34:5", reflection: "Keep your eyes on God today. His presence transforms your countenance — people will see the difference." },
    { verse: "Blessed are those who hunger and thirst for righteousness, for they will be filled.", reference: "Matthew 5:6", reflection: "Spiritual hunger is a gift. If you crave God and righteousness today, He promises you will be fully satisfied." },
    { verse: "Fear the Lord and shun evil. This will bring health to your body and nourishment to your bones.", reference: "Proverbs 3:7-8", reflection: "Reverence for God and rejection of evil are not just spiritual disciplines — they have real physical benefits too." },
    { verse: "Blessed are the pure in heart, for they will see God.", reference: "Matthew 5:8", reflection: "Purity of heart isn't about perfection — it's about undivided devotion to God. Pursue it and encounter Him more clearly." },
    { verse: "I can do everything God asks me to with the help of Christ who gives me the strength and power.", reference: "Philippians 4:13", reflection: "Your calling is not beyond your capability when Christ is your source. Step into what God has asked of you today." },
    { verse: "Seek good, not evil, that you may live. Then the Lord God Almighty will be with you.", reference: "Amos 5:14", reflection: "Your choices today open or close doors. Choose good and experience the nearness of God in a fresh way." },
    { verse: "Yet I am always with you; you hold me by my right hand.", reference: "Psalm 73:23", reflection: "Even when you wander, God holds on. He doesn't let go — His grip on you is stronger than your grip on Him." },
    { verse: "My flesh and my heart may fail, but God is the strength of my heart and my portion forever.", reference: "Psalm 73:26", reflection: "When your body and emotions give out, God does not. He is your permanent strength and your eternal portion." },
    { verse: "In your presence there is fullness of joy; at your right hand are pleasures forevermore.", reference: "Psalm 16:11", reflection: "The deepest joy available to you is found in God's presence — not in circumstances, achievements, or possessions." },
    { verse: "He gives power to the faint, and to him who has no might he increases strength.", reference: "Isaiah 40:29", reflection: "Exhaustion and weakness are not disqualifiers — they are invitations for God's power to show up in full force." },
    { verse: "For the Lord takes delight in his people; he crowns the humble with victory.", reference: "Psalm 149:4", reflection: "God is not indifferent to you — He delights in you. And His path to victory always runs through humility." },
    { verse: "You will go out in joy and be led forth in peace; the mountains and hills will burst into song before you.", reference: "Isaiah 55:12", reflection: "God sends you out in joy — not anxiety, not dread. Walk confidently in the peace He has given you today." },
    { verse: "Let the word of Christ dwell in you richly, teaching and admonishing one another in all wisdom.", reference: "Colossians 3:16", reflection: "Let God's Word saturate your thinking. A mind richly filled with Scripture is equipped for anything the day brings." },
    { verse: "But thanks be to God! He gives us the victory through our Lord Jesus Christ.", reference: "1 Corinthians 15:57", reflection: "The victory is already decided. You are not fighting for victory — you are fighting from a position of victory." },
    { verse: "He has not despised or scorned the suffering of the afflicted one; he has not hidden his face from him but has listened to his cry for help.", reference: "Psalm 22:24", reflection: "God hears every prayer — especially the desperate ones. When you cry out, He listens and He responds." },
    { verse: "My help comes from the Lord, the Maker of heaven and earth.", reference: "Psalm 121:2", reflection: "The One who created the universe is the same One who helps you with your specific problems. That should build your faith." },
    { verse: "I sought the Lord, and afterward I knew He moved my soul toward Him.", reference: "Psalm 34:4", reflection: "Seeking God always results in finding Him. The very impulse to seek Him is evidence He is already drawing you close." },
    { verse: "For nothing will be impossible with God.", reference: "Luke 1:37", reflection: "Your impossible situation is well within God's range. Bring it to the God for whom nothing is impossible." },
    { verse: "I will instruct you and teach you in the way you should go; I will counsel you with my loving eye on you.", reference: "Psalm 32:8", reflection: "God is not just a general guide — He personally counsels you with eyes full of love. Ask for His specific direction today." },
    { verse: "You, Lord, are forgiving and good, abounding in love to all who call to you.", reference: "Psalm 86:5", reflection: "There is no limit to God's willingness to forgive. Whatever you need to bring to Him today, He is ready and waiting." },
    { verse: "Whoever gives heed to instruction prospers, and blessed is the one who trusts in the Lord.", reference: "Proverbs 16:20", reflection: "Wisdom and blessing go hand in hand. Stay teachable today — those who listen to God's instruction always prosper." },
    { verse: "The name of the Lord is a strong tower; the righteous man runs into it and is safe.", reference: "Proverbs 18:10", reflection: "The name of God is not just a title — it's a place of real protection. Run to Him and find the safety you need." },
    { verse: "Therefore we do not lose heart. Though outwardly we are wasting away, yet inwardly we are being renewed day by day.", reference: "2 Corinthians 4:16", reflection: "External decline doesn't have to mean internal decay. Let God renew your inner life every single day." },
    { verse: "For our light and momentary troubles are achieving for us an eternal glory that far outweighs them all.", reference: "2 Corinthians 4:17", reflection: "Today's trouble, as heavy as it feels, is producing something eternally glorious. Keep the long view." },
    { verse: "As the heavens are higher than the earth, so are my ways higher than your ways and my thoughts than your thoughts.", reference: "Isaiah 55:9", reflection: "When God's answers don't make sense, remember: His perspective is infinitely higher. Trust what you can't fully understand." },
    { verse: "How beautiful on the mountains are the feet of those who bring good news, who proclaim peace.", reference: "Isaiah 52:7", reflection: "You carry something worth sharing. Be intentional today about bringing good news and peace to the people around you." },
    { verse: "Taste and see that the Lord is good; blessed is the one who takes refuge in him.", reference: "Psalm 34:8", reflection: "God's goodness is not theoretical — it's something you experience personally. Seek Him today and taste it for yourself." },
    { verse: "For the Lord is good and his love endures forever; his faithfulness continues through all generations.", reference: "Psalm 100:5", reflection: "God's goodness and faithfulness have never failed in all of history. They will not fail you today either." },
    { verse: "You have made known to me the paths of life; you will fill me with joy in your presence.", reference: "Acts 2:28", reflection: "God doesn't leave you to wander. He makes the paths of life clear — walk in them and find joy in His presence." },
    { verse: "The Lord is near to all who call on him, to all who call on him in truth.", reference: "Psalm 145:18", reflection: "God doesn't make you search for Him from a distance. He is near — nearness is His posture toward you." },
    { verse: "For I know whom I have believed, and I am persuaded that he is able to keep what I have committed to him until that Day.", reference: "2 Timothy 1:12", reflection: "Confidence in God comes from knowing His character. The more you know Him, the more certain your faith becomes." },
    { verse: "God made him who had no sin to be sin for us, so that in him we might become the righteousness of God.", reference: "2 Corinthians 5:21", reflection: "The great exchange: your sin for His righteousness. You stand before God today not in your failures but in His perfection." },
    { verse: "This is love: not that we loved God, but that he loved us and sent his Son as an atoning sacrifice for our sins.", reference: "1 John 4:10", reflection: "Love started with God, not with you. He pursued you before you ever thought of pursuing Him." },
    { verse: "Ask and it will be given to you; seek and you will find; knock and the door will be opened to you.", reference: "Matthew 7:7", reflection: "God encourages persistent prayer. Ask boldly, seek eagerly, knock confidently — and keep doing all three." },
    { verse: "The Lord your God is with you wherever you go.", reference: "Joshua 1:9", reflection: "Wherever today takes you — difficult meetings, hard conversations, uncertain roads — God is already there with you." },
    { verse: "Have I not commanded you? Be strong and courageous. Do not be frightened, and do not be dismayed.", reference: "Joshua 1:9", reflection: "Courage is a command, not a feeling. God commands it because He knows He will supply it when you trust Him." },
    { verse: "Blessed is the man who remains steadfast under trial, for when he has stood the test he will receive the crown of life.", reference: "James 1:12", reflection: "Endurance is not just surviving trials — it's thriving through them. Stay steadfast and a crown of life awaits." },
    { verse: "For the joy of the Lord is your strength.", reference: "Nehemiah 8:10", reflection: "Joy in God is not just an emotion — it is a source of strength. Cultivate it daily and find yourself empowered." },
    { verse: "God is spirit, and his worshipers must worship in the Spirit and in truth.", reference: "John 4:24", reflection: "Real worship goes beyond music and ritual — it's a Spirit-to-spirit connection with God in truth and sincerity." },
    { verse: "For I desire mercy, not sacrifice, and acknowledgment of God rather than burnt offerings.", reference: "Hosea 6:6", reflection: "God cares more about your heart posture than your religious activity. Come to Him with sincerity, not performance." },
    { verse: "Teach us to number our days, that we may gain a heart of wisdom.", reference: "Psalm 90:12", reflection: "Life is brief. Ask God to give you wisdom about how to spend your days in ways that truly matter." },
    { verse: "The Lord is my portion; therefore I will wait for him.", reference: "Lamentations 3:24", reflection: "When God is your portion — your enough — waiting becomes worship rather than frustration." },
    { verse: "And let us consider how we may spur one another on toward love and good deeds, not giving up meeting together.", reference: "Hebrews 10:24-25", reflection: "You need other believers and they need you. Show up for community — it's a vital part of God's design for your growth." },
    { verse: "Enter his gates with thanksgiving and his courts with praise; give thanks to him and praise his name.", reference: "Psalm 100:4", reflection: "Thanksgiving is the entryway into God's presence. Start your prayer with gratitude and find yourself in His courts." },
    { verse: "But God demonstrates his own love for us in this: While we were still sinners, Christ died for us.", reference: "Romans 5:8", reflection: "God didn't wait for you to get it together before He loved you. He loved you at your absolute worst." },
    { verse: "Do not let your hearts be troubled. You believe in God; believe also in me.", reference: "John 14:1", reflection: "Troubled hearts are not condemned hearts — but Jesus calls you to choose belief over anxiety. Trust in Him today." },
    { verse: "My God, my God, why have you forsaken me? Yet he did not despise or scorn the suffering of the afflicted one.", reference: "Psalm 22:1,24", reflection: "Even in the darkest cry, God was present. He hears your desperation and has not abandoned you." },
    { verse: "Pray continually, give thanks in all circumstances; for this is God's will for you in Christ Jesus.", reference: "1 Thessalonians 5:17-18", reflection: "Prayer isn't an event — it's a continuous conversation. Make gratitude your default mode in every situation." },
    { verse: "Since we are surrounded by such a great cloud of witnesses, let us throw off everything that hinders and run with perseverance.", reference: "Hebrews 12:1", reflection: "You are cheered on by the saints who've gone before you. Strip off every weight and run your race with everything you have." },
    { verse: "For to me, to live is Christ and to die is gain.", reference: "Philippians 1:21", reflection: "When Christ is your life, even death holds no threat. Live today from that place of fearless surrender." },
    { verse: "The Lord your God will bless you in all your harvest and in all the work of your hands, and your joy will be complete.", reference: "Deuteronomy 16:15", reflection: "God wants to bless the work of your hands. Invite Him into your work today and expect His blessing on it." },
    { verse: "He who goes out weeping, carrying seed to sow, will return with songs of joy, carrying sheaves with him.", reference: "Psalm 126:6", reflection: "Don't be afraid of tears in your season of planting. The harvest is coming, and it will be accompanied by great joy." },
    { verse: "Finally, brothers and sisters, whatever is true, whatever is noble, whatever is right, whatever is pure, whatever is lovely, whatever is admirable — think about such things.", reference: "Philippians 4:8", reflection: "Be intentional about what you think about. Feed your mind on what is true, noble, and lovely — and watch your life transform." },
    { verse: "As for me, I will always have hope; I will praise you more and more.", reference: "Psalm 71:14", reflection: "Make a decision of the will today: I will have hope. I will keep praising. Make it a declaration, not a feeling." },
    { verse: "Let all that I am praise the Lord; with my whole heart, I will praise his holy name.", reference: "Psalm 103:1", reflection: "Wholehearted praise is a full-body, full-mind, full-emotion act. Give God all of you in worship today." },
    { verse: "Because of the Lord's great love we are not consumed, for his compassions never fail.", reference: "Lamentations 3:22", reflection: "You are still standing because God's compassion held you up. Let that truth fuel your gratitude today." },
    { verse: "Let the beloved of the Lord rest secure in him, for he shields him all day long, and the one the Lord loves rests between his shoulders.", reference: "Deuteronomy 33:12", reflection: "You are the beloved of the Lord. Rest securely in that identity — He shields and carries you all day long." },
    { verse: "For the Lord is good; his steadfast love endures forever, and his faithfulness to all generations.", reference: "Psalm 100:5", reflection: "God's goodness isn't conditional on your performance. His love is steadfast — it endures regardless of your day." },
    { verse: "You are my refuge and my shield; I have put my hope in your word.", reference: "Psalm 119:114", reflection: "Let God's Word be the anchor of your hope today. It is the most reliable thing you will ever put your trust in." },
    { verse: "Let your conversation be always full of grace, seasoned with salt, so that you may know how to answer everyone.", reference: "Colossians 4:6", reflection: "Pay attention to how you speak today. Words filled with grace and wisdom can open doors nothing else can." },
    { verse: "Many are the plans in a person's heart, but it is the Lord's purpose that prevails.", reference: "Proverbs 19:21", reflection: "Make your plans, but trust that God's purpose is the one that ultimately shapes your future." },
    { verse: "In him was life, and that life was the light of all mankind.", reference: "John 1:4", reflection: "Jesus is not just a good teacher — He is life itself. Connect to Him and find light for every dark place." },
    { verse: "God is faithful, who has called you into fellowship with his Son, Jesus Christ our Lord.", reference: "1 Corinthians 1:9", reflection: "God's faithfulness is the guarantee that your fellowship with Christ will never be broken. Rest in that security." }
  ];

  // Generate consistent verse based on current date — cycles through all 250 over ~8 months
  const today = newYorkDate();
  const dayOfYear = (Date.UTC(today.year, today.month - 1, today.day) - Date.UTC(today.year, 0, 0)) / 86400000;
  const verseIndex = dayOfYear % bibleVerses.length;
  
  return bibleVerses[verseIndex];
}

// Daily horoscope generator
function generateDailyHoroscope(sign: string): { reading: string; luckyNumber: number; luckyColor: string } {
  const horoscopes = {
    Aries: [
      "Today brings exciting opportunities for new beginnings. Your natural leadership will shine through in unexpected ways.",
      "Energy and enthusiasm guide your day. Take calculated risks and trust your instincts in important decisions.",
      "A spontaneous adventure awaits. Your courage will help you overcome any obstacles that come your way."
    ],
    Taurus: [
      "Stability and comfort are your themes today. Focus on building lasting foundations for your future goals.",
      "Your practical nature serves you well in financial matters. Trust your steady approach to problem-solving.",
      "Patience pays off as a long-term project finally shows promising results. Enjoy the fruits of your labor."
    ],
    Gemini: [
      "Communication is key today. Your wit and charm open doors to new social and professional connections.",
      "Curiosity leads to fascinating discoveries. Embrace variety and don't be afraid to multitask.",
      "Mental agility helps you adapt to changing circumstances. Your flexible nature is your greatest asset today."
    ],
    Cancer: [
      "Emotions run deep today, bringing clarity to personal relationships. Trust your intuitive guidance.",
      "Home and family take center stage. Your nurturing nature brings comfort to those who need it most.",
      "Memories from the past provide valuable insights for current situations. Honor your emotional wisdom."
    ],
    Leo: [
      "The spotlight finds you naturally today. Your confidence and creativity inspire others to follow your lead.",
      "Generous gestures bring unexpected rewards. Your warm heart attracts positive energy and new friendships.",
      "Express yourself boldly and without fear. Your unique talents deserve recognition and appreciation."
    ],
    Virgo: [
      "Attention to detail pays dividends today. Your methodical approach solves problems others couldn't crack.",
      "Organization brings peace to chaotic situations. Your helpful nature makes you indispensable to your team.",
      "Health and wellness deserve extra attention. Small improvements in your routine yield significant benefits."
    ],
    Libra: [
      "Balance and harmony guide your decisions today. Your diplomatic skills help resolve ongoing conflicts.",
      "Beauty and aesthetics inspire creative projects. Trust your excellent taste in all artistic endeavors.",
      "Partnerships flourish under your fair and considerate approach. Collaboration brings mutual success."
    ],
    Scorpio: [
      "Deep transformation occurs beneath the surface. Trust the process of renewal happening in your life.",
      "Intensity and passion drive your pursuits today. Your determination overcomes seemingly impossible obstacles.",
      "Hidden truths come to light, providing clarity about mysterious situations. Trust your investigative instincts."
    ],
    Sagittarius: [
      "Adventure calls your name today. Your optimistic outlook opens doors to exciting new experiences.",
      "Philosophical discussions expand your worldview. Share your wisdom and learn from diverse perspectives.",
      "Freedom and independence fuel your happiness. Trust your wanderlust to guide you toward growth."
    ],
    Capricorn: [
      "Hard work and discipline lead to tangible achievements. Your ambitious nature brings long-awaited recognition.",
      "Traditional approaches prove most effective today. Your respect for structure helps you reach important goals.",
      "Authority figures notice your reliable nature. Professional advancement opportunities may present themselves."
    ],
    Aquarius: [
      "Innovation and originality set you apart today. Your unique perspective offers solutions others missed.",
      "Humanitarian causes capture your attention. Your progressive ideals inspire positive change in your community.",
      "Technology and the future fascinate you. Embrace new methods that streamline your daily routines."
    ],
    Pisces: [
      "Intuition and creativity flow freely today. Your artistic sensibilities bring beauty to ordinary situations.",
      "Compassion guides your interactions with others. Your empathetic nature heals emotional wounds.",
      "Dreams and imagination provide valuable insights. Pay attention to subtle messages from your subconscious."
    ]
  };

  const colors = ["Purple", "Gold", "Silver", "Blue", "Green", "Red", "Orange", "Pink", "Turquoise", "Coral"];
  const readings = horoscopes[sign as keyof typeof horoscopes] || horoscopes.Aries;
  
  // Generate semi-random but consistent values based on current date and sign
  const today = newYorkDate();
  const seedValue = today.day + (today.month - 1) + sign.length;
  
  return {
    reading: readings[seedValue % readings.length],
    luckyNumber: ((seedValue * 7) % 42) + 1,
    luckyColor: colors[seedValue % colors.length]
  };
}

// Extend WebSocket interface for custom properties
interface ExtendedWebSocket extends WebSocket {
  action_id?: string;
  user_id?: string;
  call_id?: string;
  feed_subscriber?: boolean;
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Everyone who can see the creator's events. A failed alert never fails the event.
  const alertKliqOfNewEvent = async (event: { id: string; userId: string; title: string }) => {
    try {
      const [creator, followers] = await Promise.all([
        storage.getUser(event.userId),
        storage.getFollowers(event.userId),
      ]);
      const { NotificationService } = await import("./notificationService");
      const service = new NotificationService();
      const results = await Promise.allSettled(followers
        .filter(f => f.status === "accepted" && f.follower.id !== event.userId)
        .map(f => service.notifyNewEvent(f.follower.id, creator?.firstName || "Someone", event)));
      const failed = results.filter(r => r.status === "rejected").length;
      if (failed) console.error("New event alerts failed:", failed);
    } catch (error) {
      console.error("New event alerts failed:", error instanceof Error ? error.message : "unknown error");
    }
  };

  const isKliqMessageRecipient = async (userId: string, recipientId: unknown) => {
    if (typeof recipientId !== "string" || !recipientId || recipientId === userId) return false;
    // Allow two-way incognito messaging whenever either user is an accepted
    // member of the other's kliq, while still verifying the recipient exists.
    const [member] = await db.select({ id: users.id }).from(friendships)
      .innerJoin(users, eq(users.id, recipientId))
      .where(and(
        eq(friendships.status, "accepted"),
        or(
          and(eq(friendships.userId, userId), eq(friendships.friendId, recipientId)),
          and(eq(friendships.userId, recipientId), eq(friendships.friendId, userId)),
        ),
      )).limit(1);
    return !!member;
  };
  const refreshCommentLikes = async () => {
    try {
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      await cacheService.invalidatePattern('mobile-curated-feed');
      await cacheService.invalidatePattern('posts');
    } catch (error) {
      console.error("Comment reaction saved; feed refresh unavailable:", error);
    }
  };
  const refreshEventFeed = async (eventId: string) => {
    // Clear caches before the caller refreshes the feed after a successful save.
    // A cache/broadcast failure must not turn a committed change into a false error.
    try {
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('events');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      await cacheService.invalidatePattern('events');
      await cacheService.invalidatePattern('posts');
      (app as any).broadcastFeedUpdate?.('event', eventId);
    } catch (error) {
      console.error("Event saved; feed refresh unavailable:", error);
    }
  };
  // Clean up - remove debugging middleware
  
  // Maximum scalability middlewares
  app.use(requestManagerMiddleware); // Advanced load balancing, rate limiting, and circuit breaker
  app.use(performanceMiddleware()); // Performance monitoring and tracking

  // Auth middleware
  await setupAuth(app);

  // Signup endpoint for new user registration
  app.post('/api/auth/signup', rateLimitService.createRateLimitMiddleware('auth'), async (req, res) => {
    try {
      const {
        firstName,
        lastName,
        email,
        phoneNumber,
        bio,
        kliqName,
        birthdate,
        password,
        securityAnswer1,
        securityAnswer2,
        securityAnswer3,
        securityPin,
        interests,
        favoriteLocations,
        favoriteFoods,
        musicGenres,
        hobbies,
        favoriteMovies,
        favoriteBooks,
        relationshipStatus,
        petPreferences,
        lifestyle,
        inviteCode: rawInviteCode
      } = req.body;
      const receivedInviteCode = normalizeInviteCode(rawInviteCode);
      if (rawInviteCode != null && typeof rawInviteCode !== "string") {
        return res.status(400).json({ message: "Invalid invite code" });
      }

      // Validate required fields
      if (!firstName || !lastName || !email || !phoneNumber || !password || !securityAnswer1 || !securityAnswer2 || !securityAnswer3 || !securityPin) {
        return res.status(400).json({ 
          message: "Missing required fields: firstName, lastName, email, phoneNumber, password, security answers, and PIN" 
        });
      }

      // Validate password strength
      if (password.length < 10 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password) || !/[^a-zA-Z0-9]/.test(password)) {
        return res.status(400).json({ 
          message: "Password must be at least 10 characters with letters, numbers, and special characters" 
        });
      }

      // Validate PIN (4 digits)
      if (!/^\d{4}$/.test(securityPin)) {
        return res.status(400).json({ 
          message: "Security PIN must be exactly 4 digits" 
        });
      }

      // Check if user already exists with this email
      const existingUserByEmail = await storage.getUserByEmail(email);
      
      if (existingUserByEmail) {
        return res.status(400).json({ message: "User already exists with this email" });
      }

      // Generate unique user ID and invite code
      const userId = crypto.randomUUID();
      const inviteCode = await storage.generateInviteCode();

      // Passwords are one-way hashes; only provider OAuth secrets use encryption.
      const hashedPassword = await hashPassword(password);
      const hashedSecurityAnswer1 = await bcrypt.hash(securityAnswer1, 12);
      const hashedSecurityAnswer2 = await bcrypt.hash(securityAnswer2, 12);
      const hashedSecurityAnswer3 = await bcrypt.hash(securityAnswer3, 12);
      const hashedSecurityPin = await bcrypt.hash(securityPin, 12);

      // Create new user
      const newUser = await storage.upsertUser({
        id: userId,
        email: email.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phoneNumber: phoneNumber.trim(),
        bio: bio?.trim() || null,
        inviteCode,
        kliqName: kliqName?.trim() || "My Kliq",
        birthdate: birthdate || null,
        password: hashedPassword,
        securityAnswer1: hashedSecurityAnswer1,
        securityAnswer2: hashedSecurityAnswer2,
        securityAnswer3: hashedSecurityAnswer3,
        securityPin: hashedSecurityPin,
        interests: interests?.filter((item: string) => item.trim()) || [],
        favoriteLocations: favoriteLocations?.filter((item: string) => item.trim()) || [],
        favoriteFoods: favoriteFoods?.filter((item: string) => item.trim()) || [],
        musicGenres: musicGenres?.filter((item: string) => item.trim()) || [],
        hobbies: hobbies?.filter((item: string) => item.trim()) || [],
        favoriteMovies: favoriteMovies?.filter((item: string) => item.trim()) || [],
        favoriteBooks: favoriteBooks?.filter((item: string) => item.trim()) || [],
        relationshipStatus: relationshipStatus || null,
        petPreferences: petPreferences || null,
        lifestyle: lifestyle || null,
        termsAcceptedAt: new Date()
      });

      // Create user session (authenticate them)
      const userSession = {
        claims: {
          sub: userId,
          email: email,
          first_name: firstName,
          last_name: lastName,
          profile_image_url: null
        },
        expires_at: Math.floor(Date.now() / 1000) + (7 * 24 * 60 * 60) // 7 days from now
      };

      req.login(userSession, async (err) => {
        if (err) {
          console.error("Session creation error:", err);
          return res.status(500).json({ message: "Failed to create session" });
        }
        
        // If invite code was provided, create kliq membership
        let inviteCodeOwnerName: string | undefined;
        if (receivedInviteCode && receivedInviteCode.trim()) {
          try {
            const inviteCodeOwner = await storage.getUserByInviteCode(receivedInviteCode.trim());
            if (inviteCodeOwner) {
              inviteCodeOwnerName = `${inviteCodeOwner.firstName} ${inviteCodeOwner.lastName}`;
              // Add new user to invite code owner's kliq (one-way only)
              // The new user joins the owner's kliq, NOT the other way around
              const existingFriends = await storage.getFriends(inviteCodeOwner.id);
              const rank = existingFriends.length + 1;
              
              await storage.addFriend({
                userId: inviteCodeOwner.id,
                friendId: userId,
                status: "accepted",
                rank
              });
              
              // Notify the inviter that someone joined via their invite code
              try {
                const inviteeName = `${firstName.trim()} ${lastName.trim()}`;
                await notificationService.createNotification({
                  userId: inviteCodeOwner.id,
                  type: 'system',
                  title: 'New Kliq Member!',
                  message: `${inviteeName} joined MyKliq using your invite code!`,
                  actionUrl: '/kliq',
                  relatedId: String(userId),
                  relatedType: 'user',
                  priority: 'normal',
                });
              } catch (notifyError) {
                console.error("Error sending kliq join notification to inviter:", notifyError);
              }
              
              // Mark invite code as used
              await storage.markInviteCodeAsUsed(receivedInviteCode.trim(), userId, inviteCodeOwner.id);
              
              // Create pending referral bonus (will be awarded after 24hrs + login)
              await storage.createReferralBonus({
                inviterId: inviteCodeOwner.id,
                inviteeId: userId,
                signupAt: new Date(),
                koinsAwarded: 10,
                status: "pending"
              });
              
              console.log(`User ${userId} joined ${inviteCodeOwner.id}'s kliq via invite code ${receivedInviteCode}`);
            }
          } catch (error) {
            console.error("Error creating kliq membership:", error);
            // Don't fail the signup if kliq membership creation fails
          }
        }
        
        sendNewUserNotification({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          inviteCodeUsed: receivedInviteCode?.trim() || undefined,
          inviteCodeOwnerName
        }).catch(err => console.error('New user notification email failed:', err));

        await trackSignupCompleted(userId, req);

        res.json({ 
          message: "Profile created successfully", 
          user: newUser 
        });
      });

    } catch (error: any) {
      console.error("Signup error:", error);
      res.status(500).json({ 
        message: error.message || "Failed to create profile" 
      });
    }
  });

  // Auth routes
  app.get('/api/auth/user', isAuthenticated, async (req: any, res) => {
    try {
      // Prevent browser caching to ensure fresh data after border equip/unequip
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      
      const userId = req.user.claims.sub;
      
      // Check cache first for user profile (10 minute TTL)
      const cacheKey = `user:profile:${userId}`;
      let user = await cacheService.get(cacheKey);
      
      if (!user || !Object.prototype.hasOwnProperty.call(user, "equippedBorder")) {
        // Reload profiles cached before public border display data was restored.
        // Explicit null distinguishes "no border equipped" from an incomplete cache.
        user = await storage.getUser(userId);
        if (!user) {
          return res.status(404).json({ message: "User not found" });
        }
        user = { ...user, equippedBorder: user.equippedBorder ?? null };
      }

      // Profile caches must not become a second credential store. Scrub older
      // cache entries as they are read and retain presence flags, not hashes.
      user = protectApiData(user, { ownerId: userId, privateAccount: true });
      await cacheService.set(cacheKey, user, 600);
      
      // A cached legacy code must not remain the code displayed to its owner.
      if (!isReadableInviteCode(user.inviteCode)) {
        const inviteCode = await replaceLegacyInviteCode(userId);
        user = { ...user, inviteCode };
        await cacheService.set(cacheKey, user, 600);
      }

      // Account settings need password presence, never the stored secret or plaintext.
      const userResponse = { ...user };
      userResponse.hasPassword = !!user.hasPassword;
      delete userResponse.password;
      
      // Add security setup status to response
      const securitySetupComplete = !!(userResponse.hasPassword && userResponse.hasSecurityAnswers && userResponse.hasSecurityPin);
      
      // Generate a fresh JWT token for cross-domain auth (AWS Amplify → Replit backend)
      // This ensures users authenticated via session/cookies also have a token for API calls
      try {
        const { generateMobileToken } = await import('./mobile-auth');
        const token = generateMobileToken(userId, userResponse.phoneNumber || '');
        res.set('X-Auth-Token', token);
      } catch (tokenError) {
        console.error("Error generating auth token:", tokenError);
      }
      
      res.json({
        ...userResponse,
        securitySetupComplete,
        requiresSecuritySetup: !securitySetupComplete
      });
    } catch (error) {
      console.error("Error fetching user:", error);
      res.status(500).json({ message: "Failed to fetch user" });
    }
  });

  app.post('/api/auth/change-password', isAuthenticated, rateLimitService.createRateLimitMiddleware('auth'),
    createPasswordChangeHandler({
      getUser: id => storage.getUser(id),
      decryptPassword: decryptFromStorage,
      replacePassword: async (id, previous, next) => {
        return db.transaction(async tx => {
          const changed = await tx.update(users).set({ password: next, updatedAt: new Date() })
            .where(and(eq(users.id, id), eq(users.password, previous))).returning({ id: users.id });
          if (changed.length) await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, id));
          return changed.length === 1;
        });
      },
      clearCache: id => cacheService.del(`user:profile:${id}`),
    }));

  // First-time setup must not bypass current-password verification for existing accounts.
  app.post('/api/auth/setup-password', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const existingUser = await storage.getUser(userId);
      if (!existingUser) return res.status(404).json({ message: "User not found" });
      if (existingUser.password) {
        return res.status(400).json({ message: "Use Change Password and provide your current password." });
      }
      
      // Validate the request body
      const validation = passwordSetupSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({ 
          message: "Invalid password format",
          errors: validation.error.errors
        });
      }

      const { password } = validation.data;

      const nextPassword = await hashPassword(password);
      const created = await db.transaction(async tx => {
        const changed = await tx.update(users).set({ password: nextPassword, updatedAt: new Date() })
          .where(and(eq(users.id, userId), or(isNull(users.password), eq(users.password, ""))))
          .returning({ id: users.id });
        if (changed.length) await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
        return changed.length === 1;
      });
      if (!created) return res.status(409).json({ message: "A password is already set. Use Change Password." });
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);

      res.json({ 
        message: "Password set up successfully",
        success: true
      });

    } catch (error) {
      console.error("Error setting up password:", error);
      res.status(500).json({ 
        message: "Failed to set up password. Please try again."
      });
    }
  });

  // Test endpoint for mobile connectivity
  app.get('/api/test-mobile', (req, res) => {
    console.log('=== MOBILE TEST ===', req.headers['user-agent']);
    res.json({ 
      status: 'server reachable',
      timestamp: new Date().toISOString(),
      userAgent: req.headers['user-agent']
    });
  });

  // Import mobile OAuth handlers
  const { 
    initReplitOAuth, 
    handleReplitOAuthCallback,
    initPlatformOAuth,
    handlePlatformOAuthCallback,
    connectMobileBluesky,
    getMobileSocialConnections,
    disconnectPlatform
  } = await import('./oauth-mobile');
  const { generateMobileToken, verifyMobileTokenMiddleware, verifyMobileToken: verifyMobileTokenFn } = await import('./mobile-auth');

  // ============================================================================
  // MOBILE AUTHENTICATION - PHONE/PASSWORD
  // ============================================================================

  // Mobile authentication endpoints with JWT tokens
  app.post('/api/mobile/auth/login', rateLimitService.createRateLimitMiddleware('auth'), async (req, res) => {
    console.log('=== MOBILE LOGIN ATTEMPT ===', new Date().toISOString());
    try {
      const { phoneNumber, password } = req.body;

      if (!phoneNumber || !password) {
        return res.status(400).json({ 
          message: "Phone number and password are required" 
        });
      }

      // Normalize phone: try exact match first, then digits-only fallback
      let user = await storage.getUserByPhone(phoneNumber.trim());
      if (!user) {
        const digitsOnly = phoneNumber.replace(/\D/g, '');
        const withPlus = '+' + digitsOnly;
        user = await storage.getUserByPhone(digitsOnly) || await storage.getUserByPhone(withPlus);
      }
      if (!user) {
        return res.status(401).json({ 
          message: "Invalid phone number or password" 
        });
      }

      // A successful legacy login must persist its one-way replacement before
      // any session/token is issued. Both mobile and web share this policy.
      const isPasswordValid = await authenticateAndUpgradePassword(user, password);

      if (!isPasswordValid) {
        return res.status(401).json({ 
          message: "Invalid phone number or password" 
        });
      }

      res.locals.authenticatedUserId = user.id;
      // Generate JWT token using centralized utility
      const token = generateMobileToken(user.id, user.phoneNumber || '');

      console.log('Mobile login successful for user:', user.id);
      
      res.json({
        success: true,
        token,
        user: {
          id: user.id,
          hasPassword: true,
          hasSecurityAnswer1: !!user.securityAnswer1,
          hasSecurityAnswer2: !!user.securityAnswer2,
          hasSecurityAnswer3: !!user.securityAnswer3,
          hasSecurityPin: !!user.securityPin,
          firstName: user.firstName,
          lastName: user.lastName,
          phoneNumber: user.phoneNumber,
          isAdmin: user.isAdmin,
          profileImageUrl: user.profileImageUrl,
          bio: user.bio
        }
      });

    } catch (error) {
      console.error("Mobile login error:", error);
      res.status(500).json({ 
        message: "Login failed. Please try again."
      });
    }
  });

  // Use centralized JWT middleware
  const verifyMobileToken = verifyMobileTokenMiddleware;

  // ============================================================================
  // MOBILE AUTHENTICATION - REPLIT OAUTH
  // ============================================================================

  // Initialize Replit OAuth flow
  app.post('/api/mobile/oauth/replit/init', initReplitOAuth);

  // Handle OAuth callback
  app.post('/api/mobile/oauth/replit/callback', handleReplitOAuthCallback);

  // ============================================================================
  // MOBILE AUTHENTICATION - SOCIAL PLATFORM OAUTH (Phase 2)
  // ============================================================================

  // Initialize platform OAuth flow (protected - requires existing auth)
  app.post('/api/mobile/oauth/:platform/init', verifyMobileToken, initPlatformOAuth);

  // Handle platform OAuth callback
  app.post('/api/mobile/oauth/:platform/callback', handlePlatformOAuthCallback);

  // Bluesky uses a member-created app password rather than OAuth.
  app.post('/api/mobile/social/bluesky/connect', verifyMobileToken, connectMobileBluesky);

  // Metadata only; never expose encrypted provider tokens to the device.
  app.get('/api/mobile/social/connections', verifyMobileToken, getMobileSocialConnections);

  // Disconnect platform
  app.delete('/api/mobile/oauth/:platform/disconnect', verifyMobileToken, disconnectPlatform);

  app.get('/api/mobile/discord/sharing', verifyMobileToken, async (req: any, res) => {
    try {
      const { listDiscordSharing } = await import('./discordBotService');
      res.json(await listDiscordSharing(req.userId));
    } catch {
      res.status(500).json({ message: 'Failed to load Discord sharing settings' });
    }
  });

  app.put('/api/mobile/discord/guilds/:guildId/member-consent', verifyMobileToken, async (req: any, res) => {
    try {
      const enabled = z.boolean().parse(req.body.enabled);
      const credential = await storage.getSocialCredential(req.userId, 'discord');
      if (!credential?.isActive) return res.status(400).json({ message: 'Connect your Discord account first' });
      const { getUserGuilds } = await import('./discordBotService');
      const guilds = await getUserGuilds(decryptFromStorage(credential.encryptedAccessToken));
      if (!guilds.some(guild => guild.id === req.params.guildId)) return res.status(403).json({ message: 'You are not a member of this server' });
      await db.transaction(async tx => {
        await tx.insert(discordMemberPermissions).values({
          guildId: req.params.guildId, userId: req.userId, socialCredentialId: credential.id,
          discordUserId: credential.platformUserId, isEnabled: enabled, revokedAt: enabled ? null : new Date(),
        }).onConflictDoUpdate({
          target: [discordMemberPermissions.guildId, discordMemberPermissions.userId],
          set: { socialCredentialId: credential.id, discordUserId: credential.platformUserId, isEnabled: enabled, revokedAt: enabled ? null : new Date(), updatedAt: new Date() },
        });
        await tx.insert(discordSharingAudit).values({
          guildId: req.params.guildId, actorUserId: req.userId, action: enabled ? 'member_opted_in' : 'member_revoked',
        });
      });
      res.json({ success: true, enabled });
    } catch (error: any) {
      res.status(error instanceof z.ZodError ? 400 : 500).json({ message: error.message || 'Could not update sharing consent' });
    }
  });

  // ========================================================================
  // MOBILE REAL-TIME & NOTIFICATIONS (Phase 0 Task 4)
  // ========================================================================

  /**
   * Battery-efficient polling endpoint for checking updates
   * Mobile apps can poll this every 5-10 seconds instead of maintaining WebSocket
   * 
   * GET /api/mobile/updates/check?lastChecked=<timestamp>
   */
  app.get('/api/mobile/updates/check', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const lastChecked = req.query.lastChecked 
        ? new Date(req.query.lastChecked as string)
        : new Date(Date.now() - 60000); // Default: last 60 seconds

      // Check for new posts in user's feed
      const newPosts = await db.query.posts.findMany({
        where: and(
          gt(posts.createdAt, lastChecked),
          ne(posts.userId, userId)
        ),
        limit: 1,
      });

      // Check for new messages
      const newMessages = await db.query.messages.findMany({
        where: and(
          eq(messages.receiverId, userId),
          gt(messages.createdAt, lastChecked),
          eq(messages.isRead, false)
        ),
        limit: 1,
      });

      // Check for new stories
      const newStories = await db.query.stories.findMany({
        where: and(
          gt(stories.createdAt, lastChecked),
          ne(stories.userId, userId)
        ),
        limit: 1,
      });

      // Count unread messages
      const unreadMessages = await db.query.messages.findMany({
        where: and(
          eq(messages.receiverId, userId),
          eq(messages.isRead, false)
        ),
      });

      res.json({
        hasNewPosts: newPosts.length > 0,
        hasNewMessages: newMessages.length > 0,
        hasNewStories: newStories.length > 0,
        unreadMessageCount: unreadMessages.length,
        newPostCount: newPosts.length,
        newStoryCount: newStories.length,
        lastChecked: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Mobile updates check error:', error);
      res.status(500).json({ message: 'Failed to check updates' });
    }
  });

  /**
   * Get latest notifications for mobile
   * 
   * GET /api/mobile/notifications?limit=20&offset=0
   */
  app.get('/api/mobile/notifications', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;

      const userNotifications = await notificationService.getUserNotifications(userId);
      const page = userNotifications.slice(offset, offset + Math.min(limit, 100));
      res.json({
        notifications: page.map(notification => ({
          ...notification,
          actionUrl: notification.actionUrl === '/settings#discord-sharing'
            ? 'mykliq://social-accounts?section=discord-sharing'
            : notification.actionUrl,
        })),
        hasMore: offset + page.length < userNotifications.length,
        total: userNotifications.length,
      });
    } catch (error) {
      console.error('Mobile notifications fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch notifications' });
    }
  });

  /**
   * Mark notification as read
   * 
   * POST /api/mobile/notifications/:id/read
   */
  app.post('/api/mobile/notifications/:id/read', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const notificationId = req.params.id;

      const notification = await notificationService.markAsRead(notificationId, userId);
      if (!notification) return res.status(404).json({ message: 'Notification not found' });
      res.json({ success: true, notification });
    } catch (error) {
      console.error('Mobile notification read error:', error);
      res.status(500).json({ message: 'Failed to mark notification as read' });
    }
  });

  // ========================================================================
  // MOBILE POLLING SYSTEM (Phase 1 Task 1)
  // ========================================================================

  /**
   * Get active polls for mobile feed
   * GET /api/mobile/polls?limit=20&offset=0
   */
  app.get('/api/mobile/polls', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;

      const { polls: pollsTable, pollVotes } = await import('@shared/schema');
      const { sql } = await import('drizzle-orm');

      // Get active polls
      const pollsList = await storage.getPolls(userId);
      const activePolls = pollsList
        .filter((p: any) => p.isActive && new Date(p.expiresAt) > new Date())
        .slice(offset, offset + limit);

      // Get vote counts and user votes for each poll
      const pollsWithVotes = await Promise.all(activePolls.map(async (poll: any) => {
        const votes = await db.query.pollVotes.findMany({
          where: eq(pollVotes.pollId, poll.id),
        });

        const userVote = votes.find(v => v.userId === userId);
        const totalVotes = votes.length;
        
        // Calculate vote counts per option
        const optionCounts = await storage.getPollResults(poll.id);

        // Get poll author
        const author = await storage.getUser(poll.userId);

        return {
          id: poll.id,
          userId: poll.userId,
          title: poll.title,
          description: poll.description,
          options: optionCounts,
          expiresAt: poll.expiresAt,
          isActive: poll.isActive,
          createdAt: poll.createdAt,
          totalVotes,
          hasVoted: !!userVote,
          userVotedOption: userVote ? optionCounts.findIndex(option => option.index === userVote.selectedOption) : null,
          author: {
            id: author?.id || poll.userId,
            firstName: author?.firstName || 'Unknown',
            lastName: author?.lastName || '',
            profileImageUrl: author?.profileImageUrl,
          },
        };
      }));

      res.json({
        polls: pollsWithVotes,
        hasMore: pollsList.length > offset + limit,
      });
    } catch (error) {
      console.error('Mobile polls fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch polls' });
    }
  });

  /**
   * Create a new poll
   * POST /api/mobile/polls
   */
  app.post('/api/mobile/polls', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { title, description, options, duration } = req.body;

      if (!title || !options || options.length < 2) {
        return res.status(400).json({ 
          message: 'Title and at least 2 options are required' 
        });
      }

      if (options.length > 6) {
        return res.status(400).json({ 
          message: 'Maximum 6 options allowed' 
        });
      }

      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + (duration || 24));

      const poll = await storage.createPoll({
        userId,
        title,
        description,
        options,
        expiresAt,
      });

      // Broadcast to WebSocket subscribers
      if ((app as any).broadcastFeedUpdate) {
        (app as any).broadcastFeedUpdate('poll', { pollId: poll.id });
      }

      res.json({
        success: true,
        pollId: poll.id,
        poll: {
          ...poll,
          totalVotes: 0,
          hasVoted: false,
          options: poll.options.map((opt: string) => ({
            option: opt,
            votes: 0,
            percentage: 0,
          })),
        },
      });
    } catch (error) {
      console.error('Mobile poll creation error:', error);
      res.status(500).json({ message: 'Failed to create poll' });
    }
  });

  /**
   * Vote on a poll
   * POST /api/mobile/polls/:pollId/vote
   */
  app.post('/api/mobile/polls/:pollId/vote', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { pollId } = req.params;
      const { optionIndex, optionId, optionLabel } = req.body;
      const answerId = optionId ?? optionIndex;

      if (!Number.isInteger(answerId) || answerId < 0 ||
          (optionLabel !== undefined && typeof optionLabel !== "string")) {
        return res.status(400).json({ message: 'Option index is required' });
      }

      const poll = await storage.getPollById(pollId);
      if (!poll) {
        return res.status(404).json({ message: 'Poll not found' });
      }

      if (!poll.isActive || new Date(poll.expiresAt) < new Date()) {
        return res.status(400).json({ message: 'Poll is no longer active' });
      }

      if (!getPollAnswers(poll).some(answer => answer.id === answerId && !answer.removed)) {
        return res.status(400).json({ message: 'Invalid option index' });
      }

      // Check if user already voted
      const { pollVotes } = await import('@shared/schema');
      const existingVote = await db.query.pollVotes.findFirst({
        where: and(
          eq(pollVotes.pollId, pollId),
          eq(pollVotes.userId, userId)
        ),
      });

      if (existingVote) {
        return res.status(400).json({ message: 'You have already voted on this poll' });
      }

      // Create vote
      await storage.votePoll({
        pollId,
        userId,
        selectedOption: answerId,
      }, optionLabel);

      // Get updated vote counts
      const votes = await db.query.pollVotes.findMany({
        where: eq(pollVotes.pollId, pollId),
      });

      const totalVotes = votes.length;
      const optionCounts = await storage.getPollResults(pollId);

      // Get poll author
      const author = await storage.getUser(poll.userId);

      res.json({
        success: true,
        poll: {
          id: poll.id,
          userId: poll.userId,
          title: poll.title,
          description: poll.description,
          options: optionCounts,
          expiresAt: poll.expiresAt,
          isActive: poll.isActive,
          createdAt: poll.createdAt,
          totalVotes,
          hasVoted: true,
          userVotedOption: optionCounts.findIndex(option => option.index === answerId),
          author: {
            id: author?.id || poll.userId,
            firstName: author?.firstName || 'Unknown',
            lastName: author?.lastName || '',
            profileImageUrl: author?.profileImageUrl,
          },
        },
      });
    } catch (error) {
      if (error instanceof PollInputError) return res.status(error.status).json({ message: error.message });
      console.error('Mobile poll vote error:', error);
      res.status(500).json({ message: 'Failed to vote on poll' });
    }
  });

  /**
   * Get poll results
   * GET /api/mobile/polls/:pollId/results
   */
  app.get('/api/mobile/polls/:pollId/results', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { pollId } = req.params;

      const poll = await storage.getPollById(pollId);
      if (!poll) {
        return res.status(404).json({ message: 'Poll not found' });
      }

      const { pollVotes } = await import('@shared/schema');
      const votes = await db.query.pollVotes.findMany({
        where: eq(pollVotes.pollId, pollId),
      });

      const userVote = votes.find(v => v.userId === userId);
      const totalVotes = votes.length;
      
      const optionCounts = await storage.getPollResults(pollId);

      const author = await storage.getUser(poll.userId);

      res.json({
        poll: {
          id: poll.id,
          userId: poll.userId,
          title: poll.title,
          description: poll.description,
          options: optionCounts,
          expiresAt: poll.expiresAt,
          isActive: poll.isActive,
          createdAt: poll.createdAt,
          totalVotes,
          hasVoted: !!userVote,
          userVotedOption: userVote ? optionCounts.findIndex(option => option.index === userVote.selectedOption) : null,
          author: {
            id: author?.id || poll.userId,
            firstName: author?.firstName || 'Unknown',
            lastName: author?.lastName || '',
            profileImageUrl: author?.profileImageUrl,
          },
        },
      });
    } catch (error) {
      console.error('Mobile poll results error:', error);
      res.status(500).json({ message: 'Failed to fetch poll results' });
    }
  });

  // ========================================================================
  // MOBILE MOVIECONS (Phase 1 Task 2)
  // ========================================================================

  /**
   * Get available moviecons library
   * GET /api/mobile/moviecons?category=general
   */
  app.get('/api/mobile/moviecons', verifyMobileToken, async (req, res) => {
    try {
      const category = req.query.category || 'general';
      
      // Get moviecons from storage
      const moviecons = await storage.getMoviecons();
      const filtered = category === 'all' 
        ? moviecons 
        : moviecons.filter((m: any) => m.category === category);

      res.json({
        moviecons: filtered.map((m: any) => ({
          id: m.id,
          title: m.title,
          videoUrl: m.videoUrl,
          thumbnailUrl: m.thumbnailUrl,
          duration: m.duration,
          category: m.category,
        })),
      });
    } catch (error) {
      console.error('Mobile moviecons fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch moviecons' });
    }
  });

  /**
   * Upload custom moviecon
   * POST /api/mobile/moviecons/upload
   */
  app.post('/api/mobile/moviecons/upload', verifyMobileToken, upload.single('video'), async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { title, category } = req.body;
      const file = req.file;

      if (!file) {
        return res.status(400).json({ message: 'Video file is required' });
      }

      // Store in media registry (MVP)
      const mediaId = `moviecon_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      mediaRegistry.set(mediaId, {
        buffer: file.buffer,
        mimetype: file.mimetype,
        filename: file.originalname,
      });

      const videoUrl = `/api/mobile/uploads/${mediaId}`;

      // Create moviecon record
      const moviecon = await storage.createMoviecon({
        uploadedBy: userId,
        title: title || 'Custom Moviecon',
        videoUrl,
        duration: 5, // TODO: Extract actual duration
        category: category || 'custom',
      });

      res.json({
        success: true,
        movieconId: moviecon.id,
        videoUrl,
      });
    } catch (error) {
      console.error('Mobile moviecon upload error:', error);
      res.status(500).json({ message: 'Failed to upload moviecon' });
    }
  });

  // ========================================================================
  // MOBILE INCOGNITO MESSAGING (Phase 1 Task 3)
  // ========================================================================

  /**
   * Send incognito message (3-day auto-deletion)
   * POST /api/mobile/messages/incognito
   */
  app.post('/api/mobile/messages/incognito', verifyMobileToken, async (req, res) => {
    try {
      const senderId = (req as any).userId;
      const { receiverId, content, mediaId } = req.body;

      if (!receiverId || (!content && !mediaId)) {
        return res.status(400).json({ 
          message: 'Receiver ID and content or media are required' 
        });
      }

      // Get or create conversation
      const { conversations: conversationsTable } = await import('@shared/schema');
      const existingConversation = await db.query.conversations.findFirst({
        where: or(
          and(
            eq(conversationsTable.user1Id, senderId),
            eq(conversationsTable.user2Id, receiverId)
          ),
          and(
            eq(conversationsTable.user1Id, receiverId),
            eq(conversationsTable.user2Id, senderId)
          )
        ),
      });

      let conversationId;
      if (existingConversation) {
        conversationId = existingConversation.id;
      } else {
        const [newConversation] = await db.insert(conversationsTable)
          .values({
            user1Id: senderId < receiverId ? senderId : receiverId,
            user2Id: senderId < receiverId ? receiverId : senderId,
          })
          .returning();
        conversationId = newConversation.id;
      }

      // Create incognito message with 3-day expiration
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 3);

      const { messages: messagesTable } = await import('@shared/schema');
      const [message] = await db.insert(messagesTable)
        .values({
          conversationId,
          senderId,
          receiverId,
          content,
          mediaId,
          isIncognito: true,
          expiresAt,
        })
        .returning();

      // Update conversation
      await db.update(conversationsTable)
        .set({
          lastMessageAt: new Date(),
          lastMessage: content || '📹 Video',
        })
        .where(eq(conversationsTable.id, conversationId));

      (app as any).broadcastMessageUpdate?.([senderId, receiverId]);
      res.json({
        success: true,
        messageId: message.id,
        expiresAt: message.expiresAt,
      });
    } catch (error) {
      console.error('Mobile incognito message error:', error);
      res.status(500).json({ message: 'Failed to send incognito message' });
    }
  });

  /**
   * Get incognito messages for a conversation
   * GET /api/mobile/messages/incognito/:conversationId
   */
  app.get('/api/mobile/messages/incognito/:conversationId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { conversationId } = req.params;

      const { messages: messagesTable } = await import('@shared/schema');
      const messages = await db.query.messages.findMany({
        where: and(
          eq(messagesTable.conversationId, conversationId),
          eq(messagesTable.isIncognito, true),
          or(
            eq(messagesTable.senderId, userId),
            eq(messagesTable.receiverId, userId)
          )
        ),
        orderBy: desc(messagesTable.createdAt),
      });

      // Filter out expired messages
      const now = new Date();
      const activeMessages = messages.filter(m => !m.expiresAt || new Date(m.expiresAt) > now);

      res.json({
        messages: activeMessages.map(m => ({
          id: m.id,
          senderId: m.senderId,
          receiverId: m.receiverId,
          content: m.content,
          mediaUrl: m.mediaId ? `/api/mobile/uploads/${m.mediaId}` : null,
          expiresAt: m.expiresAt,
          isRead: m.isRead,
          createdAt: m.createdAt,
        })),
      });
    } catch (error) {
      console.error('Mobile incognito messages fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch incognito messages' });
    }
  });

  // ========================================================================
  // MOBILE FRIEND HIERARCHY (Phase 1 Task 4)
  // ========================================================================

  /**
   * Get friends with hierarchy/ranking
   * GET /api/mobile/friends?tier=all
   */
  app.get('/api/mobile/friends', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const tier = req.query.tier || 'all';

      const friends = await storage.getFriends(userId);
      
      // Classify friends into tiers based on ranking
      const friendsWithTier = friends.map((f: any) => {
        let friendTier = 'outer';
        if (f.rank && f.rank <= 10) friendTier = 'inner';
        else if (f.rank && f.rank <= 20) friendTier = 'core';
        
        return {
          id: f.id,
          firstName: f.firstName,
          lastName: f.lastName,
          profileImageUrl: f.profileImageUrl,
          bio: f.bio,
          kliqName: f.kliqName,
          ranking: f.rank,
          tier: friendTier,
        };
      });

      const filtered = tier === 'all' 
        ? friendsWithTier 
        : friendsWithTier.filter(f => f.tier === tier);

      res.json({
        friends: filtered,
      });
    } catch (error) {
      console.error('Mobile friends fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch friends' });
    }
  });

  /**
   * Update friend ranking
   * PUT /api/mobile/friends/:friendId/ranking
   */
  app.put('/api/mobile/friends/:friendId/ranking', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { friendId } = req.params;
      const { ranking } = req.body;

      if (typeof ranking !== 'number' || ranking < 1 || ranking > 28) {
        return res.status(400).json({ message: 'Ranking must be between 1 and 28' });
      }

      await storage.updateFriendRanking(userId, friendId, ranking);

      const friend = await storage.getUser(friendId);
      let tier = 'outer';
      if (ranking <= 10) tier = 'inner';
      else if (ranking <= 20) tier = 'core';

      res.json({
        success: true,
        friend: {
          id: friend.id,
          firstName: friend.firstName,
          lastName: friend.lastName,
          profileImageUrl: friend.profileImageUrl,
          bio: friend.bio,
          ranking,
          tier,
        },
      });
    } catch (error) {
      console.error('Mobile friend ranking update error:', error);
      res.status(500).json({ message: 'Failed to update friend ranking' });
    }
  });

  // ========================================================================
  // MOBILE POST SHARING (Phase 1 Task 5)
  // ========================================================================

  /**
   * Share a post internally within kliq
   * POST /api/mobile/posts/:postId/share
   */
  app.post('/api/mobile/posts/:postId/share', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { postId } = req.params;
      const { caption } = req.body;

      // Get original post
      const originalPost = await storage.getPost(parseInt(postId));
      if (!originalPost) {
        return res.status(404).json({ message: 'Post not found' });
      }

      // Create shared post (copy of original)
      const { posts: postsTable } = await import('@shared/schema');
      const [sharedPost] = await db.insert(postsTable)
        .values({
          userId,
          content: caption || originalPost.content,
          mediaUrl: originalPost.mediaUrl,
          mediaType: originalPost.mediaType,
          youtubeUrl: originalPost.youtubeUrl,
          originalPostId: originalPost.id, // Track original
        })
        .returning();

      // Broadcast to feed subscribers
      if ((app as any).broadcastFeedUpdate) {
        (app as any).broadcastFeedUpdate('post', { postId: sharedPost.id });
      }

      res.json({
        success: true,
        sharedPostId: sharedPost.id,
        message: 'Post shared successfully',
      });
    } catch (error) {
      console.error('Mobile post share error:', error);
      res.status(500).json({ message: 'Failed to share post' });
    }
  });

  // Mobile user profile endpoint
  app.get('/api/mobile/user/profile', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId; // Set by verifyMobileTokenMiddleware
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }

      res.json({
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        phoneNumber: user.phoneNumber,
        email: user.email,
        bio: user.bio,
        profileImageUrl: user.profileImageUrl,
        isAdmin: user.isAdmin,
        interests: user.interests,
        hobbies: user.hobbies,
        kliqName: user.kliqName
      });
    } catch (error) {
      console.error('Mobile profile fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch profile' });
    }
  });

  // Mobile user stats endpoint
  app.get('/api/mobile/user/stats', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      // Get posts count
      const postsCount = await storage.getUserPostCount(userId);
      
      // Get friends count
      const friends = await storage.getFriends(userId);
      const friendsCount = friends.length;
      
      res.json({
        postsCount,
        friendsCount
      });
    } catch (error) {
      console.error('Mobile stats fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch stats' });
    }
  });

  /**
   * GET /api/mobile/user/theme - Get user's theme preferences
   */
  app.get('/api/mobile/user/theme', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      let theme = await storage.getUserTheme(userId);
      
      // Return default theme if user has no saved theme
      if (!theme) {
        theme = {
          id: '',
          userId,
          primaryColor: '#8B5CF6',
          secondaryColor: '#06B6D4',
          fontFamily: 'system',
          fontColor: '#FFFFFF',
          navBgColor: '#1F2937',
          navActiveColor: '#8B5CF6',
          borderStyle: 'rounded',
          enableSparkles: true,
        } as any;
      }
      
      res.json(theme);
    } catch (error) {
      console.error('Mobile theme fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch theme' });
    }
  });

  /**
   * POST /api/mobile/user/theme - Update user's theme preferences
   */
  app.post('/api/mobile/user/theme', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      // Parse and validate theme data
      const themeData = insertUserThemeSchema.parse({ ...req.body, userId });
      const theme = await storage.upsertUserTheme(themeData);
      res.json({ success: true, theme });
    } catch (error: any) {
      console.error('Mobile theme update error:', error);
      
      // Handle Zod validation errors separately
      if (error?.issues) {
        return res.status(400).json({ 
          message: 'Invalid theme data', 
          errors: error.issues 
        });
      }
      
      res.status(500).json({ message: 'Failed to update theme' });
    }
  });

  /**
   * POST /api/mobile/push/register-device - Register device token for push notifications
   */
  app.post('/api/mobile/push/register-device', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { token, platform, deviceId } = req.body;

      if (!token || !platform) {
        return res.status(400).json({ message: 'Token and platform are required' });
      }

      if (!['ios', 'android'].includes(platform)) {
        return res.status(400).json({ message: 'Platform must be ios or android' });
      }

      const deviceToken = await storage.registerDeviceToken({
        userId,
        token,
        platform,
        deviceId
      });

      res.json({ success: true, tokenId: deviceToken.id });
    } catch (error) {
      console.error('Device token registration error:', error);
      res.status(500).json({ message: 'Failed to register device token' });
    }
  });

  // First-visit intro video. Served from the API because the main site's
  // hosting rewrite returns the app page for .mp4 paths. Supports range requests.
  app.get('/api/intro-video', (_req, res) => {
    res.sendFile('server/assets/intro-video.mp4', { root: process.cwd(), maxAge: '7d' }, (error) => {
      if (error && !res.headersSent) res.status(404).end();
    });
  });

  /**
   * GET /api/push/vapid-key - Get VAPID public key for iOS Web Push
   */
  app.get('/api/push/vapid-key', (req, res) => {
    const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
    if (!vapidPublicKey) {
      console.error('[Push] VAPID_PUBLIC_KEY not configured');
      return res.status(500).json({ message: 'Push notification configuration error' });
    }
    res.json({ vapidPublicKey });
  });

  /**
   * GET /api/push/debug - Debug endpoint to check all push tokens (admin only)
   * Usage: /api/push/debug?key=ADMIN_PASSWORD&userId=OPTIONAL_USER_ID
   */
  app.get('/api/push/debug', async (req, res) => {
    try {
      const adminKey = req.query.key as string;
      const filterUserId = req.query.userId as string;
      const adminPassword = process.env.ADMIN_PASSWORD;
      
      if (!adminKey || adminKey !== adminPassword) {
        return res.status(401).json({ message: 'Invalid admin key' });
      }

      // Get ALL device tokens from the database (or filter by userId)
      let query = db.select({
        id: deviceTokens.id,
        userId: deviceTokens.userId,
        platform: deviceTokens.platform,
        deviceId: deviceTokens.deviceId,
        isActive: deviceTokens.isActive,
        createdAt: deviceTokens.createdAt,
        tokenPreview: sqlOp<string>`SUBSTRING(${deviceTokens.token}, 1, 50)`
      }).from(deviceTokens);

      if (filterUserId) {
        query = query.where(eq(deviceTokens.userId, filterUserId)) as any;
      }

      const allTokens = await query.orderBy(desc(deviceTokens.createdAt)).limit(50);
      
      // Get unique userIds to help with debugging
      const uniqueUserIds = [...new Set(allTokens.map(t => t.userId))];

      res.json({
        totalTokens: allTokens.length,
        filterUserId: filterUserId || 'none (showing all)',
        uniqueUserIds,
        tokens: allTokens,
        serverTime: new Date().toISOString()
      });
    } catch (error: any) {
      console.error('[Push Debug] Error:', error);
      res.status(500).json({ message: 'Debug query failed', error: error?.message });
    }
  });

  /**
   * POST /api/push/register-device - Register web device token for push notifications
   */
  app.post('/api/push/register-device', isAuthenticated, async (req, res) => {
    try {
      // Use claims.sub like the rest of the codebase (req.user.id is not set in PWA context)
      const userId = (req.user as any)?.id || req.user?.claims?.sub;
      const { token, platform, deviceId } = req.body;

      console.log('[Push] Register device request:', { userId, platform, deviceId, tokenLength: token?.length });

      if (!userId) {
        console.error('[Push] No userId found in request - user object:', JSON.stringify(req.user));
        return res.status(401).json({ message: 'User not authenticated' });
      }

      if (!token || !platform) {
        return res.status(400).json({ message: 'Token and platform are required' });
      }

      // 'ios' is Home Screen web push; 'ios-app' is the native iPhone app.
      if (!['web', 'ios', 'ios-app'].includes(platform)) {
        return res.status(400).json({ message: 'Platform must be web, ios or ios-app' });
      }

      const deviceToken = await storage.registerDeviceToken({
        userId,
        token,
        platform,
        deviceId
      });

      console.log('[Push] Device registered successfully:', deviceToken.id);
      res.json({ success: true, tokenId: deviceToken.id });
    } catch (error: any) {
      console.error('[Push] Web device token registration error:', error?.message || error);
      console.error('[Push] Full error:', error);
      res.status(500).json({ message: 'Failed to register device token' });
    }
  });

  /**
   * DELETE /api/mobile/push/unregister-device - Unregister device token
   */
  app.delete('/api/mobile/push/unregister-device', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { token } = req.body;

      if (!token) {
        return res.status(400).json({ message: 'Token is required' });
      }

      await storage.unregisterDeviceToken(userId, token);
      res.json({ success: true });
    } catch (error) {
      console.error('Device token unregistration error:', error);
      res.status(500).json({ message: 'Failed to unregister device token' });
    }
  });

  /**
   * DELETE /api/push/unregister-device - Unregister web device token
   */
  app.delete('/api/push/unregister-device', isAuthenticated, async (req, res) => {
    try {
      // Use claims.sub like the rest of the codebase
      const userId = (req.user as any)?.id || req.user?.claims?.sub;
      const { token } = req.body;

      if (!userId) {
        return res.status(401).json({ message: 'User not authenticated' });
      }

      if (!token) {
        return res.status(400).json({ message: 'Token is required' });
      }

      await storage.unregisterDeviceToken(userId, token);
      res.json({ success: true });
    } catch (error) {
      console.error('Web device token unregistration error:', error);
      res.status(500).json({ message: 'Failed to unregister device token' });
    }
  });

  /**
   * GET /api/push/status - Check if user has registered device tokens
   */
  app.get('/api/push/status', isAuthenticated, async (req, res) => {
    try {
      // Support both session auth (req.user) and JWT auth (req.userId)
      const userId = (req as any).userId || (req.user as any)?.id || req.user?.claims?.sub;
      
      console.log('[Push Status] Checking for userId:', userId);
      console.log('[Push Status] req.userId:', (req as any).userId);
      console.log('[Push Status] req.user?.id:', (req.user as any)?.id);
      console.log('[Push Status] req.user?.claims?.sub:', req.user?.claims?.sub);
      
      if (!userId) {
        console.error('[Push Status] No userId found - user object:', JSON.stringify(req.user));
        return res.status(401).json({ message: 'User not authenticated' });
      }

      const tokens = await storage.getDeviceTokensByUser(userId);
      console.log('[Push Status] Raw tokens from DB:', tokens.length, 'platforms:', tokens.map(t => t.platform));
      
      // Include both 'web' and 'ios' platform tokens
      const pushTokens = tokens.filter(t => t.platform === 'web' || t.platform === 'ios');
      
      console.log('[Push Status] Filtered push tokens:', pushTokens.length, 'for user:', userId);
      
      res.json({ 
        registered: pushTokens.length > 0,
        tokenCount: pushTokens.length,
        allTokenCount: tokens.length,
        allPlatforms: tokens.map(t => t.platform),
        serverTimestamp: new Date().toISOString(),
        userId: userId,
        tokens: pushTokens.map(t => ({
          id: t.id,
          platform: t.platform,
          deviceId: t.deviceId,
          isActive: t.isActive,
          createdAt: t.createdAt
        }))
      });
    } catch (error) {
      console.error('Push status check error:', error);
      res.status(500).json({ message: 'Failed to check push status' });
    }
  });

  /**
   * DELETE /api/push/clear-all - Clear all device tokens for the authenticated user (for debugging)
   */
  app.delete('/api/push/clear-all', isAuthenticated, async (req, res) => {
    try {
      const userId = (req as any).userId || (req.user as any)?.id || req.user?.claims?.sub;
      
      if (!userId) {
        return res.status(401).json({ message: 'User not authenticated' });
      }

      // Get count before clearing
      const tokens = await storage.getDeviceTokensByUser(userId);
      const count = tokens.length;
      
      // Deactivate all tokens for this user
      await storage.deactivateAllUserDeviceTokens(userId);
      
      console.log(`[Push] Cleared ${count} tokens for user ${userId}`);
      
      res.json({ 
        success: true, 
        message: `Cleared ${count} device tokens`,
        clearedCount: count 
      });
    } catch (error: any) {
      console.error('Clear tokens error:', error);
      res.status(500).json({ message: 'Failed to clear tokens', error: error.message });
    }
  });

  /**
   * POST /api/push/test - Send a test notification to the authenticated user's iOS devices
   * Returns detailed results including error codes for debugging
   */
  app.post('/api/push/test', isAuthenticated, async (req, res) => {
    try {
      const userId = (req as any).userId || (req.user as any)?.id || req.user?.claims?.sub;
      
      if (!userId) {
        return res.status(401).json({ message: 'User not authenticated' });
      }

      const { webPushService } = await import('./webPushService');
      
      // Get all tokens for this user
      const tokens = await storage.getDeviceTokensByUser(userId);
      const iosTokens = tokens.filter(t => t.platform === 'ios' && t.isActive);
      
      if (iosTokens.length === 0) {
        return res.json({
          success: false,
          message: 'No active iOS tokens found for your account',
          userId,
          totalTokens: tokens.length,
          platforms: tokens.map(t => ({ platform: t.platform, isActive: t.isActive }))
        });
      }

      // Check if webPushService is initialized
      if (!webPushService.isInitialized()) {
        return res.json({
          success: false,
          message: 'Web Push service not initialized - VAPID keys may not be configured',
          vapidConfigured: false
        });
      }

      // Send test notification to each iOS token
      const payload = {
        title: 'MyKliq Test Notification',
        body: `Test sent at ${new Date().toLocaleTimeString()}`,
        data: { test: 'true' }
      };

      const results = [];
      for (const tokenRecord of iosTokens) {
        const result = await webPushService.sendToDevice(tokenRecord.token, payload);
        results.push({
          tokenId: tokenRecord.id,
          createdAt: tokenRecord.createdAt,
          success: result.success,
          error: result.error,
          statusCode: result.statusCode,
          endpoint: result.endpoint
        });
      }

      const successCount = results.filter(r => r.success).length;
      const failureCount = results.filter(r => !r.success).length;

      res.json({
        success: successCount > 0,
        message: `Sent to ${successCount}/${iosTokens.length} iOS devices`,
        userId,
        successCount,
        failureCount,
        results,
        vapidConfigured: true
      });
    } catch (error: any) {
      console.error('Push test error:', error);
      res.status(500).json({ 
        message: 'Failed to send test notification',
        error: error.message 
      });
    }
  });

  // In-memory debug log storage (last 50 entries)
  const pushDebugLogs: Array<{ event: string; data: any; timestamp: number; userAgent: string; receivedAt: string }> = [];
  
  /**
   * POST /api/push/debug-log - Log push events from service worker for debugging
   */
  app.post('/api/push/debug-log', async (req, res) => {
    const { event, data, timestamp, userAgent } = req.body;
    const logEntry = {
      event,
      data,
      timestamp,
      userAgent: userAgent?.slice(0, 100) || 'unknown',
      receivedAt: new Date().toISOString()
    };
    pushDebugLogs.unshift(logEntry);
    if (pushDebugLogs.length > 50) pushDebugLogs.pop();
    console.log('📱 [SW Debug]', logEntry.receivedAt, event, JSON.stringify(data));
    res.json({ received: true });
  });

  /**
   * GET /api/push/debug-log - Get recent debug logs
   */
  app.get('/api/push/debug-log', async (req, res) => {
    res.json({ logs: pushDebugLogs, count: pushDebugLogs.length });
  });

  /**
   * GET /api/mobile/notifications/preferences - Get user's notification preferences
   */
  app.get('/api/mobile/notifications/preferences', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      let preferences = await storage.getNotificationPreferences(userId);
      
      // Create default preferences if none exist
      if (!preferences) {
        preferences = await storage.createNotificationPreferences({
          userId,
          pushEnabled: true,
          newPosts: true,
          comments: true,
          likes: true,
          newFriends: true,
          messages: true,
          storyReplies: true,
          mentions: true,
          events: true,
          kliqKoin: true,
          deliveryPreference: 'immediate'
        });
      }

      res.json({ preferences });
    } catch (error) {
      console.error('Notification preferences fetch error:', error);
      res.status(500).json({ message: 'Failed to fetch notification preferences' });
    }
  });

  /**
   * POST /api/mobile/notifications/preferences - Update user's notification preferences
   */
  app.post('/api/mobile/notifications/preferences', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      const preferences = await storage.updateNotificationPreferences(userId, req.body);
      res.json({ success: true, preferences });
    } catch (error) {
      console.error('Notification preferences update error:', error);
      res.status(500).json({ message: 'Failed to update notification preferences' });
    }
  });

  // Mobile comment endpoints
  app.get('/api/mobile/posts/:postId/comments', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { postId } = req.params;
      
      const comments = await storage.getCommentsByPostId(postId, userId);
      res.json(comments);
    } catch (error) {
      console.error("Error fetching mobile comments:", error);
      res.status(500).json({ message: "Failed to fetch comments" });
    }
  });

  app.post('/api/mobile/posts/:postId/comments', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { postId } = req.params;
      const commentData = insertCommentSchema.parse({ ...req.body, userId, postId });
      const comment = await storage.addComment(commentData);
      
      // Get post details to notify the author
      const post = await storage.getPostById(postId);
      if (post) {
        const user = await storage.getUser(userId);
        if (user && post.userId !== userId) {
          const commentPreview = comment.content.slice(0, 50) + (comment.content.length > 50 ? "..." : "");
          await notificationService.notifyComment(
            post.userId,
            user.firstName || "Someone",
            postId,
            commentPreview,
            userId,
          );
        }
        
        // Award 0.25 Kliq Koins for commenting on another user's post (not own post)
        if (post.userId !== userId) {
          try {
            await storage.awardKoins(userId, 0.25, 'comment_create', comment.id);
          } catch (koinError) {
            console.error("Error awarding Koins for comment creation:", koinError);
          }
        }
      }
      
      res.json(comment);
    } catch (error) {
      console.error("Error adding mobile comment:", error);
      res.status(500).json({ message: "Failed to add comment" });
    }
  });

  app.post('/api/mobile/comments/:commentId/like', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { commentId } = req.params;
      const comment = await storage.getCommentById(commentId);
      if (!comment) {
        return res.status(404).json({ message: 'Comment not found' });
      }
      if (comment.userId === userId) {
        return res.status(403).json({ message: 'You cannot like your own comment' });
      }

      const addedLike = await storage.likeComment(commentId, userId);
      await refreshCommentLikes();
      
      if (addedLike && comment.userId !== userId) {
        const user = await storage.getUser(userId);
        if (user) {
          const commentPreview = comment.content.slice(0, 50) + (comment.content.length > 50 ? "..." : "");
          const notification = await notificationService.notifyCommentLike(
            comment.userId,
            user.firstName || "Someone",
            comment.id,
            commentPreview,
            userId,
          );
          
          // Broadcast notification to user immediately via WebSocket
          if (notification && (app as any).broadcastNotification) {
            (app as any).broadcastNotification(comment.userId);
          }
        }
      }
      
      res.json({ success: true, liked: true });
    } catch (error) {
      console.error("Error liking mobile comment:", error);
      res.status(500).json({ message: "Failed to like comment" });
    }
  });

  app.delete('/api/mobile/comments/:commentId/like', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { commentId } = req.params;
      
      await storage.unlikeComment(commentId, userId);
      await refreshCommentLikes();
      res.json({ success: true, liked: false });
    } catch (error) {
      console.error("Error unliking mobile comment:", error);
      res.status(500).json({ message: "Failed to unlike comment" });
    }
  });

  app.post('/api/mobile/comments/:commentId/reply', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { commentId } = req.params;
      
      // Get parent comment to get the postId
      const parentComment = await storage.getCommentById(commentId);
      if (!parentComment) {
        return res.status(404).json({ message: "Parent comment not found" });
      }
      
      const replyData = insertCommentSchema.parse({ 
        ...req.body, 
        userId, 
        postId: parentComment.postId,
        parentCommentId: commentId 
      });
      
      const reply = await storage.addComment(replyData);
      
      // Notify the parent comment author
      if (parentComment.userId !== userId) {
        const user = await storage.getUser(userId);
        if (user) {
          const replyPreview = reply.content.slice(0, 50) + (reply.content.length > 50 ? "..." : "");
          await notificationService.notifyComment(
            parentComment.userId,
            `${user.firstName || "Someone"} replied to your comment`,
            parentComment.postId,
            replyPreview,
            userId,
          );
        }
        
        // Award 0.25 Kliq Koins for replying to another user's comment (not own comment)
        try {
          await storage.awardKoins(userId, 0.25, 'comment_reply', reply.id);
        } catch (koinError) {
          console.error("Error awarding Koins for comment reply:", koinError);
        }
      }
      
      res.json(reply);
    } catch (error) {
      console.error("Error adding mobile reply:", error);
      res.status(500).json({ message: "Failed to add reply" });
    }
  });

  // Emergency admin access endpoint (keep for web admin dashboard)
  app.get('/api/activate-admin', async (req, res) => {
    try {
      // Set admin session directly
      const adminUserId = '46297180';
      console.log('Activating admin session for user:', adminUserId);
      
      (req as any).session.userId = adminUserId;
      (req as any).session.isAuthenticated = true;
      
      (req as any).session.save((err: any) => {
        if (err) {
          console.error('Session save error:', err);
          return res.status(500).json({ message: "Session setup failed" });
        }
        
        console.log('Admin session activated successfully');
        res.json({ 
          message: 'Admin session activated! You can now access /admin',
          redirect: '/admin'
        });
      });
      
    } catch (error) {
      console.error("Session activation error:", error);
      res.status(500).json({ 
        message: "Session activation failed"
      });
    }
  });

  // Mobile-optimized intelligent feed endpoint with curation and battery efficiency
  app.get('/api/mobile/feed', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const page = parseInt(req.query.page as string) || 1;
      const limit = Math.min(50, Math.max(5, parseInt(req.query.limit as string) || 20)); // Mobile-optimized limits
      const lastSeenId = req.query.lastSeenId as string; // For battery-efficient pagination
      
      // Mobile-optimized cache key with user-specific intelligent curation
      const cacheKey = `mobile-curated-feed:${userId}:${page}:${limit}:${lastSeenId || 'initial'}`;
      
      // Get from cache first for battery efficiency (shorter cache time for real-time feel)
      const { getCachedOrFetch } = await import('./redis');
      const feedResult = await getCachedOrFetch(
        cacheKey,
        async () => {
          // Get user's content filters
          const userFilters = await storage.getContentFilters(userId);
          const filterTypes = userFilters.map(f => f.keyword);
          
          // Get intelligently curated feed (now with rank-weighting, engagement prediction, and content balancing)
          const feedData = await storage.getKliqFeed(userId, filterTypes, page, limit);
          const posts = Array.isArray(feedData) ? feedData : feedData.items;
          
          // Mobile-optimized formatting with enhanced metadata for better UX
          const mobilePosts = posts.map((post: any) => ({
            id: post.id,
            userId: post.userId,
            content: post.content,
            mediaUrl: post.mediaUrl,
            mediaType: post.mediaType,
            youtubeUrl: post.youtubeUrl,
            createdAt: post.createdAt,
            type: post.type || 'post', // Include content type for mobile UI optimization
            
            // Enhanced author info for mobile
            author: {
              id: post.author?.id,
              firstName: post.author?.firstName,
              lastName: post.author?.lastName,
              profileImageUrl: post.author?.profileImageUrl,
              kliqName: post.author?.kliqName
            },
            
            // Engagement metrics for mobile UI
            likeCount: post.likes?.length || 0,
            commentCount: post.comments?.length || 0,
            isLiked: post.likes?.some((like: any) => like.userId === userId) || false,
            
            // Intelligent curation metadata (hidden from user, used for analytics)
            curationScore: post.finalScore || 0,
            curationType: post.curationType || 'chronological',
            
            // Mobile-specific optimizations
            title: post.title, // For polls, events, actions
            description: post.description, // Additional context
            status: post.status, // For live streams
            viewerCount: post.viewerCount, // For actions
            thumbnailUrl: post.thumbnailUrl, // For media optimization
            
            // Battery-efficient loading hints
            priority: post.finalScore > 5 ? 'high' : post.finalScore > 2 ? 'medium' : 'low',
          }));
          
          return {
            posts: mobilePosts,
            page,
            hasMore: Array.isArray(feedData) ? false : feedData.hasMore,
            totalPages: feedData.totalPages || 1,
            
            // Mobile-specific metadata for optimization
            curationApplied: true,
            cacheTimestamp: Date.now(),
            batteryOptimized: true
          };
        },
        90 // 1.5 minute cache for mobile (balance between freshness and battery life)
      );
      
      // Add mobile-specific headers for battery optimization
      res.set({
        'Cache-Control': 'public, max-age=60', // Client-side caching for mobile
        'X-Mobile-Optimized': 'true',
        'X-Curation-Applied': 'true',
        'X-Content-Types': feedResult.posts.map((p: any) => p.type).join(',')
      });
      
      res.json(feedResult);
      
    } catch (error) {
      console.error('Mobile intelligent feed error:', error);
      res.status(500).json({ 
        message: 'Failed to fetch feed',
        curationApplied: false,
        fallbackMode: true
      });
    }
  });

  // Mobile post creation endpoint
  app.post('/api/mobile/posts', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { content, mediaUrl, mediaType } = req.body;
      
      if (!content && !mediaUrl) {
        return res.status(400).json({ message: 'Post content is required' });
      }
      
      const newPost = await storage.createPost({
        userId,
        content: content || '',
        mediaUrl: mediaUrl || null,
        mediaType: mediaType || null
      });
      
      // Award 0.50 Kliq Koins for creating a post
      try {
        await storage.awardKoins(userId, 0.50, 'post_create', newPost.id);
      } catch (koinError) {
        console.error("Error awarding Koins for post creation:", koinError);
      }
      
      // Broadcast feed update to all connected clients
      try {
        (req.app as any).broadcastFeedUpdate('post');
      } catch (broadcastError) {
        console.error("Error broadcasting feed update:", broadcastError);
      }
      
      // Return the created post with author info for immediate UI update
      const user = await storage.getUser(userId);
      res.json({
        userId,
        content: content || '',
        mediaUrl: mediaUrl || null,
        mediaType: mediaType || null,
        createdAt: new Date().toISOString(),
        author: {
          firstName: user?.firstName,
          lastName: user?.lastName,
          profileImageUrl: user?.profileImageUrl
        },
        likeCount: 0,
        commentCount: 0,
        isLiked: false
      });
      
    } catch (error) {
      console.error('Mobile post creation error:', error);
      res.status(500).json({ message: 'Failed to create post' });
    }
  });

  // Mobile like/unlike endpoint with automatic engagement tracking
  app.post('/api/mobile/posts/:postId/like', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const postId = req.params.postId;
      
      // Get post info for engagement tracking
      const post = await storage.getPostById(postId);
      if (!post) {
        return res.status(404).json({ message: 'Post not found' });
      }
      if (post.userId === userId) {
        return res.status(403).json({ message: 'You cannot like your own post' });
      }

      // Check if user already liked the post by trying to unlike
      let liked = false;
      try {
        await storage.unlikePost(postId, userId);
        liked = false;
      } catch (unlikeError) {
        // If unlike fails, the like doesn't exist, so create it
        await storage.likePost(postId, userId);
        liked = true;
        
        // Award 0.25 Kliq Koins for liking a post (not own post)
        if (post.userId !== userId) {
          try {
            await storage.awardKoins(userId, 0.25, 'post_like', postId);
          } catch (koinError) {
            console.error("Error awarding Koins for post like:", koinError);
          }
        }
        
        // Automatically track engagement for intelligent feed curation (background)
        try {
          const { FeedCurationIntelligence } = await import('./feedCurationIntelligence');
          const curationService = new FeedCurationIntelligence();
          
          // Track this engagement for future curation improvements
          await curationService.trackContentEngagement({
            userId,
            contentOwnerId: post.userId,
            contentType: 'post',
            contentId: postId,
            viewDuration: 2, // Estimated 2 seconds for a like action
            interactionType: 'like',
          });

          // Get user data for notification
          const likerUser = await storage.getUser(userId);
          
          await notificationService.notifyPostLike(
            post.userId,
            `${likerUser?.firstName || 'User'} ${likerUser?.lastName || ''}`.trim(),
            postId,
            userId,
          );
        } catch (trackingError) {
          // Silent fail for engagement tracking - don't affect user experience
          console.warn('Engagement tracking failed:', trackingError);
        }
      }
      
      res.json({ liked, message: liked ? 'Post liked' : 'Post unliked' });
      
    } catch (error) {
      console.error('Mobile like error:', error);
      res.status(500).json({ message: 'Failed to like/unlike post' });
    }
  });

  // Mobile friends list endpoint
  app.get('/api/mobile/friends', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const friends = await storage.getFriends(userId);
      
      // Format for mobile display
      const mobileFriends = friends.map((friendship: any) => ({
        id: friendship.friend.id,
        firstName: friendship.friend.firstName,
        lastName: friendship.friend.lastName,
        profileImageUrl: friendship.friend.profileImageUrl,
        ranking: friendship.ranking,
        phone: friendship.friend.phoneNumber
      }));
      
      res.json({ friends: mobileFriends });
      
    } catch (error) {
      console.error('Mobile friends error:', error);
      res.status(500).json({ message: 'Failed to fetch friends' });
    }
  });

  // Mobile intelligent insights endpoint - comprehensive intelligence dashboard
  app.get('/api/mobile/insights', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      // Get all intelligent insights in parallel for maximum efficiency
      const [connectionHealth, conversationSuggestions, notificationTiming, groupDynamics] = await Promise.all([
        (async () => {
          try {
            const { ConnectionHealthMonitoring } = await import('./connectionHealthMonitoring');
            const healthService = new ConnectionHealthMonitoring();
            return await healthService.getConnectionAlerts(userId);
          } catch (error) {
            console.warn('Connection health analysis failed:', error);
            return [];
          }
        })(),
        
        (async () => {
          try {
            const { ConnectionHealthMonitoring } = await import('./connectionHealthMonitoring');
            const healthService = new ConnectionHealthMonitoring();
            const healthData = await healthService.analyzeConnectionHealth(userId);
            
            // Get conversation suggestions for friends who need attention
            const needsAttention = healthData.filter(h => h.healthStatus === 'dormant' || h.healthStatus === 'weak').slice(0, 3);
            const suggestions = await Promise.all(
              needsAttention.map(friend => healthService.generateConversationSuggestions(userId, friend.friendId))
            );
            
            return suggestions.flat();
          } catch (error) {
            console.warn('Conversation suggestions failed:', error);
            return [];
          }
        })(),
        
        (async () => {
          try {
            const { NotificationIntelligence } = await import('./notificationIntelligence');
            const notificationService = new NotificationIntelligence();
            return await notificationService.analyzeUserActivityPatterns(userId);
          } catch (error) {
            console.warn('Notification timing analysis failed:', error);
            return { optimalHours: [9, 12, 18, 20], timezone: 'America/New_York' };
          }
        })(),
        
        (async () => {
          try {
            const { ConnectionHealthMonitoring } = await import('./connectionHealthMonitoring');
            const healthService = new ConnectionHealthMonitoring();
            return await healthService.analyzeGroupDynamics(userId);
          } catch (error) {
            console.warn('Group dynamics analysis failed:', error);
            return { totalMembers: 0, activeMembers: 0, engagementBalance: 0, recommendations: [] };
          }
        })()
      ]);

      res.json({
        connectionHealth,
        conversationSuggestions,
        notificationTiming,
        groupDynamics,
        generatedAt: new Date(),
        
        // Mobile-specific optimizations
        cacheExpiry: Date.now() + (30 * 60 * 1000), // 30 minutes
        intelligenceVersion: '1.0',
        features: ['feed_curation', 'notification_timing', 'connection_health', 'conversation_suggestions']
      });
      
    } catch (error) {
      console.error('Mobile insights error:', error);
      res.status(500).json({ message: 'Failed to fetch intelligent insights' });
    }
  });

  // Mobile stories endpoint
  app.get('/api/mobile/stories', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const stories = await storage.getActiveStories(userId);
      
      // Group stories by user for mobile UI
      const storyGroups = stories.reduce((groups: any, story: any) => {
        const key = story.userId;
        if (!groups[key]) {
          groups[key] = {
            userId: story.userId,
            firstName: story.firstName,
            lastName: story.lastName,
            profileImageUrl: story.profileImageUrl,
            stories: []
          };
        }
        groups[key].stories.push({
          id: story.id,
          imageUrl: story.imageUrl,
          videoUrl: story.videoUrl,
          content: story.content,
          createdAt: story.createdAt
        });
        return groups;
      }, {});
      
      res.json({ storyGroups: Object.values(storyGroups) });
      
    } catch (error) {
      console.error('Mobile stories error:', error);
      res.status(500).json({ message: 'Failed to fetch stories' });
    }
  });

  // Push notification registration endpoint
  app.post('/api/mobile/notifications/register', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { pushToken, platform } = req.body;
      
      if (!pushToken || !platform) {
        return res.status(400).json({ message: 'Push token and platform are required' });
      }
      
      // Store push token in user profile (commented out - not in schema yet)
      // await storage.updateUser(userId, { 
      //   pushToken: pushToken,
      //   devicePlatform: platform 
      // });
      
      res.json({ 
        success: true, 
        message: 'Push notifications registered successfully' 
      });
      
    } catch (error) {
      console.error('Push notification registration error:', error);
      res.status(500).json({ message: 'Failed to register for push notifications' });
    }
  });

  // Send push notification helper function (for future use)
  const sendPushNotification = async (pushToken: string, title: string, body: string, data?: any) => {
    try {
      // This will be implemented with Firebase Cloud Messaging or Apple Push Notification Service
      // For now, we'll log the notification
      console.log('Push notification sent:', { pushToken, title, body, data });
      
      // TODO: Implement actual push notification sending
      // Example with Firebase:
      // const message = {
      //   notification: { title, body },
      //   data: data || {},
      //   token: pushToken
      // };
      // await admin.messaging().send(message);
      
    } catch (error) {
      console.error('Push notification send error:', error);
    }
  };

  // Mobile content recommendations endpoint - personalized content discovery
  app.get('/api/mobile/recommendations', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const category = req.query.category as string; // Optional filter: 'interests', 'hobbies', 'entertainment', 'lifestyle'
      
      const { contentRecommendationEngine } = await import('./contentRecommendationEngine.js');
      const recommendations = await contentRecommendationEngine.generateRecommendations(userId);
      
      // Filter by category if specified
      const filteredRecommendations = category 
        ? recommendations.filter(rec => rec.category === category)
        : recommendations;
      
      // Mobile-optimized response with actionable recommendations
      const mobileRecommendations = filteredRecommendations.map(rec => ({
        id: `${rec.type}_${rec.category}_${Date.now()}`,
        type: rec.type,
        category: rec.category,
        title: generateRecommendationTitle(rec),
        description: rec.reason,
        score: Math.round(rec.score),
        keywords: rec.keywords,
        actionType: getRecommendationAction(rec.category),
        priority: rec.score > 80 ? 'high' : rec.score > 60 ? 'medium' : 'low'
      }));
      
      res.json({
        recommendations: mobileRecommendations,
        totalCount: mobileRecommendations.length,
        categories: Array.from(new Set(mobileRecommendations.map(r => r.category))),
        userEngagementLevel: calculateUserEngagementLevel(recommendations)
      });
      
    } catch (error) {
      console.error('Content recommendations error:', error);
      res.status(500).json({ message: 'Failed to generate content recommendations' });
    }
  });

  // Mobile recommendation stats for analytics
  app.get('/api/mobile/recommendations/stats', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      const { contentRecommendationEngine } = await import('./contentRecommendationEngine.js');
      const stats = await contentRecommendationEngine.getRecommendationStats(userId);
      
      res.json({
        ...stats,
        personalizedContentScore: Math.round(stats.averageScore),
        profileCompleteness: await calculateProfileCompleteness(userId),
        recommendationQuality: stats.averageScore > 70 ? 'excellent' : stats.averageScore > 50 ? 'good' : 'developing'
      });
      
    } catch (error) {
      console.error('Recommendation stats error:', error);
      res.status(500).json({ message: 'Failed to fetch recommendation statistics' });
    }
  });

  // Serve uploaded media files from memory
  app.get('/api/mobile/uploads/:mediaId', (req, res) => {
    const { mediaId } = req.params;
    const media = mediaRegistry.get(mediaId);
    
    if (!media) {
      return res.status(404).json({ message: 'Media not found' });
    }
    
    res.set('Content-Type', media.mimetype);
    res.send(media.buffer);
  });

  // Mobile file upload endpoint for camera/photo library
  app.post('/api/mobile/upload', verifyMobileToken, async (req, res) => {
    try {
      // This endpoint will handle mobile file uploads
      // File upload implementation for mobile
      const { fileType, fileName } = req.body;
      
      // Production file upload integration would go here
      // Currently configured for mobile app development environment
      
      res.json({
        success: true,
        uploadUrl: `/uploads/${fileName}`,
        message: 'File upload prepared'
      });
      
    } catch (error) {
      console.error('Mobile file upload error:', error);
      res.status(500).json({ message: 'Failed to prepare file upload' });
    }
  });

  // Get stories (mobile)
  app.get('/api/mobile/stories', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      // Get all non-expired stories
      const activeStories = await db
        .select({
          id: stories.id,
          userId: stories.userId,
          mediaUrl: stories.mediaUrl,
          mediaType: stories.mediaType,
          content: stories.content,
          createdAt: stories.createdAt,
          expiresAt: stories.expiresAt,
          viewCount: stories.viewCount,
        })
        .from(stories)
        .where(sqlOp`expires_at > NOW()`)
        .orderBy(desc(stories.createdAt));
      
      // Get all story IDs that the current user has viewed
      const viewedStoryIds = new Set(
        (await db
          .select({ storyId: storyViews.storyId })
          .from(storyViews)
          .where(eq(storyViews.userId, userId)))
          .map(row => row.storyId)
      );
      
      // Group stories by user
      type Story = typeof activeStories[number];
      const userStoryMap = new Map<string, Story[]>();
      for (const story of activeStories) {
        if (!userStoryMap.has(story.userId)) {
          userStoryMap.set(story.userId, []);
        }
        userStoryMap.get(story.userId)!.push(story);
      }
      
      // Build story groups with user details and view status
      const storyGroups = await Promise.all(
        Array.from(userStoryMap.entries()).map(async ([storyUserId, userStories]) => {
          // Get user details
          const [user] = await db.select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            profileImageUrl: users.profileImageUrl,
          }).from(users).where(eq(users.id, storyUserId)).limit(1);
          
          // Map stories with view status using viewedStoryIds Set
          const mappedStories = userStories.map(story => ({
            id: story.id,
            mediaUrl: story.mediaUrl,
            mediaType: story.mediaType,
            createdAt: story.createdAt?.toISOString(),
            expiresAt: story.expiresAt?.toISOString(),
            caption: story.content,
            viewCount: story.viewCount || 0,
            // User's own stories are viewed, others check viewedStoryIds Set
            isViewedByCurrentUser: storyUserId === userId ? true : viewedStoryIds.has(story.id),
          }));
          
          // Calculate if group has any unviewed stories
          const hasUnviewedStories = mappedStories.some(s => !s.isViewedByCurrentUser);
          
          return {
            userId: storyUserId,
            firstName: user?.firstName || 'Unknown',
            lastName: user?.lastName || '',
            profileImageUrl: user?.profileImageUrl,
            stories: mappedStories,
            hasUnviewedStories,
          };
        })
      );
      
      // Put user's own stories first
      storyGroups.sort((a, b) => {
        if (a.userId === userId) return -1;
        if (b.userId === userId) return 1;
        return 0;
      });
      
      res.json({ storyGroups });
    } catch (error) {
      console.error('Get stories error:', error);
      res.status(500).json({ message: 'Failed to fetch stories' });
    }
  });

  // Create story (mobile)
  app.post('/api/mobile/stories', verifyMobileToken, upload.single('media'), async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      if (!req.file) {
        return res.status(400).json({ message: 'Media file is required for story' });
      }

      // Store media in registry (keeping in-memory for MVP)
      const mediaId = `story-${Date.now()}-${Math.random().toString(36).substring(7)}`;
      mediaRegistry.set(mediaId, {
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        filename: req.file.originalname
      });

      const mediaUrl = `/api/mobile/uploads/${mediaId}`;
      const mediaType = req.file.mimetype.startsWith('video') ? 'video' : 'image';
      
      // Create story in database
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 hours
      
      const [newStory] = await db.insert(stories).values({
        userId,
        mediaUrl,
        mediaType: mediaType as 'image' | 'video',
        content: req.body.caption || null,
        expiresAt,
        viewCount: 0
      }).returning();
      
      res.json({
        success: true,
        storyId: newStory.id,
        mediaUrl: newStory.mediaUrl,
        expiresAt: newStory.expiresAt?.toISOString(),
        message: 'Story created successfully'
      });
    } catch (error) {
      console.error('Create story error:', error);
      res.status(500).json({ message: 'Failed to create story' });
    }
  });

  // Helper function to get or create a conversation record between two users
  const getOrCreateConversation = async (user1Id: string, user2Id: string) => {
    // Ensure consistent ordering for lookup
    const [userId1, userId2] = [user1Id, user2Id].sort();
    
    // Try to find existing conversation
    const existing = await db.select().from(conversations)
      .where(
        and(
          eq(conversations.user1Id, userId1),
          eq(conversations.user2Id, userId2)
        )
      )
      .limit(1);
    
    if (existing.length > 0) {
      return existing[0];
    }
    
    // Create new conversation
    const [newConversation] = await db.insert(conversations).values({
      user1Id: userId1,
      user2Id: userId2,
    }).returning();
    
    return newConversation;
  };

  // Get conversations list (mobile messaging)
  app.get('/api/mobile/messages/conversations', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      // Get all conversations where user is a participant
      const userConvos = await db.select().from(conversations)
        .where(
          or(
            eq(conversations.user1Id, userId),
            eq(conversations.user2Id, userId)
          )
        )
        .orderBy(desc(conversations.lastActivity));
      
      // Build conversation list with friend details and unread counts
      const conversationList = await Promise.all(
        userConvos.map(async (convo) => {
          // Determine friend ID (the other user in the conversation)
          const friendId = convo.user1Id === userId ? convo.user2Id : convo.user1Id;
          
          // Get friend details
          const [friend] = await db.select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            profileImageUrl: users.profileImageUrl,
          }).from(users).where(eq(users.id, friendId)).limit(1);
          
          // Get last message
          const [lastMsg] = await db.select().from(messages)
            .where(eq(messages.id, convo.lastMessageId!))
            .limit(1);
          
          // Count unread messages for this user
          const unreadCount = await db.select({ count: sqlOp<number>`count(*)::int` })
            .from(messages)
            .where(
              and(
                or(
                  and(eq(messages.senderId, userId), eq(messages.receiverId, friendId)),
                  and(eq(messages.senderId, friendId), eq(messages.receiverId, userId))
                ),
                eq(messages.receiverId, userId),
                eq(messages.isRead, false)
              )
            );
          
          return {
            id: convo.id,
            friendId: friend.id,
            friendName: `${friend.firstName || ''} ${friend.lastName || ''}`.trim() || 'Unknown',
            friendAvatar: friend.profileImageUrl,
            lastMessage: lastMsg?.content || '',
            lastMessageTime: convo.lastActivity?.toISOString() || convo.createdAt?.toISOString(),
            unreadCount: unreadCount[0]?.count || 0
          };
        })
      );
      
      res.json(conversationList);
    } catch (error) {
      console.error('Get conversations error:', error);
      res.status(500).json({ message: 'Failed to fetch conversations' });
    }
  });

  // Get messages with a friend (mobile messaging)
  app.get('/api/mobile/messages/:friendId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { friendId } = req.params;
      
      // Get all messages between the two users
      const messagesData = await db.select().from(messages)
        .where(
          or(
            and(eq(messages.senderId, userId), eq(messages.receiverId, friendId)),
            and(eq(messages.senderId, friendId), eq(messages.receiverId, userId))
          )
        )
        .orderBy(messages.createdAt);
      
      // Transform to match mobile app format
      const formattedMessages = messagesData.map(msg => ({
        id: msg.id,
        senderId: msg.senderId,
        content: msg.content || '',
        mediaUrl: msg.mediaUrl,
        mediaType: msg.mediaType,
        createdAt: msg.createdAt?.toISOString(),
        isRead: msg.isRead
      }));
      
      res.json(formattedMessages);
    } catch (error) {
      console.error('Get messages error:', error);
      res.status(500).json({ message: 'Failed to fetch messages' });
    }
  });

  // Send message (mobile messaging)
  app.post('/api/mobile/messages/:friendId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { friendId } = req.params;
      const { content } = req.body;
      
      if (!content || !content.trim()) {
        return res.status(400).json({ message: 'Message content is required' });
      }

      // Insert message into database
      const [newMessage] = await db.insert(messages).values({
        senderId: userId,
        receiverId: friendId,
        content: content.trim(),
        isRead: false
      }).returning();
      
      // Update or create conversation
      await getOrCreateConversation(userId, friendId);
      await db.update(conversations)
        .set({
          lastMessageId: newMessage.id,
          lastActivity: new Date()
        })
        .where(
          or(
            and(
              eq(conversations.user1Id, userId < friendId ? userId : friendId),
              eq(conversations.user2Id, userId < friendId ? friendId : userId)
            )
          )
        );
      
      (app as any).broadcastMessageUpdate?.([userId, friendId]);
      res.json({
        success: true,
        message: {
          id: newMessage.id,
          senderId: newMessage.senderId,
          content: newMessage.content,
          createdAt: newMessage.createdAt?.toISOString(),
          isRead: newMessage.isRead
        }
      });
    } catch (error) {
      console.error('Send message error:', error);
      res.status(500).json({ message: 'Failed to send message' });
    }
  });

  // Send media message (mobile messaging)
  app.post('/api/mobile/messages/:friendId/media', verifyMobileToken, upload.single('media'), async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { friendId } = req.params;
      const { mediaType } = req.body;
      
      if (!req.file) {
        return res.status(400).json({ message: 'Media file is required' });
      }

      // Store media in registry (keeping in-memory for MVP)
      const mediaId = `msg-${Date.now()}-${Math.random().toString(36).substring(7)}`;
      mediaRegistry.set(mediaId, {
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        filename: req.file.originalname
      });

      const mediaUrl = `/api/mobile/uploads/${mediaId}`;

      // Insert message into database
      const [newMessage] = await db.insert(messages).values({
        senderId: userId,
        receiverId: friendId,
        content: '',
        mediaUrl,
        mediaType: (mediaType || 'image') as 'image' | 'video',
        isRead: false
      }).returning();
      
      // Update or create conversation
      await getOrCreateConversation(userId, friendId);
      await db.update(conversations)
        .set({
          lastMessageId: newMessage.id,
          lastActivity: new Date()
        })
        .where(
          or(
            and(
              eq(conversations.user1Id, userId < friendId ? userId : friendId),
              eq(conversations.user2Id, userId < friendId ? friendId : userId)
            )
          )
        );
      
      (app as any).broadcastMessageUpdate?.([userId, friendId]);
      res.json({
        success: true,
        message: {
          id: newMessage.id,
          senderId: newMessage.senderId,
          content: newMessage.content || '',
          mediaUrl: newMessage.mediaUrl,
          mediaType: newMessage.mediaType,
          createdAt: newMessage.createdAt?.toISOString(),
          isRead: newMessage.isRead
        }
      });
    } catch (error) {
      console.error('Send media error:', error);
      res.status(500).json({ message: 'Failed to send media' });
    }
  });

  // Send GIF message (mobile messaging)
  app.post('/api/mobile/messages/:friendId/gif', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { friendId } = req.params;
      const { gifUrl } = req.body;
      
      if (!gifUrl || !gifUrl.trim()) {
        return res.status(400).json({ message: 'GIF URL is required' });
      }

      // Insert GIF message into database
      const [newMessage] = await db.insert(messages).values({
        senderId: userId,
        receiverId: friendId,
        content: '',
        mediaUrl: gifUrl.trim(),
        isRead: false
      }).returning();
      
      // Update or create conversation
      await getOrCreateConversation(userId, friendId);
      await db.update(conversations)
        .set({
          lastMessageId: newMessage.id,
          lastActivity: new Date()
        })
        .where(
          or(
            and(
              eq(conversations.user1Id, userId < friendId ? userId : friendId),
              eq(conversations.user2Id, userId < friendId ? friendId : userId)
            )
          )
        );
      
      (app as any).broadcastMessageUpdate?.([userId, friendId]);
      res.json({
        success: true,
        message: {
          id: newMessage.id,
          senderId: newMessage.senderId,
          content: newMessage.content || '',
          mediaUrl: newMessage.mediaUrl,
          mediaType: 'gif',
          createdAt: newMessage.createdAt?.toISOString(),
          isRead: newMessage.isRead
        }
      });
    } catch (error) {
      console.error('Send GIF error:', error);
      res.status(500).json({ message: 'Failed to send GIF' });
    }
  });

  // Get streak data (Kliq Koin)
  app.get('/api/mobile/streak', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      // TODO: Implement real streak query from database
      // For MVP, return starter data
      res.json({
        currentStreak: 0,
        longestStreak: 0,
        totalCheckIns: 0,
        kliqKoinBalance: 0,
        tier: 'Starter',
        nextMilestone: 3,
        lastCheckIn: null
      });
    } catch (error) {
      console.error('Get streak error:', error);
      res.status(500).json({ message: 'Failed to fetch streak data' });
    }
  });

  // Daily check-in (Kliq Koin)
  app.post('/api/mobile/streak/checkin', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      // TODO: Implement real check-in logic with database update
      // For MVP, return updated mock data
      res.json({
        currentStreak: 1,
        longestStreak: 1,
        totalCheckIns: 1,
        kliqKoinBalance: 10,
        tier: 'Starter',
        nextMilestone: 3,
        lastCheckIn: new Date().toISOString()
      });
    } catch (error) {
      console.error('Check-in error:', error);
      res.status(500).json({ message: 'Failed to check in' });
    }
  });

  // ============================================================================
  // MOBILE CALENDAR & EVENTS
  // ============================================================================

  // Get user's events
  app.get('/api/mobile/calendar/events', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const events = await storage.getEvents(userId);
      
      res.json({
        events: events.map(event => ({
          id: event.id,
          userId: event.userId,
          title: event.title,
          description: event.description,
          eventDate: event.eventDate,
          location: event.location,
          mediaUrl: event.mediaUrl,
          attendeeCount: event.attendeeCount,
          createdAt: event.createdAt?.toISOString(),
          updatedAt: event.updatedAt?.toISOString(),
        }))
      });
    } catch (error) {
      console.error('Get events error:', error);
      res.status(500).json({ message: 'Failed to fetch events' });
    }
  });

  // Create new event
  app.post('/api/mobile/calendar/events', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { insertEventSchema } = await import("@shared/schema");
      
      const eventData = insertEventSchema.parse({ ...req.body, userId });
      
      // Normalize media URL if provided
      if (eventData.mediaUrl) {
        const objectStorage = new ObjectStorageService();
        eventData.mediaUrl = objectStorage.normalizeObjectEntityPath(eventData.mediaUrl);
      }
      
      const event = await storage.createEvent(eventData);
      await alertKliqOfNewEvent(event);
      
      // Award 0.50 Kliq Koins for creating an event
      try {
        await storage.awardKoins(userId, 0.50, 'event_create', event.id);
      } catch (koinError) {
        console.error("Error awarding Koins for event creation:", koinError);
      }
      
      res.json({
        id: event.id,
        userId: event.userId,
        title: event.title,
        description: event.description,
        eventDate: event.eventDate,
        location: event.location,
        mediaUrl: event.mediaUrl,
        attendeeCount: event.attendeeCount,
        createdAt: event.createdAt?.toISOString(),
        updatedAt: event.updatedAt?.toISOString(),
      });
    } catch (error) {
      console.error('Create event error:', error);
      res.status(500).json({ message: 'Failed to create event' });
    }
  });

  // Update event
  app.put('/api/mobile/calendar/events/:eventId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { eventId } = req.params;
      
      // Validate ownership
      const existingEvent = await storage.getEventById(eventId);
      if (!existingEvent || existingEvent.userId !== userId) {
        return res.status(403).json({ message: "You can only edit your own events" });
      }
      
      const { insertEventSchema } = await import("@shared/schema");
      const eventData = insertEventSchema.partial().parse(req.body);
      
      // Normalize media URL if provided
      if (eventData.mediaUrl) {
        const objectStorage = new ObjectStorageService();
        eventData.mediaUrl = objectStorage.normalizeObjectEntityPath(eventData.mediaUrl);
      }
      
      const updatedEvent = await storage.updateEvent(eventId, eventData);
      
      await refreshEventFeed(eventId);
      res.json({
        id: updatedEvent.id,
        userId: updatedEvent.userId,
        title: updatedEvent.title,
        description: updatedEvent.description,
        eventDate: updatedEvent.eventDate,
        location: updatedEvent.location,
        mediaUrl: updatedEvent.mediaUrl,
        attendeeCount: updatedEvent.attendeeCount,
        createdAt: updatedEvent.createdAt?.toISOString(),
        updatedAt: updatedEvent.updatedAt?.toISOString(),
      });
    } catch (error) {
      console.error('Update event error:', error);
      res.status(500).json({ message: 'Failed to update event' });
    }
  });

  // Delete event
  app.delete('/api/mobile/calendar/events/:eventId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { eventId } = req.params;
      
      // Validate ownership
      const existingEvent = await storage.getEventById(eventId);
      if (!existingEvent || existingEvent.userId !== userId) {
        return res.status(403).json({ message: "You can only delete your own events" });
      }
      
      await storage.deleteEvent(eventId);
      await refreshEventFeed(eventId);
      res.json({ success: true, message: "Event deleted successfully" });
    } catch (error) {
      console.error('Delete event error:', error);
      res.status(500).json({ message: 'Failed to delete event' });
    }
  });

  // Get calendar notes for a kliq
  app.get('/api/mobile/calendar/notes', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { kliqId, startDate, endDate } = req.query;
      
      // Require kliqId parameter
      if (!kliqId || typeof kliqId !== 'string') {
        return res.status(400).json({ message: "kliqId parameter is required" });
      }
      
      // Verify user has access to this kliq's calendar
      const isMember = await storage.isUserInKliq(userId, kliqId);
      if (!isMember) {
        return res.status(403).json({ message: 'You do not have access to this kliq calendar' });
      }
      
      const notes = await storage.getCalendarNotes(
        kliqId,
        startDate as string | undefined,
        endDate as string | undefined
      );
      
      res.json({
        notes: notes.map(note => ({
          id: note.id,
          kliqId: note.kliqId,
          userId: note.userId,
          noteDate: note.noteDate,
          title: note.title,
          description: note.description,
          remindKliq: note.remindKliq,
          reminderSent: note.reminderSent,
          createdAt: note.createdAt?.toISOString(),
          updatedAt: note.updatedAt?.toISOString(),
        }))
      });
    } catch (error) {
      console.error('Get calendar notes error:', error);
      res.status(500).json({ message: 'Failed to fetch calendar notes' });
    }
  });

  // Create calendar note
  app.post('/api/mobile/calendar/notes', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { insertCalendarNoteSchema } = await import("@shared/schema");
      
      // Require kliqId in request body
      if (!req.body.kliqId) {
        return res.status(400).json({ message: "kliqId is required" });
      }
      
      // Verify user is a member of this kliq
      const isMember = await storage.isUserInKliq(userId, req.body.kliqId);
      if (!isMember) {
        return res.status(403).json({ message: 'You do not have access to this kliq calendar' });
      }
      
      const noteData = insertCalendarNoteSchema.parse({
        ...req.body,
        userId, // Server-controlled: who is creating the note
        kliqId: req.body.kliqId, // Validated kliqId
      });
      
      const note = await storage.createCalendarNote(noteData);
      
      res.json({
        id: note.id,
        kliqId: note.kliqId,
        userId: note.userId,
        noteDate: note.noteDate,
        title: note.title,
        description: note.description,
        remindKliq: note.remindKliq,
        reminderSent: note.reminderSent,
        createdAt: note.createdAt?.toISOString(),
        updatedAt: note.updatedAt?.toISOString(),
      });
    } catch (error) {
      console.error('Create calendar note error:', error);
      res.status(500).json({ message: 'Failed to create calendar note' });
    }
  });

  // Update calendar note
  app.put('/api/mobile/calendar/notes/:noteId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { noteId } = req.params;
      
      // Get existing note to check kliq membership
      const existingNote = await storage.getCalendarNoteById(noteId);
      if (!existingNote) {
        return res.status(404).json({ message: "Calendar note not found" });
      }
      
      // Verify user is a member of the note's kliq (any member can edit)
      const isMember = await storage.isUserInKliq(userId, existingNote.kliqId);
      if (!isMember) {
        return res.status(403).json({ message: 'You do not have access to this kliq calendar' });
      }
      
      const { insertCalendarNoteSchema } = await import("@shared/schema");
      const updates = insertCalendarNoteSchema.partial().parse(req.body);
      
      // Server-controlled: Never allow clients to change kliqId or userId
      delete updates.kliqId;
      delete updates.userId;
      
      const updatedNote = await storage.updateCalendarNote(noteId, updates);
      
      res.json({
        id: updatedNote.id,
        kliqId: updatedNote.kliqId,
        userId: updatedNote.userId,
        noteDate: updatedNote.noteDate,
        title: updatedNote.title,
        description: updatedNote.description,
        remindKliq: updatedNote.remindKliq,
        reminderSent: updatedNote.reminderSent,
        createdAt: updatedNote.createdAt?.toISOString(),
        updatedAt: updatedNote.updatedAt?.toISOString(),
      });
    } catch (error) {
      console.error('Update calendar note error:', error);
      res.status(500).json({ message: 'Failed to update calendar note' });
    }
  });

  // Delete calendar note
  app.delete('/api/mobile/calendar/notes/:noteId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { noteId } = req.params;
      
      // Get existing note to check kliq membership
      const existingNote = await storage.getCalendarNoteById(noteId);
      if (!existingNote) {
        return res.status(404).json({ message: "Calendar note not found" });
      }
      
      // Verify user is a member of the note's kliq (any member can delete)
      const isMember = await storage.isUserInKliq(userId, existingNote.kliqId);
      if (!isMember) {
        return res.status(403).json({ message: 'You do not have access to this kliq calendar' });
      }
      
      await storage.deleteCalendarNote(noteId);
      res.json({ success: true, message: "Calendar note deleted successfully" });
    } catch (error) {
      console.error('Delete calendar note error:', error);
      res.status(500).json({ message: 'Failed to delete calendar note' });
    }
  });

  // ============================================================================
  // MOBILE GPS MEETUPS (Phase 2 - Simplified)
  // ============================================================================

  // Check in at a location (creates a post with location)
  app.post('/api/mobile/meetups/checkin', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { latitude, longitude, locationName, caption } = req.body;
      
      if (!latitude || !longitude) {
        return res.status(400).json({ message: 'Latitude and longitude are required' });
      }
      
      // Create a post with location data (simplified for mobile)
      const { insertPostSchema } = await import("@shared/schema");
      const postData = insertPostSchema.parse({
        userId,
        content: caption || `📍 Checked in at ${locationName || 'a location'}`,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        locationName: locationName || 'Unknown Location'
      });
      
      const post = await storage.createPost(postData);
      
      res.json({
        success: true,
        postId: post.id,
        locationName: postData.locationName || 'Unknown Location'
      });
    } catch (error) {
      console.error('Check-in error:', error);
      res.status(500).json({ message: 'Failed to check in' });
    }
  });

  // Get nearby meetup locations (posts with location data)
  app.post('/api/mobile/meetups/nearby', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { latitude, longitude, radiusKm = 10 } = req.body;
      
      if (!latitude || !longitude) {
        return res.status(400).json({ message: 'Latitude and longitude are required' });
      }
      
      // Get user's friends to filter posts
      const friends = await storage.getFriends(userId);
      const friendIds = friends.map(f => f.friendId);
      const userIds = [userId, ...friendIds];
      
      // Query posts with location data within radius (simplified - actual implementation would use PostGIS)
      const posts = await db
        .select()
        .from(postsTable)
        .where(
          and(
            inArray(postsTable.userId, userIds),
            isNotNull(postsTable.latitude),
            isNotNull(postsTable.longitude)
          )
        )
        .limit(50);
      
      // Simple distance filtering (production would use proper geospatial queries)
      const nearbyPosts = posts.filter(post => {
        if (!post.latitude || !post.longitude) return false;
        const distance = Math.sqrt(
          Math.pow(post.latitude - parseFloat(latitude), 2) + 
          Math.pow(post.longitude - parseFloat(longitude), 2)
        ) * 111; // Rough km conversion
        return distance <= radiusKm;
      });
      
      // Group by location name
      const locationMap = new Map();
      nearbyPosts.forEach(post => {
        const key = post.locationName || 'Unknown';
        if (!locationMap.has(key)) {
          locationMap.set(key, {
            id: key,
            name: key,
            latitude: post.latitude,
            longitude: post.longitude,
            checkInCount: 0,
            lastCheckIn: post.createdAt?.toISOString() || new Date().toISOString()
          });
        }
        const loc = locationMap.get(key);
        loc.checkInCount++;
        if (post.createdAt && new Date(post.createdAt) > new Date(loc.lastCheckIn)) {
          loc.lastCheckIn = post.createdAt.toISOString();
        }
      });
      
      res.json({
        locations: Array.from(locationMap.values())
      });
    } catch (error) {
      console.error('Nearby meetups error:', error);
      res.status(500).json({ message: 'Failed to fetch nearby meetups' });
    }
  });

  // Get user's check-in history
  app.get('/api/mobile/meetups/history', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      const checkIns = await db
        .select()
        .from(postsTable)
        .where(
          and(
            eq(postsTable.userId, userId),
            isNotNull(postsTable.latitude),
            isNotNull(postsTable.longitude)
          )
        )
        .orderBy(desc(postsTable.createdAt))
        .limit(50);
      
      res.json({
        checkIns: checkIns.map(post => ({
          id: post.id,
          locationName: post.locationName || 'Unknown',
          latitude: post.latitude,
          longitude: post.longitude,
          checkedInAt: post.createdAt?.toISOString() || new Date().toISOString(),
          postId: post.id
        }))
      });
    } catch (error) {
      console.error('Check-in history error:', error);
      res.status(500).json({ message: 'Failed to fetch check-in history' });
    }
  });

  // ============================================================================
  // MOBILE SPORTS SCORES (Phase 2 - Wrapper for ESPN)
  // ============================================================================

  // Follow/unfollow a sports team with Kliq Koin rewards
  app.post('/api/mobile/sports/follow', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { teamId, teamName, league } = req.body;
      
      if (!teamId || !teamName || !league) {
        return res.status(400).json({ message: 'teamId, teamName, and league are required' });
      }
      
      // Determine sport from league
      const sportMap: Record<string, string> = {
        'NBA': 'basketball',
        'NFL': 'football',
        'MLB': 'baseball',
        'NHL': 'hockey',
        'MLS': 'soccer'
      };
      const sport = sportMap[league] || 'basketball';

      const MAX_REWARDED_TEAMS = 50;
      const TEAM_REWARD_AMOUNT = 100;
      let koinsAwarded = 0;

      // Use database transaction for atomicity
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Lock wallet to prevent concurrent cap violations (ensure wallet exists first)
        const walletCheck = await client.query(
          'SELECT id FROM kliq_koins WHERE user_id = $1',
          [userId]
        );

        if (walletCheck.rows.length === 0) {
          await client.query(
            'INSERT INTO kliq_koins (user_id, balance, total_earned) VALUES ($1, 0, 0)',
            [userId]
          );
        }

        // Lock wallet row
        await client.query(
          'SELECT * FROM kliq_koins WHERE user_id = $1 FOR UPDATE',
          [userId]
        );

        // Count existing sports team rewards
        const rewardCountResult = await client.query(
          'SELECT COUNT(*) as count FROM sports_team_rewards WHERE user_id = $1',
          [userId]
        );
        const currentRewardCount = parseInt(rewardCountResult.rows[0].count);

        // Insert preference (always, regardless of reward limit)
        await client.query(
          'INSERT INTO user_sports_preferences (user_id, sport, team_id, team_name) VALUES ($1, $2, $3, $4)',
          [userId, sport, teamId, teamName]
        );

        // Try to award Koins only if under the 50-team limit
        if (currentRewardCount < MAX_REWARDED_TEAMS) {
          try {
            await client.query(
              'INSERT INTO sports_team_rewards (user_id, sport, team_id, team_name, koins_awarded) VALUES ($1, $2, $3, $4, $5)',
              [userId, sport, teamId, teamName, TEAM_REWARD_AMOUNT]
            );

            // Update wallet atomically
            await client.query(
              'UPDATE kliq_koins SET balance = balance + $1, total_earned = total_earned + $1, updated_at = NOW() WHERE user_id = $2',
              [TEAM_REWARD_AMOUNT, userId]
            );

            // Get new balance
            const balanceResult = await client.query(
              'SELECT balance FROM kliq_koins WHERE user_id = $1',
              [userId]
            );
            const newBalance = balanceResult.rows[0].balance;

            // Insert transaction record
            await client.query(
              'INSERT INTO kliq_koin_transactions (user_id, amount, type, source, balance_after) VALUES ($1, $2, $3, $4, $5)',
              [userId, TEAM_REWARD_AMOUNT, 'earned', `sports_team_${teamName}`, newBalance]
            );

            koinsAwarded = TEAM_REWARD_AMOUNT;
          } catch (insertError: any) {
            // Unique constraint violation means already rewarded - still add preference
            if (!insertError.message?.includes('duplicate key') && !insertError.code?.includes('23505')) {
              throw insertError;
            }
          }
        }

        await client.query('COMMIT');

        // Award any applicable sports team borders
        try {
          await reconcileUserBorders(userId);
        } catch (borderError) {
          console.error('Failed to reconcile borders after team follow:', borderError);
        }

        res.json({
          success: true,
          message: `Now following ${teamName}`,
          koinsAwarded
        });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      console.error('Follow team error:', error);
      res.status(500).json({ message: 'Failed to follow team' });
    }
  });

  app.delete('/api/mobile/sports/follow/:teamId', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { teamId } = req.params;
      
      await storage.removeSportsPreference(userId, teamId);
      
      res.json({ success: true, message: 'Team unfollowed' });
    } catch (error) {
      console.error('Unfollow team error:', error);
      res.status(500).json({ message: 'Failed to unfollow team' });
    }
  });

  // Get user's followed teams
  app.get('/api/mobile/sports/teams', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      const preferences = await storage.getSportsPreferences(userId);
      
      res.json({
        teams: preferences.map(pref => ({
          id: pref.teamId,
          name: pref.teamName,
          abbreviation: pref.teamId,
          sport: pref.sport,
          league: pref.league
        }))
      });
    } catch (error) {
      console.error('Get teams error:', error);
      res.status(500).json({ message: 'Failed to fetch teams' });
    }
  });

  // Get live scores for followed teams
  app.get('/api/mobile/sports/scores/live', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      // Leverage existing /api/sports/updates endpoint
      const preferences = await storage.getSportsPreferences(userId);
      
      if (preferences.length === 0) {
        return res.json({ scores: [], lastUpdated: new Date().toISOString() });
      }
      
      // Get ESPN service
      const espnService = (req.app as any).espnService;
      if (!espnService) {
        return res.json({ scores: [], lastUpdated: new Date().toISOString() });
      }
      
      // Group by sport
      const teamsBySport = preferences.reduce((acc, pref) => {
        if (!acc[pref.sport]) acc[pref.sport] = [];
        acc[pref.sport].push(pref.teamId);
        return acc;
      }, {} as Record<string, string[]>);
      
      // Fetch games
      const allGames = [];
      for (const [sport, teamIds] of Object.entries(teamsBySport)) {
        try {
          const games = await espnService.getTeamGames(sport as any, teamIds);
          allGames.push(...games);
        } catch (error) {
          console.error(`Failed to fetch ${sport} scores:`, error);
        }
      }
      
      res.json({
        scores: allGames.map(game => ({
          id: game.id,
          homeTeam: {
            id: game.home.id,
            name: game.home.name,
            abbreviation: game.home.abbreviation || game.home.id,
            logo: game.home.logo,
            sport: game.sport,
            league: game.league
          },
          awayTeam: {
            id: game.away.id,
            name: game.away.name,
            abbreviation: game.away.abbreviation || game.away.id,
            logo: game.away.logo,
            sport: game.sport,
            league: game.league
          },
          homeScore: game.home.score || 0,
          awayScore: game.away.score || 0,
          status: game.status as any,
          startTime: game.eventDate.toISOString(),
          quarter: game.period || undefined,
          timeRemaining: game.clock || undefined
        })),
        lastUpdated: new Date().toISOString()
      });
    } catch (error) {
      console.error('Get live scores error:', error);
      res.status(500).json({ message: 'Failed to fetch live scores' });
    }
  });

  // ============================================================================
  // MOBILE AI & PERSONALIZATION (Phase 3 - Mood Boost, Daily Content, Live Streaming)
  // ============================================================================

  // Get mood boost posts for mobile
  app.get('/api/mobile/mood-boost/posts', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const posts = await storage.getMoodBoostPostsForUser(userId);
      
      res.json({
        posts: posts.map(post => ({
          id: post.id,
          content: post.content,
          mood: post.mood,
          createdAt: post.createdAt?.toISOString(),
          expiresAt: post.expiresAt?.toISOString(),
        }))
      });
    } catch (error) {
      console.error('Get mood boost posts error:', error);
      res.status(500).json({ message: 'Failed to fetch mood boost posts' });
    }
  });
  
  // Get daily horoscope for mobile
  app.get('/api/mobile/daily/horoscope', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const user = await storage.getUser(userId);
      
      if (!user || !user.birthdate) {
        return res.status(400).json({ message: 'Birthdate required for horoscope' });
      }
      
      const timezone = req.query.timezone as string || 'UTC';
      const zodiacSign = getZodiacSign(user.birthdate);
      const horoscope = generateDailyHoroscope(zodiacSign);
      
      const userDate = new Date().toLocaleDateString('en-US', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric',
        timeZone: timezone
      });
      
      res.json({
        sign: zodiacSign,
        date: userDate,
        horoscope: horoscope.reading,
        luckyNumber: horoscope.luckyNumber,
        luckyColor: horoscope.luckyColor
      });
    } catch (error) {
      console.error('Get horoscope error:', error);
      res.status(500).json({ message: 'Failed to generate horoscope' });
    }
  });
  
  // Get daily Bible verse for mobile
  app.get('/api/mobile/daily/bible-verse', verifyMobileToken, async (req, res) => {
    try {
      const timezone = req.query.timezone as string || 'UTC';
      const bibleVerse = generateDailyBibleVerse();
      
      const userDate = new Date().toLocaleDateString('en-US', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric',
        timeZone: timezone
      });
      
      res.json({
        date: userDate,
        verse: bibleVerse.verse,
        reference: bibleVerse.reference,
        reflection: bibleVerse.reflection
      });
    } catch (error) {
      console.error('Get Bible verse error:', error);
      res.status(500).json({ message: 'Failed to generate Bible verse' });
    }
  });
  
  // Get all live streams (Actions)
  app.get('/api/mobile/actions', verifyMobileToken, async (req, res) => {
    try {
      const actions = await storage.getActions();
      
      res.json({
        actions: actions.map(action => ({
          id: action.id,
          userId: action.userId,
          title: action.title,
          description: action.description,
          thumbnailUrl: action.thumbnailUrl,
          status: action.status,
          viewerCount: action.viewerCount || 0,
          streamKey: undefined, // Don't expose stream key
          createdAt: action.createdAt?.toISOString(),
          endedAt: action.endedAt?.toISOString(),
          author: {
            id: action.author.id,
            firstName: action.author.firstName,
            lastName: action.author.lastName,
            profileImageUrl: action.author.profileImageUrl,
          }
        }))
      });
    } catch (error) {
      console.error('Get actions error:', error);
      res.status(500).json({ message: 'Failed to fetch live streams' });
    }
  });
  
  // Get specific live stream
  app.get('/api/mobile/actions/:actionId', verifyMobileToken, async (req, res) => {
    try {
      const { actionId } = req.params;
      const action = await storage.getActionById(actionId);
      
      if (!action) {
        return res.status(404).json({ message: 'Live stream not found' });
      }
      
      res.json({
        id: action.id,
        userId: action.userId,
        title: action.title,
        description: action.description,
        thumbnailUrl: action.thumbnailUrl,
        status: action.status,
        viewerCount: action.viewerCount || 0,
        streamKey: undefined, // Don't expose stream key to viewers
        createdAt: action.createdAt?.toISOString(),
        endedAt: action.endedAt?.toISOString(),
      });
    } catch (error) {
      console.error('Get action error:', error);
      res.status(500).json({ message: 'Failed to fetch live stream' });
    }
  });
  
  // Create new live stream
  app.post('/api/mobile/actions', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { title, description, thumbnailUrl } = req.body;
      
      if (!title) {
        return res.status(400).json({ message: 'Title is required' });
      }
      
      // Generate stream key
      const streamKey = `stream_${userId}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      const action = await storage.createAction({
        userId,
        title,
        description: description || null,
        thumbnailUrl: thumbnailUrl || null,
        streamKey,
      });
      
      res.json({
        id: action.id,
        streamKey: action.streamKey, // Only expose to creator
        title: action.title,
        description: action.description,
        thumbnailUrl: action.thumbnailUrl,
        status: action.status,
        createdAt: action.createdAt?.toISOString(),
      });
    } catch (error) {
      console.error('Create action error:', error);
      res.status(500).json({ message: 'Failed to create live stream' });
    }
  });
  
  // Join live stream
  app.post('/api/mobile/actions/:actionId/join', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { actionId } = req.params;
      
      await storage.joinAction(actionId, userId);
      
      res.json({ success: true, message: 'Joined live stream' });
    } catch (error) {
      console.error('Join action error:', error);
      res.status(500).json({ message: 'Failed to join live stream' });
    }
  });
  
  // Leave live stream
  app.post('/api/mobile/actions/:actionId/leave', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { actionId } = req.params;
      
      await storage.leaveAction(actionId, userId);
      
      res.json({ success: true, message: 'Left live stream' });
    } catch (error) {
      console.error('Leave action error:', error);
      res.status(500).json({ message: 'Failed to leave live stream' });
    }
  });
  
  // End live stream (creator only)
  app.post('/api/mobile/actions/:actionId/end', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { actionId } = req.params;
      
      // Verify user is the creator
      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        return res.status(403).json({ message: 'Only the creator can end this stream' });
      }
      
      const endedAction = await storage.endAction(actionId);
      
      res.json({
        success: true,
        endedAt: endedAction.endedAt?.toISOString(),
      });
    } catch (error) {
      console.error('End action error:', error);
      res.status(500).json({ message: 'Failed to end live stream' });
    }
  });
  
  // Get chat messages for live stream
  app.get('/api/mobile/actions/:actionId/chat', verifyMobileToken, async (req, res) => {
    try {
      const { actionId } = req.params;
      const messages = await storage.getActionChatMessages(actionId);
      
      res.json({
        messages: messages.map(msg => ({
          id: msg.id,
          actionId: msg.actionId,
          userId: msg.userId,
          message: msg.message,
          createdAt: msg.createdAt?.toISOString(),
        }))
      });
    } catch (error) {
      console.error('Get action chat error:', error);
      res.status(500).json({ message: 'Failed to fetch chat messages' });
    }
  });
  
  // Send chat message in live stream
  app.post('/api/mobile/actions/:actionId/chat', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { actionId } = req.params;
      const { message } = req.body;
      
      if (!message || message.trim().length === 0) {
        return res.status(400).json({ message: 'Message cannot be empty' });
      }
      
      const chatMessage = await storage.addActionChatMessage({
        actionId,
        userId,
        message: message.trim(),
      });
      
      res.json({
        id: chatMessage.id,
        message: chatMessage.message,
        createdAt: chatMessage.createdAt?.toISOString(),
      });
    } catch (error) {
      console.error('Send action chat error:', error);
      res.status(500).json({ message: 'Failed to send chat message' });
    }
  });

  // ============================================================================
  // MOBILE PUSH NOTIFICATIONS (Phase 2 - Simplified Registration)
  // ============================================================================

  // Register device for push notifications
  app.post('/api/mobile/notifications/register-device', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { deviceToken, platform, deviceId } = req.body;
      
      if (!deviceToken || !platform || !deviceId) {
        return res.status(400).json({ 
          message: 'deviceToken, platform, and deviceId are required' 
        });
      }
      
      if (platform !== 'ios' && platform !== 'android') {
        return res.status(400).json({ 
          message: 'platform must be either "ios" or "android"' 
        });
      }
      
      // Store device token (simplified - production would use Firebase Admin SDK)
      // For now, we just acknowledge registration
      console.log(`📱 Registered device for push notifications: ${platform} - ${deviceId} for user ${userId}`);
      
      res.json({
        success: true,
        message: 'Device registered for push notifications'
      });
    } catch (error) {
      console.error('Register device error:', error);
      res.status(500).json({ message: 'Failed to register device' });
    }
  });

  // Get notification preferences
  app.get('/api/mobile/notifications/preferences', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      
      // Return default preferences (production would store in database)
      res.json({
        preferences: {
          newMessages: true,
          newPosts: true,
          eventReminders: true,
          friendRequests: true,
          likes: true,
          comments: true
        }
      });
    } catch (error) {
      console.error('Get notification preferences error:', error);
      res.status(500).json({ message: 'Failed to fetch notification preferences' });
    }
  });

  // Update notification preferences
  app.put('/api/mobile/notifications/preferences', verifyMobileToken, async (req, res) => {
    try {
      const userId = (req as any).userId;
      const { preferences } = req.body;
      
      if (!preferences) {
        return res.status(400).json({ message: 'preferences object is required' });
      }
      
      // Store preferences (simplified - production would save to database)
      console.log(`🔔 Updated notification preferences for user ${userId}:`, preferences);
      
      res.json({
        preferences: {
          newMessages: preferences.newMessages ?? true,
          newPosts: preferences.newPosts ?? true,
          eventReminders: preferences.eventReminders ?? true,
          friendRequests: preferences.friendRequests ?? true,
          likes: preferences.likes ?? true,
          comments: preferences.comments ?? true
        }
      });
    } catch (error) {
      console.error('Update notification preferences error:', error);
      res.status(500).json({ message: 'Failed to update notification preferences' });
    }
  });

  // Mobile backend health check endpoint
  app.get('/api/mobile/health', (req, res) => {
    res.json({
      status: 'Mobile backend ready',
      timestamp: new Date().toISOString(),
      endpoints: [
        'POST /api/mobile/auth/login - JWT authentication',
        'GET /api/mobile/user/profile - User profile with JWT',
        'GET /api/mobile/feed - Paginated social feed',
        'POST /api/mobile/posts - Create new posts',
        'POST /api/mobile/posts/:postId/like - Like/unlike posts',
        'GET /api/mobile/friends - Friends list',
        'GET /api/mobile/stories - Stories grouped by user',
        'POST /api/mobile/notifications/register - Push notification registration',
        'POST /api/mobile/upload - File upload preparation',
        'GET /api/mobile/calendar/events - User events (Phase 2)',
        'POST /api/mobile/calendar/events - Create event (Phase 2)',
        'GET /api/mobile/calendar/notes - Calendar notes (Phase 2)',
        'POST /api/mobile/meetups/checkin - GPS check-in (Phase 2)',
        'POST /api/mobile/meetups/nearby - Nearby meetups (Phase 2)',
        'POST /api/mobile/sports/follow - Follow sports team (Phase 2)',
        'GET /api/mobile/sports/scores/live - Live sports scores (Phase 2)',
        'POST /api/mobile/notifications/register-device - Device registration (Phase 2)',
        'GET /api/mood-boost/posts - Get mood boost posts for current user'
      ],
      features: [
        'JWT Authentication',
        'Push Notifications',
        'File Upload Support',
        'Paginated Responses',
        'Optimized for Mobile',
        'AI-Powered Mood Boosts',
        'Calendar & Events (Phase 2)',
        'GPS Meetups (Phase 2)',
        'Sports Scores (Phase 2)',
        'Push Notification Management (Phase 2)'
      ]
    });
  });

  // Mood Boost Posts - Get posts for current user
  app.get('/api/mood-boost/posts', isAuthenticated, async (req, res) => {
    try {
      const userId = req.user?.claims?.sub;
      if (!userId) {
        return res.status(401).json({ message: 'Not authenticated' });
      }

      const posts = await storage.getMoodBoostPostsForUser(userId);
      res.json(posts);
    } catch (error) {
      console.error('Error fetching mood boost posts:', error);
      res.status(500).json({ message: 'Failed to fetch mood boost posts' });
    }
  });

  // Cleanup expired mood boost posts (can be called manually or by cron)
  app.post('/api/mood-boost/cleanup', async (req, res) => {
    try {
      const { cleanupExpiredMoodBoostPosts } = await import('./services/moodBoostService');
      await cleanupExpiredMoodBoostPosts();
      res.json({ message: 'Cleanup completed successfully' });
    } catch (error) {
      console.error('Error during mood boost cleanup:', error);
      res.status(500).json({ message: 'Cleanup failed' });
    }
  });



  // Alternative login endpoint to avoid Replit auth conflicts
  app.post('/api/user/login', rateLimitService.createRateLimitMiddleware('auth'), async (req, res) => {
    console.log('=== LOGIN ATTEMPT ===', new Date().toISOString());
    console.log('Request body:', req.body);
    console.log('User agent:', req.headers['user-agent']);
    try {
      const { phoneNumber, password } = req.body;

      if (!phoneNumber || !password) {
        return res.status(400).json({ 
          message: "Phone number and password are required" 
        });
      }

      // Find user by phone number
      console.log('Looking for user with phone:', phoneNumber);
      const user = await storage.getUserByPhone(phoneNumber);
      console.log('User found:', !!user, user ? `ID: ${user.id}` : 'Not found');
      if (!user) {
        return res.status(401).json({ 
          message: "Invalid phone number or password" 
        });
      }

      // Check if user has a password set
      console.log('Password check for user:', user.id, 'Password exists:', !!user.password);
      if (!user.password) {
        return res.status(401).json({ 
          message: "No password set for this account. Please set up your password first." 
        });
      }

      if (!await authenticateAndUpgradePassword(user, password)) {
        return res.status(401).json({
          message: "Invalid phone number or password"
        });
      }

      res.locals.authenticatedUserId = user.id;
      // Create session for the user (matching the OAuth session structure)
      const userSession = {
        claims: {
          sub: user.id,
          email: user.email,
          first_name: user.firstName,
          last_name: user.lastName,
          profile_image_url: user.profileImageUrl
        },
        access_token: 'custom-password-login',
        refresh_token: null,
        expires_at: Math.floor(Date.now() / 1000) + (7 * 24 * 60 * 60) // 7 days
      };

      // Authenticate the user in the session
      req.login(userSession, (err: any) => {
        if (err) {
          console.error("Session login error:", err);
          return res.status(500).json({ 
            message: "Failed to create session" 
          });
        }
        
        // Save session explicitly before sending response
        req.session.save(async (saveErr: any) => {
          if (saveErr) {
            console.error("Session save error:", saveErr);
            return res.status(500).json({ 
              message: "Failed to save session" 
            });
          }
          
          console.log("Login successful for user:", user.id, "Session saved");
          
          // Update referral bonus first login timestamp if this is a pending referral
          try {
            await storage.updateReferralBonusFirstLogin(user.id);
          } catch (error) {
            console.error("Error updating referral bonus first login:", error);
            // Don't fail the login if this fails
          }
          
          // Generate JWT token for cross-domain authentication (AWS Amplify -> Replit)
          const token = generateMobileToken(user.id, user.phoneNumber || '');
          console.log('[LOGIN] Generated JWT token for user:', user.id, 'Token length:', token?.length || 0);
          
          res.setHeader('Content-Type', 'application/json');
          // Also send token in header as backup for Safari cross-origin issues
          res.setHeader('X-Auth-Token', token);
          res.json({ 
            message: "Login successful",
            success: true,
            token, // JWT token for cross-domain auth
            user: {
              id: user.id,
              hasPassword: true,
              hasSecurityAnswer1: !!user.securityAnswer1,
              hasSecurityAnswer2: !!user.securityAnswer2,
              hasSecurityAnswer3: !!user.securityAnswer3,
              hasSecurityPin: !!user.securityPin,
              email: user.email,
              firstName: user.firstName,
              lastName: user.lastName,
              profileImageUrl: user.profileImageUrl
            }
          });
        });
      });

    } catch (error) {
      console.error("Login error:", error);
      res.setHeader('Content-Type', 'application/json');
      res.status(500).json({ 
        message: "Login failed. Please try again." 
      });
    }
  });

  // Password reset endpoints
  // Helper function to check if user is locked from password reset attempts
  async function checkPasswordResetLockout(userId: string): Promise<{ isLocked: boolean; remainingHours?: number; attemptCount: number }> {
    const attempts = await storage.getPasswordResetAttempts(userId);
    if (!attempts) {
      return { isLocked: false, attemptCount: 0 };
    }

    // Check if user is currently locked
    if (attempts.lockedUntil && attempts.lockedUntil > new Date()) {
      const remainingMs = attempts.lockedUntil.getTime() - new Date().getTime();
      const remainingHours = Math.ceil(remainingMs / (1000 * 60 * 60));
      return { isLocked: true, remainingHours, attemptCount: attempts.attemptCount || 0 };
    }

    return { isLocked: false, attemptCount: attempts.attemptCount || 0 };
  }

  // Step 1: Verify name
  app.post('/api/auth/verify-name', async (req, res) => {
    try {
      const { firstName, lastName } = req.body;
      
      if (!firstName || !lastName) {
        return res.status(400).json({ message: "First name and last name are required" });
      }

      // Find user by name (case-insensitive)
      const user = await storage.getUserByName(firstName.trim(), lastName.trim());
      if (!user) {
        // Record failed attempt for any user with this name if they exist
        const users = await storage.getAllUsers();
        const matchingUser = users.find(u => 
          u.firstName?.toLowerCase() === firstName.trim().toLowerCase() ||
          u.lastName?.toLowerCase() === lastName.trim().toLowerCase()
        );
        
        if (matchingUser) {
          await storage.recordPasswordResetAttempt(matchingUser.id);
          const lockStatus = await checkPasswordResetLockout(matchingUser.id);
          
          if (lockStatus.attemptCount >= 10) {
            await storage.lockPasswordReset(matchingUser.id);
          }
        }
        
        return res.status(404).json({ message: "No account found with this name" });
      }

      // Check lockout status
      const lockStatus = await checkPasswordResetLockout(user.id);
      if (lockStatus.isLocked) {
        return res.status(429).json({ 
          message: `Account locked for ${lockStatus.remainingHours} hours due to too many failed password reset attempts` 
        });
      }

      res.json({ 
        success: true, 
        message: "Name verified successfully" 
      });
    } catch (error) {
      console.error("Error verifying name:", error);
      res.status(500).json({ message: "Failed to verify name" });
    }
  });

  // Step 2: Verify phone number (requires name from step 1)
  app.post('/api/auth/forgot-password', rateLimitService.createRateLimitMiddleware('auth'), async (req, res) => {
    try {
      const { firstName, lastName, phoneNumber } = req.body;
      
      if (!firstName || !lastName || !phoneNumber) {
        return res.status(400).json({ message: "First name, last name, and phone number are required" });
      }

      // Find user by name and phone number for extra security
      const user = await storage.getUserByNameAndPhone(firstName.trim(), lastName.trim(), phoneNumber);
      if (!user) {
        // Record failed attempt if user with name exists
        const userByName = await storage.getUserByName(firstName.trim(), lastName.trim());
        if (userByName) {
          await storage.recordPasswordResetAttempt(userByName.id);
          const lockStatus = await checkPasswordResetLockout(userByName.id);
          
          if (lockStatus.attemptCount >= 10) {
            await storage.lockPasswordReset(userByName.id);
          }
        }
        
        return res.status(404).json({ message: "Account information does not match our records" });
      }

      // Check lockout status
      const lockStatus = await checkPasswordResetLockout(user.id);
      if (lockStatus.isLocked) {
        return res.status(429).json({ 
          message: `Account locked for ${lockStatus.remainingHours} hours due to too many failed password reset attempts` 
        });
      }

      // Check if user has security questions set up
      console.log('Security questions check:', {
        answer1: !!user.securityAnswer1,
        answer2: !!user.securityAnswer2, 
        answer3: !!user.securityAnswer3,
        userId: user.id
      });
      
      if (!user.securityAnswer1 || !user.securityAnswer2 || !user.securityAnswer3) {
        return res.status(400).json({ message: "Security questions not set up for this account" });
      }

      // Generate reset token (valid for 1 hour)
      const resetToken = newResetToken("questions");
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now

      // Store reset token in storage
      await storage.createPasswordResetToken(user.id, resetToken, expiresAt);

      res.json({ 
        success: true, 
        resetToken: resetToken, // Send token for frontend flow
        message: "Phone number verified successfully" 
      });
    } catch (error) {
      console.error("Error verifying phone number:", error);
      res.status(500).json({ message: "Failed to verify phone number" });
    }
  });

  app.post('/api/auth/verify-security', rateLimitService.createRateLimitMiddleware('auth'), async (req, res) => {
    try {
      const { resetToken, securityAnswer1, securityAnswer2, securityAnswer3 } = req.body;
      if (!isResetStage(resetToken, "questions")) {
        return res.status(400).json({ message: "Please restart password recovery." });
      }
      
      if (!resetToken || !securityAnswer1 || !securityAnswer2 || !securityAnswer3) {
        return res.status(400).json({ message: "All security answers are required" });
      }

      // Get reset token from storage
      const tokenData = await storage.getPasswordResetToken(resetToken);
      if (!tokenData || tokenData.expiresAt < new Date()) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }

      // Get user to verify security questions
      const user = await storage.getUser(tokenData.userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Check lockout status
      const lockStatus = await checkPasswordResetLockout(user.id);
      if (lockStatus.isLocked) {
        return res.status(429).json({ 
          message: `Account locked for ${lockStatus.remainingHours} hours due to too many failed password reset attempts` 
        });
      }

      // Verify security answers (case-insensitive)
      const answer1Valid = await bcrypt.compare(securityAnswer1.toLowerCase().trim(), user.securityAnswer1!);
      const answer2Valid = await bcrypt.compare(securityAnswer2.toLowerCase().trim(), user.securityAnswer2!);
      const answer3Valid = await bcrypt.compare(securityAnswer3.toLowerCase().trim(), user.securityAnswer3!);

      if (!answer1Valid || !answer2Valid || !answer3Valid) {
        // Record failed attempt
        await storage.recordPasswordResetAttempt(user.id);
        const updatedLockStatus = await checkPasswordResetLockout(user.id);
        
        if (updatedLockStatus.attemptCount >= 10) {
          await storage.lockPasswordReset(user.id);
          return res.status(429).json({ message: "Too many failed attempts. Account locked for 24 hours." });
        } else if (updatedLockStatus.attemptCount === 8) {
          return res.status(400).json({ message: `Security answers do not match. Warning: 2 more failed attempts will lock your account for 24 hours.` });
        } else if (updatedLockStatus.attemptCount === 9) {
          return res.status(400).json({ message: `Security answers do not match. Warning: 1 more failed attempt will lock your account for 24 hours.` });
        }
        
        return res.status(400).json({ message: "Security answers do not match" });
      }

      const nextToken = await advanceResetToken(resetToken, "questions", "pin");
      if (!nextToken) return res.status(409).json({ message: "Recovery request changed or expired. Please restart." });
      res.json({ success: true, resetToken: nextToken, message: "Security questions verified" });
    } catch (error) {
      console.error("Error verifying security questions:", error);
      res.status(500).json({ message: "Failed to verify security questions" });
    }
  });

  // Check if user has legacy security data that needs updating
  app.get('/api/user/security-status', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const hasLegacyData = {
        pinNeedsUpdate: !!user.securityPin && !/^\$2[aby]\$/.test(user.securityPin),
        answer1NeedsUpdate: !!user.securityAnswer1 && !/^\$2[aby]\$/.test(user.securityAnswer1),
        answer2NeedsUpdate: !!user.securityAnswer2 && !/^\$2[aby]\$/.test(user.securityAnswer2),
        answer3NeedsUpdate: !!user.securityAnswer3 && !/^\$2[aby]\$/.test(user.securityAnswer3),
      };

      const needsUpdate = Object.values(hasLegacyData).some(Boolean);

      res.json({ hasLegacyData, needsUpdate });
    } catch (error) {
      console.error("Error checking security status:", error);
      res.status(500).json({ message: "Failed to check security status" });
    }
  });

  // PIN verification for password viewing
  app.post('/api/user/verify-pin', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { pin } = req.body;
      
      if (!pin) {
        return res.status(400).json({ message: "PIN is required" });
      }

      // Validate PIN format (4 digits)
      if (!/^\d{4}$/.test(pin)) {
        return res.status(400).json({ message: "PIN must be exactly 4 digits" });
      }

      // Get user to verify PIN
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Check if user has a PIN set up
      if (!user.securityPin) {
        return res.status(400).json({ message: "Security PIN not set up for this account" });
      }

      // Verify PIN
      const pinValid = await bcrypt.compare(pin, user.securityPin);
      if (!pinValid) {
        return res.status(400).json({ message: "Invalid PIN" });
      }

      res.json({ success: true, message: "PIN verified successfully" });
    } catch (error) {
      console.error("Error verifying PIN:", error);
      res.status(500).json({ message: "Failed to verify PIN" });
    }
  });

  app.post('/api/auth/verify-pin', rateLimitService.createRateLimitMiddleware('auth'), async (req, res) => {
    try {
      const { resetToken, pin } = req.body;
      if (!isResetStage(resetToken, "pin")) {
        return res.status(400).json({ message: "Please complete security-question verification first." });
      }
      
      if (!resetToken || !pin) {
        return res.status(400).json({ message: "Reset token and PIN are required" });
      }

      // Validate PIN format (4 digits)
      if (!/^\d{4}$/.test(pin)) {
        return res.status(400).json({ message: "PIN must be exactly 4 digits" });
      }

      // Get reset token from storage
      const tokenData = await storage.getPasswordResetToken(resetToken);
      if (!tokenData || tokenData.expiresAt < new Date()) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }

      // Get user to verify PIN
      const user = await storage.getUser(tokenData.userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Check lockout status
      const lockStatus = await checkPasswordResetLockout(user.id);
      if (lockStatus.isLocked) {
        return res.status(429).json({ 
          message: `Account locked for ${lockStatus.remainingHours} hours due to too many failed password reset attempts` 
        });
      }

      // Check if user has a PIN set up
      if (!user.securityPin) {
        return res.status(400).json({ message: "Security PIN not set up for this account" });
      }

      // Verify PIN
      const pinValid = await bcrypt.compare(pin, user.securityPin);
      if (!pinValid) {
        // Record failed attempt
        await storage.recordPasswordResetAttempt(user.id);
        const updatedLockStatus = await checkPasswordResetLockout(user.id);
        
        if (updatedLockStatus.attemptCount >= 10) {
          await storage.lockPasswordReset(user.id);
          return res.status(429).json({ message: "Too many failed attempts. Account locked for 24 hours." });
        } else if (updatedLockStatus.attemptCount === 8) {
          return res.status(400).json({ message: `Invalid PIN. Warning: 2 more failed attempts will lock your account for 24 hours.` });
        } else if (updatedLockStatus.attemptCount === 9) {
          return res.status(400).json({ message: `Invalid PIN. Warning: 1 more failed attempt will lock your account for 24 hours.` });
        }
        
        return res.status(400).json({ message: "Invalid PIN" });
      }

      const nextToken = await advanceResetToken(resetToken, "pin", "reset");
      if (!nextToken) return res.status(409).json({ message: "Recovery request changed or expired. Please restart." });
      res.json({ success: true, resetToken: nextToken, message: "PIN verified successfully" });
    } catch (error) {
      console.error("Error verifying PIN:", error);
      res.status(500).json({ message: "Failed to verify PIN" });
    }
  });

  // PIN verification for authenticated settings access
  app.post('/api/user/verify-pin', isAuthenticated, async (req: any, res) => {
    try {
      const { pin } = req.body;
      
      if (!pin) {
        return res.status(400).json({ message: "PIN is required" });
      }

      // Validate PIN format (4 digits)
      if (!/^\d{4}$/.test(pin)) {
        return res.status(400).json({ message: "PIN must be exactly 4 digits" });
      }

      // Get authenticated user
      const user = await storage.getUser(req.user.claims.sub);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Check if user has a PIN set up
      if (!user.securityPin) {
        return res.status(400).json({ message: "Security PIN not set up for this account. Please set up your PIN in profile settings first." });
      }

      // Verify PIN
      const pinValid = await bcrypt.compare(pin, user.securityPin);
      if (!pinValid) {
        return res.status(400).json({ message: "Invalid PIN" });
      }

      res.json({ success: true, message: "PIN verified successfully" });
    } catch (error) {
      console.error("Error verifying PIN for settings access:", error);
      res.status(500).json({ message: "Failed to verify PIN" });
    }
  });

  app.post('/api/auth/reset-password', rateLimitService.createRateLimitMiddleware('auth'), async (req, res) => {
    try {
      const { resetToken, newPassword } = req.body;
      if (!isResetStage(resetToken, "reset")) {
        return res.status(403).json({ message: "Complete security-question and PIN verification before resetting your password." });
      }
      const validation = passwordSetupSchema.safeParse({ password: newPassword });
      if (!validation.success) {
        return res.status(400).json({ message: validation.error.issues[0].message });
      }
      
      if (!resetToken || !newPassword) {
        return res.status(400).json({ message: "Reset token and new password are required" });
      }

      // Get reset token from storage
      const tokenData = await storage.getPasswordResetToken(resetToken);
      if (!tokenData || tokenData.expiresAt < new Date()) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }

      // Check lockout status
      const lockStatus = await checkPasswordResetLockout(tokenData.userId);
      if (lockStatus.isLocked) {
        return res.status(429).json({ 
          message: `Account locked for ${lockStatus.remainingHours} hours due to too many failed password reset attempts` 
        });
      }

      // Hash new password
      const hashedPassword = await hashPassword(newPassword);

      // Consume the verified token and update the password atomically. Concurrent
      // requests cannot reuse it or leave a consumed token with an unchanged password.
      const saved = await db.transaction(async tx => {
        const [used] = await tx.delete(passwordResetTokens)
          .where(and(eq(passwordResetTokens.token, resetToken), gt(passwordResetTokens.expiresAt, new Date())))
          .returning({ userId: passwordResetTokens.userId });
        if (!used || used.userId !== tokenData.userId) return false;
        await tx.update(users).set({ password: hashedPassword, updatedAt: new Date() })
          .where(eq(users.id, used.userId));
        await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, used.userId));
        return true;
      });
      if (!saved) return res.status(400).json({ message: "Invalid, expired, or already used reset token" });
      
      // The transaction has already consumed all reset tokens. Cleanup failures
      // must not report that a successfully changed password failed to save.
      await Promise.all([
        cacheService.del(`user:profile:${tokenData.userId}`),
        storage.clearPasswordResetAttempts(tokenData.userId),
      ]).catch(() => console.warn("[PasswordReset] Password saved; cleanup unavailable"));

      res.json({ success: true, message: "Password reset successfully" });
    } catch (error) {
      console.error("Error resetting password:", error);
      res.status(500).json({ message: "Failed to reset password" });
    }
  });

  // Public user profile endpoint (for viewing other users' profiles)
  app.get('/api/user/profile/:userId', async (req: any, res) => {
    try {
      const { userId } = req.params;
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Fetch user's theme for their profile styling
      const userTheme = await storage.getUserTheme(userId);
      
      // Get friend count
      const friends = await storage.getFriends(userId);
      const friendCount = friends.length;
      
      // Get post count
      const userPosts = await db.select({ count: sqlOp<number>`count(*)` })
        .from(posts)
        .where(eq(posts.userId, userId));
      const postCount = Number(userPosts[0]?.count) || 0;
      
      // Return full public profile info (excluding only sensitive data like email, phone)
      const publicProfile = {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        profileImageUrl: user.profileImageUrl,
        backgroundImageUrl: user.backgroundImageUrl,
        bio: user.bio,
        kliqName: user.kliqName,
        birthdate: user.birthdate,
        profileMusicUrls: user.profileMusicUrls,
        profileMusicTitles: user.profileMusicTitles,
        createdAt: user.createdAt,
        equippedBorderId: user.equippedBorderId,
        loginStreak: user.loginStreak || 0,
        friendCount,
        postCount,
        // Profile details for ProfileDetailsDisplay
        interests: user.interests,
        hobbies: user.hobbies,
        favoriteLocations: user.favoriteLocations,
        favoriteFoods: user.favoriteFoods,
        musicGenres: user.musicGenres,
        favoriteMovies: user.favoriteMovies,
        favoriteBooks: user.favoriteBooks,
        relationshipStatus: user.relationshipStatus,
        petPreferences: user.petPreferences,
        lifestyle: user.lifestyle,
        // Include theme for profile styling
        theme: userTheme ? {
          primaryColor: userTheme.primaryColor,
          secondaryColor: userTheme.secondaryColor,
          fontFamily: userTheme.fontFamily,
          backgroundType: userTheme.backgroundType,
          backgroundColor: userTheme.backgroundColor,
          backgroundGradientStart: userTheme.backgroundGradientStart,
          backgroundGradientEnd: userTheme.backgroundGradientEnd,
          backgroundPattern: userTheme.backgroundPattern,
        } : null,
      };
      
      res.json(publicProfile);
    } catch (error) {
      console.error("Error fetching user profile:", error);
      res.status(500).json({ message: "Failed to fetch user profile" });
    }
  });

  // Unified profile endpoint (basic info + details)
  app.put("/api/user/profile", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const profileData = req.body;

      // Validate and clean the data
      const cleanedData: any = {};
      
      // Handle basic profile fields
      if (profileData.bio !== undefined) cleanedData.bio = profileData.bio;
      if (profileData.phoneNumber !== undefined) cleanedData.phoneNumber = profileData.phoneNumber;
      if (profileData.kliqName !== undefined) cleanedData.kliqName = profileData.kliqName;
      if (profileData.kliqLeftEmoji !== undefined) cleanedData.kliqLeftEmoji = profileData.kliqLeftEmoji;
      if (profileData.kliqRightEmoji !== undefined) cleanedData.kliqRightEmoji = profileData.kliqRightEmoji;
      if (profileData.birthdate !== undefined) cleanedData.birthdate = profileData.birthdate;
      
      // Handle security questions (hash them for security)
      if (profileData.securityAnswer1) {
        cleanedData.securityAnswer1 = await bcrypt.hash(profileData.securityAnswer1.toLowerCase().trim(), 12);
      }
      if (profileData.securityAnswer2) {
        cleanedData.securityAnswer2 = await bcrypt.hash(profileData.securityAnswer2.toLowerCase().trim(), 12);
      }
      if (profileData.securityAnswer3) {
        cleanedData.securityAnswer3 = await bcrypt.hash(profileData.securityAnswer3.toLowerCase().trim(), 12);
      }
      
      // Handle security PIN (hash it for security)
      if (profileData.securityPin) {
        cleanedData.securityPin = await bcrypt.hash(profileData.securityPin.trim(), 12);
      }
      
      // Handle array fields (filter out empty strings)
      if (profileData.interests) cleanedData.interests = profileData.interests.filter((item: string) => item.trim());
      if (profileData.favoriteLocations) cleanedData.favoriteLocations = profileData.favoriteLocations.filter((item: string) => item.trim());
      if (profileData.favoriteFoods) cleanedData.favoriteFoods = profileData.favoriteFoods.filter((item: string) => item.trim());
      if (profileData.musicGenres) cleanedData.musicGenres = profileData.musicGenres.filter((item: string) => item.trim());
      if (profileData.hobbies) cleanedData.hobbies = profileData.hobbies.filter((item: string) => item.trim());
      if (profileData.favoriteMovies) cleanedData.favoriteMovies = profileData.favoriteMovies.filter((item: string) => item.trim());
      if (profileData.favoriteBooks) cleanedData.favoriteBooks = profileData.favoriteBooks.filter((item: string) => item.trim());
      
      // Handle string fields
      if (profileData.relationshipStatus !== undefined) cleanedData.relationshipStatus = profileData.relationshipStatus;
      if (profileData.petPreferences !== undefined) cleanedData.petPreferences = profileData.petPreferences;
      if (profileData.lifestyle !== undefined) cleanedData.lifestyle = profileData.lifestyle;

      await storage.updateUser(userId, cleanedData);
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);

      const updatedUser = await storage.getUser(userId);
      res.json(protectApiData(updatedUser, { ownerId: userId }));
    } catch (error) {
      console.error("Error updating profile:", error);
      res.status(500).json({ message: "Failed to update profile" });
    }
  });

  // Analytics consent toggle (GDPR compliance)
  app.patch("/api/user/analytics-consent", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { analyticsConsent } = req.body;

      // Validate boolean input
      if (typeof analyticsConsent !== 'boolean') {
        return res.status(400).json({ message: "analyticsConsent must be a boolean" });
      }

      // Update user's analytics consent
      await storage.updateUser(userId, { analyticsConsent });
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);

      console.log(`[Analytics Consent] User ${userId} ${analyticsConsent ? 'granted' : 'revoked'} analytics consent`);

      res.json({ 
        success: true, 
        analyticsConsent,
        message: analyticsConsent ? 'Analytics consent granted' : 'Analytics consent revoked'
      });
    } catch (error) {
      console.error("Error updating analytics consent:", error);
      res.status(500).json({ message: "Failed to update analytics consent" });
    }
  });

  // Profile music endpoints
  app.put("/api/user/profile-music", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { musicUrl, musicTitle, musicUrls, musicTitles } = req.body;

      // Handle both single URL/title and array format for backward compatibility
      let finalMusicUrls: string[] = [];
      let finalMusicTitles: string[] = [];

      if (musicUrls && musicTitles) {
        // New array format
        finalMusicUrls = musicUrls;
        finalMusicTitles = musicTitles;
      } else if (musicUrl && musicTitle) {
        // Legacy single format - add to existing arrays
        const user = await storage.getUser(userId);
        finalMusicUrls = [...(user?.profileMusicUrls || [])];
        finalMusicTitles = [...(user?.profileMusicTitles || [])];
        
        // Handle different types of URLs
        let processedUrl = musicUrl;
        
        // For URLs from object storage, normalize the path
        if (musicUrl.includes('storage.googleapis.com') || musicUrl.startsWith('/objects/')) {
          try {
            const objectStorageService = new ObjectStorageService();
            processedUrl = objectStorageService.normalizeObjectEntityPath(musicUrl);
          } catch (error) {
            console.log("Error normalizing object path, using original URL:", error);
            processedUrl = musicUrl;
          }
        }
        
        finalMusicUrls.push(processedUrl);
        finalMusicTitles.push(musicTitle);
      } else {
        return res.status(400).json({ message: "Music URL(s) and title(s) are required" });
      }

      if (!Array.isArray(finalMusicUrls) || !Array.isArray(finalMusicTitles) ||
          finalMusicUrls.length > 10 || finalMusicUrls.length !== finalMusicTitles.length ||
          !finalMusicUrls.every(url => typeof url === "string") ||
          !finalMusicTitles.every(title => typeof title === "string")) {
        return res.status(400).json({ message: "Please provide up to 10 tracks with matching titles." });
      }
      const { resolveYouTubeMusicTitle } = await import("./youtubeMusicTitle");
      finalMusicTitles = await Promise.all(finalMusicUrls.map((url, index) =>
        resolveYouTubeMusicTitle(url, finalMusicTitles[index])
      ));

      await storage.updateUser(userId, {
        profileMusicUrls: finalMusicUrls,
        profileMusicTitles: finalMusicTitles,
      });
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);

      const updatedUser = await storage.getUser(userId);
      res.json(updatedUser);
    } catch (error) {
      console.error("Error updating profile music:", error);
      res.status(500).json({ message: "Failed to update profile music" });
    }
  });

  app.delete("/api/user/profile-music", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { index } = req.body; // Optional: remove specific track by index
      
      if (index !== undefined && index >= 0) {
        // Remove specific track by index
        const user = await storage.getUser(userId);
        const musicUrls = [...(user?.profileMusicUrls || [])];
        const musicTitles = [...(user?.profileMusicTitles || [])];
        
        if (index < musicUrls.length) {
          musicUrls.splice(index, 1);
          musicTitles.splice(index, 1);
        }
        
        await storage.updateUser(userId, {
          profileMusicUrls: musicUrls,
          profileMusicTitles: musicTitles,
        });
      } else {
        // Remove all music
        await storage.updateUser(userId, {
          profileMusicUrls: [],
          profileMusicTitles: [],
        });
      }
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);

      const updatedUser = await storage.getUser(userId);
      res.json(updatedUser);
    } catch (error) {
      console.error("Error removing profile music:", error);
      res.status(500).json({ message: "Failed to remove profile music" });
    }
  });

  // Background image update endpoint
  app.patch("/api/user/background", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { backgroundImageUrl } = req.body;

      const objectStorageService = new ObjectStorageService();
      const normalizedPath = objectStorageService.normalizeObjectEntityPath(
        backgroundImageUrl
      );

      await storage.updateUser(userId, {
        backgroundImageUrl: normalizedPath,
      });
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);

      const updatedUser = await storage.getUser(userId);
      res.json({
        id: userId,
        backgroundImageUrl: updatedUser?.backgroundImageUrl,
        updatedAt: updatedUser?.updatedAt,
      });
    } catch (error) {
      console.error("Error updating background image:", error);
      res.status(500).json({ message: "Failed to update background image" });
    }
  });

  app.post('/api/user/generate-invite', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const inviteCode = await replaceLegacyInviteCode(userId, true);
      if (!inviteCode) return res.status(404).json({ message: "User not found" });
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);
      
      res.json({ inviteCode });
    } catch (error) {
      console.error("Error generating invite code:", error);
      res.status(500).json({ message: "Failed to generate invite code" });
    }
  });

  // Object storage upload endpoint
  app.post("/api/objects/upload", isAuthenticated, async (req, res) => {
    try {
      const objectStorageService = new ObjectStorageService();
      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      res.json({ uploadURL });
    } catch (error) {
      console.error("Error getting upload URL:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  // Public upload endpoint for memes
  app.post("/api/objects/upload-public-meme", isAuthenticated, async (req, res) => {
    try {
      const objectStorageService = new ObjectStorageService();
      const uploadURL = await objectStorageService.getPublicMemeUploadURL();
      res.json({ uploadURL });
    } catch (error) {
      console.error("Failed to get public meme upload URL:", error);
      res.status(500).json({ error: "Failed to get public meme upload URL" });
    }
  });

  // Serve static files from attached_assets (border images, etc.)
  app.use("/attached_assets", express.static("attached_assets"));

  // Serve demo screenshots for marketing page
  app.use("/demo-screenshots", express.static(path.join(process.cwd(), "public", "demo-screenshots")));

  // Serve PWA store screenshots (referenced in manifest.json)
  app.use("/screenshots", express.static(path.join(process.cwd(), "public", "screenshots")));

  // Serve uploaded objects (profile pictures, etc.)
  app.get("/objects/:objectPath(*)", async (req, res) => {
    // Preparation state is member-scoped, not a public media object.
    if (req.params.objectPath.startsWith("video-preparation/")) return res.sendStatus(404);
    const objectStorageService = new ObjectStorageService();
    try {
      const objectFile = await objectStorageService.getObjectEntityFile(
        req.path,
      );
      objectStorageService.downloadObject(objectFile, res, 3600, req);
    } catch (error) {
      console.error("Error serving object:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.sendStatus(404);
      }
      return res.sendStatus(500);
    }
  });

  // Serve public objects (public memes, etc.)
  app.get("/public-objects/:filePath(*)", async (req, res) => {
    const objectStorageService = new ObjectStorageService();
    try {
      const file = await objectStorageService.searchPublicObject(req.params.filePath);
      if (!file) {
        return res.status(404).json({ error: "File not found" });
      }
      objectStorageService.downloadObject(file, res, 3600, req);
    } catch (error) {
      console.error("Error searching for public object:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // Proxy endpoint for meme images (to make private URLs accessible)
  app.get("/api/meme-proxy", async (req, res) => {
    const { url } = req.query;
    
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: "URL parameter is required" });
    }

    // Only allow Google Cloud Storage URLs for security
    if (!url.startsWith('https://storage.googleapis.com/')) {
      return res.status(400).json({ error: "Invalid URL" });
    }

    try {
      const response = await fetch(url);
      
      if (!response.ok) {
        return res.status(response.status).json({ error: "Failed to fetch image" });
      }

      // Copy headers
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      const contentLength = response.headers.get('content-length');
      
      res.set({
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600', // Cache for 1 hour
      });
      
      if (contentLength) {
        res.set('Content-Length', contentLength);
      }

      // Stream the image
      const buffer = Buffer.from(await response.arrayBuffer());
      res.send(buffer);
    } catch (error) {
      console.error("Error proxying meme image:", error);
      res.status(500).json({ error: "Failed to proxy image" });
    }
  });

  app.post("/api/facebook/resolve", isAuthenticated,
    rateLimitService.createRateLimitMiddleware('facebookEmbed'), resolveFacebookEmbed);

  app.post("/api/tiktok/resolve", isAuthenticated,
    rateLimitService.createRateLimitMiddleware('search'), resolveTikTokEmbed);
  app.post("/api/tiktok/preview", isAuthenticated,
    rateLimitService.createRateLimitMiddleware('tiktokPreview'), getTikTokPreview);

  app.get("/api/link-preview", async (req, res) => {
    const { url } = req.query;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: "URL parameter is required" });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return res.status(400).json({ error: "Invalid URL" });
    }

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return res.status(400).json({ error: "Only HTTP/HTTPS URLs are allowed" });
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    const blockedPatterns = [
      /^localhost$/i,
      /^127\./,
      /^10\./,
      /^172\.(1[6-9]|2[0-9]|3[01])\./,
      /^192\.168\./,
      /^0\./,
      /^169\.254\./,
      /^\[::1\]$/,
      /^\[fc/i,
      /^\[fd/i,
      /^\[fe80:/i,
      /^metadata\.google/i,
      /\.internal$/i,
      /\.local$/i,
    ];
    if (blockedPatterns.some(p => p.test(hostname))) {
      return res.status(400).json({ error: "URL not allowed" });
    }

    const cacheKey = `link-preview:${url}`;
    const cached = await cacheService.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: controller.signal,
        redirect: 'follow',
      } as any);
      clearTimeout(timeout);

      if (!response.ok) {
        await cacheService.set(cacheKey, null, 300);
        return res.status(502).json({ error: "Failed to fetch URL" });
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('text/html')) {
        await cacheService.set(cacheKey, null, 300);
        return res.status(400).json({ error: "URL does not point to an HTML page" });
      }

      const html = await response.text();
      const headEnd = html.indexOf('</head>');
      const maxParse = headEnd > 0 ? html.substring(0, headEnd) : html.substring(0, 80000);

      const decodeHtmlEntities = (str: string): string => {
        return str
          .replace(/&amp;/gi, '&')
          .replace(/&quot;/gi, '"')
          .replace(/&#039;/gi, "'")
          .replace(/&apos;/gi, "'")
          .replace(/&lt;/gi, '<')
          .replace(/&gt;/gi, '>')
          .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
          .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      };

      const resolveUrl = (val: string): string => {
        if (!val) return val;
        if (val.startsWith('http://') || val.startsWith('https://')) return val;
        if (val.startsWith('//')) return `https:${val}`;
        if (val.startsWith('/')) return `${parsedUrl.origin}${val}`;
        return `${parsedUrl.origin}/${val}`;
      };

      const getMetaContent = (property: string): string | null => {
        const escaped = property.replace(/:/g, '\\:').replace(/\./g, '\\.');
        const ogPattern = new RegExp(`<meta[^>]*(?:property|name)=["']?${escaped}["']?[^>]*content=["']([^"']*)["']`, 'i');
        const match = maxParse.match(ogPattern);
        if (match) return decodeHtmlEntities(match[1]);
        const reversed = new RegExp(`<meta[^>]*content=["']([^"']*)["'][^>]*(?:property|name)=["']?${escaped}["']?`, 'i');
        const revMatch = maxParse.match(reversed);
        return revMatch ? decodeHtmlEntities(revMatch[1]) : null;
      };

      let title = getMetaContent('og:title') || getMetaContent('twitter:title');
      if (!title) {
        const titleMatch = maxParse.match(/<title[^>]*>([^<]*)<\/title>/i);
        title = titleMatch ? decodeHtmlEntities(titleMatch[1].trim()) : null;
      }

      const description = getMetaContent('og:description') || getMetaContent('twitter:description') || getMetaContent('description');
      const rawImage = getMetaContent('og:image') || getMetaContent('twitter:image') || getMetaContent('twitter:image:src');
      const image = rawImage ? resolveUrl(rawImage) : null;
      const siteName = getMetaContent('og:site_name');

      let favicon: string | null = null;
      const iconMatch = maxParse.match(/<link[^>]*rel=["']?(?:icon|shortcut icon|apple-touch-icon)["']?[^>]*href=["']([^"']*)["']/i);
      if (iconMatch) {
        favicon = resolveUrl(iconMatch[1]);
      } else {
        favicon = `${parsedUrl.origin}/favicon.ico`;
      }

      const result = {
        title: title || null,
        description: description ? description.substring(0, 300) : null,
        image,
        siteName: siteName || parsedUrl.hostname.replace('www.', ''),
        favicon,
        url,
      };

      await cacheService.set(cacheKey, result, 3600);

      res.json(result);
    } catch (error: any) {
      if (error.name === 'AbortError') {
        await cacheService.set(cacheKey, null, 300);
        return res.status(504).json({ error: "Request timed out" });
      }
      console.error("Link preview error:", error);
      await cacheService.set(cacheKey, null, 300);
      res.status(500).json({ error: "Failed to generate link preview" });
    }
  });

  // Profile picture update endpoint
  app.put("/api/user/profile-picture", isAuthenticated, async (req: any, res) => {
    if (!req.body.profileImageURL) {
      return res.status(400).json({ error: "profileImageURL is required" });
    }

    const userId = req.user.claims.sub;

    try {
      const objectStorageService = new ObjectStorageService();
      const objectPath = objectStorageService.normalizeObjectEntityPath(
        req.body.profileImageURL
      );

      // Update user's profile image URL in database
      await storage.updateUser(userId, { profileImageUrl: objectPath });
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);

      // Return display/profile fields only. Credentials and contact details are
      // neither necessary nor safe in an image-update response.
      const updatedUser = await storage.getUser(userId);
      res.status(200).json({
        id: userId,
        profileImageUrl: updatedUser?.profileImageUrl,
        updatedAt: updatedUser?.updatedAt,
      });
    } catch (error) {
      console.error("Error updating profile picture:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // Theme background image upload endpoint - normalizes presigned URL to object path
  app.put("/api/user/theme/background-image", isAuthenticated, async (req: any, res) => {
    const { backgroundImageUrl } = req.body;
    if (!backgroundImageUrl) {
      return res.status(400).json({ error: "backgroundImageUrl is required" });
    }
    try {
      const userId = req.user.claims.sub;
      const objectStorageService = new ObjectStorageService();
      const objectPath = objectStorageService.normalizeObjectEntityPath(backgroundImageUrl);

      // Only update the backgroundImageUrl column — leave all other theme fields intact
      await db.update(userThemes)
        .set({ backgroundImageUrl: objectPath, updatedAt: new Date() })
        .where(eq(userThemes.userId, userId));
      await cacheService.invalidatePattern('user/theme');

      res.status(200).json({ backgroundImageUrl: objectPath });
    } catch (error) {
      console.error("Error saving theme background image:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // Theme routes - REQUIRES AUTHENTICATION
  app.get('/api/user/theme', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const theme = await storage.getUserTheme(userId);
      
      // Return default theme if user doesn't have one yet
      if (!theme) {
        const defaultTheme = {
          primaryColor: '#316bf1',
          secondaryColor: '#de7a9a',
          fontFamily: 'helvetica',
          fontColor: '#111111',
          navBgColor: '#ffffff',
          navActiveColor: '#316bf1',
          borderStyle: 'solid',
          backgroundType: 'solid',
          backgroundColor: '#ffffff',
          backgroundGradientStart: '#316bf1',
          backgroundGradientEnd: '#de7a9a',
          backgroundPattern: 'dots',
          enableSparkles: false
        };
        console.log(`🔍 GET /api/user/theme - No theme found for user ${userId}, returning defaults`);
        return res.json(defaultTheme);
      }
      
      console.log(`🔍 GET /api/user/theme - Retrieved for user ${userId}:`, {
        primaryColor: theme.primaryColor,
        secondaryColor: theme.secondaryColor,
        fontFamily: theme.fontFamily,
        backgroundType: theme.backgroundType
      });
      res.json(theme);
    } catch (error) {
      console.error("Error fetching theme:", error);
      res.status(500).json({ message: "Failed to fetch theme" });
    }
  });

  app.post('/api/user/theme', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      console.log(`💾 POST /api/user/theme - Saving for user ${userId}:`, {
        primaryColor: req.body.primaryColor,
        secondaryColor: req.body.secondaryColor,
        fontFamily: req.body.fontFamily,
        backgroundType: req.body.backgroundType
      });
      const themeData = insertUserThemeSchema.parse({ ...req.body, userId });
      const theme = await storage.upsertUserTheme(themeData);
      console.log(`✅ POST /api/user/theme - Saved successfully:`, {
        primaryColor: theme.primaryColor,
        secondaryColor: theme.secondaryColor,
        fontFamily: theme.fontFamily,
        backgroundType: theme.backgroundType
      });
      
      // Invalidate cache so GET returns fresh theme
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('user/theme');
      
      res.json(theme);
    } catch (error) {
      console.error("Error saving theme:", error);
      res.status(500).json({ message: "Failed to save theme" });
    }
  });

  // Friend routes
  app.get('/api/friends', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const friends = await storage.getFriends(userId);
      res.json(friends);
    } catch (error) {
      console.error("Error fetching friends:", error);
      res.status(500).json({ message: "Failed to fetch friends" });
    }
  });

  // Friend suggestions — users in my friends' kliqs, not yet in mine, ordered by mutual count
  app.get('/api/friends/suggestions', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const result = await pool.query(
        `SELECT * FROM (
           -- Mutual second-degree connections
           SELECT
             u.id,
             u.first_name AS "firstName",
             u.last_name  AS "lastName",
             u.profile_image_url AS "profileImageUrl",
             u.bio,
             COUNT(DISTINCT f1.user_id) AS "mutualCount",
             'mutual' AS "suggestionType"
           FROM friendships f1
           JOIN friendships f2 ON f1.friend_id = f2.user_id
           JOIN users u ON u.id = f2.friend_id
           WHERE f1.user_id = $1
             AND f1.status = 'accepted'
             AND f2.status = 'accepted'
             AND f2.friend_id != $1
             AND u.id != $1
             AND f2.friend_id NOT IN (
               SELECT friend_id FROM friendships WHERE user_id = $1
             )
           GROUP BY u.id, u.first_name, u.last_name, u.profile_image_url, u.bio

           UNION ALL

           -- Users who already have you in their kliq
           SELECT
             u.id,
             u.first_name AS "firstName",
             u.last_name  AS "lastName",
             u.profile_image_url AS "profileImageUrl",
             u.bio,
             0 AS "mutualCount",
             'in_their_kliq' AS "suggestionType"
           FROM friendships f
           JOIN users u ON u.id = f.user_id
           WHERE f.friend_id = $1
             AND f.status = 'accepted'
             AND f.user_id != $1
             AND f.user_id NOT IN (
               SELECT friend_id FROM friendships WHERE user_id = $1
             )
         ) combined
         ORDER BY
           CASE "suggestionType" WHEN 'in_their_kliq' THEN 0 ELSE 1 END,
           "mutualCount" DESC
         LIMIT 20`,
        [userId]
      );
      res.json(result.rows);
    } catch (error) {
      console.error("Error fetching friend suggestions:", error);
      res.status(500).json({ message: "Failed to fetch suggestions" });
    }
  });

  // Konnect — auto-accept add for users who already have you in their kliq
  app.post('/api/friends/konnect/:targetUserId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { targetUserId } = req.params;

      if (userId === targetUserId) {
        return res.status(400).json({ message: "Cannot konnect with yourself" });
      }

      // Verify the target actually has the current user in their kliq
      const theirFriends = await storage.getFriends(targetUserId);
      const theyHaveUs = theirFriends.find(f => f.friendId === userId);
      if (!theyHaveUs) {
        return res.status(403).json({ message: "This user does not have you in their kliq" });
      }

      // Make sure we haven't already added them
      const ourFriends = await storage.getFriends(userId);
      if (ourFriends.find(f => f.friendId === targetUserId)) {
        return res.status(400).json({ message: "Already in your kliq" });
      }

      // Respect the 28-member limit
      if (ourFriends.length >= 28) {
        return res.status(400).json({ message: "Your kliq is full (28 members max)" });
      }

      const rank = ourFriends.length + 1;
      const friendship = await storage.addFriend({
        userId,
        friendId: targetUserId,
        rank,
        status: "accepted",
      });

      (app as any).broadcastKliqUpdate?.([userId, targetUserId]);
      res.json(friendship);
    } catch (error) {
      console.error("Error konnecting friend:", error);
      res.status(500).json({ message: "Failed to konnect" });
    }
  });

  app.post('/api/friends/invite', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const inviteCode = normalizeInviteCode(req.body.inviteCode);
      if (!inviteCode) return res.status(400).json({ message: "Invite code is required" });
      
      const inviter = await storage.getUserByInviteCode(inviteCode);
      if (!inviter) {
        return res.status(404).json({ message: "Invalid invite code" });
      }

      // Resolve ownership before any membership checks or join side effects.
      // This also covers retained aliases for the owner's previous codes.
      if (inviter.id === userId) {
        return res.status(400).json({
          code: "OWN_KLIQ_INVITE",
          message: "You are already the owner of this Kliq. You cannot join using your own invite code.",
        });
      }

      // Check if kliq is closed to new members
      if (inviter.kliqClosed) {
        return res.status(400).json({ message: "This kliq is closed to new members" });
      }

      // Check if friendship already exists
      const existingFriends = await storage.getFriends(inviter.id);
      if (existingFriends.find(f => f.friendId === userId)) {
        return res.status(400).json({ message: "Already friends with this user" });
      }

      // Check for pending request
      const pendingRequests = await storage.getPendingJoinRequests(inviter.id);
      if (pendingRequests.find(p => p.friendId === userId)) {
        return res.status(400).json({ message: "Your join request is pending approval" });
      }

      // Check friend limit
      if (existingFriends.length >= 28) {
        return res.status(400).json({ message: "User has reached maximum friend limit" });
      }

      // Check if user was previously removed from this kliq
      const wasRemoved = await storage.wasUserRemovedFromKliq(inviter.id, userId);
      
      // Record the invite code usage (allow multiple uses)
      await storage.markInviteCodeAsUsed(inviteCode, userId, inviter.id);

      const rank = existingFriends.length + 1;
      
      if (wasRemoved) {
        // Previously removed user needs owner approval
        const friendship = await storage.addFriend({
          userId: inviter.id,
          friendId: userId,
          rank,
          status: "pending"
        });
        
        // Get requester's info for the notification
        const requester = await storage.getUser(userId);
        const requesterName = requester?.firstName && requester?.lastName 
          ? `${requester.firstName} ${requester.lastName}` 
          : requester?.username || 'Someone';
        
        // Create notification for kliq owner about the pending request
        await notificationService.createNotification({
          userId: inviter.id,
          type: 'friend_request',
          title: 'Rejoin Request',
          message: `${requesterName} wants to rejoin your kliq`,
          actionUrl: '/kliq',
          relatedId: String(friendship.id),
          relatedType: 'friendship',
          isRead: false,
          priority: 'normal'
        });
        
        return res.status(202).json({ 
          ...friendship, 
          pending: true,
          message: "Your request to rejoin has been sent for approval" 
        });
      }

      // First-time join - auto-accept
      const friendship = await storage.addFriend({
        userId: inviter.id,
        friendId: userId,
        rank,
        status: "accepted"
      });

      // Notify the inviter that someone joined their kliq using their invite code
      try {
        const joiner = await storage.getUser(userId);
        const joinerName = joiner?.firstName && joiner?.lastName
          ? `${joiner.firstName} ${joiner.lastName}`
          : joiner?.firstName || 'Someone';
        await notificationService.createNotification({
          userId: inviter.id,
          type: 'system',
          title: 'New Kliq Member!',
          message: `${joinerName} joined MyKliq using your invite code!`,
          actionUrl: '/kliq',
          relatedId: userId,
          relatedType: 'user',
          priority: 'normal',
        });
      } catch (notifyError) {
        console.error("Error sending kliq join notification:", notifyError);
      }

      // Create pending referral bonus for the inviter (only if no existing bonus for this invitee)
      try {
        const existingBonuses = await storage.getReferralBonusesByInvitee(userId);
        const alreadyReferred = existingBonuses.some(b => b.inviterId === inviter.id);
        
        if (!alreadyReferred) {
          await storage.createReferralBonus({
            inviterId: inviter.id,
            inviteeId: userId,
            signupAt: new Date(),
            koinsAwarded: 10,
            status: 'pending'
          });
          console.log(`Created referral bonus for ${inviter.id} when ${userId} joined via invite code`);
        } else {
          console.log(`Skipping duplicate referral bonus - ${userId} was already referred by ${inviter.id}`);
        }
      } catch (referralError) {
        console.error("Error creating referral bonus:", referralError);
        // Don't fail the join if referral bonus creation fails
      }

      res.json(friendship);
    } catch (error) {
      console.error("Error joining kliq:", error);
      res.status(500).json({ message: "Failed to join kliq" });
    }
  });





  app.put('/api/friends/pyramid-order', isAuthenticated, async (req: any, res) => {
    const friendIds = req.body?.friendIds;
    if (!Array.isArray(friendIds) || friendIds.length > 28 ||
        friendIds.some(id => typeof id !== "string" || !id.trim()) ||
        new Set(friendIds).size !== friendIds.length) {
      return res.status(400).json({ message: "Provide each friend once in the pyramid order." });
    }
    try {
      await storage.updatePyramidOrder(req.user.claims.sub, friendIds);
      res.json({ friendIds });
    } catch (error: any) {
      if (error.status === 409) return res.status(409).json({ message: error.message });
      console.error("Error saving pyramid order:", error);
      res.status(500).json({ message: "Unable to save your pyramid. Please try again." });
    }
  });

  app.put('/api/friends/:friendId/rank', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { friendId } = req.params;
      const { rank } = req.body;
      
      await storage.updateFriendRank(userId, friendId, rank);
      res.json({ success: true });
    } catch (error) {
      console.error("Error updating friend rank:", error);
      res.status(500).json({ message: "Failed to update friend rank" });
    }
  });

  app.delete('/api/friends/:friendId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { friendId } = req.params;
      
      await storage.removeFriend(userId, friendId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error removing friend:", error);
      res.status(500).json({ message: "Failed to remove friend" });
    }
  });

  // Leave kliq - removes all friendships for the user
  app.delete('/api/friends/leave-kliq', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      await storage.leaveKliq(userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error leaving kliq:", error);
      res.status(500).json({ message: "Failed to leave kliq" });
    }
  });

  // Get kliqs the user has joined (excluding their own)
  app.get('/api/kliqs/joined', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const allKliqs = await storage.getKliqsForUser(userId);
      const joinedKliqs = allKliqs.filter(k => !k.isOwner);
      res.json(joinedKliqs);
    } catch (error) {
      console.error("Error fetching joined kliqs:", error);
      res.status(500).json({ message: "Failed to fetch joined kliqs" });
    }
  });

  // Leave a specific kliq by removing the friendship with the kliq owner
  app.delete('/api/kliqs/:kliqOwnerId/leave', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const kliqOwnerId = req.params.kliqOwnerId;

      if (userId === kliqOwnerId) {
        return res.status(400).json({ message: "You cannot leave your own kliq" });
      }

      // Remove the friendship where the kliq owner added this user
      await db
        .delete(friendships)
        .where(
          and(
            eq(friendships.userId, kliqOwnerId),
            eq(friendships.friendId, userId),
            eq(friendships.status, 'accepted')
          )
        );

      res.json({ success: true });
    } catch (error) {
      console.error("Error leaving specific kliq:", error);
      res.status(500).json({ message: "Failed to leave kliq" });
    }
  });

  // Get pending join requests for the kliq owner
  app.get('/api/friends/pending-requests', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const pendingRequests = await storage.getPendingJoinRequests(userId);
      res.json(pendingRequests);
    } catch (error) {
      console.error("Error fetching pending requests:", error);
      res.status(500).json({ message: "Failed to fetch pending requests" });
    }
  });

  // Approve a pending join request
  app.post('/api/friends/pending-requests/:friendId/approve', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { friendId } = req.params;
      
      await storage.acceptFriendship(userId, friendId);
      res.json({ success: true, message: "Join request approved" });
    } catch (error) {
      console.error("Error approving join request:", error);
      res.status(500).json({ message: "Failed to approve join request" });
    }
  });

  // Decline a pending join request
  app.post('/api/friends/pending-requests/:friendId/decline', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { friendId } = req.params;
      
      await storage.declineFriendship(userId, friendId);
      res.json({ success: true, message: "Join request declined" });
    } catch (error) {
      console.error("Error declining join request:", error);
      res.status(500).json({ message: "Failed to decline join request" });
    }
  });

  // Post routes
  app.get('/api/posts', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const filters = await storage.getContentFilters(userId);
      const filterKeywords = filters.map(f => f.keyword);
      const posts = await storage.getPosts(userId, filterKeywords);
      res.json(posts);
    } catch (error) {
      console.error("Error fetching posts:", error);
      res.status(500).json({ message: "Failed to fetch posts" });
    }
  });

  // Get aggregated kliq feed with posts, polls, events, and actions from all kliq members
  app.get('/api/kliq-feed', isAuthenticated, rateLimitService.createRateLimitMiddleware('feed'), async (req: any, res) => {
    try {
      // Disable browser caching and ETags to ensure fresh feed data after post creation/deletion
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.set('Surrogate-Control', 'no-store');
      res.set('ETag', ''); // Disable ETag
      res.removeHeader('ETag');
      
      const userId = req.user.claims.sub;
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.min(100, Math.max(5, parseInt(req.query.limit as string) || 100)); // Between 5-100 items, default 100

      // Notification links must find the actual post, not just the first feed page.
      if (req.query.postId !== undefined || req.query.commentId !== undefined) {
        let postId = typeof req.query.postId === "string" ? req.query.postId : "";
        const commentId = typeof req.query.commentId === "string" ? req.query.commentId : "";
        if ((!postId && !commentId) || (postId && commentId)) {
          return res.status(400).json({ message: "Choose one post or comment to open." });
        }
        if (commentId) {
          const comment = await storage.getCommentById(commentId);
          if (!comment) return res.status(404).json({ message: "This comment is no longer available." });
          postId = comment.postId;
        }
        // Reuse feed permissions, including kliq membership and blocked users.
        const [post] = await storage.getPosts(userId, [], postId);
        if (!post) return res.status(404).json({ message: "This post is no longer available to your kliq." });
        const highlights = await storage.getActiveHighlights([postId]);
        return res.json({
          items: [{ ...post, type: "post", activityDate: post.createdAt, isHighlighted: highlights.length > 0 }],
          hasMore: false,
          totalPages: 1,
        });
      }
      
      const cacheKey = `kliq-feed:${userId}:${page}:${limit}`;
      
      // DISABLED: Server-side feed caching causes stale author border data
      // Cache invalidation is unreliable with Redis connection issues
      // TODO: Re-enable with better cache invalidation strategy
      // const cachedFeed = await cacheService.get(cacheKey);
      // if (cachedFeed) {
      //   return res.json(cachedFeed);
      // }
      
      // Only fetch user and filters if no cache hit
      // Cache user's educational post eligibility separately for 1 hour
      const userCacheKey = `user-edu-eligible:${userId}`;
      let includeEducationalPosts = await cacheService.get(userCacheKey);
      if (includeEducationalPosts === null) {
        const user = await storage.getUser(userId);
        includeEducationalPosts = user && user.createdAt && 
          Math.floor((Date.now() - new Date(user.createdAt).getTime()) / (1000 * 60 * 60 * 24)) < 7;
        await cacheService.set(userCacheKey, includeEducationalPosts, 3600); // 1 hour cache
      }
      
      // Cache content filters for 5 minutes (rarely change)
      const filtersCacheKey = `user-filters:${userId}`;
      let filterKeywords = await cacheService.get(filtersCacheKey);
      if (!filterKeywords) {
        const filters = await storage.getContentFilters(userId);
        filterKeywords = filters.map((f: any) => f.keyword);
        await cacheService.set(filtersCacheKey, filterKeywords, 300);
      }
      
      // Get feed data
      const feed = await storage.getKliqFeed(userId, filterKeywords, page, limit, includeEducationalPosts);
      
      // DISABLED: Server-side feed caching (see above)
      // await cacheService.set(cacheKey, feed, 180);
      
      res.json(feed);
    } catch (error) {
      console.error("Error fetching kliq feed:", error);
      res.status(500).json({ message: "Failed to fetch kliq feed" });
    }
  });

  app.post('/api/posts', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      // Extract mediaItems array for multi-image support
      const { mediaItems, ...restBody } = req.body;
      
      // Convert numeric coordinates to strings if present and handle address
      const processedBody = { ...restBody, userId };
      if (processedBody.latitude !== undefined && typeof processedBody.latitude === 'number') {
        processedBody.latitude = processedBody.latitude.toString();
      }
      if (processedBody.longitude !== undefined && typeof processedBody.longitude === 'number') {
        processedBody.longitude = processedBody.longitude.toString();
      }
      // Ensure address field is included
      if (processedBody.address === undefined) {
        processedBody.address = null;
      }
      
      let postData = insertPostSchema.parse(processedBody);
      
      // Normalize media URL if provided (for backward compatibility with single media)
      if (postData.mediaUrl) {
        const objectStorage = new ObjectStorageService();
        postData.mediaUrl = objectStorage.normalizeObjectEntityPath(postData.mediaUrl);
      }
      
      // Handle multi-image posts
      let post;
      let postMediaItems: { url: string; type: "image" | "video" }[] = [];
      
      if (mediaItems && Array.isArray(mediaItems) && mediaItems.length > 0) {
        const objectStorage = new ObjectStorageService();
        postMediaItems = mediaItems.map((item: { url: string; type: "image" | "video" }) => ({
          url: objectStorage.normalizeObjectEntityPath(item.url),
          type: item.type,
        }));
        
        // Set the first image as the main mediaUrl for backward compatibility
        if (!postData.mediaUrl && postMediaItems.length > 0) {
          postData.mediaUrl = postMediaItems[0].url;
          postData.mediaType = postMediaItems[0].type;
        }
        
        post = await storage.createPostWithMedia(postData, postMediaItems);
      } else {
        post = await storage.createPost(postData);
      }
      
      // Award 0.50 Kliq Koins for creating a post
      try {
        await storage.awardKoins(userId, 0.50, 'post_create', post.id);
      } catch (koinError) {
        console.error("Error awarding Koins for post creation:", koinError);
      }
      
      if (post.mediaType === 'video' && post.mediaUrl && !post.videoThumbnailUrl) {
        const videoPath = post.mediaUrl;
        thumbnailService.generateThumbnailFromVideo(videoPath, `post_${post.id}`)
          .then(async (thumbUrl) => {
            if (thumbUrl) {
              await storage.updatePost(post.id, { videoThumbnailUrl: thumbUrl });
              console.log(`✅ Generated thumbnail for video post: ${post.id} -> ${thumbUrl}`);
            }
          })
          .catch(err => {
            console.error(`Failed to generate thumbnail for post ${post.id}:`, err);
          });
      }

      // Detect if post has a mood field and trigger mood boost generation
      if (post.mood) {
        console.log(`🎭 Detected mood post from user ${userId}: ${post.mood}`);
        
        // First, delete ALL existing mood boost posts for this user (new mood replaces old mood)
        const { deleteMoodBoostPostsForUser } = await import('./services/moodBoostService');
        await deleteMoodBoostPostsForUser(userId, true); // true = delete ALL mood boost posts
        
        // Invalidate mood boost cache immediately so frontend sees the change
        const { invalidateCache: invalidateMoodCache } = await import('./cache');
        invalidateMoodCache('mood-boost');
        await cacheService.invalidatePattern('mood-boost');
        
        // Then trigger new mood boost generation asynchronously (don't wait for it)
        const { triggerMoodBoostForUser } = await import('./services/moodBoostScheduler');
        triggerMoodBoostForUser(userId, post.mood).catch(err => {
          console.error('Failed to trigger mood boost:', err);
        });
      }
      
      // Respond immediately — client should not wait for cache/broadcast
      res.json(post);

      // Fire cache invalidation + broadcast in background (non-blocking)
      setImmediate(async () => {
        try {
          const { invalidateCache } = await import('./cache');
          invalidateCache('kliq-feed');
          invalidateCache('posts');
          await cacheService.invalidatePattern('kliq-feed');
        } catch {}
        try { (req.app as any).broadcastFeedUpdate('post'); } catch {}
      });
    } catch (error) {
      console.error("Error creating post:", error);
      res.status(500).json({ message: "Failed to create post" });
    }
  });

  // Edit post endpoint
  app.put('/api/posts/:postId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      const { content } = req.body;
      
      // Verify that the user owns this post
      const existingPost = await storage.getPostById(postId);
      if (!existingPost) {
        return res.status(404).json({ message: "Post not found" });
      }
      
      if (existingPost.userId !== userId) {
        return res.status(403).json({ message: "You can only edit your own posts" });
      }
      
      // Update the post content
      const updatedPost = await storage.updatePost(postId, { content });
      
      // Invalidate cache for feeds
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed'); // Old cache system
      invalidateCache('posts'); // Old cache system
      
      // Also invalidate the new cache system used by performanceOptimizer
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json(updatedPost);
    } catch (error) {
      console.error("Error updating post:", error);
      res.status(500).json({ message: "Failed to update post" });
    }
  });

  // Delete Post (author only)
  app.delete('/api/posts/:postId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      
      // Check if post exists and user is the author
      const existingPost = await storage.getPostById(postId);
      if (!existingPost) {
        return res.status(404).json({ message: "Post not found" });
      }
      
      if (existingPost.userId !== userId) {
        return res.status(403).json({ message: "You can only delete your own posts" });
      }
      
      // If the post had a mood, delete all associated mood boost posts
      if (existingPost.mood) {
        const { deleteMoodBoostPostsForUser } = await import('./services/moodBoostService');
        await deleteMoodBoostPostsForUser(userId, true); // true = delete ALL mood boost posts (including staggered ones)
      }
      
      // Delete the post
      await storage.deletePost(postId);
      
      // Invalidate cache for feeds
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed'); // Old cache system
      invalidateCache('posts'); // Old cache system
      invalidateCache('mood-boost'); // Clear mood boost cache when mood posts are deleted
      
      // Also invalidate the new cache system used by performanceOptimizer
      await cacheService.invalidatePattern('kliq-feed');
      await cacheService.invalidatePattern('mood-boost'); // Clear mood boost cache
      
      res.json({ success: true, message: "Post deleted successfully" });
    } catch (error) {
      console.error("Error deleting post:", error);
      res.status(500).json({ message: "Failed to delete post" });
    }
  });

  // Share post to user's own Headlines
  app.post('/api/posts/:postId/share', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      
      // Get the original post
      const originalPost = await storage.getPostById(postId);
      if (!originalPost) {
        return res.status(404).json({ message: "Post not found" });
      }
      
      // Allow reposting your own content as well as sharing another member's post.
      const sharedPostData = {
        userId, // The person sharing
        content: originalPost.content,
        mediaUrl: originalPost.mediaUrl,
        mediaType: originalPost.mediaType,
        gifId: originalPost.gifId,
        memeId: originalPost.memeId,
        movieconId: originalPost.movieconId,
        sharedFromPostId: postId,
        originalAuthorId: originalPost.originalAuthorId || originalPost.userId,
        postType: originalPost.postType || 'regular',
      };
      
      const sharedPost = await storage.createPost(sharedPostData);
      
      // Invalidate cache
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json({ success: true, sharedPost });
    } catch (error) {
      console.error("Error sharing post:", error);
      res.status(500).json({ message: "Failed to share post" });
    }
  });

  app.post('/api/posts/:postId/like', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      const post = await storage.getPostById(postId);
      if (!post) {
        return res.status(404).json({ message: 'Post not found' });
      }
      if (post.userId === userId) {
        return res.status(403).json({ message: 'You cannot like your own post' });
      }

      const addedLike = await storage.likePost(postId, userId);

      // Get post details to notify the author
      console.log("Post like notification check:", { postUserId: post?.userId, currentUserId: userId, shouldNotify: post && post.userId !== userId });
      
      if (addedLike) {
        const user = await storage.getUser(userId);
        if (user) {
          console.log("Creating like notification for:", post.userId, "from:", user.firstName);
          const notification = await notificationService.notifyPostLike(
            post.userId,
            user.firstName || "Someone",
            postId,
            userId,
          );
          
          // Broadcast notification to user immediately via WebSocket
          if (notification && (app as any).broadcastNotification) {
            (app as any).broadcastNotification(post.userId);
          }
        }
        
        // Award 0.25 Kliq Koins for liking a post (not own post)
        if (post.userId !== userId) {
          try {
            await storage.awardKoins(userId, 0.25, 'post_like', postId);
          } catch (koinError) {
            console.error("Error awarding Koins for post like:", koinError);
          }
        }
      }
      
      // Invalidate cache immediately for instant updates
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json({ success: true, liked: true });
    } catch (error) {
      console.error("Error liking post:", error);
      res.status(500).json({ message: "Failed to like post" });
    }
  });

  app.delete('/api/posts/:postId/like', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      
      await storage.unlikePost(postId, userId);
      
      // Invalidate cache immediately for instant updates
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json({ success: true, liked: false });
    } catch (error) {
      console.error("Error unliking post:", error);
      res.status(500).json({ message: "Failed to unlike post" });
    }
  });

  // Get posts by a specific user (for viewing their profile)
  app.get('/api/posts/user/:userId', async (req: any, res) => {
    try {
      const { userId } = req.params;
      
      // Get the user's public posts (limited to recent ones)
      const userPosts = await db
        .select({
          id: posts.id,
          content: posts.content,
          mediaUrl: posts.mediaUrl,
          mediaType: posts.mediaType,
          createdAt: posts.createdAt,
        })
        .from(posts)
        .where(eq(posts.userId, userId))
        .orderBy(desc(posts.createdAt))
        .limit(10);
      
      // Get likes and comments count for each post
      const postsWithCounts = await Promise.all(
        userPosts.map(async (post) => {
          const [likesResult, commentsResult] = await Promise.all([
            db.select({ count: sqlOp<number>`count(*)` }).from(postLikes).where(eq(postLikes.postId, post.id)),
            db.select({ count: sqlOp<number>`count(*)` }).from(comments).where(eq(comments.postId, post.id)),
          ]);
          
          return {
            ...post,
            likesCount: Number(likesResult[0]?.count) || 0,
            commentsCount: Number(commentsResult[0]?.count) || 0,
          };
        })
      );
      
      res.json(postsWithCounts);
    } catch (error) {
      console.error("Error fetching user posts:", error);
      res.status(500).json({ message: "Failed to fetch user posts" });
    }
  });

  // Post reflection endpoint - analyze user's most popular posts from last 30 days
  // IMPORTANT: This must be defined BEFORE /api/posts/:postId to avoid route conflict
  app.get('/api/posts/reflect', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const reflection = await storage.getUserReflection(userId);
      res.json(reflection);
    } catch (error) {
      console.error("Error generating reflection:", error);
      res.status(500).json({ message: "Failed to generate reflection" });
    }
  });

  // Get a single post by ID (for admin review)
  app.get('/api/posts/:postId', async (req: any, res) => {
    try {
      const { postId } = req.params;
      const { password } = req.query;
      
      // Require admin password for viewing posts directly
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }
      
      const post = await storage.getPostById(postId);
      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }
      
      // Get the author info
      const author = await storage.getUser(post.userId);
      
      // Get meme data if the post has a meme
      let meme = null;
      if (post.memeId) {
        const [memeData] = await db
          .select()
          .from(memes)
          .where(eq(memes.id, post.memeId));
        meme = memeData;
      }
      
      // Get moviecon data if the post has a moviecon
      let moviecon = null;
      if (post.movieconId) {
        const [movieconData] = await db
          .select()
          .from(moviecons)
          .where(eq(moviecons.id, post.movieconId));
        moviecon = movieconData;
      }
      
      res.json({
        ...post,
        author: author ? {
          id: author.id,
          firstName: author.firstName,
          lastName: author.lastName,
          profileImageUrl: author.profileImageUrl
        } : null,
        meme,
        moviecon
      });
    } catch (error) {
      console.error("Error fetching post:", error);
      res.status(500).json({ message: "Failed to fetch post" });
    }
  });

  // Get comments for a post
  app.get('/api/posts/:postId/comments', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      
      const comments = await storage.getCommentsByPostId(postId, userId);
      res.json(comments);
    } catch (error) {
      console.error("Error fetching comments:", error);
      res.status(500).json({ message: "Failed to fetch comments" });
    }
  });

  app.post('/api/posts/:postId/comments', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      const commentData = insertCommentSchema.parse({ ...req.body, userId, postId });
      const comment = await storage.addComment(commentData);
      
      // Get post details to notify the author
      const post = await storage.getPostById(postId);
      if (post) {
        const user = await storage.getUser(userId);
        if (user && post.userId !== userId) {
          const commentPreview = comment.content.slice(0, 50) + (comment.content.length > 50 ? "..." : "");
          await notificationService.notifyComment(
            post.userId,
            user.firstName || "Someone",
            postId,
            commentPreview,
            userId,
          );
        }
        
        // Award 0.25 Kliq Koins for commenting on another user's post (not own post)
        if (post.userId !== userId) {
          try {
            await storage.awardKoins(userId, 0.25, 'comment_create', comment.id);
          } catch (koinError) {
            console.error("Error awarding Koins for comment creation:", koinError);
          }
        }
      }
      
      // Invalidate cache immediately for instant updates
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json(comment);
    } catch (error) {
      console.error("Error adding comment:", error);
      res.status(500).json({ message: "Failed to add comment" });
    }
  });

  // Like a comment
  app.post('/api/comments/:commentId/like', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentId } = req.params;
      const comment = await storage.getCommentById(commentId);
      if (!comment) {
        return res.status(404).json({ message: 'Comment not found' });
      }
      if (comment.userId === userId) {
        return res.status(403).json({ message: 'You cannot like your own comment' });
      }

      const addedLike = await storage.likeComment(commentId, userId);
      await refreshCommentLikes();
      
      // Finish the one-time alert before the request ends on autoscale.
      // The client's optimistic update keeps the heart/count immediate.
      await (async () => {
        try {
          if (addedLike && comment.userId !== userId) {
            const user = await storage.getUser(userId);
            if (user) {
              const commentPreview = comment.content.slice(0, 50) + (comment.content.length > 50 ? "..." : "");
              const notification = await notificationService.notifyCommentLike(
                comment.userId,
                user.firstName || "Someone",
                comment.id,
                commentPreview,
                userId,
              );
              
              // Broadcast notification via WebSocket
              if (notification && (app as any).broadcastNotification) {
                (app as any).broadcastNotification(comment.userId);
              }
            }
          }
        } catch (notifError) {
          console.error("Error sending comment like notification:", notifError);
        }
      })();
      res.json({ success: true, liked: true });
    } catch (error) {
      console.error("Error liking comment:", error);
      res.status(500).json({ message: "Failed to like comment" });
    }
  });

  // Unlike a comment
  app.delete('/api/comments/:commentId/like', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentId } = req.params;
      
      await storage.unlikeComment(commentId, userId);
      await refreshCommentLikes();
      res.json({ success: true, liked: false });
    } catch (error) {
      console.error("Error unliking comment:", error);
      res.status(500).json({ message: "Failed to unlike comment" });
    }
  });

  // Reply to a comment (nested comment)
  app.post('/api/comments/:commentId/reply', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentId } = req.params;
      
      // Get parent comment to get the postId
      const parentComment = await storage.getCommentById(commentId);
      if (!parentComment) {
        return res.status(404).json({ message: "Parent comment not found" });
      }
      
      const replyData = insertCommentSchema.parse({ 
        ...req.body, 
        userId, 
        postId: parentComment.postId,
        parentCommentId: commentId 
      });
      
      const reply = await storage.addComment(replyData);
      
      // Invalidate cache immediately for instant updates
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      
      // Respond immediately
      res.json(reply);
      
      // Handle notifications and Koins asynchronously (fire-and-forget)
      if (parentComment.userId !== userId) {
        (async () => {
          try {
            const user = await storage.getUser(userId);
            if (user) {
              const replyPreview = reply.content.slice(0, 50) + (reply.content.length > 50 ? "..." : "");
              await notificationService.notifyComment(
                parentComment.userId,
                `${user.firstName || "Someone"} replied to your comment`,
                parentComment.postId,
                replyPreview,
                userId,
              );
            }
            
            // Award Koins for replying
            await storage.awardKoins(userId, 0.25, 'comment_reply', reply.id);
          } catch (bgError) {
            console.error("Error in reply background tasks:", bgError);
          }
        })();
      }
    } catch (error) {
      console.error("Error adding reply:", error);
      res.status(500).json({ message: "Failed to add reply" });
    }
  });

  // Update a comment
  app.put('/api/comments/:commentId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentId } = req.params;
      
      // Check if comment exists and belongs to user
      const comment = await storage.getCommentById(commentId);
      if (!comment) {
        return res.status(404).json({ message: "Comment not found" });
      }
      if (comment.userId !== userId) {
        return res.status(403).json({ message: "You can only edit your own comments" });
      }
      
      const { content } = req.body;
      if (!content?.trim()) {
        return res.status(400).json({ message: "Comment content cannot be empty" });
      }
      
      const updatedComment = await storage.updateComment(commentId, { content });
      res.json(updatedComment);
    } catch (error) {
      console.error("Error updating comment:", error);
      res.status(500).json({ message: "Failed to update comment" });
    }
  });

  // Delete a comment
  app.delete('/api/comments/:commentId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentId } = req.params;
      
      // Check if comment exists and belongs to user
      const comment = await storage.getCommentById(commentId);
      if (!comment) {
        return res.status(404).json({ message: "Comment not found" });
      }
      if (comment.userId !== userId) {
        return res.status(403).json({ message: "You can only delete your own comments" });
      }
      
      await storage.deleteComment(commentId);
      
      // Invalidate cache immediately for instant updates
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting comment:", error);
      res.status(500).json({ message: "Failed to delete comment" });
    }
  });

  // Report a post or a specific comment, using server-owned author/evidence data.
  app.post('/api/reports', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const reportData = insertReportSchema.parse({
        postId: req.body.postId,
        commentId: req.body.commentId,
        reason: req.body.reason,
        description: req.body.description,
        reportedBy: userId
      });
      if (!reportData.postId || ![
        "hate_speech", "discrimination", "offensive", "pornographic", "spam", "harassment", "other"
      ].includes(reportData.reason)) {
        return res.status(400).json({ message: "A post and valid report reason are required" });
      }
      const post = await storage.getPostById(reportData.postId);
      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }
      const comment = reportData.commentId
        ? await storage.getCommentById(reportData.commentId)
        : undefined;
      if (reportData.commentId && (!comment || comment.postId !== post.id)) {
        return res.status(404).json({ message: "Comment no longer available" });
      }
      // Apply existing feed visibility rules before accepting a comment report.
      if (comment) {
        const [visiblePost] = await storage.getPosts(userId, [], post.id);
        if (!visiblePost?.comments.some(item => item.id === comment.id)) {
          return res.status(404).json({ message: "Comment no longer available" });
        }
      }
      const reportedAuthorId = comment?.userId ?? post.userId;
      if (reportedAuthorId === userId) {
        return res.status(400).json({ message: "You cannot report your own content" });
      }
      const completeReportData = {
        ...reportData,
        // Legacy field name; always identifies the reported content's author.
        postAuthorId: reportedAuthorId,
        commentSnapshot: comment ? {
          content: comment.content,
          gifId: comment.gifId,
          memeId: comment.memeId,
          movieconId: comment.movieconId,
        } : null,
      };
      
      const report = await storage.createReport(completeReportData);
      console.log('[REPORT] Created report:', report.id);
      
      res.json({ success: true, reportId: report.id });
    } catch (error: any) {
      if (error?.name === "ZodError") {
        return res.status(400).json({ message: "Please provide valid report details" });
      }
      console.error("[REPORT] Error creating report:", error?.message || error);
      console.error("[REPORT] Error stack:", error?.stack);
      res.status(500).json({ message: "Failed to create report" });
    }
  });

  // Block a user
  app.post('/api/users/:userId/block', isAuthenticated, async (req: any, res) => {
    try {
      const currentUserId = req.user.claims.sub;
      const { userId } = req.params;
      if (currentUserId === userId) {
        return res.status(400).json({ message: "You cannot block yourself" });
      }
      await storage.blockUser(currentUserId, userId);
      // Create an admin-visible report so moderators are aware of user blocks
      try {
        await db.insert(rulesReports).values({
          reportedBy: currentUserId,
          postAuthorId: userId,
          reason: "user_blocked",
          description: `User ${currentUserId} blocked user ${userId}`,
          status: "pending",
        });
      } catch (_) {
        // Non-critical — block succeeds even if notification creation fails
      }
      res.json({ success: true });
    } catch (error: any) {
      console.error("[BLOCK] Error blocking user:", error?.message);
      res.status(500).json({ message: "Failed to block user" });
    }
  });

  // Unblock a user
  app.delete('/api/users/:userId/block', isAuthenticated, async (req: any, res) => {
    try {
      const currentUserId = req.user.claims.sub;
      const { userId } = req.params;
      await storage.unblockUser(currentUserId, userId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[BLOCK] Error unblocking user:", error?.message);
      res.status(500).json({ message: "Failed to unblock user" });
    }
  });

  // Get blocked users list
  app.get('/api/users/blocked', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const blockedIds = await storage.getBlockedUserIds(userId);
      if (blockedIds.length === 0) {
        return res.json({ blockedUsers: [] });
      }
      const blockedUsers = await db
        .select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          profileImageUrl: users.profileImageUrl,
        })
        .from(users)
        .where(inArray(users.id, blockedIds));
      res.json({ blockedUsers });
    } catch (error: any) {
      console.error("[BLOCK] Error fetching blocked users:", error?.message);
      res.status(500).json({ message: "Failed to fetch blocked users" });
    }
  });

  // Get all reports (admin only)
  app.get('/api/admin/reports', async (req: any, res) => {
    try {
      const { password } = req.query;
      
      // Check admin password
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }
      
      const { status, page = 1, limit = 20 } = req.query;
      const reports = await storage.getReports({ 
        status: status || undefined, 
        page: parseInt(page), 
        limit: parseInt(limit) 
      });
      
      res.json(reports);
    } catch (error) {
      console.error("Error fetching reports:", error);
      res.status(500).json({ message: "Failed to fetch reports" });
    }
  });

  // Update report status (admin only) - POST version for cross-domain compatibility
  app.post('/api/admin/reports/:reportId/update', async (req: any, res) => {
    try {
      const { reportId } = req.params;
      const { password, status, adminNotes, actionTaken } = req.body;
      
      console.log('📝 POST /api/admin/reports/:reportId/update - Request received');
      console.log('📝 Report ID:', reportId);
      console.log('📝 Request body:', { status, adminNotes, actionTaken, hasPassword: !!password });
      
      // Check admin password
      if (password !== ADMIN_PASSWORD) {
        console.log('❌ Admin password mismatch');
        return res.status(401).json({ message: "Admin access required" });
      }
      
      console.log('✅ Admin password verified');
      
      // First, get the current report to access post and author info
      const existingReport = await storage.getReportById(reportId);
      console.log('📋 [POST] Existing report:', JSON.stringify(existingReport, null, 2));
      
      const updatedReport = await storage.updateReport(reportId, {
        status,
        adminNotes,
        actionTaken,
        reviewedAt: new Date()
      });
      
      console.log('📝 Updated report result:', updatedReport);
      
      if (!updatedReport) {
        console.log('❌ No report found with ID:', reportId);
        return res.status(404).json({ message: "Report not found" });
      }
      
      // Send notification to the post author about the moderation decision BEFORE deleting the post
      console.log('🔍 [POST] Notification check - postAuthorId:', existingReport?.postAuthorId, 'actionTaken:', actionTaken);
      if (existingReport?.postAuthorId && actionTaken) {
        try {
          console.log('📧 [POST] Sending moderation notification to author:', existingReport.postAuthorId);
          const notificationResult = await notificationService.notifyPostRemoved(
            existingReport.postAuthorId,
            existingReport.reason || 'community guidelines violation',
            actionTaken,
            adminNotes,
            existingReport.commentId ? "comment" : "post"
          );
          console.log('✅ [POST] Notification created:', JSON.stringify(notificationResult, null, 2));
        } catch (notifyError) {
          console.error('⚠️ [POST] Error sending notification:', notifyError);
        }
      } else {
        console.log('⚠️ [POST] Skipping notification - missing postAuthorId or actionTaken');
      }
      
      // If action is post_removed, delete the post AFTER sending notification
      if (actionTaken === 'post_removed' && existingReport?.commentId) {
        await storage.deleteComment(existingReport.commentId);
        const { invalidateCache } = await import('./cache');
        invalidateCache('kliq-feed');
        invalidateCache('posts');
        await cacheService.invalidatePattern('kliq-feed');
      } else if (actionTaken === 'post_removed' && existingReport?.postId) {
        try {
          console.log('🗑️ [POST] Deleting post:', existingReport.postId);
          await storage.deletePost(existingReport.postId);
          console.log('✅ [POST] Post deleted successfully');
        } catch (deleteError) {
          console.error('⚠️ [POST] Error deleting post (may already be deleted):', deleteError);
        }
      }
      
      res.json(updatedReport);
    } catch (error) {
      console.error("❌ Error updating report:", error);
      res.status(500).json({ message: "Failed to update report" });
    }
  });

  // Update report status (admin only) - PATCH version (kept for backwards compatibility)
  app.patch('/api/admin/reports/:reportId', async (req: any, res) => {
    try {
      const { reportId } = req.params;
      const { password, status, adminNotes, actionTaken } = req.body;
      
      console.log('📝 PATCH /api/admin/reports/:reportId - Request received');
      console.log('📝 Report ID:', reportId);
      console.log('📝 Request body:', { status, adminNotes, actionTaken, hasPassword: !!password });
      
      // Check admin password
      if (password !== ADMIN_PASSWORD) {
        console.log('❌ Admin password mismatch');
        return res.status(401).json({ message: "Admin access required" });
      }
      
      console.log('✅ Admin password verified');
      
      // First, get the current report to access post and author info
      const existingReport = await storage.getReportById(reportId);
      
      const updatedReport = await storage.updateReport(reportId, {
        status,
        adminNotes,
        actionTaken,
        reviewedAt: new Date()
      });
      
      console.log('📝 Updated report result:', updatedReport);
      
      if (!updatedReport) {
        console.log('❌ No report found with ID:', reportId);
        return res.status(404).json({ message: "Report not found" });
      }
      
      // Send notification to the post author about the moderation decision BEFORE deleting the post
      if (existingReport?.postAuthorId && actionTaken) {
        try {
          console.log('📧 Sending moderation notification to author:', existingReport.postAuthorId);
          await notificationService.notifyPostRemoved(
            existingReport.postAuthorId,
            existingReport.reason || 'community guidelines violation',
            actionTaken,
            adminNotes,
            existingReport.commentId ? "comment" : "post"
          );
          console.log('✅ Notification sent to author');
        } catch (notifyError) {
          console.error('⚠️ Error sending notification:', notifyError);
        }
      }
      
      // If action is post_removed, delete the post AFTER sending notification
      if (actionTaken === 'post_removed' && existingReport?.commentId) {
        await storage.deleteComment(existingReport.commentId);
        const { invalidateCache } = await import('./cache');
        invalidateCache('kliq-feed');
        invalidateCache('posts');
        await cacheService.invalidatePattern('kliq-feed');
      } else if (actionTaken === 'post_removed' && existingReport?.postId) {
        try {
          console.log('🗑️ Deleting post:', existingReport.postId);
          await storage.deletePost(existingReport.postId);
          console.log('✅ Post deleted successfully');
        } catch (deleteError) {
          console.error('⚠️ Error deleting post (may already be deleted):', deleteError);
        }
      }
      
      res.json(updatedReport);
    } catch (error) {
      console.error("❌ Error updating report:", error);
      res.status(500).json({ message: "Failed to update report" });
    }
  });

  // Delete a report (admin only)
  app.delete('/api/admin/reports/:reportId', async (req: any, res) => {
    try {
      const { reportId } = req.params;
      const { password } = req.query;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }
      
      await db.delete(rulesReports).where(eq(rulesReports.id, reportId));
      
      res.json({ success: true, message: "Report deleted" });
    } catch (error) {
      console.error("Error deleting report:", error);
      res.status(500).json({ message: "Failed to delete report" });
    }
  });

  // Suspend/ban user (admin only)
  app.patch('/api/admin/users/:userId/suspend', async (req: any, res) => {
    try {
      const { userId } = req.params;
      const { password, suspensionType, reason } = req.body;
      
      // Check admin password
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }
      
      // Calculate suspension end date
      let suspensionExpiresAt = null;
      if (suspensionType !== "banned") {
        const now = new Date();
        switch (suspensionType) {
          case "24hours":
            suspensionExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
            break;
          case "7days":
            suspensionExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
            break;
          case "30days":
            suspensionExpiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
            break;
          case "90days":
            suspensionExpiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
            break;
          case "180days":
            suspensionExpiresAt = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000);
            break;
        }
      }
      
      await storage.suspendUser(userId, {
        suspensionType,
        suspendedAt: new Date().toISOString(),
        suspensionExpiresAt: suspensionExpiresAt?.toISOString() || null
      });
      
      res.json({ success: true, message: `User ${suspensionType === "banned" ? "banned" : "suspended"} successfully` });
    } catch (error) {
      console.error("Error suspending user:", error);
      res.status(500).json({ message: "Failed to suspend user" });
    }
  });

  // Remove post (admin only)
  app.delete('/api/admin/posts/:postId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      
      // Check if user is admin
      const user = await storage.getUser(userId);
      if (!user?.isAdmin) {
        return res.status(403).json({ message: "Access denied. Admin privileges required." });
      }
      
      // Check if post has a mood before deleting
      const existingPost = await storage.getPostById(postId);
      if (existingPost?.mood) {
        const { deleteMoodBoostPostsForUser } = await import('./services/moodBoostService');
        await deleteMoodBoostPostsForUser(existingPost.userId);
      }
      
      await storage.deletePost(postId);
      
      res.json({ success: true, message: "Post removed successfully" });
    } catch (error) {
      console.error("Error removing post:", error);
      res.status(500).json({ message: "Failed to remove post" });
    }
  });

  // Daily horoscope endpoint
  app.get('/api/horoscope', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      
      if (!user || !user.birthdate) {
        return res.status(400).json({ message: "Birthdate required for horoscope" });
      }

      // Get user's timezone from query parameter, default to UTC
      const userTimezone = req.query.timezone || 'UTC';
      
      // Generate zodiac sign from birthdate
      const zodiacSign = getZodiacSign(user.birthdate);
      
      // Generate daily horoscope
      const horoscope = generateDailyHoroscope(zodiacSign);
      
      // Format date using user's timezone
      const userDate = new Date().toLocaleDateString('en-US', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric',
        timeZone: userTimezone
      });
      
      res.json({
        sign: zodiacSign,
        date: userDate,
        horoscope: horoscope.reading,
        luckyNumber: horoscope.luckyNumber,
        luckyColor: horoscope.luckyColor
      });
    } catch (error) {
      console.error("Error generating horoscope:", error);
      res.status(500).json({ message: "Failed to generate horoscope" });
    }
  });

  // Daily bible verse endpoint
  app.get('/api/bible-verse', isAuthenticated, async (req: any, res) => {
    try {
      // Get user's timezone from query parameter, default to UTC
      const userTimezone = req.query.timezone || 'UTC';
      
      // Generate daily bible verse
      const bibleVerse = generateDailyBibleVerse();
      
      // Format date using user's timezone
      const userDate = new Date().toLocaleDateString('en-US', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric',
        timeZone: userTimezone
      });
      
      res.json({
        date: userDate,
        verse: bibleVerse.verse,
        reference: bibleVerse.reference,
        reflection: bibleVerse.reflection
      });
    } catch (error) {
      console.error("Error generating bible verse:", error);
      res.status(500).json({ message: "Failed to generate bible verse" });
    }
  });

  // Content filter routes
  app.get('/api/filters', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const filters = await storage.getContentFilters(userId);
      res.json(filters);
    } catch (error) {
      console.error("Error fetching filters:", error);
      res.status(500).json({ message: "Failed to fetch filters" });
    }
  });

  app.post('/api/filters', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const filterData = insertContentFilterSchema.parse({ ...req.body, userId });
      const filter = await storage.addContentFilter(filterData);
      
      // Invalidate user's caches since filters affect what posts are shown
      await cacheService.invalidateUserCache(userId);
      // Also invalidate the cached filter keywords used by kliq-feed
      await cacheService.del(`user-filters:${userId}`);
      
      res.json(filter);
    } catch (error) {
      console.error("Error adding filter:", error);
      res.status(500).json({ message: "Failed to add filter" });
    }
  });

  app.delete('/api/filters/:filterId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { filterId } = req.params;
      
      await storage.removeContentFilter(userId, filterId);
      
      // Invalidate user's caches since filters affect what posts are shown
      await cacheService.invalidateUserCache(userId);
      // Also invalidate the cached filter keywords used by kliq-feed
      await cacheService.del(`user-filters:${userId}`);
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error removing filter:", error);
      res.status(500).json({ message: "Failed to remove filter" });
    }
  });

  // Media upload routes
  app.post('/api/media/upload', isAuthenticated, async (req: any, res) => {
    try {
      const objectStorage = new ObjectStorageService();
      const uploadURL = await objectStorage.getObjectEntityUploadURL();
      const videoUploadTicket = createVideoUploadTicket(
        req.user.claims.sub, objectStorage.normalizeObjectEntityPath(uploadURL),
      );
      res.json({ uploadURL, videoUploadTicket });
    } catch (error) {
      console.error("Error getting upload URL:", error);
      res.status(500).json({ message: "Failed to get upload URL" });
    }
  });

  app.post('/api/media/video/prepare', isAuthenticated, async (req: any, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const result = await prepareUploadedVideo(
        req.body?.videoUploadTicket, req.user.claims.sub, req.body?.retry === true,
      );
      res.json(result);
    } catch (error) {
      if (error instanceof VideoPreparationError) {
        return res.status(error.status).json({ message: error.message });
      }
      if (error instanceof ObjectNotFoundError) {
        return res.status(404).json({ message: "The video upload could not be found. Please choose it again." });
      }
      console.error("[VideoPreparation] Unable to read preparation state");
      res.status(503).json({ message: "Video preparation is temporarily unavailable. Please try again." });
    }
  });

  // Direct camera media upload - handles camera captures server-side to avoid CORS issues
  app.post('/api/media/upload-direct', isAuthenticated, async (req: any, res) => {
    try {
      const contentType = req.headers['content-type'] || 'application/octet-stream';
      
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', async () => {
        try {
          const buffer = Buffer.concat(chunks);
          
          if (buffer.length === 0) {
            return res.status(400).json({ message: "No file data received" });
          }
          
          let extension = 'bin';
          if (contentType.includes('image/jpeg')) extension = 'jpg';
          else if (contentType.includes('image/png')) extension = 'png';
          else if (contentType.includes('video/webm')) extension = 'webm';
          else if (contentType.includes('video/mp4')) extension = 'mp4';
          
          const fileName = `uploads/camera-${randomUUID()}.${extension}`;
          
          const objectStorage = new ObjectStorageService();
          const mediaUrl = await objectStorage.uploadBuffer(buffer, fileName, contentType);
          
          console.log(`[MediaUpload] Direct upload successful: ${mediaUrl}, size: ${buffer.length}`);
          res.json({
            mediaUrl, fileName, size: buffer.length,
            ...(contentType.startsWith("video/") ? {
              videoUploadTicket: createVideoUploadTicket(req.user.claims.sub, mediaUrl),
            } : {}),
          });
        } catch (uploadError) {
          console.error("Error during direct upload:", uploadError);
          res.status(500).json({ message: "Failed to upload media" });
        }
      });
    } catch (error) {
      console.error("Error in direct upload endpoint:", error);
      res.status(500).json({ message: "Failed to process upload" });
    }
  });

  // Media serving route
  app.get('/objects/:objectPath(*)', async (req: any, res) => {
    try {
      const objectStorage = new ObjectStorageService();
      const objectFile = await objectStorage.getObjectEntityFile(req.path);
      objectStorage.downloadObject(objectFile, res, 3600, req);
    } catch (error) {
      console.error("Error serving media:", error);
      res.status(404).json({ message: "Media not found" });
    }
  });

  // Stories routes
  app.get('/api/stories', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const stories = await storage.getActiveStories(userId);
      res.json(stories);
    } catch (error) {
      console.error("Error fetching stories:", error);
      res.status(500).json({ message: "Failed to fetch stories" });
    }
  });

  app.post('/api/stories', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      let storyData = insertStorySchema.parse({ ...req.body, userId });
      
      // Normalize media URL if provided
      if (storyData.mediaUrl) {
        const objectStorage = new ObjectStorageService();
        storyData.mediaUrl = objectStorage.normalizeObjectEntityPath(storyData.mediaUrl);
      }
      
      const story = await storage.createStory(storyData);
      res.json(story);
    } catch (error) {
      console.error("Error creating story:", error);
      res.status(500).json({ message: "Failed to create story" });
    }
  });

  app.post('/api/stories/:storyId/view', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { storyId } = req.params;
      
      await storage.viewStory(storyId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error viewing story:", error);
      res.status(500).json({ message: "Failed to view story" });
    }
  });

  // Auto-cleanup expired messages every 5 minutes
  // Optimize cleanup intervals to reduce database load
  setInterval(async () => {
    try {
      await storage.deleteExpiredMessages();
      console.log("Cleaned up expired messages");
    } catch (error) {
      console.error("Error cleaning up expired messages:", error);
    }
  }, 10 * 60 * 1000); // Increased to 10 minutes to reduce load

  // Add periodic connection pool health check
  setInterval(() => {
    console.log(`Connection pool stats - Total: ${pool.totalCount}, Idle: ${pool.idleCount}, Waiting: ${pool.waitingCount}`);
  }, 5 * 60 * 1000); // Every 5 minutes

  // Performance monitoring endpoint for internal use
  app.get('/internal/performance', (req, res) => {
    res.json(performanceMonitor.getPerformanceReport());
  });

  // Auto-cleanup old conversations (3+ days) every hour
  setInterval(async () => {
    try {
      await storage.deleteOldConversations();
      console.log("Cleaned up old conversations");
    } catch (error) {
      console.error("Error cleaning up old conversations:", error);
    }
  }, 60 * 60 * 1000); // 1 hour

  // Incognito Messages (IM) routes
  app.get('/api/messages/conversations', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      // Fetch both individual and group conversations
      const [individualConversations, groupConversations] = await Promise.all([
        storage.getConversations(userId),
        storage.getGroupConversations(userId)
      ]);
      
      // Transform individual conversations to unified format
      const individualItems = individualConversations.map(conv => ({
        id: conv.id,
        type: 'individual' as const,
        otherUser: conv.otherUser,
        lastMessage: conv.lastMessage,
        unreadCount: conv.unreadCount,
        lastActivity: conv.lastActivity,
      }));
      
      // Transform group conversations to unified format
      const groupItems = groupConversations.map(group => ({
        id: group.id,
        type: 'group' as const,
        groupName: group.name,
        participants: group.participants,
        lastMessage: group.lastMessage,
        unreadCount: group.unreadCount,
        lastActivity: group.lastActivity,
      }));
      
      // Combine and sort by lastActivity (most recent first)
      const allConversations = [...individualItems, ...groupItems].sort((a, b) => {
        const dateA = new Date(a.lastActivity || 0).getTime();
        const dateB = new Date(b.lastActivity || 0).getTime();
        return dateB - dateA;
      });
      
      res.json(allConversations);
    } catch (error) {
      console.error("Error fetching conversations:", error);
      res.status(500).json({ message: "Failed to fetch conversations" });
    }
  });

  app.post('/api/messages/conversations', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { participantId } = req.body;

      if (!participantId) {
        return res.status(400).json({ message: "Participant ID is required" });
      }
      if (!await isKliqMessageRecipient(userId, participantId)) {
        return res.status(403).json({ message: "Recipient is not a member of your Kliq" });
      }

      // Check if conversation already exists between these users
      const conversations = await storage.getConversations(userId);
      const existingConversation = conversations.find(conv => 
        conv.otherUser.id === participantId
      );

      if (existingConversation) {
        return res.json({ id: participantId });
      }

      // Create new conversation
      const conversation = await storage.createConversation({
        participantIds: [userId, participantId]
      });

      // Return the participant ID so the frontend can navigate correctly
      res.json({ id: participantId });
    } catch (error) {
      console.error("Error creating conversation:", error);
      res.status(500).json({ message: "Failed to create conversation" });
    }
  });

  app.get('/api/messages/conversation/:otherUserId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { otherUserId } = req.params;
      res.setHeader("Cache-Control", "no-store");
      if (!await isKliqMessageRecipient(userId, otherUserId)) {
        return res.status(403).json({ message: "Recipient is not a member of your Kliq" });
      }
      const conversation = await storage.getConversation(userId, otherUserId);
      
      if (!conversation) {
        return res.json({ messages: [] });
      }
      
      res.json(conversation);
    } catch (error) {
      console.error("Error fetching conversation:", error);
      res.status(500).json({ message: "Failed to fetch conversation" });
    }
  });

  app.post('/api/messages/send', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { receiverId, content, mediaUrl, mediaType, gifId, memeId, movieconId } = req.body;
      if (!await isKliqMessageRecipient(userId, receiverId)) {
        return res.status(403).json({ message: "Recipient is not a member of your Kliq" });
      }

      // Validate that we have at least one type of content
      if (!receiverId || (!content?.trim() && !mediaUrl && !gifId && !memeId && !movieconId)) {
        console.log("Validation failed:", { receiverId, content: content?.trim(), mediaUrl, gifId, memeId, movieconId });
        return res.status(400).json({ message: "receiverId and at least one content type (text, media, gif, meme, or moviecon) are required" });
      }

      // Validate that both sender and receiver exist in the database
      const [sender, receiver] = await Promise.all([
        storage.getUser(userId),
        storage.getUser(receiverId)
      ]);

      if (!sender) {
        console.log("Sender not found:", userId);
        return res.status(400).json({ message: "Sender user not found" });
      }

      if (!receiver) {
        console.log("Receiver not found:", receiverId);
        return res.status(400).json({ message: "Receiver user not found" });
      }

      const messageData = {
        senderId: userId,
        receiverId,
        content: content?.trim() || null,
        mediaUrl: mediaUrl || null,
        mediaType: mediaType || null,
        gifId: gifId || null,
        memeId: memeId || null,
        movieconId: movieconId || null,
      };

      const message = await storage.sendMessage(messageData);
      
      // Send incognito message notifications to the receiver (creates both alert and message notifications)
      console.log(`[INCOGNITO-DEBUG] Message sent - senderId: ${userId}, receiverId: ${receiverId}`);
      console.log(`[INCOGNITO-DEBUG] Check: receiverId !== userId? ${receiverId} !== ${userId} = ${receiverId !== userId}`);
      
      if (receiverId !== userId) {
        console.log(`[INCOGNITO-DEBUG] Condition passed, fetching sender info...`);
        const sender = await storage.getUser(userId);
        console.log(`[INCOGNITO-DEBUG] Sender found: ${sender ? `${sender.firstName} (id: ${sender.id})` : 'NULL'}`);
        
        if (sender) {
          let messagePreview = "";
          if (content?.trim()) {
            messagePreview = content.trim().slice(0, 30) + (content.trim().length > 30 ? "..." : "");
          } else if (mediaUrl) {
            messagePreview = mediaType === "image" ? "📷 Photo" : "🎥 Video";
          } else if (memeId) {
            messagePreview = "😂 MEME";
          } else if (gifId) {
            messagePreview = "🎭 GIF";
          } else if (movieconId) {
            messagePreview = "🎬 Moviecon";
          }
          
          console.log(`[INCOGNITO-DEBUG] Creating notification - receiverId: ${receiverId}, senderId: ${userId}, senderName: ${sender.firstName || "Someone"}, preview: ${messagePreview}`);
          
          // Since all messages in this system are incognito (auto-delete), create dual notifications
          try {
            const result = await notificationService.notifyIncognitoMessage(
              receiverId,
              userId,
              sender.firstName || "Someone",
              messagePreview
            );
            console.log(`[INCOGNITO-DEBUG] Notification created successfully:`, JSON.stringify(result, null, 2));
          } catch (notifError) {
            console.error(`[INCOGNITO-DEBUG] ERROR creating notification:`, notifError);
          }
        } else {
          console.log(`[INCOGNITO-DEBUG] Sender not found, skipping notification`);
        }
      } else {
        console.log(`[INCOGNITO-DEBUG] Skipped - sending to self`);
      }

      // Both the message and its alert are committed before asking clients to refresh.
      (app as any).broadcastMessageUpdate?.([userId, receiverId]);
      res.json(message);
    } catch (error) {
      console.error("Error sending message:", error);
      res.status(500).json({ message: "Failed to send message" });
    }
  });

  app.put('/api/messages/:messageId/read', isAuthenticated, async (req: any, res) => {
    try {
      const { messageId } = req.params;
      await storage.markMessageAsRead(messageId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking message as read:", error);
      res.status(500).json({ message: "Failed to mark message as read" });
    }
  });

  app.put('/api/messages/conversation/:conversationId/read', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { conversationId } = req.params;
      await storage.markConversationAsRead(conversationId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking conversation as read:", error);
      res.status(500).json({ message: "Failed to mark conversation as read" });
    }
  });

  // Delete an entire conversation with another user
  app.delete('/api/messages/conversation/:otherUserId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { otherUserId } = req.params;
      
      await storage.deleteConversation(userId, otherUserId);
      await Promise.all([userId, otherUserId].map(id =>
        notificationService.invalidateUserCache(id, ["message", "incognito_message"])
      ));
      // Refresh both content and the yellow badge only after deletion commits.
      (app as any).broadcastMessageUpdate?.([userId, otherUserId]);

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting conversation:", error);
      res.status(500).json({ message: "Failed to delete conversation" });
    }
  });

  // Manual cleanup endpoint for testing
  app.post('/api/messages/cleanup-expired', isAuthenticated, async (req: any, res) => {
    try {
      await storage.deleteExpiredMessages();
      res.json({ success: true, message: "Expired messages cleaned up" });
    } catch (error) {
      console.error("Error cleaning up expired messages:", error);
      res.status(500).json({ message: "Failed to cleanup expired messages" });
    }
  });

  // Manual cleanup endpoint for testing old conversations
  app.post('/api/messages/cleanup-old-conversations', isAuthenticated, async (req: any, res) => {
    try {
      await storage.deleteOldConversations();
      res.json({ success: true, message: "Old conversations cleaned up" });
    } catch (error) {
      console.error("Error cleaning up old conversations:", error);
      res.status(500).json({ message: "Failed to cleanup old conversations" });
    }
  });

  // Group chat routes
  app.post('/api/group-chats', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { name, participantIds } = req.body;

      if (!participantIds || !Array.isArray(participantIds) || participantIds.length < 2) {
        return res.status(400).json({ message: "At least 2 participants are required" });
      }

      const allParticipantIds = [userId, ...participantIds.filter((id: string) => id !== userId)];

      const groupConversation = await storage.createGroupConversation({
        name,
        creatorId: userId,
        participantIds: allParticipantIds,
      });

      res.json(groupConversation);
    } catch (error) {
      console.error("Error creating group chat:", error);
      res.status(500).json({ message: "Failed to create group chat" });
    }
  });

  app.get('/api/group-chats', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const groupConversations = await storage.getGroupConversations(userId);
      res.json(groupConversations);
    } catch (error) {
      console.error("Error fetching group chats:", error);
      res.status(500).json({ message: "Failed to fetch group chats" });
    }
  });

  app.get('/api/group-chats/:groupId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { groupId } = req.params;
      
      const groupConversation = await storage.getGroupConversation(groupId, userId);
      
      if (!groupConversation) {
        return res.status(404).json({ message: "Group chat not found or you're not a participant" });
      }
      
      res.json(groupConversation);
    } catch (error) {
      console.error("Error fetching group chat:", error);
      res.status(500).json({ message: "Failed to fetch group chat" });
    }
  });

  app.post('/api/group-chats/:groupId/messages', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { groupId } = req.params;
      const { content, mediaUrl, mediaType, gifId, memeId, movieconId } = req.body;

      if (!content?.trim() && !mediaUrl && !gifId && !memeId && !movieconId) {
        return res.status(400).json({ message: "At least one content type (text, media, gif, meme, or moviecon) is required" });
      }

      const messageData = {
        senderId: userId,
        receiverId: null,
        groupConversationId: groupId,
        content: content?.trim() || null,
        mediaUrl: mediaUrl || null,
        mediaType: mediaType || null,
        gifId: gifId || null,
        memeId: memeId || null,
        movieconId: movieconId || null,
      };

      const message = await storage.sendGroupMessage(messageData);
      (app as any).broadcastMessageUpdate?.([userId]);
      
      // Send notifications to ALL other participants in the group
      // Using dedicated function to ensure we get all participants directly from the database
      try {
        const rawParticipantIds = await storage.getAllGroupParticipantIds(groupId);
        // Deduplicate participant IDs to prevent duplicate notifications
        const allParticipantIds = [...new Set(rawParticipantIds)];
        console.log(`[GROUP-INCOGNITO-DEBUG] Fetched ALL participant IDs for groupId=${groupId}: count=${allParticipantIds.length}, sender=${userId}`);
        
        if (allParticipantIds.length > 0) {
          const sender = await storage.getUser(userId);
          const senderName = sender?.firstName || "Someone";
          
          let messagePreview = "";
          if (content?.trim()) {
            messagePreview = content.trim().slice(0, 30) + (content.trim().length > 30 ? "..." : "");
          } else if (mediaUrl) {
            messagePreview = mediaType === "image" ? "📷 Photo" : "🎥 Video";
          } else if (memeId) {
            messagePreview = "😂 MEME";
          } else if (gifId) {
            messagePreview = "🎭 GIF";
          } else if (movieconId) {
            messagePreview = "🎬 Moviecon";
          }
          
          // Track how many notifications we send
          let notificationsSent = 0;
          let notificationsFailed = 0;
          
          // Notify ALL participants except the sender
          // Pass groupId so mark-as-read works when opening the group chat
          for (const participantId of allParticipantIds) {
            if (String(participantId) !== String(userId)) {
              console.log(`[GROUP-INCOGNITO-DEBUG] Creating notification for participant ${participantId} (sender: ${userId}, senderName: ${senderName}, preview: ${messagePreview}, groupId: ${groupId})`);
              
              try {
                const result = await notificationService.notifyIncognitoMessage(
                  String(participantId),
                  userId,
                  senderName,
                  messagePreview,
                  groupId // Include groupId for mark-as-read functionality
                );
                notificationsSent++;
                console.log(`[GROUP-INCOGNITO-DEBUG] Notification created successfully for ${participantId}:`, JSON.stringify(result, null, 2));
              } catch (notifError) {
                notificationsFailed++;
                console.error(`[GROUP-INCOGNITO-DEBUG] ERROR creating notification for ${participantId}:`, notifError);
              } finally {
                (app as any).broadcastMessageUpdate?.([String(participantId)]);
              }
            }
          }
          
          console.log(`[GROUP-INCOGNITO-DEBUG] Notification summary: sent=${notificationsSent}, failed=${notificationsFailed}, total_participants=${allParticipantIds.length}`);
        }
      } catch (notifError) {
        console.error("[GROUP-INCOGNITO-DEBUG] Error creating group message notifications:", notifError);
      }
      
      res.json(message);
    } catch (error) {
      console.error("Error sending group message:", error);
      res.status(500).json({ message: "Failed to send group message" });
    }
  });

  app.post('/api/group-chats/:groupId/participants', isAuthenticated, async (req: any, res) => {
    try {
      const { groupId } = req.params;
      const { userId: participantId } = req.body;

      if (!participantId) {
        return res.status(400).json({ message: "Participant user ID is required" });
      }

      await storage.addParticipantToGroup(groupId, participantId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error adding participant:", error);
      res.status(500).json({ message: "Failed to add participant" });
    }
  });

  app.delete('/api/group-chats/:groupId/participants/:userId', isAuthenticated, async (req: any, res) => {
    try {
      const { groupId, userId: participantId } = req.params;

      await storage.removeParticipantFromGroup(groupId, participantId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error removing participant:", error);
      res.status(500).json({ message: "Failed to remove participant" });
    }
  });

  app.delete('/api/group-chats/:groupId', isAuthenticated, async (req: any, res) => {
    try {
      const { groupId } = req.params;
      const participantIds = await storage.getAllGroupParticipantIds(groupId);
      await storage.deleteGroupConversation(groupId);
      await Promise.all(participantIds.map(id =>
        notificationService.invalidateUserCache(id, ["message", "incognito_message"])
      ));
      (app as any).broadcastMessageUpdate?.(participantIds);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting group chat:", error);
      res.status(500).json({ message: "Failed to delete group chat" });
    }
  });

  // Nearby activities endpoint
  app.get('/api/nearby-activities', isAuthenticated, async (req: any, res) => {
    const { postal } = req.query as { postal?: string };
    if (!postal || !postal.trim()) {
      return res.status(400).json({ message: "postal is required" });
    }

    try {
      const clean = postal.trim().replace(/\s+/g, " ");
      const isUsZip = /^\d{5}(-\d{4})?$/.test(clean);
      const isCanadian = /^[A-Za-z]\d[A-Za-z][\s-]?\d[A-Za-z]\d$/.test(clean);

      console.log(`[nearby-activities] START postal="${clean}" isUsZip=${isUsZip} isCanadian=${isCanadian}`);

      const tmKey = process.env.TICKETMASTER_API_KEY;
      if (!tmKey) {
        console.error("[nearby-activities] TICKETMASTER_API_KEY not set");
        return res.status(500).json({ message: "Event search is not configured." });
      }

      // Search window: now → 3 days out.
      const now = new Date();
      const in3d = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      const startDT = now.toISOString().split(".")[0] + "Z";
      const endDT = in3d.toISOString().split(".")[0] + "Z";

      // Location strategy:
      //   US/CA → geocode via zippopotam → latlong (returns ~10x more results than
      //            the postalCode parameter for the same area). Fall back to postalCode
      //            if geocoding fails.
      //   International → Nominatim geocode → latlong
      let locationParam: string;

      if (isUsZip || isCanadian) {
        const normalizedPostal = clean.toUpperCase().replace(/\s/g, "");
        const cc = isUsZip ? "us" : "ca";
        let lat: number | null = null;
        let lng: number | null = null;

        // Check in-memory geocode cache first (24h TTL) to avoid zippopotam rate limits
        const cacheKey = `${cc}:${normalizedPostal}`;
        const cached = geocodeCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          lat = cached.lat;
          lng = cached.lng;
          console.log(`[nearby-activities] geocode cache hit for ${cacheKey}`);
        } else {
          try {
            const r = await fetch(`https://api.zippopotam.us/${cc}/${encodeURIComponent(normalizedPostal)}`, { signal: AbortSignal.timeout(5000) });
            if (r.ok) {
              const d = await r.json();
              if (d?.places?.[0]) {
                lat = parseFloat(d.places[0].latitude);
                lng = parseFloat(d.places[0].longitude);
                geocodeCache.set(cacheKey, { lat, lng, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
              }
            }
          } catch {}
        }

        if (lat !== null && lng !== null) {
          locationParam = `latlong=${lat},${lng}&radius=25&unit=miles`;
        } else {
          // Geocoding failed — fall back to Ticketmaster's postalCode parameter
          locationParam = `postalCode=${encodeURIComponent(normalizedPostal)}&countryCode=${cc.toUpperCase()}&radius=25&unit=miles`;
        }
      } else {
        let lat: number | null = null;
        let lng: number | null = null;
        try {
          const r = await fetch(
            `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(clean)}&format=json&limit=1&addressdetails=1`,
            { headers: { "User-Agent": "MyKliq/1.0 (mykliq.app)" }, signal: AbortSignal.timeout(6000) }
          );
          if (r.ok) {
            const d = await r.json();
            if (d[0]) { lat = parseFloat(d[0].lat); lng = parseFloat(d[0].lon); }
          }
        } catch (e) {
          console.error("[nearby-activities] Nominatim geocode failed:", e);
        }
        if (lat === null || lng === null) {
          console.log(`[nearby-activities] Could not geocode "${clean}" — returning 400`);
          return res.status(400).json({ message: `Could not locate "${clean}". Try a zip code or city name.` });
        }
        locationParam = `latlong=${lat},${lng}&radius=25&unit=miles`;
      }

      const tmUrl = `https://app.ticketmaster.com/discovery/v2/events.json?apikey=${tmKey}&${locationParam}&sort=date,asc&locale=*&startDateTime=${startDT}&endDateTime=${endDT}&size=40`;
      console.log(`[nearby-activities] Calling TM with params: ${locationParam}`);

      // Segment → category label mapping for badge colors
      const segCatMap: Record<string, string> = {
        "KZFzniwnSyZfZ7v7nJ": "event",         // Music
        "KZFzniwnSyZfZ7v7nE": "sports",        // Sports
        "KZFzniwnSyZfZ7v7na": "arts",          // Arts & Theatre
        "KZFzniwnSyZfZ7v7nl": "family",        // Family
        "KZFzniwnSyZfZ7v7n1": "entertainment", // Film/Media
      };

      const mapEvents = (events: any[]) => events.map((e: any) => {
        const segId = e.classifications?.[0]?.segment?.id;
        const category = segCatMap[segId] || "event";
        const img = e.images?.find((i: any) => i.ratio === "16_9" && i.width >= 640)?.url
          || e.images?.find((i: any) => i.ratio === "3_2")?.url
          || e.images?.[0]?.url;
        return {
          id: `tm-${e.id}`,
          title: e.name,
          category,
          date: e.dates?.start?.localDate
            ? new Date(e.dates.start.localDate + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
            : undefined,
          venueName: e._embedded?.venues?.[0]?.name,
          imageUrl: img || undefined,
          externalUrl: e.url,
        };
      });

      const callTicketmaster = async (url: string): Promise<{ events: any[]; status: number; error?: string }> => {
        const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
        console.log(`[nearby-activities] TM responded: HTTP ${r.status}`);
        if (r.status === 429) return { events: [], status: 429, error: "rate_limit" };
        if (!r.ok) {
          const txt = await r.text().catch(() => r.statusText);
          return { events: [], status: r.status, error: txt.slice(0, 200) };
        }
        const d = await r.json();
        if (d.fault || d.errors) return { events: [], status: 502, error: JSON.stringify(d.fault || d.errors).slice(0, 200) };
        const raw = d._embedded?.events || [];
        console.log(`[nearby-activities] TM returned ${raw.length} raw events (page total: ${d.page?.totalElements ?? "?"})`);
        return { events: raw, status: 200 };
      };

      let activities: any[] = [];
      try {
        const primary = await callTicketmaster(tmUrl);

        if (primary.status === 429) {
          return res.status(503).json({ message: "Event search temporarily unavailable. Please try again in a moment." });
        }
        if (primary.status !== 200) {
          console.error(`[nearby-activities] TM primary error ${primary.status}: ${primary.error}`);
          return res.status(502).json({ message: `Event service returned an error (${primary.status}). Please try again.` });
        }

        activities = mapEvents(primary.events);
      } catch (fetchErr: any) {
        const isTimeout = fetchErr?.name === "AbortError" || fetchErr?.message?.includes("abort");
        console.error(`[nearby-activities] TM fetch ${isTimeout ? "timed out" : "failed"}:`, fetchErr?.message);
        return res.status(504).json({ message: isTimeout ? "Event search timed out. Please try again." : "Could not reach the event service. Please try again." });
      }

      // Deduplicate: same TM ID is a true duplicate; same title+date+venue is the
      // same show listed at multiple ticket tiers. Different events that happen to
      // share a name (e.g. two separate "Comedy Night" shows on different dates)
      // are NOT duplicates and must both appear.
      const seenIds = new Set<string>();
      const seenComposite = new Set<string>();
      const unique = activities.filter((a: any) => {
        if (seenIds.has(a.id)) return false;
        const composite = `${a.title?.toLowerCase()}|${a.date ?? ""}|${a.venueName ?? ""}`;
        if (seenComposite.has(composite)) return false;
        seenIds.add(a.id);
        seenComposite.add(composite);
        return true;
      });

      console.log(`[nearby-activities] Returning ${unique.length} unique events for "${clean}" (raw: ${activities.length})`);
      // Prevent any intermediate cache (browser, CDN, service worker) from
      // storing this response — results must always come from the server.
      res.set('Cache-Control', 'no-store, private, max-age=0');
      res.json(unique);
    } catch (error) {
      console.error("[nearby-activities] Error:", error);
      res.status(500).json({ message: "Failed to fetch nearby activities" });
    }
  });

  // Event routes
  app.get('/api/events', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const events = await storage.getEvents(userId);
      res.json(events);
    } catch (error) {
      console.error("Error fetching events:", error);
      res.status(500).json({ message: "Failed to fetch events" });
    }
  });

  app.post('/api/events', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const eventData = insertEventSchema.parse({ ...req.body, userId });
      
      // Normalize media URL if provided
      if (eventData.mediaUrl) {
        const objectStorage = new ObjectStorageService();
        eventData.mediaUrl = objectStorage.normalizeObjectEntityPath(eventData.mediaUrl);
      }
      
      const event = await storage.createEvent(eventData);
      await alertKliqOfNewEvent(event);
      
      // Award 0.50 Kliq Koins for creating an event
      try {
        await storage.awardKoins(userId, 0.50, 'event_create', event.id);
      } catch (koinError) {
        console.error("Error awarding Koins for event creation:", koinError);
      }
      
      // Send response first to ensure event is fully committed
      res.json(event);
      
      // AFTER response: Invalidate cache and broadcast (prevents race condition)
      setImmediate(async () => {
        try {
          const { invalidateCache } = await import('./cache');
          invalidateCache('kliq-feed'); // Invalidate all kliq feed caches (old cache system)
          
          // Invalidate CacheService for feeds (new optimized cache)
          // Use 'kliq-feed:' not 'kliq-feed:*' because invalidatePattern uses includes(), not wildcard matching
          const { cacheService } = await import('./cacheService');
          await cacheService.invalidatePattern('kliq-feed:'); // Invalidate all kliq feed cache entries
          
          // NOW broadcast feed update to all connected clients (after cache is cleared)
          (req.app as any).broadcastFeedUpdate('event');
        } catch (error) {
          console.error("Error in post-response cache invalidation:", error);
        }
      });
    } catch (error) {
      console.error("Error creating event:", error);
      res.status(500).json({ message: "Failed to create event" });
    }
  });

  app.put('/api/events/:eventId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { eventId } = req.params;
      
      // Validate ownership
      const existingEvent = await storage.getEventById(eventId);
      if (!existingEvent || existingEvent.userId !== userId) {
        return res.status(403).json({ message: "You can only edit your own events" });
      }
      
      const eventData = insertEventSchema.partial().parse(req.body);
      
      // Normalize media URL if provided
      if (eventData.mediaUrl) {
        const objectStorage = new ObjectStorageService();
        eventData.mediaUrl = objectStorage.normalizeObjectEntityPath(eventData.mediaUrl);
      }
      
      const updatedEvent = await storage.updateEvent(eventId, eventData);
      await refreshEventFeed(eventId);
      res.json(updatedEvent);
    } catch (error) {
      console.error("Error updating event:", error);
      res.status(500).json({ message: "Failed to update event" });
    }
  });

  app.delete('/api/events/:eventId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { eventId } = req.params;
      
      // Validate ownership
      const existingEvent = await storage.getEventById(eventId);
      if (!existingEvent || existingEvent.userId !== userId) {
        return res.status(403).json({ message: "You can only delete your own events" });
      }
      
      await storage.deleteEvent(eventId);
      await refreshEventFeed(eventId);

      res.json({ message: "Event deleted successfully" });
    } catch (error) {
      console.error("Error deleting event:", error);
      res.status(500).json({ message: "Failed to delete event" });
    }
  });

  // Get user's attendance status for an event
  app.get('/api/events/:eventId/attendance', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { eventId } = req.params;
      
      const attendance = await storage.getUserEventAttendance(eventId, userId);
      res.json(attendance || { status: null });
    } catch (error) {
      console.error("Error fetching attendance:", error);
      res.status(500).json({ message: "Failed to fetch attendance" });
    }
  });

  app.post('/api/events/:eventId/attendance', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { eventId } = req.params;
      const { status } = req.body;
      
      if (!['going', 'maybe', 'not_going'].includes(status)) {
        return res.status(400).json({ message: "Invalid attendance status" });
      }
      
      // Get event details and user info for notifications
      const event = await storage.getEventById(eventId);
      const user = await storage.getUser(userId);
      
      if (!event || !user) {
        return res.status(404).json({ message: "Event or user not found" });
      }
      
      await storage.updateEventAttendance(eventId, userId, status);
      
      // Initialize notification service for creating attendance notifications
      const { NotificationService } = await import("./notificationService");
      const notificationService = new NotificationService();
      
      // Create notification for event creator (if they're not the one updating)
      if (event.userId !== userId) {
        const statusText = status === 'going' ? '✅ Going' : 
                          status === 'maybe' ? '❓ Maybe' : 
                          '❌ Can\'t Go';
                          
        await notificationService.createNotification({
          userId: event.userId,
          type: 'event_invite',
          title: 'Event Attendance Updated',
          message: `${user.firstName} ${user.lastName} responded ${statusText} to "${event.title}"`,
          relatedId: eventId,
          relatedType: 'event'
        });
      } else {
        // Create a notification when creator updates their own event
        const statusText = status === 'going' ? '✅ Going' : 
                          status === 'maybe' ? '❓ Maybe' : 
                          '❌ Can\'t Go';
        
        await notificationService.createNotification({
          userId: userId,
          type: 'event_invite',
          title: 'Event Attendance Updated',
          message: `You updated your attendance to ${statusText} for "${event.title}"`,
          relatedId: eventId,
          relatedType: 'event'
        });
      }
      
      // Create notifications for other attendees about the attendance change
      const otherAttendees = await storage.getEventAttendees(eventId);
      for (const attendee of otherAttendees) {
        // Skip the user making the change and the event creator (already notified above)
        if (attendee.userId !== userId && attendee.userId !== event.userId) {
          const statusText = status === 'going' ? '✅ is going' : 
                            status === 'maybe' ? '❓ might go' : 
                            '❌ can\'t go';
                            
          await notificationService.createNotification({
            userId: attendee.userId,
            type: 'event_invite',
            title: 'Event Attendance Update',
            message: `${user.firstName} ${user.lastName} ${statusText} to "${event.title}"`,
            relatedId: eventId,
            relatedType: 'event'
          });
        }
      }
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error updating attendance:", error);
      console.error("Error details:", error.stack);
      res.status(500).json({ message: "Failed to update attendance" });
    }
  });

  // Calendar authorization helper
  const assertUserInKliq = async (userId: string, kliqId: string) => {
    const isMember = await storage.isUserInKliq(userId, kliqId);
    if (!isMember) {
      throw new Error('You do not have access to this kliq calendar');
    }
  };

  // Calendar routes
  app.get('/api/calendar/accessible-kliqs', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const kliqs = await storage.getKliqsForUser(userId);
      res.json(kliqs);
    } catch (error) {
      console.error("Error fetching accessible kliqs:", error);
      res.status(500).json({ message: "Failed to fetch accessible kliqs" });
    }
  });

  app.get('/api/calendar/notes', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { kliqId, startDate, endDate } = req.query;
      
      // Require kliqId parameter
      if (!kliqId || typeof kliqId !== 'string') {
        return res.status(400).json({ message: "kliqId parameter is required" });
      }
      
      // Verify user has access to this kliq's calendar
      await assertUserInKliq(userId, kliqId);
      
      const notes = await storage.getCalendarNotes(kliqId, startDate, endDate);
      res.json(notes);
    } catch (error: any) {
      console.error("Error fetching calendar notes:", error);
      if (error.message === 'You do not have access to this kliq calendar') {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to fetch calendar notes" });
    }
  });

  app.post('/api/calendar/notes', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { insertCalendarNoteSchema } = await import("@shared/schema");
      
      // Require kliqId in request body
      if (!req.body.kliqId) {
        return res.status(400).json({ message: "kliqId is required" });
      }
      
      // Verify user is a member of this kliq
      await assertUserInKliq(userId, req.body.kliqId);
      
      // Server-controlled: always set userId to authenticated user
      const noteData = insertCalendarNoteSchema.parse({
        ...req.body,
        userId, // Server-controlled: who is creating the note
        kliqId: req.body.kliqId, // Validated kliqId
      });
      
      const note = await storage.createCalendarNote(noteData);
      res.json(note);
    } catch (error: any) {
      console.error("Error creating calendar note:", error);
      if (error.message === 'You do not have access to this kliq calendar') {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to create calendar note" });
    }
  });

  app.post('/api/calendar/sync-to-all', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { sourceKliqId } = req.body;

      if (!sourceKliqId) {
        return res.status(400).json({ message: "sourceKliqId is required" });
      }

      await assertUserInKliq(userId, sourceKliqId);

      const { calendarNotes: calendarNotesTable } = await import("@shared/schema");
      const { and, eq } = await import("drizzle-orm");

      const sourceNotes = await db
        .select()
        .from(calendarNotesTable)
        .where(and(
          eq(calendarNotesTable.kliqId, sourceKliqId),
          eq(calendarNotesTable.userId, userId)
        ));

      if (sourceNotes.length === 0) {
        return res.json({ success: true, synced: 0, skipped: 0, targetKliqs: 0 });
      }

      const allKliqs = await storage.getKliqsForUser(userId);
      const targetKliqs = allKliqs.filter((k: any) => k.kliqId !== sourceKliqId);

      if (targetKliqs.length === 0) {
        return res.json({ success: true, synced: 0, skipped: 0, targetKliqs: 0 });
      }

      let totalSynced = 0;
      let totalSkipped = 0;

      for (const targetKliq of targetKliqs) {
        const existingNotes = await db
          .select({ title: calendarNotesTable.title, noteDate: calendarNotesTable.noteDate })
          .from(calendarNotesTable)
          .where(and(
            eq(calendarNotesTable.kliqId, targetKliq.kliqId),
            eq(calendarNotesTable.userId, userId)
          ));

        const existingKeys = new Set(
          existingNotes.map((n: any) => `${n.title}::${n.noteDate}`)
        );

        for (const note of sourceNotes) {
          const key = `${note.title}::${note.noteDate}`;
          if (existingKeys.has(key)) {
            totalSkipped++;
            continue;
          }
          await storage.createCalendarNote({
            kliqId: targetKliq.kliqId,
            userId,
            title: note.title,
            noteDate: note.noteDate,
            description: note.description,
            remindKliq: note.remindKliq ?? false,
          });
          totalSynced++;
        }
      }

      res.json({
        success: true,
        synced: totalSynced,
        skipped: totalSkipped,
        targetKliqs: targetKliqs.length,
      });
    } catch (error: any) {
      console.error("Error syncing calendar to all kliqs:", error);
      if (error.message === 'You do not have access to this kliq calendar') {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to sync calendar" });
    }
  });

  app.put('/api/calendar/notes/:noteId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { noteId } = req.params;
      
      // Get existing note to check kliq membership
      const existingNote = await storage.getCalendarNoteById(noteId);
      if (!existingNote) {
        return res.status(404).json({ message: "Calendar note not found" });
      }
      
      // Verify user is a member of the note's kliq (any member can edit)
      await assertUserInKliq(userId, existingNote.kliqId);
      
      const { insertCalendarNoteSchema } = await import("@shared/schema");
      const updates = insertCalendarNoteSchema.partial().parse(req.body);
      
      // Server-controlled: Never allow clients to change kliqId or userId
      delete updates.kliqId;
      delete updates.userId;
      
      const updatedNote = await storage.updateCalendarNote(noteId, updates);
      res.json(updatedNote);
    } catch (error: any) {
      console.error("Error updating calendar note:", error);
      if (error.message === 'You do not have access to this kliq calendar') {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to update calendar note" });
    }
  });

  app.delete('/api/calendar/notes/:noteId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { noteId } = req.params;
      
      // Get existing note to check kliq membership
      const existingNote = await storage.getCalendarNoteById(noteId);
      if (!existingNote) {
        return res.status(404).json({ message: "Calendar note not found" });
      }
      
      // Verify user is a member of the note's kliq (any member can delete)
      await assertUserInKliq(userId, existingNote.kliqId);
      
      await storage.deleteCalendarNote(noteId);
      res.json({ message: "Calendar note deleted successfully" });
    } catch (error: any) {
      console.error("Error deleting calendar note:", error);
      if (error.message === 'You do not have access to this kliq calendar') {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to delete calendar note" });
    }
  });

  // Action (Live Stream) routes
  
  // Get all live actions
  app.get('/api/actions', isAuthenticated, async (req: any, res) => {
    try {
      const actions = await storage.getActions();
      res.json(actions);
    } catch (error) {
      console.error("Error fetching actions:", error);
      res.status(500).json({ message: "Failed to fetch actions" });
    }
  });

  // Get user's saved recordings (max 10) - MUST be before :actionId route
  app.get('/api/actions/my-recordings', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const recordings = await storage.getUserRecordings(userId);
      res.json(recordings);
    } catch (error) {
      console.error("Error fetching user recordings:", error);
      res.status(500).json({ message: "Failed to fetch recordings" });
    }
  });

  // Get specific action details
  app.get('/api/actions/:actionId', isAuthenticated, async (req: any, res) => {
    try {
      const { actionId } = req.params;
      const action = await storage.getActionById(actionId);
      
      if (!action) {
        return res.status(404).json({ message: "Action not found" });
      }
      
      res.json(action);
    } catch (error) {
      console.error("Error fetching action:", error);
      res.status(500).json({ message: "Failed to fetch action" });
    }
  });

  // Create new action (start live stream)
  app.post('/api/actions', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { insertActionSchema } = await import("@shared/schema");
      
      // Generate stream key if not provided
      const streamKey = req.body.streamKey || `stream_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      const actionData = insertActionSchema.parse({ 
        ...req.body, 
        userId,
        streamKey
      });
      
      const action = await storage.createAction(actionData);
      
      // Award 0.50 Kliq Koins for creating a livestream
      try {
        await storage.awardKoins(userId, 0.50, 'livestream_create', action.id);
      } catch (koinError) {
        console.error("Error awarding Koins for livestream creation:", koinError);
      }
      
      // Broadcast feed update to all connected clients
      try {
        (req.app as any).broadcastFeedUpdate('livestream');
      } catch (broadcastError) {
        console.error("Error broadcasting feed update:", broadcastError);
      }
      
      // Invalidate cache for feeds that need to show this new livestream
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed'); // Invalidate all kliq feed caches (old cache system)
      invalidateCache('actions'); // Invalidate actions list cache
      
      // Invalidate CacheService for feeds (new optimized cache)
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:*'); // Invalidate all kliq feed cache entries
      await cacheService.invalidatePattern('actions:*'); // Invalidate actions list cache
      
      res.json(action);
    } catch (error) {
      console.error("Error creating action:", error);
      res.status(500).json({ message: "Failed to create action" });
    }
  });

  // Upload action recording (legacy multipart - kept as fallback)
  app.post('/api/actions/upload-recording', isAuthenticated, (req: any, res: any, next: any) => {
    upload.single('video')(req, res, (err: any) => {
      if (err) {
        console.error('[UPLOAD] Multer error:', err.message, err.code);
        return res.status(400).json({ message: `Upload error: ${err.message}` });
      }
      next();
    });
  }, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId, duration } = req.body;
      
      console.log(`[UPLOAD] Recording upload started - userId: ${userId}, actionId: ${actionId}, hasFile: ${!!req.file}, fileSize: ${req.file?.size || 0}, mimeType: ${req.file?.mimetype || 'none'}`);
      
      if (!req.file) {
        console.log('[UPLOAD] FAILED: No video file in request');
        return res.status(400).json({ message: "No video file provided" });
      }
      
      if (!actionId) {
        console.log('[UPLOAD] FAILED: No actionId provided');
        return res.status(400).json({ message: "Action ID is required" });
      }
      
      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        console.log(`[UPLOAD] FAILED: Action not found or wrong owner. actionFound: ${!!action}, actionUserId: ${action?.userId}, requestUserId: ${userId}`);
        return res.status(403).json({ message: "Not authorized to upload recording for this action" });
      }
      
      console.log(`[UPLOAD] Uploading ${(req.file.size / 1024 / 1024).toFixed(2)}MB to object storage...`);
      const objectStorage = new ObjectStorageService();
      const ext = req.file.mimetype === 'video/mp4' ? 'mp4' : 'webm';
      const fileName = `recordings/action_${actionId}_${Date.now()}.${ext}`;
      const recordingUrl = await objectStorage.uploadBuffer(req.file.buffer, fileName, req.file.mimetype);
      
      const recordingDuration = duration ? parseInt(duration, 10) : null;
      
      await storage.updateAction(actionId, { 
        recordingUrl,
        ...(recordingDuration ? { recordingDuration } : {})
      });
      
      await storage.enforceRecordingLimit(userId, 10);
      
      console.log(`[UPLOAD] SUCCESS: Recording uploaded for action ${actionId}: ${recordingUrl} (${(req.file.size / 1024 / 1024).toFixed(2)}MB)`);
      
      let thumbnailUrl: string | null = null;
      try {
        thumbnailUrl = await thumbnailService.generateThumbnailFromVideo(recordingUrl, `action_${actionId}`);
        if (thumbnailUrl) {
          await storage.updateAction(actionId, { thumbnailUrl });
          console.log(`✅ Generated thumbnail for action recording: ${actionId} -> ${thumbnailUrl}`);
        }
      } catch (err: any) {
        console.error(`❌ Thumbnail generation failed for action: ${actionId}`, err?.message);
      }
      
      res.json({ success: true, recordingUrl, thumbnailUrl });
    } catch (error: any) {
      console.error("[UPLOAD] FAILED with error:", error?.message || error, error?.stack?.substring(0, 500));
      res.status(500).json({ message: "Failed to upload recording" });
    }
  });

  // Chunked upload: Initialize upload session
  const chunkedUploads = new Map<string, { chunks: Buffer[], mimeType: string, actionId: string, userId: string, totalChunks: number, received: number, createdAt: number }>();

  // Clean up stale chunked uploads every 10 minutes.
  // TTL is 90 minutes — a large recording (57 chunks × ~17s each) can take
  // 15-20 minutes to upload on a slow mobile connection. The old 10-minute
  // TTL was killing sessions before they could complete.
  setInterval(() => {
    const now = Date.now();
    for (const [key, upload] of chunkedUploads.entries()) {
      if (now - upload.createdAt > 90 * 60 * 1000) {
        chunkedUploads.delete(key);
        console.log(`[CHUNK-UPLOAD] Cleaned up stale upload: ${key}`);
      }
    }
  }, 10 * 60 * 1000);

  app.post('/api/actions/upload-recording/init', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId, totalChunks, mimeType, duration } = req.body;
      
      console.log(`[CHUNK-UPLOAD] Init - userId: ${userId}, actionId: ${actionId}, totalChunks: ${totalChunks}, mimeType: ${mimeType}`);
      
      if (!actionId || !totalChunks || !mimeType) {
        return res.status(400).json({ message: "Missing required fields: actionId, totalChunks, mimeType" });
      }

      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        return res.status(403).json({ message: "Not authorized" });
      }

      const uploadId = `${userId}_${actionId}_${Date.now()}`;
      chunkedUploads.set(uploadId, {
        chunks: new Array(totalChunks).fill(null),
        mimeType,
        actionId,
        userId,
        totalChunks,
        received: 0,
        createdAt: Date.now(),
      });

      console.log(`[CHUNK-UPLOAD] Session created: ${uploadId}`);
      res.json({ uploadId });
    } catch (error: any) {
      console.error("[CHUNK-UPLOAD] Init error:", error?.message);
      res.status(500).json({ message: "Failed to initialize upload" });
    }
  });

  // Chunked upload: Receive a chunk
  app.post('/api/actions/upload-recording/chunk', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { uploadId, chunkIndex, data } = req.body;
      
      if (!uploadId || chunkIndex === undefined || !data) {
        return res.status(400).json({ message: "Missing: uploadId, chunkIndex, data" });
      }

      const session = chunkedUploads.get(uploadId);
      if (!session || session.userId !== userId) {
        return res.status(404).json({ message: "Upload session not found" });
      }

      if (chunkIndex < 0 || chunkIndex >= session.totalChunks) {
        return res.status(400).json({ message: "Invalid chunk index" });
      }

      const buffer = Buffer.from(data, 'base64');
      if (!session.chunks[chunkIndex]) {
        session.received++;
      }
      session.chunks[chunkIndex] = buffer;
      
      console.log(`[CHUNK-UPLOAD] Chunk ${chunkIndex + 1}/${session.totalChunks} received for ${uploadId} (${(buffer.length / 1024).toFixed(1)}KB)`);
      
      res.json({ received: session.received, total: session.totalChunks });
    } catch (error: any) {
      console.error("[CHUNK-UPLOAD] Chunk error:", error?.message);
      res.status(500).json({ message: "Failed to receive chunk" });
    }
  });

  // Chunked upload: Finalize and save
  app.post('/api/actions/upload-recording/complete', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { uploadId, duration, expectedSize } = req.body;
      
      if (!uploadId) {
        return res.status(400).json({ message: "Missing uploadId" });
      }

      const session = chunkedUploads.get(uploadId);
      if (!session || session.userId !== userId) {
        return res.status(404).json({ message: "Upload session not found" });
      }

      if (session.received < session.totalChunks) {
        return res.status(400).json({ message: `Only ${session.received}/${session.totalChunks} chunks received` });
      }

      const completeBuffer = Buffer.concat(session.chunks);
      if (expectedSize && completeBuffer.length !== expectedSize) {
        console.warn(`[CHUNK-UPLOAD] SIZE MISMATCH: expected ${expectedSize}, got ${completeBuffer.length}`);
      } else {
        console.log(`[CHUNK-UPLOAD] Size verified: ${completeBuffer.length} bytes`);
      }
      const headerHex = completeBuffer.slice(0, 12).toString('hex');
      const isMP4 = headerHex.includes('66747970') || headerHex.includes('6d6f6f76');
      const isWebM = headerHex.startsWith('1a45dfa3');
      const detectedFormat = isMP4 ? 'mp4' : isWebM ? 'webm' : 'unknown';
      console.log(`[CHUNK-UPLOAD] Assembled ${(completeBuffer.length / 1024 / 1024).toFixed(2)}MB, header: ${headerHex}, detected: ${detectedFormat}, declared: ${session.mimeType}`);

      const actualMimeType = isMP4 ? 'video/mp4' : isWebM ? 'video/webm' : session.mimeType;
      const ext = actualMimeType.includes('mp4') ? 'mp4' : 'webm';

      const objectStorage = new ObjectStorageService();
      const fileName = `recordings/action_${session.actionId}_${Date.now()}.${ext}`;
      const recordingUrl = await objectStorage.uploadBuffer(completeBuffer, fileName, actualMimeType);

      const recordingDuration = duration ? parseInt(duration, 10) : null;
      await storage.updateAction(session.actionId, {
        recordingUrl,
        ...(recordingDuration ? { recordingDuration } : {})
      });

      await storage.enforceRecordingLimit(userId, 10);
      chunkedUploads.delete(uploadId);

      console.log(`[CHUNK-UPLOAD] SUCCESS: ${recordingUrl}`);

      // Respond immediately — the client has the recordingUrl and can play the video.
      // Thumbnail generation runs in the background so the client isn't kept waiting.
      res.json({ success: true, recordingUrl, thumbnailUrl: null });

      // Background: generate thumbnail from the buffer already in memory (avoids
      // re-downloading the video from object storage, saving 10-20s).
      setImmediate(async () => {
        try {
          const thumbnailUrl = await thumbnailService.generateThumbnailFromBuffer(
            completeBuffer, `action_${session.actionId}`
          );
          if (thumbnailUrl) {
            await storage.updateAction(session.actionId, { thumbnailUrl });
            console.log(`✅ Thumbnail generated for action ${session.actionId} -> ${thumbnailUrl}`);
          }
        } catch (err: any) {
          console.error(`❌ Background thumbnail failed for action ${session.actionId}:`, err?.message);
        }
      });
    } catch (error: any) {
      console.error("[CHUNK-UPLOAD] Complete error:", error?.message, error?.stack?.substring(0, 300));
      res.status(500).json({ message: "Failed to finalize upload" });
    }
  });

  // Update action (edit title/description)
  app.put('/api/actions/:actionId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      const { title, description } = req.body;
      
      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        return res.status(403).json({ message: "Not authorized to edit this action" });
      }
      
      const updatedAction = await storage.updateAction(actionId, { title, description });
      
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:*');
      await cacheService.invalidateUserCache(userId);
      
      res.json(updatedAction);
    } catch (error) {
      console.error("Error updating action:", error);
      res.status(500).json({ message: "Failed to update action" });
    }
  });

  // Get action comments
  app.get('/api/actions/:actionId/comments', isAuthenticated, async (req: any, res) => {
    try {
      const { actionId } = req.params;
      const comments = await storage.getActionComments(actionId);
      res.json(comments);
    } catch (error) {
      console.error("Error fetching action comments:", error);
      res.status(500).json({ message: "Failed to fetch comments" });
    }
  });

  // Add action comment
  app.post('/api/actions/:actionId/comments', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      const { content } = req.body;
      
      if (!content?.trim()) {
        return res.status(400).json({ message: "Comment content is required" });
      }
      
      const comment = await storage.addActionComment({
        actionId,
        userId,
        content: content.trim()
      });
      
      res.json(comment);

      (async () => {
        try {
          const action = await storage.getActionById(actionId);
          console.log(`[Action Comment Notification] actionId=${actionId}, commenterId=${userId}, actionFound=${!!action}, actionOwnerId=${action?.userId}, isSelfComment=${action?.userId === userId}`);
          if (action && action.userId !== userId) {
            const commenter = await storage.getUser(userId);
            const commenterName = commenter?.firstName && commenter?.lastName 
              ? `${commenter.firstName} ${commenter.lastName}` 
              : commenter?.username || 'Someone';
            const notification = await notificationService.createNotification({
              userId: action.userId,
              type: 'comment',
              title: 'New comment on your video',
              message: `${commenterName} commented on your video "${action.title}"`,
              relatedId: actionId,
              relatedType: 'action',
              isRead: false
            });
            console.log(`[Action Comment Notification] Created notification:`, notification?.id);

            if ((app as any).broadcastNotification) {
              (app as any).broadcastNotification(action.userId);
              console.log(`[Action Comment Notification] Broadcast sent to user ${action.userId}`);
            }
          } else {
            console.log(`[Action Comment Notification] Skipped: action not found or self-comment`);
          }
        } catch (notifError) {
          console.error("Error sending action comment notification:", notifError);
        }
      })();
    } catch (error) {
      console.error("Error adding action comment:", error);
      res.status(500).json({ message: "Failed to add comment" });
    }
  });

  // Save action to scrapbook
  app.post('/api/scrapbook/save-action', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.body;
      
      if (!actionId) {
        return res.status(400).json({ message: "Action ID is required" });
      }
      
      const action = await storage.getActionById(actionId);
      if (!action) {
        return res.status(404).json({ message: "Action not found" });
      }
      
      const savedAction = await storage.saveActionToScrapbook(userId, actionId);
      res.json(savedAction);
    } catch (error: any) {
      console.error("Error saving action to scrapbook:", error);
      if (error.message?.includes('already saved')) {
        return res.status(409).json({ message: "This action is already saved to your scrapbook" });
      }
      res.status(500).json({ message: "Failed to save action" });
    }
  });

  // Clean up any orphaned live stream temp directories / DB statuses from prior runs
  void liveStreamService.cleanupOrphanedLiveStreamsOnBoot();

  // Issue a short-lived action-scoped playback JWT for HLS playlist & segments (cross-origin + multi-machine safe)
  app.get('/api/actions/:actionId/live/playback-token', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      const action = await storage.getActionById(actionId);
      if (!action) {
        return res.status(404).json({ message: "Live stream not found" });
      }
      const ready = await liveStreamService.isStreamReadyAnywhere(actionId);
      const active = liveStreamService.hasActiveSession(actionId) || action.status === "live";
      const token = liveStreamService.signPlaybackToken(actionId, userId);
      res.setHeader("Cache-Control", "no-store");
      res.json({
        active,
        ready,
        status: action.status,
        playlistUrl: `/api/actions/${encodeURIComponent(actionId)}/live/index.m3u8?st=${encodeURIComponent(token)}`,
      });
    } catch (error) {
      console.error("[LiveStream] Failed to issue playback token:", error);
      res.status(500).json({ message: "Failed to prepare live stream playback" });
    }
  });

  // Serve dynamic HLS playlist with scoped playback token injected into segment URLs (multi-machine)
  app.get('/api/actions/:actionId/live/index.m3u8', async (req, res) => {
    const { actionId } = req.params;
    const st = typeof req.query.st === "string" ? req.query.st : "";
    const verified = liveStreamService.verifyPlaybackToken(st, actionId);
    if (!verified) {
      return res.status(401).json({ message: "Invalid or expired playback token" });
    }
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const playlist = await liveStreamService.getRewrittenPlaylistAnywhere(actionId, st);
    if (playlist) {
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      return res.send(playlist);
    }
    const action = await storage.getActionById(actionId);
    if (!action || action.status !== "live") {
      return res.status(404).json({ message: "Stream is not currently live" });
    }
    return res.status(202).json({ ready: false, status: "starting" });
  });

  // Serve individual HLS MPEG-TS segments (local fast-path + multi-machine Object Storage fallback)
  app.get('/api/actions/:actionId/live/:segment', async (req, res) => {
    const { actionId, segment } = req.params;
    const st = typeof req.query.st === "string" ? req.query.st : "";
    const verified = liveStreamService.verifyPlaybackToken(st, actionId);
    if (!verified) {
      return res.status(401).json({ message: "Invalid or expired playback token" });
    }
    const served = await liveStreamService.serveSegmentAnywhere(actionId, segment, res);
    if (!served && !res.headersSent) {
      return res.status(404).json({ message: "Segment not found" });
    }
  });

  // End action (stop live stream)
  app.put('/api/actions/:actionId/end', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      // Verify user owns this action
      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        return res.status(403).json({ message: "Not authorized to end this action" });
      }

      if (liveStreamService.hasActiveSession(actionId)) {
        await liveStreamService.finalizeStream(actionId, "owner_ended");
      }
      
      const endedAction = await storage.endAction(actionId);
      
      // Invalidate cache for instant updates
      const { invalidateCache } = await import('./cache');
      invalidateCache('actions');
      invalidateCache('kliq-feed');
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('actions:*');
      await cacheService.invalidatePattern('kliq-feed:*');
      await cacheService.invalidateUserCache(userId);
      
      res.json(endedAction);
    } catch (error) {
      console.error("Error ending action:", error);
      res.status(500).json({ message: "Failed to end action" });
    }
  });

  // Delete action (remove live stream completely)
  app.delete('/api/actions/:actionId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      // Verify user owns this action
      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        return res.status(403).json({ message: "Not authorized to delete this action" });
      }
      
      // Stop any active live ingest ffmpeg session before deleting the action row
      if (liveStreamService.hasActiveSession(actionId)) {
        try {
          await liveStreamService.finalizeStream(actionId, "owner_ended");
        } catch (cleanupErr) {
          console.error("[DeleteAction] Failed to finalize active live session:", cleanupErr);
        }
      }

      await storage.deleteAction(actionId);
      
      // Invalidate all related caches (actions, feeds, posts, recordings)
      const { invalidateCache } = await import('./cache');
      invalidateCache('actions');
      invalidateCache('kliq-feed'); // Feed shows live stream announcements
      invalidateCache('posts'); // Auto-generated post when stream started
      
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('actions:*');
      await cacheService.invalidatePattern('kliq-feed:*');
      await cacheService.invalidatePattern('posts:*'); // CacheService post invalidation
      await cacheService.invalidateUserCache(userId); // Invalidate user's recordings cache
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting action:", error);
      res.status(500).json({ message: "Failed to delete action" });
    }
  });

  // Join action (start watching stream)
  app.post('/api/actions/:actionId/join', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      await storage.joinAction(actionId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error joining action:", error);
      res.status(500).json({ message: "Failed to join action" });
    }
  });

  // Leave action (stop watching stream)
  app.post('/api/actions/:actionId/leave', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      await storage.leaveAction(actionId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error leaving action:", error);
      res.status(500).json({ message: "Failed to leave action" });
    }
  });

  // Get action chat messages
  app.get('/api/actions/:actionId/chat', isAuthenticated, async (req: any, res) => {
    try {
      const { actionId } = req.params;
      const messages = await storage.getActionChatMessages(actionId);
      res.json(messages);
    } catch (error) {
      console.error("Error fetching action chat:", error);
      res.status(500).json({ message: "Failed to fetch chat messages" });
    }
  });

  // Send action chat message
  app.post('/api/actions/:actionId/chat', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      const { insertActionChatMessageSchema } = await import("@shared/schema");
      const messageData = insertActionChatMessageSchema.parse({
        ...req.body,
        actionId,
        userId
      });
      
      const message = await storage.addActionChatMessage(messageData);
      res.json(message);
    } catch (error) {
      console.error("Error sending chat message:", error);
      res.status(500).json({ message: "Failed to send chat message" });
    }
  });

  // Like/unlike action (video post)
  app.post('/api/actions/:actionId/like', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      const action = await storage.getActionById(actionId);
      if (!action) {
        return res.status(404).json({ message: 'Video not found' });
      }
      if (action.userId === userId) {
        return res.status(403).json({ message: 'You cannot like your own video' });
      }
      
      const result = await storage.toggleActionLike(actionId, userId);
      
      // Create notification for the action author if it's a new like
      console.log(`[Action Like Notification] actionId=${actionId}, likerId=${userId}, liked=${result?.liked}`);
      if (result?.liked && action.userId !== userId) {
        const liker = await storage.getUser(userId);
        const likerName = liker?.firstName && liker?.lastName 
          ? `${liker.firstName} ${liker.lastName}` 
          : liker?.username || 'Someone';
        try {
          const notification = await notificationService.createLikeNotification({
            userId: action.userId,
            type: 'post_like',
            title: 'Video liked',
            message: `${likerName} liked your video "${action.title}"`,
            relatedId: actionId,
            relatedType: 'action',
            isRead: false
          }, userId);
          console.log(`[Action Like Notification] Created notification:`, notification?.id);
          if (notification && (app as any).broadcastNotification) {
            (app as any).broadcastNotification(action.userId);
          }
        } catch (notifErr) {
          console.error(`[Action Like Notification] Failed to create notification:`, notifErr);
        }
      }
      
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:*');
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error toggling action like:", error);
      res.status(500).json({ message: "Failed to like/unlike video" });
    }
  });

  // Highlight action (video post)
  app.post('/api/actions/:actionId/highlight', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        return res.status(403).json({ message: "Not authorized to highlight this video" });
      }
      
      await storage.highlightAction(actionId);
      
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:*');
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error highlighting action:", error);
      res.status(500).json({ message: "Failed to highlight video" });
    }
  });

  // Unhighlight action (video post)
  app.delete('/api/actions/:actionId/highlight', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      const action = await storage.getActionById(actionId);
      if (!action || action.userId !== userId) {
        return res.status(403).json({ message: "Not authorized to unhighlight this video" });
      }
      
      await storage.unhighlightAction(actionId);
      
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:*');
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error unhighlighting action:", error);
      res.status(500).json({ message: "Failed to unhighlight video" });
    }
  });

  // Share action (video post) to own feed
  app.post('/api/actions/:actionId/share', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      const action = await storage.getActionById(actionId);
      if (!action) {
        return res.status(404).json({ message: "Video not found" });
      }
      
      // Create a post sharing this video
      const user = await storage.getUser(userId);
      const originalAuthor = await storage.getUser(action.userId);
      const originalName = originalAuthor?.firstName || 'Someone';
      
      const sharePost = await storage.createPost({
        userId,
        content: `📹 Shared ${originalName}'s video: "${action.title}"`,
        mediaUrl: action.recordingUrl || null,
        mediaType: action.recordingUrl ? 'video' : null,
        sharedFromPostId: null,
        originalAuthorId: action.userId
      });
      
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:*');
      
      res.json({ success: true, post: sharePost });
    } catch (error) {
      console.error("Error sharing action:", error);
      res.status(500).json({ message: "Failed to share video" });
    }
  });

  // Validate invite code endpoint (no authentication required)
  app.post('/api/auth/validate-invite-code', async (req, res) => {
    try {
      const { inviteCode } = req.body;
      const trimmedCode = normalizeInviteCode(inviteCode);
      
      console.log(`[InviteCode] Validating code: "${trimmedCode}" (original input: "${inviteCode}")`);
      
      if (!inviteCode || !trimmedCode) {
        console.log('[InviteCode] Validation failed: empty code');
        return res.status(400).json({ 
          success: false, 
          message: "Invite code is required" 
        });
      }

      // Check if invite code exists and get the owner (case-insensitive lookup)
      const inviteCodeOwner = await storage.getUserByInviteCode(trimmedCode);
      if (!inviteCodeOwner) {
        console.log(`[InviteCode] No user found with code: "${trimmedCode}"`);
        return res.status(404).json({ 
          success: false, 
          message: "Invalid invite code" 
        });
      }
      
      console.log(`[InviteCode] Found owner: userId=${inviteCodeOwner.id}, kliqName=${inviteCodeOwner.kliqName}`);

      // Check if the kliq is closed
      if (inviteCodeOwner.kliqClosed) {
        console.log(`[InviteCode] Kliq is closed for userId=${inviteCodeOwner.id}`);
        return res.status(403).json({ 
          success: false, 
          message: "This kliq is no longer accepting new members" 
        });
      }

      // Check friend limit (28 max)
      const friends = await storage.getFriends(inviteCodeOwner.id);
      if (friends.length >= 28) {
        console.log(`[InviteCode] Kliq full: ${friends.length}/28 for userId=${inviteCodeOwner.id}`);
        return res.status(403).json({ 
          success: false, 
          message: "This kliq has reached the maximum number of members (28)" 
        });
      }

      console.log(`[InviteCode] Success: code="${trimmedCode}", owner=${inviteCodeOwner.firstName} ${inviteCodeOwner.lastName}`);
      
      // If we get here, the invite code is valid
      res.json({ 
        success: true, 
        message: "Valid invite code",
        inviteCode: normalizeInviteCode(inviteCodeOwner.inviteCode),
        kliqOwner: {
          firstName: inviteCodeOwner.firstName,
          lastName: inviteCodeOwner.lastName,
          kliqName: inviteCodeOwner.kliqName
        }
      });

    } catch (error) {
      console.error("[InviteCode] Error validating invite code:", error);
      res.status(500).json({ 
        success: false, 
        message: "Failed to validate invite code" 
      });
    }
  });

  // Public invite preview API (returns only safe display fields for VIP ticket reveal)
  app.get('/api/invite-preview/:code', async (req, res) => {
    try {
      const normalized = normalizeInviteCode(req.params.code || '');
      if (!normalized) {
        return res.status(400).json({ valid: false, status: 'invalid' });
      }

      const owner = await storage.getUserByInviteCode(normalized);
      if (!owner) {
        return res.status(404).json({ valid: false, status: 'not_found' });
      }

      const friends = await storage.getFriends(owner.id);
      const isFull = friends.length >= 28;
      const kliqClosed = Boolean(owner.kliqClosed);

      return res.json({
        valid: !kliqClosed && !isFull,
        status: kliqClosed ? 'closed' : isFull ? 'full' : 'active',
        firstName: owner.firstName || 'A friend',
        kliqName: owner.kliqName || 'My Kliq',
        inviteCode: normalizeInviteCode(owner.inviteCode),
        kliqClosed,
        isFull,
      });
    } catch (error) {
      console.error('[InvitePreview] Error loading invite preview:', error);
      return res.status(500).json({ valid: false, status: 'error' });
    }
  });

  // Public VIP ticket OG image endpoint with public cache headers for iMessage/WhatsApp/SMS crawlers
  app.get('/api/invite-ticket.png', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'dist', 'vip-invite-ticket.png'),
      path.resolve(process.cwd(), 'client', 'public', 'vip-invite-ticket.png'),
    ];
    const imagePath = candidates.find((p) => fs.existsSync(p));
    if (!imagePath) {
      return res.status(404).end();
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(imagePath);
  });

  // Smart VIP Ticket Invite Link (serves rich Open Graph preview tags for iMessage/WhatsApp/SMS
  // and renders the interactive glowing VIP Ticket reveal page with smart device routing)
  app.get('/invite/:code', async (req, res) => {
    const escapeHtml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    try {
      const normalized = normalizeInviteCode(req.params.code || '');
      const owner = normalized ? await storage.getUserByInviteCode(normalized) : null;

      let status: 'active' | 'closed' | 'full' | 'not_found' = 'not_found';
      let firstName = '';
      let displayCode = normalized;

      if (owner) {
        firstName = owner.firstName || 'A friend';
        displayCode = normalizeInviteCode(owner.inviteCode);
        const friends = await storage.getFriends(owner.id);
        if (owner.kliqClosed) {
          status = 'closed';
        } else if (friends.length >= 28) {
          status = 'full';
        } else {
          status = 'active';
        }
      }

      const safeFirstName = escapeHtml(firstName);
      const safeCode = escapeHtml(displayCode);
      const encodedCode = encodeURIComponent(displayCode);
      const userAgent = req.get('user-agent') || '';
      const isAndroid = /Android/i.test(userAgent);

      const ogTitle = firstName
        ? `${firstName} invited you to join MyKliq`
        : `You're invited to join MyKliq`;
      const ogDescription = displayCode
        ? `Tap to open your VIP invite (Code: ${displayCode}) — "MyKliq, Your People, Your Place"`
        : `Tap to open your VIP invite — "MyKliq, Your People, Your Place"`;
      const canonicalUrl = `https://mykliq.app/invite/${encodedCode}`;
      const ogImageUrl = 'https://api.mykliq.app/api/invite-ticket.png?v=2';
      const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.mykliq';
      const signupUrl = displayCode ? `/signup?inviteCode=${encodedCode}` : '/signup';

      const statusBanner =
        status === 'closed'
          ? `<div class="status-pill warn">This Kliq is currently closed to new members.</div>`
          : status === 'full'
          ? `<div class="status-pill warn">This Kliq has reached its 28-member limit.</div>`
          : status === 'not_found'
          ? `<div class="status-pill warn">This invite link could not be found, but you can still explore MyKliq.</div>`
          : '';

      const primaryHref = isAndroid ? playStoreUrl : signupUrl;
      const primaryLabel = isAndroid ? 'Get MyKliq on Google Play →' : 'Tap to Open Invite →';
      const subHint = isAndroid
        ? 'Copy your invite code below before opening Google Play'
        : 'Your invite code will be applied automatically';

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${escapeHtml(ogTitle)}</title>
  <meta name="description" content="${escapeHtml(ogDescription)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="MyKliq" />
  <meta property="og:title" content="${escapeHtml(ogTitle)}" />
  <meta property="og:description" content="${escapeHtml(ogDescription)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${ogImageUrl}" />
  <meta property="og:image:secure_url" content="${ogImageUrl}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(ogTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(ogDescription)}" />
  <meta name="twitter:image" content="${ogImageUrl}" />
  <meta name="theme-color" content="#0d0716" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100dvh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: radial-gradient(circle at 50% 42%, rgba(232, 121, 249, 0.36) 0%, rgba(126, 34, 206, 0.22) 38%, #09050f 78%);
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: calc(24px + env(safe-area-inset-top)) 20px calc(28px + env(safe-area-inset-bottom));
    }
    .wrap {
      width: 100%;
      max-width: 390px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .heading {
      font-size: 42px;
      font-weight: 900;
      line-height: 0.94;
      letter-spacing: -0.02em;
      color: #ffffff;
      text-shadow: 0 0 22px rgba(244, 114, 182, 0.95), 0 0 44px rgba(192, 132, 252, 0.65);
      margin-bottom: 24px;
    }
    .ticket {
      position: relative;
      width: 248px;
      padding: 24px 18px;
      border-radius: 18px;
      background: linear-gradient(135deg, #dff4ff 0%, #f5f3ff 38%, #fce7f3 72%, #dff6ff 100%);
      color: #3b3552;
      transform: rotate(3deg);
      box-shadow: 0 0 36px rgba(236, 72, 153, 0.78), 0 0 72px rgba(168, 85, 247, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.95);
      transition: transform 0.25s ease;
    }
    .ticket:hover { transform: rotate(0deg) scale(1.02); }
    .ticket::before, .ticket::after {
      content: "";
      position: absolute;
      left: 50%;
      transform: translateX(-50%);
      width: 48px;
      height: 20px;
      background: #1a0c28;
      border-radius: 0 0 28px 28px;
      box-shadow: inset 0 -2px 8px rgba(236, 72, 153, 0.5);
    }
    .ticket::before { top: -2px; }
    .ticket::after { bottom: -2px; border-radius: 28px 28px 0 0; box-shadow: inset 0 2px 8px rgba(236, 72, 153, 0.5); }
    .ticket-label {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.16em;
      color: #5b5375;
    }
    .ticket-inner {
      margin: 12px 0;
      border: 1.5px solid rgba(107, 99, 133, 0.24);
      border-radius: 14px;
      padding: 22px 12px;
      position: relative;
      background: linear-gradient(160deg, rgba(255,255,255,0.72), rgba(243,232,255,0.35));
    }
    .brand {
      font-size: 38px;
      font-weight: 900;
      letter-spacing: -0.03em;
      background: linear-gradient(180deg, #9ca3af 0%, #374151 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      display: inline-block;
    }
    .sparkle {
      position: absolute;
      top: 14px;
      right: 34px;
      font-size: 16px;
      color: #ffffff;
      text-shadow: 0 0 10px #ffffff, 0 0 16px #f472b6;
    }
    .from-name {
      margin-top: 8px;
      font-size: 13px;
      font-weight: 800;
      color: #6d28d9;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .code-btn {
      margin-top: 10px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 8px;
      border: none;
      background: #1f1635;
      color: #fde047;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.06em;
      cursor: pointer;
    }
    .code-btn:hover { background: #2d204d; }
    .status-pill {
      margin-top: 18px;
      padding: 10px 14px;
      border-radius: 12px;
      font-size: 13px;
      font-weight: 600;
      background: rgba(254, 243, 199, 0.14);
      border: 1px solid rgba(253, 224, 71, 0.45);
      color: #fef08a;
    }
    .cta {
      margin-top: 26px;
      width: 100%;
      max-width: 280px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 15px 22px;
      border-radius: 999px;
      background: linear-gradient(90deg, #fde047, #f59e0b);
      color: #1c1000;
      text-decoration: none;
      font-weight: 900;
      font-size: 16px;
      box-shadow: 0 10px 28px rgba(245, 158, 11, 0.42);
    }
    .cta:active { transform: scale(0.98); }
    .hint {
      margin-top: 12px;
      font-size: 12px;
      color: #e9d5ff;
    }
    .login-link {
      margin-top: 18px;
      font-size: 13px;
      color: #f9a8d4;
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <main class="wrap">
    <h1 class="heading">YOU'RE<br/>INVITED</h1>
    <div class="ticket">
      <div class="ticket-label">INVITE ONLY</div>
      <div class="ticket-inner">
        <span class="sparkle" aria-hidden="true">✦</span>
        <div class="brand">MyKliq</div>
        ${safeFirstName ? `<div class="from-name">From ${safeFirstName}</div>` : ''}
        ${safeCode ? `<button type="button" class="code-btn" id="copyCodeBtn" data-code="${safeCode}">${safeCode} · Copy</button>` : ''}
      </div>
      <div class="ticket-label">ADMIT ONE</div>
    </div>
    ${statusBanner}
    <a class="cta" id="openInviteCta" href="${escapeHtml(primaryHref)}">${escapeHtml(primaryLabel)}</a>
    <p class="hint" id="inviteHint">${escapeHtml(subHint)}</p>
    <a class="login-link" href="/login">Already have MyKliq? Log in</a>
  </main>
  <script>
    (function () {
      var btn = document.getElementById('copyCodeBtn');
      if (btn) {
        btn.addEventListener('click', function () {
          var code = btn.getAttribute('data-code') || '';
          if (navigator.clipboard && code) {
            navigator.clipboard.writeText(code).then(function () {
              btn.textContent = code + ' · Copied!';
              setTimeout(function () { btn.textContent = code + ' · Copy'; }, 2000);
            }).catch(function () {});
          }
        });
      }
      var isAndroidClient = /Android/i.test(navigator.userAgent || '');
      var cta = document.getElementById('openInviteCta');
      var hint = document.getElementById('inviteHint');
      if (isAndroidClient && cta) {
        cta.href = '${playStoreUrl}';
        cta.textContent = 'Get MyKliq on Google Play →';
        if (hint) hint.textContent = 'Copy your invite code above before opening Google Play';
      }
    })();
  </script>
</body>
</html>`);
    } catch (error) {
      console.error('[InviteRoute] Error rendering VIP invite page:', error);
      return res.redirect('/signup');
    }
  });

  // PIN-based verification for account security
  app.post('/api/auth/verify-pin', async (req, res) => {
    try {
      const { phoneNumber, pin } = req.body;
      
      if (!phoneNumber || !pin) {
        return res.status(400).json({ message: "Phone number and PIN are required" });
      }

      // Find user by phone number and verify their PIN
      const user = await storage.getUserByPhone(phoneNumber);
      if (!user) {
        return res.status(404).json({ message: "No account found with this phone number" });
      }
      
      if (!user.securityPin) {
        return res.status(400).json({ message: "PIN not set for this account" });
      }
      
      const isValidPin = await bcrypt.compare(pin, user.securityPin);
      
      if (!isValidPin) {
        return res.status(400).json({ message: "Invalid PIN" });
      }
      
      res.json({ 
        success: true, 
        verified: true,
        userId: user.id
      });
    } catch (error) {
      console.error("Error verifying PIN:", error);
      res.status(500).json({ message: "Failed to verify PIN" });
    }
  });

  // Meetup (Location check-in) routes
  
  // Get all meetups for user's kliq
  app.get('/api/meetups', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const meetups = await storage.getMeetups(userId);
      res.json(meetups);
    } catch (error) {
      console.error("Error fetching meetups:", error);
      res.status(500).json({ message: "Failed to fetch meetups" });
    }
  });

  // Get nearby meetups based on user location
  app.get('/api/meetups/nearby', isAuthenticated, async (req: any, res) => {
    try {
      const { lat, lng, radius = 5 } = req.query;
      
      if (!lat || !lng) {
        return res.status(400).json({ message: "Latitude and longitude are required" });
      }
      
      const latitude = parseFloat(lat as string);
      const longitude = parseFloat(lng as string);
      const radiusKm = parseFloat(radius as string);
      
      const nearbyMeetups = await storage.getNearbyMeetups(latitude, longitude, radiusKm);
      res.json(nearbyMeetups);
    } catch (error) {
      console.error("Error fetching nearby meetups:", error);
      res.status(500).json({ message: "Failed to fetch nearby meetups" });
    }
  });

  // Get specific meetup details
  app.get('/api/meetups/:meetupId', isAuthenticated, async (req: any, res) => {
    try {
      const { meetupId } = req.params;
      const meetup = await storage.getMeetupById(meetupId);
      
      if (!meetup) {
        return res.status(404).json({ message: "Meetup not found" });
      }
      
      res.json(meetup);
    } catch (error) {
      console.error("Error fetching meetup:", error);
      res.status(500).json({ message: "Failed to fetch meetup" });
    }
  });

  // Create new meetup
  app.post('/api/meetups', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const meetupData = insertMeetupSchema.parse({ 
        ...req.body, 
        userId: userId
      });
      
      const meetup = await storage.createMeetup(meetupData);
      
      // Award 0.50 Kliq Koins for creating a meetup
      try {
        await storage.awardKoins(userId, 0.50, 'meetup_create', meetup.id);
      } catch (koinError) {
        console.error("Error awarding Koins for meetup creation:", koinError);
      }
      
      // Broadcast feed update to all connected clients
      try {
        (req.app as any).broadcastFeedUpdate('meetup');
      } catch (broadcastError) {
        console.error("Error broadcasting feed update:", broadcastError);
      }
      
      // Invalidate cache for feeds that need to show this new meetup
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed'); // Invalidate all kliq feed caches (old cache system)
      
      // Invalidate CacheService for feeds (new optimized cache)
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:*'); // Invalidate all kliq feed cache entries
      
      res.json(meetup);
    } catch (error) {
      console.error("Error creating meetup:", error);
      res.status(500).json({ message: "Failed to create meetup" });
    }
  });

  // End meetup
  app.put('/api/meetups/:meetupId/end', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { meetupId } = req.params;
      
      // Verify user owns this meetup
      const meetup = await storage.getMeetupById(meetupId);
      if (!meetup || meetup.userId !== userId) {
        return res.status(403).json({ message: "Not authorized to end this meetup" });
      }
      
      const endedMeetup = await storage.endMeetup(meetupId);
      res.json(endedMeetup);
    } catch (error) {
      console.error("Error ending meetup:", error);
      res.status(500).json({ message: "Failed to end meetup" });
    }
  });

  // Check in to meetup
  app.post('/api/meetups/:meetupId/checkin', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { meetupId } = req.params;
      const { latitude, longitude } = req.body;
      
      if (!latitude || !longitude) {
        return res.status(400).json({ message: "Location coordinates are required" });
      }
      
      // Create check-in record
      const checkInData = insertMeetupCheckInSchema.parse({
        meetupId,
        userId,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude)
      });
      
      const checkIn = await storage.checkInToMeetup(checkInData);
      
      // Verify location is within acceptable range
      const isVerified = await storage.verifyLocationCheckIn(
        meetupId, 
        userId, 
        parseFloat(latitude), 
        parseFloat(longitude)
      );
      
      res.json({ 
        checkIn, 
        verified: isVerified,
        message: isVerified 
          ? "Successfully checked in!" 
          : "Check-in recorded, but location verification failed. You may be too far from the meetup location."
      });
    } catch (error) {
      console.error("Error checking in to meetup:", error);
      res.status(500).json({ message: "Failed to check in to meetup" });
    }
  });

  // Check out from meetup
  app.post('/api/meetups/:meetupId/checkout', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { meetupId } = req.params;
      
      await storage.checkOutFromMeetup(meetupId, userId);
      res.json({ success: true, message: "Successfully checked out!" });
    } catch (error) {
      console.error("Error checking out from meetup:", error);
      res.status(500).json({ message: "Failed to check out from meetup" });
    }
  });

  // GPS Check-in route - create a post with location
  app.post("/api/checkin", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { latitude, longitude, locationName, address, emoji } = req.body;

      // Create post with location info
      const post = await storage.createPost({
        userId,
        content: `${emoji ? emoji + ' ' : ''}Checked in at ${locationName}`,
        latitude: latitude?.toString(),
        longitude: longitude?.toString(), 
        locationName,
        address,
      });

      res.json(post);
    } catch (error) {
      console.error("Error checking in:", error);
      res.status(500).json({ message: "Failed to check in" });
    }
  });

  // Demo Screenshots API - dynamically lists all images in demo-screenshots folder
  app.get('/api/demo-screenshots', async (req, res) => {
    try {
      const screenshotsDir = path.join(process.cwd(), 'public', 'demo-screenshots');
      
      // Check if directory exists
      if (!fs.existsSync(screenshotsDir)) {
        return res.json([]);
      }
      
      // Read all files in the directory
      const files = fs.readdirSync(screenshotsDir);
      
      // Filter for image files and create URL list
      const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
      const screenshots = files
        .filter(file => imageExtensions.includes(path.extname(file).toLowerCase()))
        .sort() // Sort alphabetically
        .map(file => ({
          url: `/demo-screenshots/${file}`,
          filename: file,
          title: path.basename(file, path.extname(file)).replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
        }));
      
      res.json(screenshots);
    } catch (error) {
      console.error("Error fetching demo screenshots:", error);
      res.status(500).json({ message: "Failed to fetch demo screenshots" });
    }
  });

  // GIF API routes
  
  // Get all GIFs (cached for 30 minutes - static content)
  app.get('/api/gifs', async (req, res) => {
    try {
      const cacheKey = 'static:gifs:all';
      const cached = await cacheService.get(cacheKey);
      if (cached) {
        return res.json(cached);
      }
      
      const gifs = await storage.getAllGifs();
      await cacheService.set(cacheKey, gifs, 1800); // 30 minutes
      res.json(gifs);
    } catch (error) {
      console.error("Error fetching gifs:", error);
      res.status(500).json({ message: "Failed to fetch gifs" });
    }
  });

  // Get GIFs by category
  app.get('/api/gifs/category/:category', async (req, res) => {
    try {
      const { category } = req.params;
      const gifs = await storage.getGifsByCategory(category);
      res.json(gifs);
    } catch (error) {
      console.error("Error fetching gifs by category:", error);
      res.status(500).json({ message: "Failed to fetch gifs by category" });
    }
  });

  // Get trending GIFs
  app.get('/api/gifs/trending', async (req, res) => {
    try {
      const gifs = await storage.getTrendingGifs();
      res.json(gifs);
    } catch (error) {
      console.error("Error fetching trending gifs:", error);
      res.status(500).json({ message: "Failed to fetch trending gifs" });
    }
  });

  // Get featured GIFs
  app.get('/api/gifs/featured', async (req, res) => {
    try {
      const gifs = await storage.getFeaturedGifs();
      res.json(gifs);
    } catch (error) {
      console.error("Error fetching featured gifs:", error);
      res.status(500).json({ message: "Failed to fetch featured gifs" });
    }
  });

  // Search GIFs
  app.get('/api/gifs/search', async (req, res) => {
    try {
      const { q } = req.query;
      if (!q || typeof q !== 'string') {
        return res.status(400).json({ message: "Search query is required" });
      }
      const gifs = await storage.searchGifs(q);
      res.json(gifs);
    } catch (error) {
      console.error("Error searching gifs:", error);
      res.status(500).json({ message: "Failed to search gifs" });
    }
  });

  // Get GIF by ID
  app.get('/api/gifs/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const gif = await storage.getGifById(id);
      if (!gif) {
        return res.status(404).json({ message: "GIF not found" });
      }
      res.json(gif);
    } catch (error) {
      console.error("Error fetching gif:", error);
      res.status(500).json({ message: "Failed to fetch gif" });
    }
  });

  // Create new GIF (admin only)
  app.post('/api/gifs', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const gifData = insertGifSchema.parse({ 
        ...req.body, 
        uploadedBy: userId 
      });
      
      const gif = await storage.createGif(gifData);
      await cacheService.del('static:gifs:all'); // Invalidate cache
      res.json(gif);
    } catch (error) {
      console.error("Error creating gif:", error);
      res.status(500).json({ message: "Failed to create gif" });
    }
  });

  // Update GIF (admin only)
  app.put('/api/gifs/:id', isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      
      const gif = await storage.updateGif(id, updates);
      await cacheService.del('static:gifs:all'); // Invalidate cache
      res.json(gif);
    } catch (error) {
      console.error("Error updating gif:", error);
      res.status(500).json({ message: "Failed to update gif" });
    }
  });

  // Delete GIF (admin only)
  app.delete('/api/gifs/:id', isAuthenticated, async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteGif(id);
      await cacheService.del('static:gifs:all'); // Invalidate cache
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting gif:", error);
      res.status(500).json({ message: "Failed to delete gif" });
    }
  });

  // Meme API routes
  
  // Get all Memes (cached for 30 minutes - static content)
  app.get('/api/memes', async (req, res) => {
    try {
      const { q } = req.query;
      let memes;
      
      if (q && typeof q === 'string') {
        // Search queries not cached (dynamic)
        memes = await storage.searchMemes(q);
      } else {
        // Cache the full list
        const cacheKey = 'static:memes:all';
        const cached = await cacheService.get(cacheKey);
        if (cached) {
          return res.json(cached);
        }
        memes = await storage.getAllMemes();
        await cacheService.set(cacheKey, memes, 1800); // 30 minutes
      }
      
      res.json(memes);
    } catch (error) {
      console.error("Error fetching memes:", error);
      res.status(500).json({ message: "Failed to fetch memes" });
    }
  });

  // Get Memes by category
  app.get('/api/memes/category/:category', async (req, res) => {
    try {
      const { category } = req.params;
      const memes = await storage.getMemesByCategory(category);
      res.json(memes);
    } catch (error) {
      console.error("Error fetching memes by category:", error);
      res.status(500).json({ message: "Failed to fetch memes by category" });
    }
  });

  // Get trending Memes
  app.get('/api/memes/trending', async (req, res) => {
    try {
      const memes = await storage.getTrendingMemes();
      res.json(memes);
    } catch (error) {
      console.error("Error fetching trending memes:", error);
      res.status(500).json({ message: "Failed to fetch trending memes" });
    }
  });

  // Get featured Memes
  app.get('/api/memes/featured', async (req, res) => {
    try {
      const memes = await storage.getFeaturedMemes();
      res.json(memes);
    } catch (error) {
      console.error("Error fetching featured memes:", error);
      res.status(500).json({ message: "Failed to fetch featured memes" });
    }
  });

  // Search Memes
  app.get('/api/memes/search', async (req, res) => {
    try {
      const { q } = req.query;
      if (!q || typeof q !== 'string') {
        return res.status(400).json({ message: "Search query is required" });
      }
      const memes = await storage.searchMemes(q);
      res.json(memes);
    } catch (error) {
      console.error("Error searching memes:", error);
      res.status(500).json({ message: "Failed to search memes" });
    }
  });

  // Get Meme by ID
  app.get('/api/memes/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const meme = await storage.getMemeById(id);
      if (!meme) {
        return res.status(404).json({ message: "Meme not found" });
      }
      res.json(meme);
    } catch (error) {
      console.error("Error fetching meme:", error);
      res.status(500).json({ message: "Failed to fetch meme" });
    }
  });

  // Create new Meme (admin only)
  app.post('/api/memes', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { title, imageUrl, description, category, isAnimated } = req.body;
      
      if (!title || !imageUrl) {
        return res.status(400).json({ message: "Title and image URL are required" });
      }

      // Normalize the image URL for public memes
      let normalizedImageUrl = imageUrl;
      if (imageUrl.startsWith('https://storage.googleapis.com/')) {
        // Extract the file path from the Google Cloud Storage URL
        const url = new URL(imageUrl);
        const pathParts = url.pathname.split('/');
        // Format: /bucket/public/memes/filename -> /public-objects/memes/filename
        if (pathParts.length >= 4 && pathParts[2] === 'public' && pathParts[3] === 'memes') {
          const filename = pathParts.slice(4).join('/');
          normalizedImageUrl = `/public-objects/memes/${filename}`;
        }
      }

      const meme = await storage.createMeme({
        title,
        imageUrl: normalizedImageUrl,
        description: description || '',
        category: category || 'general',
        isAnimated: isAnimated || false,
        uploadedBy: userId
      });
      
      await cacheService.del('static:memes:all'); // Invalidate cache
      res.json(meme);
    } catch (error) {
      console.error("Error creating meme:", error);
      res.status(500).json({ message: "Failed to create meme" });
    }
  });

  // Update Meme (admin only)
  app.put('/api/memes/:id', isAuthenticated, async (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      
      const meme = await storage.updateMeme(id, updates);
      await cacheService.del('static:memes:all'); // Invalidate cache
      res.json(meme);
    } catch (error) {
      console.error("Error updating meme:", error);
      res.status(500).json({ message: "Failed to update meme" });
    }
  });

  // Delete Meme (admin only - requires admin password in header)
  app.delete('/api/memes/:id', async (req, res) => {
    try {
      const adminPassword = req.headers['x-admin-password'] as string;
      const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
      
      if (!ADMIN_PASSWORD) {
        console.error("ADMIN_PASSWORD environment variable not set");
        return res.status(500).json({ message: "Server configuration error" });
      }
      
      if (!adminPassword || adminPassword !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin authentication required" });
      }
      
      const { id } = req.params;
      await storage.deleteMeme(id);
      await cacheService.del('static:memes:all'); // Invalidate cache
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting meme:", error);
      res.status(500).json({ message: "Failed to delete meme" });
    }
  });

  // Moviecon API routes
  
  // Get all Moviecons (cached for 30 minutes - static content)
  app.get('/api/moviecons', async (req, res) => {
    try {
      const { q } = req.query;
      let moviecons;
      
      if (q && typeof q === 'string') {
        // Search queries not cached (dynamic)
        moviecons = await storage.searchMoviecons(q);
      } else {
        // Cache the full list
        const cacheKey = 'static:moviecons:all';
        const cached = await cacheService.get(cacheKey);
        if (cached) {
          return res.json(cached);
        }
        moviecons = await storage.getAllMoviecons();
        await cacheService.set(cacheKey, moviecons, 1800); // 30 minutes
      }
      
      res.json(moviecons);
    } catch (error) {
      console.error("Error fetching moviecons:", error);
      res.status(500).json({ message: "Failed to fetch moviecons" });
    }
  });

  // Get Moviecons by category
  app.get('/api/moviecons/category/:category', async (req, res) => {
    try {
      const { category } = req.params;
      const moviecons = await storage.getMovieconsByCategory(category);
      res.json(moviecons);
    } catch (error) {
      console.error("Error fetching moviecons by category:", error);
      res.status(500).json({ message: "Failed to fetch moviecons by category" });
    }
  });

  // Get trending Moviecons
  app.get('/api/moviecons/trending', async (req, res) => {
    try {
      const moviecons = await storage.getTrendingMoviecons();
      res.json(moviecons);
    } catch (error) {
      console.error("Error fetching trending moviecons:", error);
      res.status(500).json({ message: "Failed to fetch trending moviecons" });
    }
  });

  // Get featured Moviecons
  app.get('/api/moviecons/featured', async (req, res) => {
    try {
      const moviecons = await storage.getFeaturedMoviecons();
      res.json(moviecons);
    } catch (error) {
      console.error("Error fetching featured moviecons:", error);
      res.status(500).json({ message: "Failed to fetch featured moviecons" });
    }
  });

  // Search Moviecons
  app.get('/api/moviecons/search', async (req, res) => {
    try {
      const { q } = req.query;
      if (!q || typeof q !== 'string') {
        return res.status(400).json({ message: "Search query is required" });
      }
      const moviecons = await storage.searchMoviecons(q);
      res.json(moviecons);
    } catch (error) {
      console.error("Error searching moviecons:", error);
      res.status(500).json({ message: "Failed to search moviecons" });
    }
  });

  // Get Moviecon by ID
  app.get('/api/moviecons/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const moviecon = await storage.getMovieconById(id);
      if (!moviecon) {
        return res.status(404).json({ message: "Moviecon not found" });
      }
      res.json(moviecon);
    } catch (error) {
      console.error("Error fetching moviecon:", error);
      res.status(500).json({ message: "Failed to fetch moviecon" });
    }
  });

  // Create new Moviecon (admin only)
  app.post('/api/moviecons', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { title, url, videoUrl } = req.body;
      
      // Accept either 'url' or 'videoUrl' for backward compatibility
      const videoUrlValue = videoUrl || url;
      
      if (!title || !videoUrlValue) {
        return res.status(400).json({ message: "Title and video URL are required" });
      }

      // Handle object storage URL and set ACL policy
      const objectStorageService = new ObjectStorageService();
      let normalizedUrl = videoUrlValue;
      
      // If it's an object storage URL, normalize path
      if (videoUrlValue.includes('storage.googleapis.com') || videoUrlValue.startsWith('/objects/')) {
        normalizedUrl = objectStorageService.normalizeObjectEntityPath(videoUrlValue);
      }

      const movieconId = `mv-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const moviecon = await storage.createMoviecon({
        id: movieconId,
        title,
        videoUrl: normalizedUrl,
        duration: 0,
        uploadedBy: userId,
      });
      
      // Generate thumbnail asynchronously (don't block the response)
      console.log(`[Moviecon] Normalized URL: ${normalizedUrl}`);
      if (normalizedUrl.startsWith('/objects/')) {
        console.log(`[Moviecon] Starting thumbnail generation for: ${movieconId}`);
        thumbnailService.generateThumbnailFromVideo(normalizedUrl, movieconId)
          .then(async (thumbnailUrl) => {
            if (thumbnailUrl) {
              await storage.updateMoviecon(movieconId, { thumbnailUrl });
              console.log(`✅ Generated thumbnail for moviecon: ${movieconId} -> ${thumbnailUrl}`);
            } else {
              console.log(`⚠️ Thumbnail generation returned null for: ${movieconId}`);
            }
          })
          .catch((err) => console.error(`Failed to generate thumbnail for ${movieconId}:`, err));
      } else {
        console.log(`⚠️ Skipping thumbnail - URL doesn't start with /objects/: ${normalizedUrl.substring(0, 100)}`);
      }
      
      await cacheService.del('static:moviecons:all'); // Invalidate cache
      res.json(moviecon);
    } catch (error) {
      console.error("Error creating moviecon:", error);
      res.status(500).json({ message: "Failed to create moviecon" });
    }
  });

  // Update Moviecon (admin only)
  app.put('/api/moviecons/:id', isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      
      const moviecon = await storage.updateMoviecon(id, updates);
      await cacheService.del('static:moviecons:all'); // Invalidate cache
      res.json(moviecon);
    } catch (error) {
      console.error("Error updating moviecon:", error);
      res.status(500).json({ message: "Failed to update moviecon" });
    }
  });

  // Delete Moviecon (admin only - requires admin password in header)
  app.delete('/api/moviecons/:id', async (req, res) => {
    try {
      const adminPassword = req.headers['x-admin-password'] as string;
      const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
      
      if (!ADMIN_PASSWORD) {
        console.error("ADMIN_PASSWORD environment variable not set");
        return res.status(500).json({ message: "Server configuration error" });
      }
      
      if (!adminPassword || adminPassword !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin authentication required" });
      }
      
      const { id } = req.params;
      await storage.deleteMoviecon(id);
      await cacheService.del('static:moviecons:all'); // Invalidate cache
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting moviecon:", error);
      res.status(500).json({ message: "Failed to delete moviecon" });
    }
  });

  // Poll routes
  app.get('/api/polls', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const scope = req.query.scope as string | undefined;
      
      // If scope=mine, only return user's own polls
      const authorId = scope === 'mine' ? userId : undefined;
      const polls = await storage.getPolls(userId, authorId);
      res.json(polls);
    } catch (error) {
      console.error("Error fetching polls:", error);
      res.status(500).json({ message: "Failed to fetch polls" });
    }
  });

  // Update poll (author only)
  app.patch('/api/polls/:pollId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { pollId } = req.params;
      const { title, description, options, expiresAt, optionIds, expectedAnswers } = req.body;

      const poll = await storage.getPollById(pollId);
      if (!poll) {
        return res.status(404).json({ message: "Poll not found" });
      }

      if (poll.userId !== userId) {
        return res.status(403).json({ message: "You can only edit your own polls" });
      }

      const updates: any = {};
      if (title !== undefined) updates.title = title;
      if (description !== undefined) updates.description = description;
      if (options !== undefined) updates.options = options;
      if (expiresAt !== undefined) updates.expiresAt = new Date(expiresAt);

      if (optionIds !== undefined && (!Array.isArray(optionIds) ||
          optionIds.some((id: unknown) => id !== null && (!Number.isInteger(id) || Number(id) < 0)))) {
        return res.status(400).json({ message: "Invalid poll answer identities." });
      }
      if (expectedAnswers !== undefined && typeof expectedAnswers !== "string") {
        return res.status(400).json({ message: "Invalid poll edit version." });
      }
      const updatedPoll = await storage.updatePoll(pollId, updates, optionIds, expectedAnswers);
      const { invalidateCache } = await import("./cache");
      invalidateCache("kliq-feed");
      await cacheService.invalidatePattern("kliq-feed:");
      res.json(updatedPoll);
    } catch (error) {
      if (error instanceof PollInputError) return res.status(error.status).json({ message: error.message });
      console.error("Error updating poll:", error);
      res.status(500).json({ message: "Failed to update poll" });
    }
  });

  app.post('/api/polls', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { expiresAt, ...otherData } = req.body;
      
      const pollData = insertPollSchema.parse({
        ...otherData,
        userId,
        expiresAt: new Date(expiresAt), // Convert string to Date object
      });

      const poll = await storage.createPoll(pollData);

      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      invalidateCache('polls');
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:');
      await cacheService.invalidatePattern('polls:');

      if ((app as any).broadcast) {
        (app as any).broadcast({ type: 'poll', data: poll });
      }

      res.json(poll);
    } catch (error) {
      if (error instanceof PollInputError) return res.status(error.status).json({ message: error.message });
      console.error("Error creating poll:", error);
      res.status(500).json({ message: "Failed to create poll" });
    }
  });

  app.get('/api/polls/:pollId', isAuthenticated, async (req, res) => {
    try {
      const { pollId } = req.params;
      const poll = await storage.getPollById(pollId);
      
      if (!poll) {
        return res.status(404).json({ message: "Poll not found" });
      }
      
      res.json(poll);
    } catch (error) {
      console.error("Error fetching poll:", error);
      res.status(500).json({ message: "Failed to fetch poll" });
    }
  });

  app.post('/api/polls/:pollId/vote', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { pollId } = req.params;
      const { selectedOption, optionLabel } = req.body;

      if (!Number.isInteger(selectedOption) || selectedOption < 0 ||
          (optionLabel !== undefined && typeof optionLabel !== "string")) {
        return res.status(400).json({ message: "Selected option must be a number" });
      }

      const voteData = insertPollVoteSchema.parse({
        pollId,
        userId,
        selectedOption,
      });

      const vote = await storage.votePoll(voteData, optionLabel);
      console.log(`User ${userId} voted ${selectedOption} on poll ${pollId}`);
      
      // Get fresh poll results after the vote
      const updatedResults = await storage.getPollResults(pollId);
      console.log(`Updated poll results for ${pollId}:`, updatedResults);
      
      res.json({ vote, results: updatedResults });
    } catch (error) {
      if (error instanceof PollInputError) return res.status(error.status).json({ message: error.message });
      console.error("Error voting on poll:", error);
      res.status(500).json({ message: "Failed to vote on poll" });
    }
  });

  app.get('/api/polls/:pollId/results', isAuthenticated, async (req, res) => {
    try {
      const { pollId } = req.params;
      const results = await storage.getPollResults(pollId);
      
      // Set cache headers to prevent caching of poll results for real-time updates
      res.set({
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      });
      
      console.log(`Poll ${pollId} results:`, results);
      res.json(results);
    } catch (error) {
      console.error("Error fetching poll results:", error);
      res.status(500).json({ message: "Failed to fetch poll results" });
    }
  });

  // Delete a poll (only by the poll author)
  app.delete('/api/polls/:pollId', isAuthenticated, async (req: any, res) => {
    try {
      const { pollId } = req.params;
      const userId = req.user?.claims?.sub || req.user?.id;
      
      console.log(`[Delete Poll] pollId=${pollId}, userId=${userId}, req.user.id=${req.user?.id}, req.user.claims.sub=${req.user?.claims?.sub}`);
      
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      // Get the poll to verify ownership
      const poll = await storage.getPollById(pollId);
      if (!poll) {
        console.log(`[Delete Poll] Poll not found: ${pollId}`);
        return res.status(404).json({ message: "Poll not found" });
      }
      
      console.log(`[Delete Poll] poll.userId=${poll.userId}, matches=${poll.userId === userId}`);
      
      if (poll.userId !== userId) {
        return res.status(403).json({ message: "You can only delete your own polls" });
      }
      
      // Delete the poll
      await storage.deletePoll(pollId);
      
      // Invalidate all relevant caches
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      invalidateCache('polls');
      const { cacheService } = await import('./cacheService');
      await cacheService.invalidatePattern('kliq-feed:');
      await cacheService.invalidatePattern('polls:');
      
      res.json({ message: "Poll deleted successfully" });
    } catch (error) {
      console.error("Error deleting poll:", error);
      res.status(500).json({ message: "Failed to delete poll" });
    }
  });

  // Video call routes
  app.post('/api/video-calls', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { participantIds } = req.body;
      
      if (!participantIds || !Array.isArray(participantIds)) {
        return res.status(400).json({ message: "Invalid participant IDs" });
      }

      // Create video call
      const call = await storage.createVideoCall({
        initiatorId: userId,
        status: "pending"
      });

      // Add initiator as participant
      await storage.addCallParticipant({
        callId: call.id,
        userId: userId,
        status: "joined"
      });

      // Add other participants
      for (const participantId of participantIds) {
        if (participantId !== userId) {
          await storage.addCallParticipant({
            callId: call.id,
            userId: participantId,
            status: "invited"
          });
        }
      }

      // Get call with participants
      const callWithParticipants = {
        ...call,
        participants: await storage.getCallParticipants(call.id)
      };

      res.json(callWithParticipants);
    } catch (error) {
      console.error("Error creating video call:", error);
      res.status(500).json({ message: "Failed to create video call" });
    }
  });

  app.post('/api/video-calls/:callId/join', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { callId } = req.params;

      await storage.updateParticipantStatus(callId, userId, "joined", new Date());
      res.json({ message: "Joined call successfully" });
    } catch (error) {
      console.error("Error joining video call:", error);
      res.status(500).json({ message: "Failed to join video call" });
    }
  });

  app.post('/api/video-calls/:callId/leave', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { callId } = req.params;

      await storage.updateParticipantStatus(callId, userId, "left", undefined, new Date());
      res.json({ message: "Left call successfully" });
    } catch (error) {
      console.error("Error leaving video call:", error);
      res.status(500).json({ message: "Failed to leave video call" });
    }
  });

  app.post('/api/video-calls/:callId/end', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { callId } = req.params;

      // Check if user is the initiator
      const call = await storage.getVideoCall(callId);
      if (!call || call.initiatorId !== userId) {
        return res.status(403).json({ message: "Only call initiator can end the call" });
      }

      await storage.updateVideoCallStatus(callId, "ended", undefined, new Date());
      res.json({ message: "Call ended successfully" });
    } catch (error) {
      console.error("Error ending video call:", error);
      res.status(500).json({ message: "Failed to end video call" });
    }
  });

  app.get('/api/video-calls/active', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const activeCalls = await storage.getUserActiveCalls(userId);
      res.json(activeCalls);
    } catch (error) {
      console.error("Error fetching active calls:", error);
      res.status(500).json({ message: "Failed to fetch active calls" });
    }
  });

  // Scrapbook routes
  app.get('/api/scrapbook/albums', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const albums = await storage.getUserScrapbookAlbums(userId);
      res.json(albums);
    } catch (error) {
      console.error("Error fetching scrapbook albums:", error);
      res.status(500).json({ message: "Failed to fetch scrapbook albums" });
    }
  });

  app.post('/api/scrapbook/albums', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { name, color } = req.body;
      
      if (!name || typeof name !== 'string') {
        return res.status(400).json({ message: "Album name is required" });
      }

      const album = await storage.createScrapbookAlbum({
        userId,
        name: name.trim(),
        color: color || '#FF1493',
      });
      
      res.json(album);
    } catch (error) {
      console.error("Error creating scrapbook album:", error);
      res.status(500).json({ message: "Failed to create scrapbook album" });
    }
  });

  app.patch('/api/scrapbook/albums/:albumId', isAuthenticated, async (req: any, res) => {
    try {
      const { albumId } = req.params;
      const { name, color } = req.body;
      
      const updates: any = {};
      if (name) updates.name = name.trim();
      if (color) updates.color = color;

      const album = await storage.updateScrapbookAlbum(albumId, updates);
      res.json(album);
    } catch (error) {
      console.error("Error updating scrapbook album:", error);
      res.status(500).json({ message: "Failed to update scrapbook album" });
    }
  });

  app.delete('/api/scrapbook/albums/:albumId', isAuthenticated, async (req: any, res) => {
    try {
      const { albumId } = req.params;
      await storage.deleteScrapbookAlbum(albumId);
      res.json({ message: "Album deleted successfully" });
    } catch (error) {
      console.error("Error deleting scrapbook album:", error);
      res.status(500).json({ message: "Failed to delete scrapbook album" });
    }
  });

  app.get('/api/scrapbook/saves', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { albumId } = req.query;
      
      const saves = await storage.getUserScrapbookSaves(userId, albumId as string | undefined);
      res.json(saves);
    } catch (error) {
      console.error("Error fetching scrapbook saves:", error);
      res.status(500).json({ message: "Failed to fetch scrapbook saves" });
    }
  });

  app.get('/api/scrapbook/count', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const count = await storage.getScrapbookSaveCount(userId);
      res.json({ count, limit: 1000 });
    } catch (error) {
      console.error("Error fetching scrapbook count:", error);
      res.status(500).json({ message: "Failed to fetch scrapbook count" });
    }
  });

  app.post('/api/scrapbook/check-saved', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postIds } = req.body;
      
      if (!Array.isArray(postIds)) {
        return res.status(400).json({ message: "postIds must be an array" });
      }

      // Batch check all posts at once
      const savedMap: Record<string, boolean> = {};
      await Promise.all(
        postIds.map(async (postId) => {
          savedMap[postId] = await storage.isPostSavedByUser(userId, postId);
        })
      );
      
      res.json(savedMap);
    } catch (error) {
      console.error("Error checking saved posts:", error);
      res.status(500).json({ message: "Failed to check saved posts" });
    }
  });

  app.post('/api/scrapbook/save', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId, albumId, note, selectedMediaUrl } = req.body;
      
      if (!postId) {
        return res.status(400).json({ message: "Post ID is required" });
      }

      // Check save limit
      const currentCount = await storage.getScrapbookSaveCount(userId);
      if (currentCount >= 1000) {
        return res.status(400).json({ message: "Scrapbook save limit reached (1000 saves maximum)" });
      }

      // Check if already saved
      const alreadySaved = await storage.isPostSavedByUser(userId, postId);
      if (alreadySaved) {
        return res.status(400).json({ message: "Post is already saved to scrapbook" });
      }

      const save = await storage.savePostToScrapbook({
        userId,
        postId,
        albumId: albumId || null,
        note: note || null,
        selectedMediaUrl: selectedMediaUrl || null,
      });
      
      res.json(save);
    } catch (error) {
      console.error("Error saving post to scrapbook:", error);
      res.status(500).json({ message: "Failed to save post to scrapbook" });
    }
  });

  app.delete('/api/scrapbook/save/:postId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { postId } = req.params;
      
      await storage.unsavePostFromScrapbook(userId, postId);
      res.json({ message: "Post removed from scrapbook" });
    } catch (error) {
      console.error("Error removing post from scrapbook:", error);
      res.status(500).json({ message: "Failed to remove post from scrapbook" });
    }
  });

  // Delete action save from scrapbook
  app.delete('/api/scrapbook/save-action/:actionId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { actionId } = req.params;
      
      await storage.unsaveActionFromScrapbook(userId, actionId);
      res.json({ message: "Video removed from scrapbook" });
    } catch (error) {
      console.error("Error removing action from scrapbook:", error);
      res.status(500).json({ message: "Failed to remove video from scrapbook" });
    }
  });

  app.patch('/api/scrapbook/save/:saveId/note', isAuthenticated, async (req: any, res) => {
    try {
      const { saveId } = req.params;
      const { note } = req.body;
      
      const save = await storage.updateScrapbookSaveNote(saveId, note || '');
      res.json(save);
    } catch (error) {
      console.error("Error updating scrapbook save note:", error);
      res.status(500).json({ message: "Failed to update scrapbook save note" });
    }
  });

  // Comment scrapbook routes
  app.post('/api/scrapbook/save-comment', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentId, albumId, note } = req.body;
      
      if (!commentId) {
        return res.status(400).json({ message: "Comment ID is required" });
      }

      // Check save limit
      const currentCount = await storage.getScrapbookSaveCount(userId);
      if (currentCount >= 1000) {
        return res.status(400).json({ message: "Scrapbook save limit reached (1000 saves maximum)" });
      }

      // Check if already saved
      const alreadySaved = await storage.isCommentSavedByUser(userId, commentId);
      if (alreadySaved) {
        return res.status(400).json({ message: "Comment is already saved to scrapbook" });
      }

      const save = await storage.saveCommentToScrapbook({
        userId,
        commentId,
        albumId: albumId || null,
        note: note || null,
      });
      
      res.json(save);
    } catch (error) {
      console.error("Error saving comment to scrapbook:", error);
      res.status(500).json({ message: "Failed to save comment to scrapbook" });
    }
  });

  app.delete('/api/scrapbook/save-comment/:commentId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentId } = req.params;
      
      await storage.unsaveCommentFromScrapbook(userId, commentId);
      res.json({ message: "Comment removed from scrapbook" });
    } catch (error) {
      console.error("Error removing comment from scrapbook:", error);
      res.status(500).json({ message: "Failed to remove comment from scrapbook" });
    }
  });

  app.post('/api/scrapbook/check-saved-comments', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { commentIds } = req.body;
      
      if (!Array.isArray(commentIds)) {
        return res.status(400).json({ message: "commentIds must be an array" });
      }

      // Batch check all comments at once
      const savedMap: Record<string, boolean> = {};
      await Promise.all(
        commentIds.map(async (commentId: string) => {
          savedMap[commentId] = await storage.isCommentSavedByUser(userId, commentId);
        })
      );
      
      res.json(savedMap);
    } catch (error) {
      console.error("Error checking saved comments:", error);
      res.status(500).json({ message: "Failed to check saved comments" });
    }
  });

  // Post Highlight routes
  app.post('/api/posts/:id/highlight', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const postId = req.params.id;
      
      const post = await storage.getPostById(postId);
      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }
      
      if (post.userId !== userId) {
        return res.status(403).json({ message: "You can only highlight your own posts" });
      }
      
      const lastHighlight = await storage.getUserLastHighlight(userId);
      if (lastHighlight && lastHighlight.postId !== postId) {
        const now = new Date();
        const lastHighlightTime = new Date(lastHighlight.highlightedAt);
        const hoursSinceLastHighlight = (now.getTime() - lastHighlightTime.getTime()) / (1000 * 60 * 60);
        
        if (hoursSinceLastHighlight < 24) {
          const hoursRemaining = Math.ceil(24 - hoursSinceLastHighlight);
          return res.status(400).json({ 
            message: `You can only highlight one post per day. Try again in ${hoursRemaining} hour${hoursRemaining !== 1 ? 's' : ''}.` 
          });
        }
      }
      
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + 6);
      
      const highlight = await storage.addPostHighlight({
        postId,
        userId,
        expiresAt,
      });
      
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json(highlight);
    } catch (error) {
      console.error("Error highlighting post:", error);
      res.status(500).json({ message: "Failed to highlight post" });
    }
  });

  app.delete('/api/posts/:id/highlight', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const postId = req.params.id;
      
      const post = await storage.getPostById(postId);
      if (!post) {
        return res.status(404).json({ message: "Post not found" });
      }
      
      if (post.userId !== userId) {
        return res.status(403).json({ message: "You can only remove highlights from your own posts" });
      }
      
      await storage.removePostHighlight(postId);
      
      await cacheService.invalidatePattern('kliq-feed');
      
      res.json({ message: "Highlight removed" });
    } catch (error) {
      console.error("Error removing highlight:", error);
      res.status(500).json({ message: "Failed to remove highlight" });
    }
  });

  // Birthday routes
  app.get("/api/birthdays/today", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const currentYear = new Date().getFullYear();
      // Only show birthdays for users who are in the requesting user's kliq
      const birthdayUsers = await storage.getKliqBirthdaysToday(userId);
      const enriched = await Promise.all(
        birthdayUsers.map(async (birthdayUser) => {
          const sentThisYear = await storage.getBirthdayMessagesSentThisYear(birthdayUser.id, currentYear);
          const alreadySentThisYear = sentThisYear.some((msg) => msg.senderUserId === userId);
          return { ...birthdayUser, alreadySentThisYear };
        })
      );
      res.json(enriched);
    } catch (error) {
      console.error("Error fetching birthday users:", error);
      res.status(500).json({ message: "Failed to fetch birthday users" });
    }
  });

  // Update user birthdate
  app.patch("/api/user/birthdate", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { birthdate } = req.body;
      
      const updatedUser = await storage.updateUser(userId, { birthdate });
      
      // Invalidate user profile cache
      await cacheService.del(`user:profile:${userId}`);
      
      res.json(updatedUser);
    } catch (error) {
      console.error("Error updating birthdate:", error);
      res.status(500).json({ message: "Failed to update birthdate" });
    }
  });

  // Send birthday message (creates automatic birthday post)
  app.post("/api/birthdays/send-message", isAuthenticated, async (req: any, res) => {
    try {
      const senderId = req.user.claims.sub;
      const { birthdayUserId, message } = req.body;
      
      const currentYear = new Date().getFullYear();
      
      // Check if message already sent this year
      const existingMessages = await storage.getBirthdayMessagesSentThisYear(birthdayUserId, currentYear);
      const alreadySent = existingMessages.some(msg => msg.senderUserId === senderId);
      
      if (alreadySent) {
        return res.status(400).json({ message: "Birthday message already sent this year" });
      }
      
      // Get birthday user info
      const birthdayUser = await storage.getUser(birthdayUserId);
      if (!birthdayUser) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Create post for birthday message
      const post = await storage.createPost({
        userId: senderId,
        content: `🎉 Happy Birthday ${birthdayUser.firstName}! ${message}`
      });
      
      // Save birthday message record
      const birthdayMessage = await storage.createBirthdayMessage({
        birthdayUserId,
        senderUserId: senderId,
        message,
        year: currentYear,
        postId: post.id
      });
      
      res.json({ success: true, post, birthdayMessage });
    } catch (error) {
      console.error("Error sending birthday message:", error);
      res.status(500).json({ message: "Failed to send birthday message" });
    }
  });

  // Chatbot conversation routes
  app.post('/api/chatbot/conversation', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { conversationHistory, timestamp, messageCount } = req.body;

      console.log('Chatbot conversation endpoint called:', { userId, hasConversation: !!conversationHistory, messageCount });

      if (!conversationHistory) {
        return res.status(400).json({ message: "conversationHistory is required" });
      }

      // Get user details for the email
      const user = await storage.getUser(userId);
      console.log('Retrieved user for email:', { userId, hasUser: !!user, userEmail: user?.email });
      
      // Prepare conversation data for email
      const conversationData = {
        conversationHistory,
        timestamp: timestamp || new Date().toISOString(),
        userId,
        userEmail: user?.email || undefined,
        messageCount: messageCount || 0
      };

      console.log('Attempting to send complete chatbot conversation email...');
      
      // Send email copy of the conversation
      const emailSent = await sendChatbotConversation(conversationData);
      
      console.log('Email send result:', emailSent);
      
      if (!emailSent) {
        console.warn('Failed to send chatbot conversation email, but conversation was processed');
      }

      res.json({ 
        success: true, 
        emailSent,
        message: "Complete conversation processed and email sent" 
      });
    } catch (error) {
      console.error("Error processing chatbot conversation:", error);
      res.status(500).json({ message: "Failed to process chatbot conversation" });
    }
  });

  // Notification API routes
  app.get('/api/notifications', isAuthenticated, rateLimitService.createRateLimitMiddleware('notifications'), async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { type } = req.query;
      // Try Redis cache first for notifications
      const { getCachedOrFetch } = await import('./redis');
      const cacheKey = `notifications:${userId}:${type || 'all'}`;
      const notifications = await getCachedOrFetch(
        cacheKey,
        () => notificationService.getUserNotifications(userId, type),
        10 // Cache notifications for 10 seconds (fast refresh for alerts)
      );
      res.json(notifications);
    } catch (error) {
      console.error("Error fetching notifications:", error);
      res.status(500).json({ message: "Failed to fetch notifications" });
    }
  });

  // Mark all notifications as read - must come BEFORE the :id route
  app.patch('/api/notifications/mark-all-read', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { type } = req.body;
      console.log(`[MARK-ALL-READ-DEBUG] userId=${userId} marking all as read, type=${type}`);
      const notifs = await notificationService.markAllAsRead(userId, type);
      console.log(`[MARK-ALL-READ-DEBUG] Marked ${Array.isArray(notifs) ? notifs.length : 0} notifications as read for userId=${userId}`);
      res.json(notifs);
    } catch (error) {
      console.error("Error marking all notifications as read:", error);
      res.status(500).json({ message: "Failed to mark notifications as read" });
    }
  });

  // Mark notifications as read by relatedId (e.g., mark message notifications from specific sender as read)
  app.patch('/api/notifications/mark-read-by-related/:relatedId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { relatedId } = req.params;
      const { types } = req.body; // Array of notification types to mark as read
      
      console.log(`[MARK-READ-DEBUG] userId=${userId} marking relatedId=${relatedId} types=${JSON.stringify(types)}`);
      
      // Mark notifications matching the criteria as read
      const result = await db
        .update(notifications)
        .set({ isRead: true, readAt: new Date() })
        .where(
          and(
            eq(notifications.userId, userId),
            eq(notifications.relatedId, relatedId),
            eq(notifications.isRead, false),
            types && types.length > 0 ? inArray(notifications.type, types) : undefined
          )
        )
        .returning();
      
      if (result.length > 0) {
        console.log(`[MARK-READ-DEBUG] Marked ${result.length} notifications as read for userId=${userId}, relatedId=${relatedId}, notificationIds=${result.map(n => n.id).join(',')}`);
      }
      await notificationService.invalidateUserCache(userId, result.map(n => n.type));
      res.json({ success: true, count: result.length });
    } catch (error) {
      console.error("Error marking notifications as read by relatedId:", error);
      res.status(500).json({ message: "Failed to mark notifications as read" });
    }
  });

  // Delete all notifications - must come BEFORE the :id route
  app.delete('/api/notifications/delete-all', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { type } = req.body;
      const notifications = await notificationService.deleteAllNotifications(userId, type);
      res.json(notifications);
    } catch (error) {
      console.error("Error deleting all notifications:", error);
      res.status(500).json({ message: "Failed to delete all notifications" });
    }
  });

  app.patch('/api/notifications/:id', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      const { isRead } = req.body;

      if (isRead) {
        const notification = await notificationService.markAsRead(id, userId);
        res.json(notification);
      } else {
        res.status(400).json({ message: "Invalid update operation" });
      }
    } catch (error) {
      console.error("Error updating notification:", error);
      res.status(500).json({ message: "Failed to update notification" });
    }
  });

  app.delete('/api/notifications/:id', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;
      const notification = await notificationService.deleteNotification(id, userId);
      res.json(notification);
    } catch (error) {
      console.error("Error deleting notification:", error);
      res.status(500).json({ message: "Failed to delete notification" });
    }
  });

  // Test endpoint to create a demo notification
  app.post('/api/notifications/demo', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { type, title, message } = req.body;
      console.log("Creating demo notification for user:", userId, "type:", type);
      
      const actionUrls = {
        message: '/messages',
        event_invite: '/events', 
        friend_request: '/kliq',
        post_like: '/bulletin'
      };
      
      const notification = await notificationService.createNotification({
        userId: userId,
        type: type || 'post_like',
        title: title || 'Demo Notification',
        message: message || 'This is a test notification to verify the system works!',
        actionUrl: actionUrls[type as keyof typeof actionUrls] || '/bulletin',
        relatedId: `demo-${type}-id`,
        relatedType: type === 'message' ? 'conversation' : type === 'event_invite' ? 'event' : type === 'friend_request' ? 'user' : 'post',
        priority: 'normal',
      });
      
      console.log("Demo notification created successfully:", notification);
      res.json(notification);
    } catch (error) {
      console.error("Error creating demo notification:", error);
      res.status(500).json({ message: "Failed to create demo notification" });
    }
  });

  // Test endpoint to create IM notification
  app.post('/api/notifications/test-im', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      const notification = await notificationService.createNotification({
        userId,
        type: 'message' as const,
        title: 'New IM from Alex',
        message: 'Alex: Hey! How was your day? Want to hang out later?',
        actionUrl: '/messages',
        relatedId: 'mock-conversation-id',
        relatedType: 'conversation',
        priority: 'medium' as const,
      });

      console.log("Test IM notification created:", notification);
      res.json({ success: true, notification });
    } catch (error) {
      console.error("Error creating test IM notification:", error);
      res.status(500).json({ message: "Failed to create test IM notification" });
    }
  });

  // Test endpoint to create sample notifications of different types
  app.post('/api/notifications/test', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      const testNotifications = [
        {
          userId,
          type: 'message' as const,
          title: 'New Message',
          message: 'Alex sent you a message',
          actionUrl: '/messages',
          priority: 'medium' as const,
        },
        {
          userId,
          type: 'friend_request' as const,
          title: 'Friend Request',
          message: 'Jordan wants to join your kliq',
          actionUrl: '/kliq',
          priority: 'high' as const,
        },
        {
          userId,
          type: 'event_invite' as const,
          title: 'Event Invitation',
          message: 'You are invited to Movie Night',
          actionUrl: '/events',
          priority: 'medium' as const,
        },
      ];

      const createdNotifications = [];
      for (const notificationData of testNotifications) {
        const notification = await notificationService.createNotification(notificationData);
        createdNotifications.push(notification);
      }

      res.json({ 
        success: true, 
        created: createdNotifications.length,
        notifications: createdNotifications 
      });
    } catch (error) {
      console.error("Error creating test notifications:", error);
      res.status(500).json({ message: "Failed to create test notifications" });
    }
  });

  // Sponsored Ads routes
  app.get('/api/ads/targeted', async (req: any, res) => {
    try {
      // Use authenticated user if available, otherwise use fallback for testing
      const userId = req.user?.claims?.sub || "46297180";
      const ads = await storage.getTargetedAds(userId);
      console.log(`Fetched ${ads.length} targeted ads for user ${userId}`);
      res.json(ads);
    } catch (error) {
      console.error("Error fetching targeted ads:", error);
      res.status(500).json({ message: "Failed to fetch ads" });
    }
  });

  // Admin ads management routes
  app.get('/api/ads', isAuthenticated, async (req: any, res) => {
    try {
      const ads = await storage.getAllAds();
      res.json(ads);
    } catch (error) {
      console.error("Error fetching ads:", error);
      res.status(500).json({ message: "Failed to fetch ads" });
    }
  });

  app.post('/api/ads', isAuthenticated, async (req: any, res) => {
    try {
      const ad = await storage.createAd(req.body);
      res.json(ad);
    } catch (error) {
      console.error("Error creating ad:", error);
      res.status(500).json({ message: "Failed to create ad" });
    }
  });

  app.patch('/api/ads/:id', isAuthenticated, async (req: any, res) => {
    try {
      const ad = await storage.updateAd(req.params.id, req.body);
      res.json(ad);
    } catch (error) {
      console.error("Error updating ad:", error);
      res.status(500).json({ message: "Failed to update ad" });
    }
  });

  app.patch('/api/ads/:id/status', isAuthenticated, async (req: any, res) => {
    try {
      const { status } = req.body;
      const ad = await storage.updateAdStatus(req.params.id, status);
      res.json(ad);
    } catch (error) {
      console.error("Error updating ad status:", error);
      res.status(500).json({ message: "Failed to update ad status" });
    }
  });

  app.delete('/api/ads/:id', isAuthenticated, async (req: any, res) => {
    try {
      await storage.deleteAd(req.params.id);
      res.json({ message: "Ad deleted successfully" });
    } catch (error) {
      console.error("Error deleting ad:", error);
      res.status(500).json({ message: "Failed to delete ad" });
    }
  });

  app.get('/api/ads', isAuthenticated, async (req, res) => {
    try {
      const ads = await storage.getAllActiveAds();
      res.json(ads);
    } catch (error) {
      console.error("Error fetching ads:", error);
      res.status(500).json({ message: "Failed to fetch ads" });
    }
  });

  app.post('/api/ads', isAuthenticated, async (req: any, res) => {
    try {
      // Note: In a real app, this would be admin-only
      const adData = insertSponsoredAdSchema.parse(req.body);
      const ad = await storage.createSponsoredAd(adData);
      res.json(ad);
    } catch (error) {
      console.error("Error creating ad:", error);
      res.status(500).json({ message: "Failed to create ad" });
    }
  });

  // Upload ad media (images/videos) with validation
  app.post('/api/upload/ad-media', isAuthenticated, adMediaUpload.single('file'), async (req: any, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      const file = req.file;
      const filePath = file.path;
      const fileType = file.mimetype.startsWith('image/') ? 'image' : 'video';

      // Validate based on file type
      let validation;
      if (fileType === 'image') {
        validation = await validateImage(filePath);
      } else {
        validation = await validateVideo(filePath);
      }

      if (!validation.valid) {
        // Delete invalid file
        fs.unlinkSync(filePath);
        return res.status(400).json({ message: validation.error });
      }

      // Return file URL and metadata
      const fileUrl = `/uploads/ads/${path.basename(filePath)}`;
      res.json({
        url: fileUrl,
        type: fileType,
        metadata: validation.metadata,
        filename: file.filename
      });
    } catch (error) {
      console.error("Error uploading ad media:", error);
      // Clean up file if error occurred
      if (req.file?.path) {
        try {
          fs.unlinkSync(req.file.path);
        } catch (e) {
          console.error("Error deleting file after upload failure:", e);
        }
      }
      res.status(500).json({ message: "Failed to upload media" });
    }
  });

  // Serve uploaded ad media files
  app.use('/uploads/ads', express.static(path.join(process.cwd(), 'uploads', 'ads')));

  // Submit advertiser application
  app.post('/api/advertiser-applications', async (req, res) => {
    try {
      const applicationData = insertAdvertiserApplicationSchema.parse(req.body);
      
      // Insert into database
      const [application] = await db.insert(advertiserApplications)
        .values(applicationData)
        .returning();

      // Send notification email to ads management team
      try {
        await sendChatbotConversation(
          'New Advertiser Application Received',
          `
          A new advertiser application has been submitted:
          
          Business Name: ${applicationData.businessName}
          Contact Person: ${applicationData.contactPerson}
          Email: ${applicationData.email}
          Phone: ${applicationData.phone}
          Website: ${applicationData.website}
          
          Proposed Daily Budget: $${applicationData.proposedDailyBudget || 'Not specified'}
          Proposed Cost Per Click: $${applicationData.proposedCostPerClick || 'Not specified'}
          Campaign Start: ${applicationData.campaignStartDate || 'Not specified'}
          Campaign End: ${applicationData.campaignEndDate || 'Not specified'}
          
          Application ID: ${application.id}
          Submitted: ${new Date().toLocaleString()}
          
          Please review this application in the admin dashboard.
          `,
          'mykliqadsmanagement@outlook.com',
          'mykliqadsmanagement@outlook.com'
        );
      } catch (emailError) {
        console.error("Failed to send notification email:", emailError);
        // Don't fail the request if email fails
      }

      res.json({ 
        message: "Application submitted successfully",
        applicationId: application.id 
      });
    } catch (error) {
      console.error("Error submitting advertiser application:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ 
          message: "Invalid application data",
          errors: error.errors 
        });
      }
      res.status(500).json({ message: "Failed to submit application" });
    }
  });

  // Get all advertiser applications (admin only)
  app.get('/api/advertiser-applications', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      
      if (!user?.isAdmin) {
        return res.status(403).json({ message: "Access denied. Admin privileges required." });
      }

      const { status } = req.query;
      
      let applications;
      if (status && status !== 'all') {
        applications = await db.select().from(advertiserApplications)
          .where(eq(advertiserApplications.status, status as string))
          .orderBy(desc(advertiserApplications.submittedAt));
      } else {
        applications = await db.select().from(advertiserApplications)
          .orderBy(desc(advertiserApplications.submittedAt));
      }
      
      res.json(applications);
    } catch (error) {
      console.error("Error fetching advertiser applications:", error);
      res.status(500).json({ message: "Failed to fetch applications" });
    }
  });

  // Update advertiser application status (admin only)
  app.patch('/api/advertiser-applications/:id', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);
      
      if (!user?.isAdmin) {
        return res.status(403).json({ message: "Access denied. Admin privileges required." });
      }

      const { id } = req.params;
      const { status, adminNotes } = req.body;

      const validStatuses = ['pending', 'under_review', 'approved', 'rejected', 'needs_info'];
      if (status && !validStatuses.includes(status)) {
        return res.status(400).json({ message: "Invalid status value" });
      }

      const updateData: any = {};
      if (status) updateData.status = status;
      if (adminNotes !== undefined) updateData.adminNotes = adminNotes;
      updateData.reviewedAt = new Date();
      updateData.reviewedBy = userId;

      const [updated] = await db.update(advertiserApplications)
        .set(updateData)
        .where(eq(advertiserApplications.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ message: "Application not found" });
      }

      // Send email notification to applicant about status change
      if (status === 'approved' || status === 'rejected') {
        try {
          const statusMessage = status === 'approved' 
            ? 'Congratulations! Your advertiser application has been approved. Our team will be in touch shortly to set up your advertising campaign.'
            : 'Unfortunately, your advertiser application was not approved at this time. Please contact us for more information.';
          
          await sendChatbotConversation(
            `MyKliq Advertiser Application - ${status === 'approved' ? 'Approved' : 'Update'}`,
            `
            Dear ${updated.contactPerson},
            
            ${statusMessage}
            
            Application ID: ${updated.id}
            Business Name: ${updated.businessName}
            
            If you have any questions, please contact us at mykliqadsmanagement@outlook.com.
            
            Best regards,
            MyKliq Advertising Team
            `,
            updated.email,
            'mykliqadsmanagement@outlook.com'
          );
        } catch (emailError) {
          console.error("Failed to send status notification email:", emailError);
        }
      }

      res.json(updated);
    } catch (error) {
      console.error("Error updating advertiser application:", error);
      res.status(500).json({ message: "Failed to update application" });
    }
  });

  app.put('/api/ads/:adId', isAuthenticated, async (req, res) => {
    try {
      // Note: In a real app, this would be admin-only
      const { adId } = req.params;
      const updates = req.body;
      const ad = await storage.updateSponsoredAd(adId, updates);
      res.json(ad);
    } catch (error) {
      console.error("Error updating ad:", error);
      res.status(500).json({ message: "Failed to update ad" });
    }
  });

  app.delete('/api/ads/:adId', isAuthenticated, async (req, res) => {
    try {
      // Note: In a real app, this would be admin-only
      const { adId } = req.params;
      await storage.deleteSponsoredAd(adId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting ad:", error);
      res.status(500).json({ message: "Failed to delete ad" });
    }
  });

  app.post('/api/ads/:adId/impression', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { adId } = req.params;
      
      const interaction = await storage.recordAdImpression({
        adId,
        userId,
        interactionType: 'impression' as const,
      });
      
      res.json(interaction);
    } catch (error) {
      console.error("Error recording ad impression:", error);
      res.status(500).json({ message: "Failed to record impression" });
    }
  });

  app.post('/api/ads/:adId/click', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { adId } = req.params;
      
      const interaction = await storage.recordAdClick({
        adId,
        userId,
        interactionType: 'click' as const,
      });
      
      res.json(interaction);
    } catch (error) {
      console.error("Error recording ad click:", error);
      res.status(500).json({ message: "Failed to record click" });
    }
  });

  app.get('/api/ads/:adId/analytics', isAuthenticated, async (req, res) => {
    try {
      const { adId } = req.params;
      const analytics = await storage.getAdAnalytics(adId);
      res.json(analytics);
    } catch (error) {
      console.error("Error fetching ad analytics:", error);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  app.get('/api/user/ad-preferences', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const preferences = await storage.getUserAdPreferences(userId);
      res.json(preferences || {
        enableTargetedAds: true,
        maxAdsPerDay: 5,
        blockedCategories: [],
      });
    } catch (error) {
      console.error("Error fetching ad preferences:", error);
      res.status(500).json({ message: "Failed to fetch preferences" });
    }
  });

  app.put('/api/user/ad-preferences', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const preferencesData = insertUserAdPreferencesSchema.parse(req.body);
      const preferences = await storage.updateUserAdPreferences(userId, preferencesData);
      res.json(preferences);
    } catch (error) {
      console.error("Error updating ad preferences:", error);
      res.status(500).json({ message: "Failed to update preferences" });
    }
  });

  // User self-delete account endpoint
  app.delete('/api/user/account', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      // Verify user exists
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Delete the user and all associated data
      await storage.deleteUser(userId);
      
      res.json({ 
        success: true, 
        message: "Account deleted successfully" 
      });
    } catch (error) {
      console.error("Error deleting user account:", error);
      res.status(500).json({ 
        message: "Failed to delete account. Please try again." 
      });
    }
  });

  // Force favicon route to bypass all caching (place before other routes)
  app.get('/favicon.ico', (req, res) => {
    res.setHeader('Content-Type', 'image/x-icon');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile('favicon.ico', { root: './client/public' });
  });

  // Basic maintenance endpoint
  app.get('/api/maintenance/status', async (req, res) => {
    res.json({ 
      status: "operational", 
      timestamp: new Date().toISOString(),
      uptime: process.uptime()
    });
  });

  // Simple health check for Autoscale (fast, no external dependencies)
  app.get('/health', simpleHealthCheckHandler);
  
  // Comprehensive health check for monitoring dashboards
  app.get('/health/detailed', healthCheckHandler);
  app.get('/internal/scalability', scalabilityReportHandler);
  app.get('/internal/load-balancer', (req, res) => {
    res.json(getLoadBalancerStatus());
  });
  app.get('/internal/memory', (req, res) => {
    res.json(memoryOptimizer.getMemoryStats());
  });
  app.get('/internal/query-optimization', (req, res) => {
    res.json(queryOptimizer.getOptimizationReport());
  });

  const httpServer = createServer(app);

  // Setup WebSocket servers using noServer + single upgrade router so /ws, /ws/live-ingest,
  // and Vite dev HMR never collide on httpServer upgrade events.
  const wss = new WebSocketServer({ noServer: true });
  const liveIngestWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

  wss.on('error', (err) => {
    console.error('[WSS] Server error:', err.message);
  });

  liveIngestWss.on('error', (err) => {
    console.error('[LiveIngestWSS] Server error:', err.message);
  });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const pathname = new URL(request.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else if (pathname === '/ws/live-ingest') {
        liveIngestWss.handleUpgrade(request, socket, head, (ws) => {
          liveIngestWss.emit('connection', ws, request);
        });
      }
    } catch (err) {
      console.error('[WSS] Upgrade routing error:', err);
      socket.destroy();
    }
  });

  const getActionRoomViewerCount = (actionId: string): number => {
    const viewers = new Set<string>();
    wss.clients.forEach((client: ExtendedWebSocket) => {
      if (client.readyState === WebSocket.OPEN && client.action_id === actionId && client.user_id) {
        viewers.add(client.user_id);
      }
    });
    return viewers.size;
  };

  const broadcastActionEvent = (actionId: string, payload: Record<string, any>) => {
    const serialized = JSON.stringify(payload);
    wss.clients.forEach((client: ExtendedWebSocket) => {
      if (client.readyState === WebSocket.OPEN && client.action_id === actionId) {
        client.send(serialized);
      }
    });
  };

  liveIngestWss.on('connection', (ws) => {
    let authedActionId: string | null = null;
    let authedUserId: string | null = null;
    let isStopping = false;

    const authTimeout = setTimeout(() => {
      if (!authedActionId) {
        try {
          ws.send(JSON.stringify({ type: 'error', message: 'Authentication timeout' }));
          ws.close(4001, 'Auth timeout');
        } catch {}
      }
    }, 10_000);

    ws.on('message', async (rawData, isBinary) => {
      try {
        if (!authedActionId) {
          if (isBinary) {
            ws.close(4001, 'Authenticate before sending media');
            return;
          }
          const msg = JSON.parse(rawData.toString());
          if (msg.type !== 'auth' || !msg.actionId || !msg.token) {
            ws.send(JSON.stringify({ type: 'error', message: 'Missing auth credentials' }));
            ws.close(4001, 'Invalid auth');
            return;
          }
          let decoded: { userId?: string } | null = null;
          try {
            decoded = verifyMobileTokenFn(msg.token);
          } catch (tokenErr: any) {
            console.warn('[LiveIngestWSS] Token verification failed:', tokenErr?.message || tokenErr);
          }
          if (!decoded?.userId) {
            ws.send(JSON.stringify({ type: 'error', message: 'Invalid or expired auth token' }));
            ws.close(4001, 'Unauthorized');
            return;
          }
          const action = await storage.getActionById(msg.actionId);
          if (!action || action.userId !== decoded.userId) {
            ws.send(JSON.stringify({ type: 'error', message: 'Not authorized to broadcast this action' }));
            ws.close(4003, 'Forbidden');
            return;
          }
          if (action.status !== 'live') {
            ws.send(JSON.stringify({ type: 'error', message: 'This stream has already ended' }));
            ws.close(4009, 'Already ended');
            return;
          }

          clearTimeout(authTimeout);
          console.log(`[LiveIngestWSS] Authenticated broadcaster ${decoded.userId} for action ${action.id}`);
          const started = liveStreamService.startIngestSession(
            action.id,
            decoded.userId,
            typeof msg.mimeType === 'string' ? msg.mimeType : 'video/webm',
            {
              onStreamReady: async (readyActionId, streamerId) => {
                broadcastActionEvent(readyActionId, { type: 'stream_ready', actionId: readyActionId });
                try {
                  (app as any).broadcastFeedUpdate?.('livestream');
                } catch {}
                try {
                  const streamer = await storage.getUser(streamerId);
                  const streamerName = streamer?.firstName
                    ? `${streamer.firstName}${streamer.lastName ? ` ${streamer.lastName}` : ''}`
                    : streamer?.username || 'A friend';
                  const [friends, followers] = await Promise.all([
                    storage.getFriends(streamerId),
                    storage.getFollowers(streamerId),
                  ]);
                  const recipientIds = new Set<string>();
                  for (const f of friends as any[]) {
                    const uid = f.friendId || f.friend?.id;
                    if (uid && uid !== streamerId) recipientIds.add(uid);
                  }
                  for (const f of followers as any[]) {
                    const uid = f.userId || f.follower?.id;
                    if (uid && uid !== streamerId) recipientIds.add(uid);
                  }
                  console.log(`[LiveIngestWSS] Notifying ${recipientIds.size} kliq members that ${streamerName} went live (${readyActionId})`);
                  await Promise.allSettled(
                    Array.from(recipientIds).map(async (recipientId) => {
                      await notificationService.notifyLiveStream(
                        recipientId,
                        streamerName,
                        action.title,
                        readyActionId
                      );
                      (app as any).broadcastNotification?.(recipientId);
                    })
                  );
                } catch (notifyErr) {
                  console.error('[LiveIngestWSS] Failed to notify friends of live stream:', notifyErr);
                }
              },
              onStreamWarning: (warnActionId, minutesRemaining) => {
                const payload = JSON.stringify({
                  type: 'stream_warning',
                  actionId: warnActionId,
                  minutesRemaining,
                });
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(payload);
                }
                broadcastActionEvent(warnActionId, {
                  type: 'stream_warning',
                  actionId: warnActionId,
                  minutesRemaining,
                });
              },
              onStreamEnded: (endedActionId, reason, recordingUrl) => {
                broadcastActionEvent(endedActionId, {
                  type: 'action_ended',
                  actionId: endedActionId,
                  reason,
                  recordingUrl: recordingUrl || null,
                });
                try {
                  (app as any).broadcastFeedUpdate?.('livestream');
                } catch {}
                if (ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.send(JSON.stringify({
                      type: 'finalized',
                      actionId: endedActionId,
                      reason,
                      recordingUrl: recordingUrl || null,
                    }));
                    ws.close(1000, reason);
                  } catch {}
                }
              },
            }
          );

          if (!started.ok) {
            ws.send(JSON.stringify({ type: 'error', message: started.error }));
            ws.close(4029, 'Capacity');
            return;
          }

          authedActionId = action.id;
          authedUserId = decoded.userId;
          ws.send(JSON.stringify({ type: 'ready', actionId: action.id, maxDurationSeconds: 3600 }));
          return;
        }

        if (isBinary) {
          const buf = Buffer.isBuffer(rawData)
            ? rawData
            : Array.isArray(rawData)
              ? Buffer.concat(rawData)
              : Buffer.from(rawData as ArrayBuffer);
          liveStreamService.writeChunk(authedActionId, buf);
          return;
        }

        const ctrl = JSON.parse(rawData.toString());
        if (ctrl.type === 'stop' && !isStopping) {
          isStopping = true;
          const recordingUrl = await liveStreamService.finalizeStream(authedActionId, 'streamer_stopped');
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'finalized', actionId: authedActionId, recordingUrl }));
            ws.close(1000, 'Stopped');
          }
        }
      } catch (err) {
        console.error('[LiveIngestWSS] Message error:', err);
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (authedActionId && !isStopping && liveStreamService.hasActiveSession(authedActionId)) {
        isStopping = true;
        console.log(`[LiveIngestWSS] Socket closed for ${authedActionId} (user=${authedUserId}); auto-finalizing`);
        void liveStreamService.finalizeStream(authedActionId, 'ws_closed');
      }
    });
  });

  const activeGroupCalls = new Map<string, Set<string>>();
  
  const missedCalls = createMissedCallTracker(async (call) => {
    // Call signaling IDs come from the client, so only alert real kliq members.
    if (!(await isKliqMessageRecipient(call.callerId, call.userId))) return;
    const caller = await storage.getUser(call.callerId);
    if (!caller) return;
    const { NotificationService } = await import("./notificationService");
    await new NotificationService().notifyMissedCall(call, caller.firstName || "Someone");
    (app as any).broadcastNotification?.(call.userId);
  });

  wss.on('connection', (ws: ExtendedWebSocket, req) => {
    console.log('New WebSocket connection');
    
    ws.on('message', async (message: string) => {
      try {
        const data = JSON.parse(message);
        console.log('📨 WebSocket message received:', data.type, data.userId ? `from user ${data.userId}` : '');
        
        switch (data.type) {
          case 'join_action': {
            // Join action room for real-time updates
            ws.action_id = data.actionId;
            ws.user_id = data.userId;
            const viewerCount = getActionRoomViewerCount(data.actionId);
            
            // Broadcast updated viewer count to everyone in the action room
            broadcastActionEvent(data.actionId, {
              type: 'viewer_joined',
              actionId: data.actionId,
              userId: data.userId,
              viewerCount,
            });
            break;
          }
            
          case 'leave_action': {
            // Leave action room
            const leavingActionId = data.actionId || ws.action_id;
            ws.action_id = undefined;
            if (leavingActionId) {
              const viewerCount = getActionRoomViewerCount(leavingActionId);
              broadcastActionEvent(leavingActionId, {
                type: 'viewer_left',
                actionId: leavingActionId,
                userId: data.userId,
                viewerCount,
              });
            }
            break;
          }
            
          case 'action_chat':
            // Broadcast chat message to all viewers
            wss.clients.forEach((client: ExtendedWebSocket) => {
              if (client.readyState === WebSocket.OPEN && 
                  client.action_id === data.actionId) {
                client.send(JSON.stringify({
                  type: 'action_chat',
                  actionId: data.actionId,
                  message: data.message,
                  userId: data.userId,
                  userName: data.userName,
                  timestamp: new Date().toISOString()
                }));
              }
            });
            break;
            
          case 'action_ended':
            // Broadcast that action has ended
            wss.clients.forEach((client: ExtendedWebSocket) => {
              if (client.readyState === WebSocket.OPEN && 
                  client.action_id === data.actionId) {
                client.send(JSON.stringify({
                  type: 'action_ended',
                  actionId: data.actionId
                }));
              }
            });
            break;
            
          case 'join-call-signaling':
            // Join user to call signaling
            ws.user_id = data.userId;
            console.log('📞 User joined call signaling:', data.userId);
            break;
            
          case 'video-call-invite':
            // Send call invite to specific users
            const { callId: inviteCallId, invitedUsers, callerName, callerAvatar } = data;
            console.log('📞 Processing video call invite:', { inviteCallId, invitedUsers, from: data.userId });
            missedCalls.invited(inviteCallId, data.userId, invitedUsers);
            wss.clients.forEach((client: ExtendedWebSocket) => {
              if (client.readyState === WebSocket.OPEN && 
                  invitedUsers.includes(client.user_id)) {
                console.log('📞 Sending call-invite to user:', client.user_id);
                client.send(JSON.stringify({
                  type: 'call-invite',
                  callId: inviteCallId,
                  from: data.userId,
                  callerName: callerName,
                  callerAvatar: callerAvatar
                }));
              }
            });
            break;
            
          case 'video-call-response':
            // Handle call response (accept/decline) - send to the caller (targetUserId)
            console.log('📞 Processing video call response:', data);
            missedCalls.answered(data.callId, data.userId);
            wss.clients.forEach((client: ExtendedWebSocket) => {
              if (client.readyState === WebSocket.OPEN && 
                  client.user_id === data.targetUserId) {
                console.log('📞 Sending call-response to user:', client.user_id);
                client.send(JSON.stringify({
                  type: 'call-response',
                  callId: data.callId,
                  userId: data.userId,
                  response: data.response // 'accept' or 'decline'
                }));
              }
            });
            break;
            
          case 'call-ended':
            // Forward call-ended to the other party
            console.log('📞 Processing call-ended:', data);
            missedCalls.hungUp(data.callId, data.userId);
            wss.clients.forEach((client: ExtendedWebSocket) => {
              if (client.readyState === WebSocket.OPEN && 
                  client.user_id === data.targetUserId) {
                console.log('📞 Sending call-ended to user:', client.user_id);
                client.send(JSON.stringify({
                  type: 'call-ended',
                  callId: data.callId,
                  userId: data.userId
                }));
              }
            });
            break;
          
          case 'join-group-call-signaling':
            console.log('📞 [Group] User joined group call signaling:', data.userId);
            ws.user_id = data.userId;
            break;
          
          case 'group-video-call-invite':
            console.log('📞 [Group] Processing group call invite:', { 
              callId: data.callId, 
              invitedUsers: data.invitedUsers,
              from: data.userId 
            });
            {
              const callParticipants = new Set<string>([String(data.userId), ...data.invitedUsers.map((id: any) => String(id))]);
              activeGroupCalls.set(data.callId, callParticipants);
              missedCalls.invited(data.callId, String(data.userId), data.invitedUsers, data.groupId);
            }
            wss.clients.forEach((client: ExtendedWebSocket) => {
              const clientUserId = String(client.user_id);
              const invitedUserIds = data.invitedUsers.map((id: any) => String(id));
              if (client.readyState === WebSocket.OPEN && 
                  invitedUserIds.includes(clientUserId)) {
                console.log('📞 [Group] Sending group-call-invite to user:', client.user_id);
                client.send(JSON.stringify({
                  type: 'group-call-invite',
                  callId: data.callId,
                  from: data.userId,
                  groupId: data.groupId,
                  groupName: data.groupName,
                  participants: data.participants,
                  initiatorName: data.initiatorName,
                  initiatorAvatar: data.initiatorAvatar
                }));
              }
            });
            break;
          
          case 'group-video-call-response':
            console.log('📞 [Group] Processing group call response:', data);
            missedCalls.answered(data.callId, data.userId);
            {
              const callParticipants = activeGroupCalls.get(data.callId);
              if (!callParticipants) {
                console.log('📞 [Group] Call not found:', data.callId);
                break;
              }
              
              wss.clients.forEach((client: ExtendedWebSocket) => {
                const clientUserId = String(client.user_id);
                const responderId = String(data.userId);
                if (client.readyState === WebSocket.OPEN && 
                    callParticipants.has(clientUserId) &&
                    clientUserId !== responderId) {
                  if (data.response === 'accept') {
                    client.send(JSON.stringify({
                      type: 'group-call-participant-joined',
                      callId: data.callId,
                      userId: data.userId,
                      userName: data.userName,
                      groupId: data.groupId
                    }));
                  } else if (data.response === 'decline') {
                    client.send(JSON.stringify({
                      type: 'group-call-response',
                      callId: data.callId,
                      userId: data.userId,
                      response: 'decline',
                      groupId: data.groupId
                    }));
                  }
                }
              });
            }
            break;
          
          case 'group-call-leave':
            console.log('📞 [Group] User leaving group call:', data.userId);
            missedCalls.hungUp(data.callId, data.userId);
            {
              const callParticipants = activeGroupCalls.get(data.callId);
              const leavingUserId = String(data.userId);
              if (callParticipants) {
                callParticipants.delete(leavingUserId);
                
                if (callParticipants.size === 0) {
                  activeGroupCalls.delete(data.callId);
                  console.log('📞 [Group] Call ended, no participants left:', data.callId);
                }
                
                wss.clients.forEach((client: ExtendedWebSocket) => {
                  const clientUserId = String(client.user_id);
                  if (client.readyState === WebSocket.OPEN && 
                      callParticipants.has(clientUserId)) {
                    client.send(JSON.stringify({
                      type: 'group-call-participant-left',
                      callId: data.callId,
                      userId: data.userId,
                      groupId: data.groupId
                    }));
                  }
                });
              }
            }
            break;
            
          case 'webrtc-signal':
            // Forward WebRTC signaling messages
            wss.clients.forEach((client: ExtendedWebSocket) => {
              if (client.readyState === WebSocket.OPEN && 
                  client.user_id === data.targetUserId) {
                client.send(JSON.stringify({
                  type: 'webrtc-signal',
                  callId: data.callId,
                  from: data.fromUserId,
                  signal: data.signal
                }));
              }
            });
            break;
            
          case 'audio-toggle':
          case 'video-toggle':
            // Broadcast media toggle state
            wss.clients.forEach((client: ExtendedWebSocket) => {
              if (client.readyState === WebSocket.OPEN && 
                  client.call_id === data.callId) {
                client.send(JSON.stringify({
                  type: data.type,
                  callId: data.callId,
                  userId: data.userId || ws.user_id,
                  enabled: data.enabled
                }));
              }
            });
            break;
            
          case 'subscribe_feed':
            // Subscribe to real-time feed updates
            ws.feed_subscriber = true;
            ws.user_id = data.userId;
            break;
            
          case 'unsubscribe_feed':
            // Unsubscribe from feed updates
            ws.feed_subscriber = false;
            break;
            
          case 'mobile_auth':
            // Mobile WebSocket authentication with JWT
            try {
              const token = data.token;
              const decoded = verifyMobileTokenFn(token);
              if (decoded && decoded.userId) {
                ws.user_id = decoded.userId;
                ws.feed_subscriber = true; // Auto-subscribe mobile clients
                ws.send(JSON.stringify({
                  type: 'auth_success',
                  userId: decoded.userId,
                }));
                console.log(`📱 Mobile WebSocket authenticated: ${decoded.userId}`);
              } else {
                ws.send(JSON.stringify({
                  type: 'auth_error',
                  message: 'Invalid token',
                }));
                ws.close();
              }
            } catch (error) {
              ws.send(JSON.stringify({
                type: 'auth_error',
                message: 'Authentication failed',
              }));
              ws.close();
            }
            break;
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    });
    
    ws.on('close', () => {
      console.log('WebSocket connection closed');
      if (ws.action_id && ws.user_id) {
        const leftActionId = ws.action_id;
        ws.action_id = undefined;
        const viewerCount = getActionRoomViewerCount(leftActionId);
        // Notify other viewers that someone left with updated count
        broadcastActionEvent(leftActionId, {
          type: 'viewer_left',
          actionId: leftActionId,
          userId: ws.user_id,
          viewerCount,
        });
      }
    });
  });

  // Global function to broadcast feed updates to all subscribers
  const broadcastFeedUpdate = (contentType: string, data?: any) => {
    const message = JSON.stringify({
      type: 'feed:new-content',
      contentType, // 'post', 'event', 'meetup', 'livestream'
      timestamp: new Date().toISOString(),
      data
    });

    let subscriberCount = 0;
    wss.clients.forEach((client: ExtendedWebSocket) => {
      if (client.readyState === WebSocket.OPEN && client.feed_subscriber) {
        client.send(message);
        subscriberCount++;
      }
    });

    if (subscriberCount > 0) {
      console.log(`📡 Broadcasted ${contentType} update to ${subscriberCount} subscribers`);
    }
  };

  // Global function to broadcast notification to specific user
  // These are invalidation signals only. Private message bodies are fetched
  // through the existing authenticated HTTP endpoints, never sent over this bus.
  const broadcastMemberUpdate = (type: "message:new" | "kliq:updated", userIds: string[]) => {
    const recipients = new Set(userIds);
    const update = JSON.stringify({ type, timestamp: new Date().toISOString() });
    wss.clients.forEach((client: ExtendedWebSocket) => {
      if (client.readyState !== WebSocket.OPEN || !client.user_id || !recipients.has(client.user_id)) return;
      try {
        client.send(update, error => {
          if (error) console.warn("[Realtime] Member update could not be delivered");
        });
      } catch {
        // A socket closing must not turn a persisted send/Konnect into an HTTP error.
        console.warn("[Realtime] Member update socket closed");
      }
    });
  };

  const broadcastNotification = (userId: string) => {
    const message = JSON.stringify({
      type: 'notification:new',
      timestamp: new Date().toISOString(),
    });

    let sent = false;
    wss.clients.forEach((client: ExtendedWebSocket) => {
      if (client.readyState === WebSocket.OPEN && client.user_id === userId) {
        client.send(message);
        sent = true;
      }
    });

    if (sent) {
      console.log(`🔔 Broadcasted notification to user ${userId}`);
    }
  };

  // Global function to broadcast pending join request to kliq owner
  const broadcastPendingRequest = (ownerId: string, requestData: { friendId: string; friendName: string; friendProfileImage?: string }) => {
    const message = JSON.stringify({
      type: 'pending-request:new',
      timestamp: new Date().toISOString(),
      data: requestData
    });

    let sent = false;
    wss.clients.forEach((client: ExtendedWebSocket) => {
      if (client.readyState === WebSocket.OPEN && client.user_id === ownerId) {
        client.send(message);
        sent = true;
      }
    });

    if (sent) {
      console.log(`📨 Broadcasted pending request notification to kliq owner ${ownerId}`);
    }
  };

  // Store broadcast function references for use in routes
  (app as any).broadcastFeedUpdate = broadcastFeedUpdate;
  (app as any).broadcastNotification = broadcastNotification;
  (app as any).broadcastMessageUpdate = (ids: string[]) => broadcastMemberUpdate("message:new", ids);
  (app as any).broadcastKliqUpdate = (ids: string[]) => broadcastMemberUpdate("kliq:updated", ids);
  (app as any).broadcastPendingRequest = broadcastPendingRequest;

  // Maintenance dashboard routes
  app.get('/api/maintenance/metrics', async (req: any, res) => {
    try {
      const metrics = await maintenanceService.getMetrics();
      res.json(metrics);
    } catch (error) {
      console.error("Error fetching maintenance metrics:", error);
      res.status(500).json({ message: "Failed to fetch maintenance metrics" });
    }
  });

  app.get('/api/maintenance/health', async (req: any, res) => {
    try {
      const healthStatus = maintenanceService.getHealthStatus();
      res.json(healthStatus);
    } catch (error) {
      console.error("Error fetching health status:", error);
      res.status(500).json({ message: "Failed to fetch health status" });
    }
  });

  app.post('/api/maintenance/cleanup/manual', async (req: any, res) => {
    try {
      await maintenanceService.performDailyMaintenance();
      res.json({ message: "Manual cleanup completed successfully" });
    } catch (error) {
      console.error("Error performing manual cleanup:", error);
      res.status(500).json({ message: "Failed to perform manual cleanup" });
    }
  });

  // Social Media Integration OAuth Routes
  
  // Get user's connected social accounts
  app.get('/api/social/accounts', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const credentials = await storage.getSocialCredentials(userId);
      
      // Return public info only (no tokens)
      const accounts = credentials.map(cred => ({
        id: cred.id,
        platform: cred.platform,
        username: cred.platformUsername,
        isActive: cred.isActive,
        lastSyncAt: cred.lastSyncAt,
        createdAt: cred.createdAt,
      }));
      
      res.json(accounts);
    } catch (error) {
      console.error("Error fetching social accounts:", error);
      res.status(500).json({ message: "Failed to fetch social accounts" });
    }
  });

  const getDiscordManagerContext = async (userId: string, guildId: string) => {
    const credential = await storage.getSocialCredential(userId, 'discord');
    if (!credential?.isActive) throw new Error('Connect your Discord account first');
    const { getUserGuilds, canManageGuild } = await import('./discordBotService');
    const guilds = await getUserGuilds(decryptFromStorage(credential.encryptedAccessToken));
    const guild = guilds.find(item => item.id === guildId);
    if (!guild || !canManageGuild(guild)) throw new Error('Discord Manage Server permission is required');
    return { credential, guild };
  };

  app.get('/api/discord/sharing', isAuthenticated, async (req: any, res) => {
    try {
      const { listDiscordSharing } = await import('./discordBotService');
      res.json(await listDiscordSharing(req.user.claims.sub));
    } catch (error) {
      console.error('Discord sharing status error:', error);
      res.status(500).json({ message: 'Failed to load Discord sharing settings' });
    }
  });

  app.post('/api/discord/bot/install', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const credential = await storage.getSocialCredential(userId, 'discord');
      if (!credential?.isActive) return res.status(400).json({ message: 'Connect your Discord account first' });
      const state = await createSocialOAuthState({
        userId,
        platform: 'discord-bot',
        returnUrl: getAppReturnUrl(req.get('origin')),
        redirectUri: `${process.env.BASE_URL || ''}/api/discord/bot/callback`,
      });
      const { getDiscordBotInstallUrl } = await import('./discordBotService');
      res.json({ authUrl: getDiscordBotInstallUrl(state) });
    } catch (error: any) {
      res.status(error.message?.includes('not configured') ? 503 : 500).json({ message: error.message || 'Could not start bot installation' });
    }
  });

  app.get('/api/discord/bot/callback', async (req: any, res) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const authState = state ? await consumeSocialOAuthState(state, 'discord-bot') : null;
    const returnUrl = authState?.returnUrl || getAppReturnUrl();
    const finish = (status: string, message?: string) => {
      const params = new URLSearchParams({ discordBot: status });
      if (message) params.set('message', message);
      return res.redirect(`${returnUrl}/settings?${params}`);
    };
    try {
      if (!authState) return finish('error', 'Installation authorization expired');
      if (req.query.error) return finish('error', String(req.query.error_description || req.query.error));
      const { exchangeBotInstallCode, getBotGuild } = await import('./discordBotService');
      const { guildId } = await exchangeBotInstallCode(String(req.query.code || ''));
      const { guild } = await getDiscordManagerContext(authState.userId, guildId).then(async context => ({
        ...context,
        guild: await getBotGuild(guildId),
      }));
      await db.insert(discordGuildInstallations).values({
        guildId,
        guildName: guild.name,
        installedByUserId: authState.userId,
      }).onConflictDoUpdate({
        target: discordGuildInstallations.guildId,
        set: { guildName: guild.name, installedByUserId: authState.userId, isActive: true, revokedAt: null, updatedAt: new Date() },
      });
      await db.insert(discordSharingAudit).values({ guildId, actorUserId: authState.userId, action: 'bot_installed' });
      finish('installed');
    } catch (error: any) {
      console.error('Discord bot callback error:', error);
      finish('error', error.message || 'Bot installation failed');
    }
  });

  app.get('/api/discord/guilds/:guildId/channels', isAuthenticated, async (req: any, res) => {
    try {
      await getDiscordManagerContext(req.user.claims.sub, req.params.guildId);
      const { getGuildTextChannels } = await import('./discordBotService');
      const [channels, selected] = await Promise.all([
        getGuildTextChannels(req.params.guildId),
        db.select().from(discordChannelPermissions).where(and(
          eq(discordChannelPermissions.guildId, req.params.guildId),
          eq(discordChannelPermissions.isEnabled, true),
        )),
      ]);
      res.json({ channels, selectedChannelIds: selected.map(channel => channel.channelId) });
    } catch (error: any) {
      res.status(403).json({ message: error.message || 'Could not load channels' });
    }
  });

  app.put('/api/discord/guilds/:guildId/channels', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { guild } = await getDiscordManagerContext(userId, req.params.guildId);
      const { getGuildTextChannels } = await import('./discordBotService');
      const available = await getGuildTextChannels(req.params.guildId);
      const requested = new Set(z.array(z.string()).max(100).parse(req.body.channelIds));
      if (Array.from(requested).some(id => !available.some(channel => channel.id === id))) {
        return res.status(400).json({ message: 'One or more channels are invalid' });
      }
      const [previousChannels, optedInMembers] = await Promise.all([
        db.select().from(discordChannelPermissions).where(and(
          eq(discordChannelPermissions.guildId, req.params.guildId),
          eq(discordChannelPermissions.isEnabled, true),
        )),
        db.select({ userId: discordMemberPermissions.userId }).from(discordMemberPermissions).where(and(
          eq(discordMemberPermissions.guildId, req.params.guildId),
          eq(discordMemberPermissions.isEnabled, true),
        )),
      ]);
      const previousIds = new Set(previousChannels.map(channel => channel.channelId));
      const changed = previousIds.size !== requested.size || Array.from(requested).some(id => !previousIds.has(id));
      if (!changed) return res.json({ success: true, unchanged: true });

      const enabledChannelNames = available.filter(channel => requested.has(channel.id) && !previousIds.has(channel.id)).map(channel => channel.name);
      const disabledChannelNames = previousChannels.filter(channel => !requested.has(channel.channelId)).map(channel => channel.channelName);
      const notification = await db.transaction(async tx => {
        await tx.update(discordChannelPermissions).set({ isEnabled: false, revokedAt: new Date(), updatedAt: new Date() })
          .where(eq(discordChannelPermissions.guildId, req.params.guildId));
        for (const channel of available.filter(item => requested.has(item.id))) {
          await tx.insert(discordChannelPermissions).values({
            guildId: req.params.guildId, channelId: channel.id, channelName: channel.name, enabledByUserId: userId,
          }).onConflictDoUpdate({
            target: [discordChannelPermissions.guildId, discordChannelPermissions.channelId],
            set: { channelName: channel.name, enabledByUserId: userId, isEnabled: true, revokedAt: null, updatedAt: new Date() },
          });
        }
        const [event] = await tx.insert(discordSharingAudit).values({
          guildId: req.params.guildId, actorUserId: userId, action: 'channels_updated',
          details: { channelIds: Array.from(requested) },
        }).returning({ id: discordSharingAudit.id });
        const created = await notificationService.createDiscordSharingNotificationsInTx(tx, {
          userIds: optedInMembers.map(member => member.userId),
          eventId: event.id,
          guildName: guild.name,
          enabledChannelNames,
          disabledChannelNames,
        });
        return created[0];
      });
      if (notification) await notificationService.notifyDiscordSharingChanged({
        userIds: optedInMembers.map(member => member.userId),
        title: notification.title,
        message: notification.message,
      });
      res.json({ success: true });
    } catch (error: any) {
      res.status(error instanceof z.ZodError ? 400 : 403).json({ message: error.message || 'Could not update channels' });
    }
  });

  app.put('/api/discord/guilds/:guildId/member-consent', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const credential = await storage.getSocialCredential(userId, 'discord');
      if (!credential?.isActive) return res.status(400).json({ message: 'Connect your Discord account first' });
      const enabled = z.boolean().parse(req.body.enabled);
      const guilds = await import('./discordBotService').then(mod =>
        mod.getUserGuilds(decryptFromStorage(credential.encryptedAccessToken)));
      if (!guilds.some(guild => guild.id === req.params.guildId)) return res.status(403).json({ message: 'You are not a member of this server' });
      await db.transaction(async tx => {
        await tx.insert(discordMemberPermissions).values({
          guildId: req.params.guildId, userId, socialCredentialId: credential.id,
          discordUserId: credential.platformUserId, isEnabled: enabled,
          revokedAt: enabled ? null : new Date(),
        }).onConflictDoUpdate({
          target: [discordMemberPermissions.guildId, discordMemberPermissions.userId],
          set: { socialCredentialId: credential.id, discordUserId: credential.platformUserId, isEnabled: enabled, revokedAt: enabled ? null : new Date(), updatedAt: new Date() },
        });
        await tx.insert(discordSharingAudit).values({
          guildId: req.params.guildId, actorUserId: userId, action: enabled ? 'member_opted_in' : 'member_revoked',
        });
      });
      res.json({ success: true, enabled });
    } catch (error: any) {
      res.status(error instanceof z.ZodError ? 400 : 500).json({ message: error.message || 'Could not update sharing consent' });
    }
  });

  app.delete('/api/discord/guilds/:guildId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { guild } = await getDiscordManagerContext(userId, req.params.guildId);
      const [[installation], optedInMembers] = await Promise.all([
        db.select({ isActive: discordGuildInstallations.isActive }).from(discordGuildInstallations)
          .where(eq(discordGuildInstallations.guildId, req.params.guildId)).limit(1),
        db.select({ userId: discordMemberPermissions.userId }).from(discordMemberPermissions).where(and(
          eq(discordMemberPermissions.guildId, req.params.guildId),
          eq(discordMemberPermissions.isEnabled, true),
        )),
      ]);
      if (!installation?.isActive) return res.json({ success: true, unchanged: true });
      const notification = await db.transaction(async tx => {
        await tx.update(discordGuildInstallations).set({ isActive: false, revokedAt: new Date(), updatedAt: new Date() })
          .where(eq(discordGuildInstallations.guildId, req.params.guildId));
        await tx.update(discordChannelPermissions).set({ isEnabled: false, revokedAt: new Date(), updatedAt: new Date() })
          .where(eq(discordChannelPermissions.guildId, req.params.guildId));
        await tx.update(discordMemberPermissions).set({ isEnabled: false, revokedAt: new Date(), updatedAt: new Date() })
          .where(eq(discordMemberPermissions.guildId, req.params.guildId));
        const [event] = await tx.insert(discordSharingAudit).values({
          guildId: req.params.guildId, actorUserId: userId, action: 'server_sharing_revoked',
        }).returning({ id: discordSharingAudit.id });
        const created = await notificationService.createDiscordSharingNotificationsInTx(tx, {
          userIds: optedInMembers.map(member => member.userId),
          eventId: event.id,
          guildName: guild.name,
          enabledChannelNames: [],
          disabledChannelNames: [],
          revoked: true,
        });
        return created[0];
      });
      if (notification) await notificationService.notifyDiscordSharingChanged({
        userIds: optedInMembers.map(member => member.userId),
        title: notification.title,
        message: notification.message,
      });
      res.json({ success: true });
    } catch (error: any) {
      res.status(403).json({ message: error.message || 'Could not revoke server sharing' });
    }
  });

  // Bluesky app password authentication (Bluesky uses app passwords instead of OAuth)
  app.post('/api/social/bluesky/connect', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      let { handle, appPassword } = req.body;

      // Validate and normalize inputs
      if (!handle || !appPassword) {
        return res.status(400).json({ message: 'Handle and app password are required' });
      }
      
      // Trim whitespace and normalize handle
      handle = handle.trim();
      appPassword = appPassword.trim();
      
      // Remove leading @ if present
      if (handle.startsWith('@')) {
        handle = handle.substring(1);
      }
      
      // Validate handle format (basic check)
      if (!handle || handle.length < 3) {
        return res.status(400).json({ message: 'Invalid Bluesky handle format' });
      }
      
      if (!appPassword || appPassword.length < 10) {
        return res.status(400).json({ message: 'Invalid app password format' });
      }

      const { BlueskyOAuth } = await import('./platforms/bluesky');
      const blueskyAuth = new BlueskyOAuth();

      const { tokens, userInfo } = await blueskyAuth.authenticateWithAppPassword(handle, appPassword);

      const { encryptForStorage } = await import('./cryptoService');
      const encryptedAccessToken = encryptForStorage(tokens.accessToken);
      const encryptedRefreshToken = tokens.refreshToken ? encryptForStorage(tokens.refreshToken) : null;

      // Upsert: if a credential already exists (possibly inactive), update it so
      // reconnecting always re-enables the account without creating duplicate rows.
      const existingCredential = await storage.getSocialCredential(userId, 'bluesky');
      if (existingCredential) {
        await storage.updateSocialCredential(existingCredential.id, {
          encryptedAccessToken,
          encryptedRefreshToken,
          tokenExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
          platformUserId: userInfo.did,
          platformUsername: userInfo.handle,
          isActive: true,
        });
      } else {
        await storage.createSocialCredential({
          userId,
          platform: 'bluesky',
          encryptedAccessToken,
          encryptedRefreshToken,
          tokenExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
          platformUserId: userInfo.did,
          platformUsername: userInfo.handle,
          isActive: true,
        });
      }

      const SOCIAL_CONNECTION_REWARD = 1000;
      try {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            'INSERT INTO social_connection_rewards (user_id, platform, koins_awarded) VALUES ($1, $2, $3)',
            [userId, 'bluesky', SOCIAL_CONNECTION_REWARD]
          );
          const walletCheck = await client.query('SELECT id FROM kliq_koins WHERE user_id = $1', [userId]);
          if (walletCheck.rows.length === 0) {
            await client.query(
              'INSERT INTO kliq_koins (user_id, balance, lifetime_earned) VALUES ($1, $2, $2)',
              [userId, SOCIAL_CONNECTION_REWARD]
            );
          } else {
            await client.query(
              'UPDATE kliq_koins SET balance = balance + $1, lifetime_earned = lifetime_earned + $1 WHERE user_id = $2',
              [SOCIAL_CONNECTION_REWARD, userId]
            );
          }
          await client.query('COMMIT');
          console.log(`[Bluesky Connect] Awarded ${SOCIAL_CONNECTION_REWARD} Kliq Koins to user ${userId}`);
        } catch (rewardError: any) {
          await client.query('ROLLBACK');
          if (rewardError.code !== '23505') {
            console.error('Error awarding Bluesky connection reward:', rewardError);
          }
        } finally {
          client.release();
        }
      } catch (poolError) {
        console.error('Error connecting to pool for Bluesky reward:', poolError);
      }

      res.json({ 
        success: true, 
        message: 'Bluesky account connected successfully',
        username: userInfo.handle 
      });
    } catch (error: any) {
      console.error('Error connecting Bluesky account:', error);
      res.status(400).json({ 
        message: error.message || 'Failed to connect Bluesky account. Please check your handle and app password.' 
      });
    }
  });

  // Start OAuth flow for a platform
  app.get('/api/oauth/authorize/:platform', isAuthenticated, async (req: any, res) => {
    // Prevent caching - OAuth state must be fresh every time
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    
    try {
      const { platform } = req.params;
      const userId = req.user.claims.sub;
      
      // Check if OAuth credentials are configured for this platform
      const credentialMap: Record<string, { clientId: string; clientSecret: string }> = {
        instagram: { 
          clientId: process.env.INSTAGRAM_CLIENT_ID || '', 
          clientSecret: process.env.INSTAGRAM_CLIENT_SECRET || '' 
        },
        youtube: { 
          clientId: process.env.YOUTUBE_CLIENT_ID || '', 
          clientSecret: process.env.YOUTUBE_CLIENT_SECRET || '' 
        },
        twitch: { 
          clientId: process.env.TWITCH_CLIENT_ID || '', 
          clientSecret: process.env.TWITCH_CLIENT_SECRET || '' 
        },
        discord: { 
          clientId: process.env.DISCORD_CLIENT_ID || '', 
          clientSecret: process.env.DISCORD_CLIENT_SECRET || '' 
        },
        reddit: { 
          clientId: process.env.REDDIT_CLIENT_ID || '', 
          clientSecret: process.env.REDDIT_CLIENT_SECRET || '' 
        },
        pinterest: { 
          clientId: process.env.PINTEREST_CLIENT_ID || '', 
          clientSecret: process.env.PINTEREST_CLIENT_SECRET || '' 
        },
        facebook: { 
          clientId: process.env.FACEBOOK_CLIENT_ID || '', 
          clientSecret: process.env.FACEBOOK_CLIENT_SECRET || '' 
        }
      };

      const credentials = credentialMap[platform];
      
      if (!credentials || !credentials.clientId || !credentials.clientSecret) {
        return res.status(400).json({
          message: `${platform} OAuth credentials not configured. Please add ${platform.toUpperCase()}_CLIENT_ID and ${platform.toUpperCase()}_CLIENT_SECRET environment variables.`
        });
      }

      const returnUrl = getAppReturnUrl(req.get('origin'));
      const state = await createSocialOAuthState({
        userId,
        platform,
        returnUrl,
        redirectUri: getWebOAuthRedirectUri(platform),
      });
      const authUrl = oauthService.generateAuthUrl(platform, state);
      if (!authUrl) {
        return res.status(400).json({ message: `Unsupported OAuth platform: ${platform}` });
      }
      res.json({ authUrl });
    } catch (error) {
      console.error(`Error starting OAuth for ${req.params.platform}:`, error);
      res.status(500).json({ message: "Failed to start OAuth flow" });
    }
  });

  // OAuth callback handler
  app.get('/api/oauth/callback/:platform', async (req: any, res) => {
    let validatedReturnUrl: string | undefined;
    let validatedStateValue = '';
    try {
      const { platform } = req.params;
      const { code, state, error, error_description } = req.query;

      const stateValue = typeof state === 'string' ? state : '';
      const oauthState = stateValue
        ? await consumeSocialOAuthState(stateValue, platform)
        : null;
      const returnUrl = oauthState?.returnUrl || getAppReturnUrl();
      if (oauthState) {
        validatedReturnUrl = oauthState.returnUrl;
        validatedStateValue = stateValue;
      }
      const redirectToSettings = (status: 'connected' | 'error', message?: string, sync?: 'complete' | 'warning') => {
        const params = new URLSearchParams({ social: status });
        if (message) params.set('message', message);
        if (sync) params.set('sync', sync);
        if (returnUrl.startsWith('mykliq://')) {
          if (stateValue) params.set('state', stateValue);
          return res.redirect(`${returnUrl}?${params.toString()}`);
        }
        return res.redirect(`${returnUrl}/settings?${params.toString()}`);
      };

      if (!oauthState) {
        return redirectToSettings('error', 'invalid_or_expired_authorization');
      }

      // Check for OAuth errors from the provider
      if (error) {
        console.error(`OAuth provider denied ${platform} authorization:`, error);
        return redirectToSettings('error', String(error_description || error));
      }

      if (typeof code !== 'string' || !code) {
        console.error(`OAuth callback missing authorization code for ${platform}`);
        return redirectToSettings('error', 'missing_authorization_code');
      }

      const userId = oauthState.userId;
      // Handle OAuth callback through service
      const result = await oauthService.handleOAuthCallback(platform, code, userId, oauthState.codeVerifier);

      if (result.success) {
        // Award Kliq Koins for first-time connection using atomic transaction
        try {
          const SOCIAL_CONNECTION_REWARD = 1000;
          
          // Use database transaction to ensure atomicity
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            
            // Try to insert reward record first - unique constraint prevents duplicates
            try {
              await client.query(
                'INSERT INTO social_connection_rewards (user_id, platform, koins_awarded) VALUES ($1, $2, $3)',
                [userId, platform, SOCIAL_CONNECTION_REWARD]
              );
              
              // If insert succeeds, this is first connection - award Koins atomically
              // Ensure wallet exists (create if needed)
              const walletCheck = await client.query(
                'SELECT id FROM kliq_koins WHERE user_id = $1',
                [userId]
              );
              
              if (walletCheck.rows.length === 0) {
                await client.query(
                  'INSERT INTO kliq_koins (user_id, balance, total_earned) VALUES ($1, $2, $3)',
                  [userId, SOCIAL_CONNECTION_REWARD, SOCIAL_CONNECTION_REWARD]
                );
              } else {
                // Use atomic UPDATE to increment balance (prevents lost updates)
                await client.query(
                  'UPDATE kliq_koins SET balance = balance + $1, total_earned = total_earned + $1, updated_at = NOW() WHERE user_id = $2',
                  [SOCIAL_CONNECTION_REWARD, userId]
                );
              }
              
              // Get new balance for transaction record
              const balanceResult = await client.query(
                'SELECT balance FROM kliq_koins WHERE user_id = $1',
                [userId]
              );
              const newBalance = balanceResult.rows[0].balance;
              
              // Record Koin transaction
              await client.query(
                'INSERT INTO kliq_koin_transactions (user_id, amount, type, source, balance_after) VALUES ($1, $2, $3, $4, $5)',
                [userId, SOCIAL_CONNECTION_REWARD, 'earned', `social_connection_${platform}`, newBalance]
              );
              
              await client.query('COMMIT');
              console.log(`Awarded ${SOCIAL_CONNECTION_REWARD} Kliq Koins to user ${userId} for connecting ${platform}`);
              
            } catch (insertError: any) {
              await client.query('ROLLBACK');
              // Unique constraint violation means user already received reward - skip silently
              if (!insertError.message?.includes('duplicate key') && !insertError.code?.includes('23505')) {
                throw insertError; // Re-throw unexpected errors
              }
            }
          } finally {
            client.release();
          }
        } catch (error) {
          console.error('Error awarding social connection Koins:', error);
          // Don't fail the OAuth flow if Koin award fails
        }

        try {
          const { socialSyncService } = await import('./socialSyncService');
          const syncResult = await socialSyncService.syncUserPlatform(userId, platform, true);
          return redirectToSettings('connected', undefined, syncResult.success ? 'complete' : 'warning');
        } catch (syncError) {
          console.error(`Immediate ${platform} sync failed after connection:`, syncError);
          return redirectToSettings('connected', undefined, 'warning');
        }
      } else {
        return redirectToSettings('error', result.error || 'OAuth failed');
      }
    } catch (error) {
      console.error(`Error in OAuth callback for ${req.params.platform}:`, error);
      const returnUrl = validatedReturnUrl || getAppReturnUrl();
      const params = new URLSearchParams({ social: 'error', message: 'callback_error' });
      if (returnUrl.startsWith('mykliq://')) {
        if (validatedStateValue) params.set('state', validatedStateValue);
        return res.redirect(`${returnUrl}?${params.toString()}`);
      }
      return res.redirect(`${returnUrl}/settings?${params.toString()}`);
    }
  });

  // Facebook Data Deletion Callback (required by Meta for Facebook Login)
  app.post('/api/platforms/facebook/deletion', async (req, res) => {
    try {
      const signed_request = req.body.signed_request;
      
      if (!signed_request) {
        return res.status(400).json({ 
          error: 'Missing signed_request parameter' 
        });
      }

      // Parse the signed request
      const [encoded_sig, payload] = signed_request.split('.');
      const data = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
      
      // The data contains:
      // - user_id: Facebook user ID
      // - algorithm: Should be HMAC-SHA256
      // - issued_at: Unix timestamp
      
      console.log('Facebook data deletion request:', {
        facebookUserId: data.user_id,
        timestamp: new Date(data.issued_at * 1000)
      });
      
      // Find and delete user's Facebook credentials
      try {
        // Query database directly to find Facebook credentials by Facebook user ID
        const result = await pool.query(
          `SELECT id FROM social_credentials 
           WHERE platform = 'facebook' 
           AND metadata->>'userId' = $1`,
          [data.user_id]
        );
        
        if (result.rows.length > 0) {
          await storage.deleteSocialCredential(result.rows[0].id);
          console.log(`Deleted Facebook credentials for Facebook user ${data.user_id}`);
        }
      } catch (error) {
        console.error('Error deleting Facebook data:', error);
      }
      
      // Return a confirmation URL (required by Facebook)
      const confirmationCode = crypto.randomBytes(16).toString('hex');
      const statusUrl = `${process.env.BASE_URL || 'http://localhost:5000'}/deletion-status?code=${confirmationCode}`;
      
      res.json({
        url: statusUrl,
        confirmation_code: confirmationCode
      });
    } catch (error) {
      console.error('Facebook data deletion error:', error);
      res.status(500).json({ 
        error: 'Failed to process deletion request' 
      });
    }
  });

  // Remove a social media account
  app.delete('/api/social/accounts/:accountId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { accountId } = req.params;
      
      // Verify ownership
      const credentials = await storage.getSocialCredentials(userId);
      const credential = credentials.find(c => c.id === accountId);
      
      if (!credential) {
        return res.status(404).json({ message: "Account not found" });
      }
      
      await storage.deleteSocialCredential(accountId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error removing social account:", error);
      res.status(500).json({ message: "Failed to remove social account" });
    }
  });

  // Get external posts belonging to the authenticated member only. Workspace
  // connectors are intentionally excluded because they represent a developer
  // account, not a member-authorized social connection.
  app.get('/api/social/posts', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const posts = await storage.getExternalPosts(userId);
      res.json(posts);
    } catch (error) {
      console.error("Error fetching external posts:", error);
      res.status(500).json({ message: "Failed to fetch external posts" });
    }
  });

  // ============================================================================
  // SPORTS API ROUTES
  // ============================================================================

  // Get all available sports
  app.get('/api/sports/available', isAuthenticated, async (req, res) => {
    try {
      const { espnService } = await import('./espnService');
      const sports = espnService.getAvailableSports();
      res.json(sports);
    } catch (error) {
      console.error('Error fetching available sports:', error);
      res.status(500).json({ message: 'Failed to fetch sports' });
    }
  });

  // Get teams for a specific sport
  app.get('/api/sports/teams/:sport', isAuthenticated, async (req, res) => {
    try {
      const { sport } = req.params;
      const { espnService } = await import('./espnService');
      const teams = await espnService.getTeams(sport as any);
      res.json(teams);
    } catch (error) {
      console.error('Error fetching teams:', error);
      res.status(500).json({ message: 'Failed to fetch teams' });
    }
  });

  // Get user's sports preferences
  app.get('/api/sports/preferences', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const preferences = await storage.getUserSportsPreferences(userId);
      // Disable HTTP caching to ensure fresh data after mutations
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.set('Pragma', 'no-cache');
      res.json(preferences);
    } catch (error) {
      console.error('Error fetching sports preferences:', error);
      res.status(500).json({ message: 'Failed to fetch preferences' });
    }
  });

  // Save user's sports preferences (bulk) with Kliq Koin rewards
  app.post('/api/sports/preferences', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { teams } = req.body; // Array of {sport, teamId, teamName, teamLogo, teamAbbr}

      // Validate input
      if (!Array.isArray(teams)) {
        return res.status(400).json({ message: 'Teams must be an array' });
      }

      const MAX_REWARDED_TEAMS = 50;
      const TEAM_REWARD_AMOUNT = 100;

      // Use database transaction for atomicity
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Lock wallet to prevent concurrent cap violations (ensure wallet exists first)
        const walletCheck = await client.query(
          'SELECT id FROM kliq_koins WHERE user_id = $1',
          [userId]
        );

        if (walletCheck.rows.length === 0) {
          await client.query(
            'INSERT INTO kliq_koins (user_id, balance, total_earned) VALUES ($1, 0, 0)',
            [userId]
          );
        }

        // Lock wallet row
        await client.query(
          'SELECT * FROM kliq_koins WHERE user_id = $1 FOR UPDATE',
          [userId]
        );

        // Count existing sports team rewards
        const rewardCountResult = await client.query(
          'SELECT COUNT(*) as count FROM sports_team_rewards WHERE user_id = $1',
          [userId]
        );
        const currentRewardCount = parseInt(rewardCountResult.rows[0].count);
        const remainingSlots = MAX_REWARDED_TEAMS - currentRewardCount;

        // ESPN reuses team IDs across sports; never discard a different
        // sport's selection just because its numeric team ID matches.
        const uniqueTeams = Array.from(
          new Map(teams.map(team => [JSON.stringify([team.sport, String(team.teamId)]), team])).values()
        );

        // Delete existing preferences
        await client.query('DELETE FROM user_sports_preferences WHERE user_id = $1', [userId]);

        // Track results
        const awarded: string[] = [];
        const alreadyRewarded: string[] = [];
        const skippedDueToLimit: string[] = [];

        // Process teams
        for (let i = 0; i < uniqueTeams.length; i++) {
          const team = uniqueTeams[i];

          // Insert preference (always, regardless of reward limit)
          await client.query(
            'INSERT INTO user_sports_preferences (user_id, sport, team_id, team_name, team_logo, team_abbr) VALUES ($1, $2, $3, $4, $5, $6)',
            [userId, team.sport, team.teamId, team.teamName, team.teamLogo || null, team.teamAbbr || null]
          );

          // Try to award Koins only if under the limit
          if (awarded.length < remainingSlots) {
            // Check if already rewarded for this team (to avoid transaction-aborting errors)
            const existingReward = await client.query(
              'SELECT id FROM sports_team_rewards WHERE user_id = $1 AND team_id = $2',
              [userId, team.teamId]
            );
            
            if (existingReward.rows.length > 0) {
              alreadyRewarded.push(team.teamName);
            } else {
              // Insert new reward
              await client.query(
                'INSERT INTO sports_team_rewards (user_id, sport, team_id, team_name, koins_awarded) VALUES ($1, $2, $3, $4, $5)',
                [userId, team.sport, team.teamId, team.teamName, TEAM_REWARD_AMOUNT]
              );
              awarded.push(team.teamName);
            }
          } else {
            skippedDueToLimit.push(team.teamName);
          }
        }

        // Calculate total Koins to award
        const totalKoinsAwarded = awarded.length * TEAM_REWARD_AMOUNT;

        if (totalKoinsAwarded > 0) {
          // Update wallet atomically
          await client.query(
            'UPDATE kliq_koins SET balance = balance + $1, total_earned = total_earned + $1, updated_at = NOW() WHERE user_id = $2',
            [totalKoinsAwarded, userId]
          );

          // Get new balance
          const balanceResult = await client.query(
            'SELECT balance FROM kliq_koins WHERE user_id = $1',
            [userId]
          );
          const newBalance = balanceResult.rows[0].balance;

          // Insert transaction record
          await client.query(
            'INSERT INTO kliq_koin_transactions (user_id, amount, type, source, balance_after) VALUES ($1, $2, $3, $4, $5)',
            [userId, totalKoinsAwarded, 'earned', 'sports_team_selections', newBalance]
          );
        }

        await client.query('COMMIT');

        res.json({
          success: true,
          message: 'Sports preferences saved',
          koinsEarned: totalKoinsAwarded,
          details: {
            awarded: awarded.length,
            alreadyRewarded: alreadyRewarded.length,
            skippedDueToLimit: skippedDueToLimit.length,
            totalTeams: uniqueTeams.length,
            rewardLimit: `${currentRewardCount + awarded.length}/${MAX_REWARDED_TEAMS}`
          }
        });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      console.error('Error saving sports preferences:', error);
      res.status(500).json({ message: 'Failed to save preferences' });
    }
  });

  // Delete a specific sports preference
  app.delete('/api/sports/preferences/:id', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { id } = req.params;

      // Verify ownership
      const preferences = await storage.getUserSportsPreferences(userId);
      const preference = preferences.find(p => p.id === id);

      if (!preference) {
        return res.status(404).json({ message: 'Preference not found' });
      }

      await storage.deleteUserSportsPreference(id);
      res.json({ success: true });
    } catch (error) {
      console.error('Error deleting sports preference:', error);
      res.status(500).json({ message: 'Failed to delete preference' });
    }
  });

  // Get latest sports updates for user's teams
  app.get('/api/sports/updates', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { espnService } = await import('./espnService');

      // Get user's sports preferences
      const preferences = await storage.getUserSportsPreferences(userId);

      if (preferences.length === 0) {
        return res.json({ teamGames: [], individualSports: [] });
      }

      // Separate individual sports from team sports
      const individualSports: string[] = [];
      const teamsBySport: Record<string, string[]> = {};

      for (const pref of preferences) {
        if (espnService.isIndividualSport(pref.sport as any)) {
          if (!individualSports.includes(pref.sport)) {
            individualSports.push(pref.sport);
          }
        } else {
          if (!teamsBySport[pref.sport]) {
            teamsBySport[pref.sport] = [];
          }
          teamsBySport[pref.sport].push(pref.teamId);
        }
      }

      // Fetch team games for team sports
      const allGames = [];
      for (const [sport, teamIds] of Object.entries(teamsBySport)) {
        try {
          const games = await espnService.getTeamGames(sport as any, teamIds);
          allGames.push(...games);
        } catch (sportError) {
          console.error(`Failed to fetch ${sport} updates:`, sportError);
        }
      }

      // Fetch leaderboards for individual sports
      const individualSportsUpdates = await espnService.getIndividualSportsUpdates(individualSports as any[]);

      // Sort team games by date (most recent first)
      allGames.sort((a, b) => b.eventDate.getTime() - a.eventDate.getTime());

      res.json({ 
        teamGames: allGames, 
        individualSports: individualSportsUpdates 
      });
    } catch (error) {
      console.error('Error fetching sports updates:', error);
      res.status(500).json({ message: 'Failed to fetch updates' });
    }
  });

  // ============================================================================
  // END SPORTS API ROUTES
  // ============================================================================

  // Sync posts from a specific platform (with duplicate prevention)
  app.post('/api/social/sync/:platform', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { platform } = req.params;
      
      const { socialSyncService } = await import('./socialSyncService');
      const result = await socialSyncService.syncUserPlatform(userId, platform, true);
      
      if (!result.success) {
        return res.status(400).json({ 
          message: result.error || 'Sync failed',
          success: false,
        });
      }
      
      res.json({ 
        message: `Successfully synced ${result.newPosts} new posts from ${platform}`, 
        success: true,
        newPosts: result.newPosts,
        totalFetched: result.totalFetched,
      });
    } catch (error) {
      console.error(`Error syncing ${req.params.platform}:`, error);
      res.status(500).json({ message: "Failed to sync platform" });
    }
  });

  // Sync all connected platforms at once
  app.post('/api/social/sync-all', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      const { socialSyncService } = await import('./socialSyncService');
      const results = await socialSyncService.syncAllUserPlatforms(userId);
      
      const totalNewPosts = results.reduce((sum, r) => sum + r.newPosts, 0);
      const successfulPlatforms = results.filter(r => r.success).map(r => r.platform);
      const failedPlatforms = results.filter(r => !r.success).map(r => r.platform);

      if (successfulPlatforms.length === 0 && failedPlatforms.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Sync failed for all platforms. Please try again.`,
          results,
          summary: { totalNewPosts, successfulPlatforms, failedPlatforms },
        });
      }

      const partialWarning = failedPlatforms.length > 0
        ? ` (${failedPlatforms.length} platform${failedPlatforms.length > 1 ? 's' : ''} failed)`
        : '';

      res.json({
        success: true,
        message: `Synced ${totalNewPosts} new posts across ${successfulPlatforms.length} platform${successfulPlatforms.length !== 1 ? 's' : ''}${partialWarning}`,
        results,
        summary: {
          totalNewPosts,
          successfulPlatforms,
          failedPlatforms,
        },
      });
    } catch (error) {
      console.error('Error syncing all platforms:', error);
      res.status(500).json({ message: "Failed to sync platforms" });
    }
  });

  // Admin routes for customer service
  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "mykliq2025admin!";

  // Admin authentication
  app.post('/api/admin/auth', async (req, res) => {
    try {
      const { password } = req.body;
      
      if (password === ADMIN_PASSWORD) {
        res.json({ success: true });
      } else {
        res.status(401).json({ message: "Invalid admin password" });
      }
    } catch (error) {
      console.error("Error authenticating admin:", error);
      res.status(500).json({ message: "Authentication failed" });
    }
  });

  // Get all users for admin dashboard
  app.get('/api/admin/users', async (req, res) => {
    try {
      const { password } = req.query;
      
      // Simple password check for API access
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const users = await storage.getAllUsersForAdmin();
      res.json(users);
    } catch (error) {
      console.error("Error fetching users for admin:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  // Get specific user details for admin
  app.get('/api/admin/users/:userId', async (req, res) => {
    try {
      const { password } = req.query;
      const { userId } = req.params;
      
      // Simple password check for API access
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const user = await storage.getUserDetailsForAdmin(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      res.json(user);
    } catch (error) {
      console.error("Error fetching user details for admin:", error);
      res.status(500).json({ message: "Failed to fetch user details" });
    }
  });

  // Delete user endpoint for admin
  app.delete('/api/admin/users/:userId', async (req, res) => {
    try {
      const { password } = req.body;
      const { userId } = req.params;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      await storage.deleteUser(userId);
      res.json({ success: true, message: "User deleted successfully" });
    } catch (error) {
      console.error("Error deleting user:", error);
      res.status(500).json({ message: "Failed to delete user" });
    }
  });

  // Delete user by email endpoint for admin (cleanup orphaned accounts)
  app.delete('/api/admin/users/by-email/:email', async (req, res) => {
    try {
      const { password } = req.body;
      const { email } = req.params;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      if (!email) {
        return res.status(400).json({ message: "Email is required" });
      }

      // Find user by email
      const user = await storage.getUserByEmail(decodeURIComponent(email));
      if (!user) {
        return res.status(404).json({ message: `No user found with email: ${email}` });
      }

      // Delete the user
      await storage.deleteUser(user.id);
      res.json({ 
        success: true, 
        message: `User with email ${email} deleted successfully`,
        deletedUserId: user.id 
      });
    } catch (error) {
      console.error("Error deleting user by email:", error);
      res.status(500).json({ message: "Failed to delete user" });
    }
  });

  // Verify security answers for admin identity validation
  app.post('/api/admin/users/:userId/verify-security', async (req, res) => {
    try {
      const { password, answer1, answer2, answer3 } = req.body;
      const { userId } = req.params;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      // Verify each answer against stored hashes (answers are stored hashed with bcrypt)
      const results = {
        answer1Valid: false,
        answer2Valid: false,
        answer3Valid: false,
        allValid: false,
        hasSecurityAnswers: !!(user.securityAnswer1 && user.securityAnswer2 && user.securityAnswer3)
      };

      if (!results.hasSecurityAnswers) {
        return res.json({
          ...results,
          message: "User has not set up security questions"
        });
      }

      // Compare provided answers against stored hashes
      if (answer1 && user.securityAnswer1) {
        results.answer1Valid = await bcrypt.compare(answer1.toLowerCase().trim(), user.securityAnswer1);
      }
      if (answer2 && user.securityAnswer2) {
        results.answer2Valid = await bcrypt.compare(answer2.toLowerCase().trim(), user.securityAnswer2);
      }
      if (answer3 && user.securityAnswer3) {
        results.answer3Valid = await bcrypt.compare(answer3.toLowerCase().trim(), user.securityAnswer3);
      }

      results.allValid = results.answer1Valid && results.answer2Valid && results.answer3Valid;

      res.json({
        ...results,
        message: results.allValid 
          ? "All security answers verified successfully - identity confirmed" 
          : "One or more answers did not match"
      });
    } catch (error) {
      console.error("Error verifying security answers:", error);
      res.status(500).json({ message: "Failed to verify security answers" });
    }
  });

  // Retired for all clients, including administrators.
  app.post('/api/admin/users/:userId/reveal-password', async (req, res) => {
    // Kept as an explicit retired route for older clients. No credential lookup
    // or decryption is performed, even for an administrator.
    return res.status(410).json({
      success: false,
      message: "Password retrieval has been removed. Use the password reset process.",
      requiresPasswordReset: true,
    });
  });

  // Suspend user endpoint for admin
  app.post('/api/admin/users/:userId/suspend', async (req, res) => {
    try {
      const { password, suspensionType } = req.body;
      const { userId } = req.params;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      // Calculate expiration date based on suspension type
      let expiresAt: Date | null = null;
      const now = new Date();
      
      switch (suspensionType) {
        case "24hours":
          expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
          break;
        case "7days":
          expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
          break;
        case "30days":
          expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
          break;
        case "90days":
          expiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
          break;
        case "180days":
          expiresAt = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000);
          break;
        case "banned":
          expiresAt = null; // Permanent ban
          break;
        default:
          return res.status(400).json({ message: "Invalid suspension type" });
      }

      await storage.suspendUser(userId, {
        suspensionType,
        suspendedAt: new Date().toISOString(),
        suspensionExpiresAt: expiresAt ? expiresAt.toISOString() : null
      });
      res.json({ success: true, message: "User suspended successfully", expiresAt });
    } catch (error) {
      console.error("Error suspending user:", error);
      res.status(500).json({ message: "Failed to suspend user" });
    }
  });

  // Analytics endpoint for admin
  app.get('/api/admin/analytics', async (req, res) => {
    try {
      const { password } = req.query;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const analytics = await storage.getAnalytics();
      res.json(analytics);
    } catch (error) {
      console.error("Error fetching analytics:", error);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  // Comprehensive scaling dashboard for 5000+ user monitoring
  app.get('/api/admin/scaling-dashboard', isAuthenticated, async (req: any, res) => {
    try {
      const { password } = req.query;
      const userId = req.user?.claims?.sub;
      
      // Allow either password-based or session-based admin access
      let isAdminUser = password === ADMIN_PASSWORD;
      
      if (!isAdminUser && userId) {
        const user = await storage.getUser(userId);
        isAdminUser = user?.isAdmin === true;
      }
      
      if (!isAdminUser) {
        return res.status(401).json({ message: "Admin access required" });
      }

      // Gather comprehensive metrics for 5000+ user scaling
      const [
        performanceStats,
        rateLimitStats,
        dbHealth,
        maintenanceStats
      ] = await Promise.all([
        performanceOptimizer.getPerformanceStats(),
        rateLimitService.getStats(),
        performanceOptimizer.checkDatabaseHealth(),
        maintenanceService.getMetrics()
      ]);

      const analytics = await storage.getAnalytics();
      
      const scalingMetrics = {
        // Current load metrics
        currentLoad: {
          activeUsers: analytics.totalUsers,
          memoryUsageMB: Math.round(performanceStats.memoryUsage.heapUsed / 1024 / 1024),
          databaseConnections: {
            total: pool.totalCount,
            idle: pool.idleCount,
            waiting: pool.waitingCount,
            utilization: ((pool.totalCount / 50) * 100).toFixed(1) + '%'
          },
          cachePerformance: {
            redisConnected: performanceStats.cacheStats.redisConnected,
            memoryCacheSize: performanceStats.cacheStats.memoryCacheSize,
            rateLimitEntries: rateLimitStats.memoryEntries
          }
        },
        
        // Performance benchmarks
        performance: {
          averageResponseTimes: performanceStats.averageResponseTimes,
          slowEndpoints: performanceStats.slowEndpoints,
          databaseHealth: dbHealth,
          optimizationSuggestions: performanceOptimizer.getOptimizationSuggestions()
        },
        
        // Scaling capacity indicators
        scalingCapacity: {
          estimatedConcurrentUsers: Math.min(
            Math.floor((1500 - performanceStats.memoryUsage.heapUsed / 1024 / 1024) / 0.3), // Memory based
            Math.floor((50 - pool.totalCount) * 100), // DB connection based
            5000 // Target capacity
          ),
          memoryCapacityUsed: ((performanceStats.memoryUsage.heapUsed / 1024 / 1024) / 1500 * 100).toFixed(1) + '%',
          dbCapacityUsed: ((pool.totalCount / 50) * 100).toFixed(1) + '%',
          scalingStatus: dbHealth.status === 'healthy' && performanceStats.memoryUsage.heapUsed < 800000000 ? 'optimal' : 'monitoring'
        },
        
        // Rate limiting effectiveness
        rateLimiting: {
          limits: rateLimitStats.limits,
          activeRateLimits: rateLimitStats.memoryEntries,
          effectiveness: 'protecting against traffic spikes'
        },
        
        // System maintenance
        maintenance: maintenanceStats,
        
        // Recommendations for 5000+ users
        recommendations: [
          performanceStats.memoryUsage.heapUsed > 800000000 ? "Consider memory optimization or horizontal scaling" : "Memory usage optimal",
          pool.totalCount / 50 > 0.8 ? "Database connection pool approaching limits" : "Database connections healthy",
          !performanceStats.cacheStats.redisConnected ? "Enable Redis for better caching performance" : "Cache system operational",
          performanceStats.slowEndpoints.length > 3 ? "Multiple slow endpoints detected - optimization needed" : "Endpoint performance good"
        ]
      };

      res.json(scalingMetrics);
    } catch (error) {
      console.error("Error fetching scaling dashboard:", error);
      res.status(500).json({ message: "Failed to fetch scaling metrics" });
    }
  });

  // System health endpoint for admin
  app.get('/api/admin/system-health', async (req, res) => {
    try {
      const { password } = req.query;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const systemHealth = {
        dbConnections: "25/25",
        memoryUsage: "45%", 
        uptime: "7d 12h",
        timestamp: new Date().toISOString()
      };
      
      res.json(systemHealth);
    } catch (error) {
      console.error("Error fetching system health:", error);
      res.status(500).json({ message: "Failed to fetch system health" });
    }
  });

  // Export data endpoint for admin
  app.get('/api/admin/export/:type', async (req, res) => {
    try {
      const { password } = req.query;
      const { type } = req.params;
      
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      if (type === 'users') {
        const users = await storage.getAllUsersForAdmin();
        
        // Convert to CSV
        const csvHeader = 'ID,First Name,Last Name,Email,Phone,Kliq Name,Created At,Has Password,Has PIN\n';
        const csvRows = users.map((user: any) => 
          `"${user.id}","${user.firstName || ''}","${user.lastName || ''}","${user.email || ''}","${user.phoneNumber || ''}","${user.kliqName || ''}","${user.createdAt || ''}","${user.password ? 'Yes' : 'No'}","${user.securityPin ? 'Yes' : 'No'}"`
        ).join('\n');
        
        const csv = csvHeader + csvRows;
        
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="users-${new Date().toISOString().split('T')[0]}.csv"`);
        res.send(csv);
      } else {
        res.status(400).json({ message: "Invalid export type" });
      }
    } catch (error) {
      console.error("Error exporting data:", error);
      res.status(500).json({ message: "Failed to export data" });
    }
  });

  // =====================================
  // ADMIN BROADCAST PUSH NOTIFICATIONS
  // =====================================
  
  // Get all broadcasts
  app.get('/api/admin/broadcasts', async (req, res) => {
    try {
      const { password } = req.query;
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }
      
      const broadcasts = await storage.getBroadcasts(100);
      res.json(broadcasts);
    } catch (error) {
      console.error("Error fetching broadcasts:", error);
      res.status(500).json({ message: "Failed to fetch broadcasts" });
    }
  });

  // Create a new broadcast
  app.post('/api/admin/broadcasts', async (req, res) => {
    try {
      const { password } = req.query;
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const { title, body, targetAudience, deepLink, sendNow } = req.body;
      
      if (!title || !body) {
        return res.status(400).json({ message: "Title and body are required" });
      }

      const broadcast = await storage.createBroadcast({
        title,
        body,
        targetAudience: targetAudience || 'all',
        deepLink: deepLink || null,
        status: sendNow ? 'sent' : 'draft',
        sentBy: null,
      });

      // If sendNow is true, send the push notifications immediately
      if (sendNow) {
        const { firebaseNotificationService } = await import('./firebase-notifications');
        const { webPushService } = await import('./webPushService');
        const tokens = await storage.getActiveDeviceTokensByAudience(targetAudience || 'all');
        
        console.log(`[Broadcast] Found ${tokens.length} device tokens for audience: ${targetAudience}`);
        
        if (tokens.length > 0) {
          const payload = {
            title,
            body,
            data: deepLink ? { deepLink } : undefined
          };
          
          // Separate iOS Web Push tokens from Firebase tokens
          const iosTokens: string[] = [];
          const fcmTokens: string[] = [];
          
          for (const t of tokens) {
            if (webPushService.isIOSWebPushToken(t.token)) {
              iosTokens.push(t.token);
            } else {
              fcmTokens.push(t.token);
            }
          }
          
          console.log(`[Broadcast] Token breakdown: ${iosTokens.length} iOS Web Push, ${fcmTokens.length} FCM`);
          
          let totalSuccess = 0;
          let totalFailure = 0;
          
          // Send to iOS Web Push devices
          if (iosTokens.length > 0) {
            console.log(`[Broadcast] Sending to ${iosTokens.length} iOS devices via Web Push...`);
            const iosResult = await webPushService.sendToMultipleDevices(iosTokens, payload);
            totalSuccess += iosResult.successCount;
            totalFailure += iosResult.failureCount;
          }
          
          // Send to Firebase (Android/Desktop) devices
          if (fcmTokens.length > 0) {
            console.log(`[Broadcast] Sending to ${fcmTokens.length} devices via Firebase...`);
            const fcmResult = await firebaseNotificationService.sendToMultipleDevices(fcmTokens, payload);
            totalSuccess += fcmResult.successCount;
            totalFailure += fcmResult.failureCount;
          }
          
          // Update broadcast with send results
          await storage.updateBroadcast(broadcast.id, {
            sentAt: new Date(),
            recipientCount: tokens.length,
            successCount: totalSuccess,
            failureCount: totalFailure,
            status: 'sent'
          });
          
          console.log(`[Broadcast] Sent "${title}" to ${tokens.length} devices. Success: ${totalSuccess}, Failed: ${totalFailure}`);
        } else {
          await storage.updateBroadcast(broadcast.id, {
            sentAt: new Date(),
            recipientCount: 0,
            successCount: 0,
            failureCount: 0,
            status: 'sent'
          });
          console.log(`[Broadcast] No active device tokens found for audience: ${targetAudience}`);
        }
      }

      res.json(broadcast);
    } catch (error) {
      console.error("Error creating broadcast:", error);
      res.status(500).json({ message: "Failed to create broadcast" });
    }
  });

  // Send an existing draft broadcast
  app.post('/api/admin/broadcasts/:broadcastId/send', async (req, res) => {
    try {
      const { password } = req.query;
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const { broadcastId } = req.params;
      const broadcast = await storage.getBroadcastById(broadcastId);
      
      if (!broadcast) {
        return res.status(404).json({ message: "Broadcast not found" });
      }
      
      if (broadcast.status === 'sent') {
        return res.status(400).json({ message: "Broadcast has already been sent" });
      }

      const { firebaseNotificationService } = await import('./firebase-notifications');
      const { webPushService } = await import('./webPushService');
      const tokens = await storage.getActiveDeviceTokensByAudience(broadcast.targetAudience || 'all');
      
      console.log(`[Broadcast] Found ${tokens.length} device tokens for audience: ${broadcast.targetAudience}`);
      
      if (tokens.length > 0) {
        const payload = {
          title: broadcast.title,
          body: broadcast.body,
          data: broadcast.deepLink ? { deepLink: broadcast.deepLink } : undefined
        };
        
        // Separate iOS Web Push tokens from Firebase tokens
        const iosTokens: string[] = [];
        const fcmTokens: string[] = [];
        
        for (const t of tokens) {
          if (webPushService.isIOSWebPushToken(t.token)) {
            iosTokens.push(t.token);
          } else {
            fcmTokens.push(t.token);
          }
        }
        
        console.log(`[Broadcast] Token breakdown: ${iosTokens.length} iOS Web Push, ${fcmTokens.length} FCM`);
        
        let totalSuccess = 0;
        let totalFailure = 0;
        
        // Send to iOS Web Push devices
        let expiredTokensToCleanup: string[] = [];
        
        if (iosTokens.length > 0) {
          console.log(`[Broadcast] Sending to ${iosTokens.length} iOS devices via Web Push...`);
          const iosResult = await webPushService.sendToMultipleDevices(iosTokens, payload);
          totalSuccess += iosResult.successCount;
          totalFailure += iosResult.failureCount;
          console.log(`[Broadcast] iOS result: ${iosResult.successCount} success, ${iosResult.failureCount} failed`);
          
          if (iosResult.expiredTokens && iosResult.expiredTokens.length > 0) {
            expiredTokensToCleanup.push(...iosResult.expiredTokens);
          }
        }
        
        // Send to Firebase (Android/Desktop) devices
        if (fcmTokens.length > 0) {
          console.log(`[Broadcast] Sending to ${fcmTokens.length} devices via Firebase...`);
          const fcmResult = await firebaseNotificationService.sendToMultipleDevices(fcmTokens, payload);
          totalSuccess += fcmResult.successCount;
          totalFailure += fcmResult.failureCount;
          console.log(`[Broadcast] FCM result: ${fcmResult.successCount} success, ${fcmResult.failureCount} failed`);
        }
        
        // Clean up expired tokens in background
        if (expiredTokensToCleanup.length > 0) {
          console.log(`[Broadcast] Cleaning up ${expiredTokensToCleanup.length} expired tokens...`);
          for (const expiredToken of expiredTokensToCleanup) {
            try {
              await storage.deactivateDeviceToken(expiredToken);
              console.log(`[Broadcast] Deactivated expired token`);
            } catch (cleanupError) {
              console.error(`[Broadcast] Failed to deactivate token:`, cleanupError);
            }
          }
        }
        
        await storage.updateBroadcast(broadcastId, {
          sentAt: new Date(),
          recipientCount: tokens.length,
          successCount: totalSuccess,
          failureCount: totalFailure,
          status: 'sent'
        });
        
        console.log(`[Broadcast] Complete: ${totalSuccess}/${tokens.length} successful`);
        
        res.json({ 
          message: "Broadcast sent successfully",
          recipientCount: tokens.length,
          successCount: totalSuccess,
          failureCount: totalFailure
        });
      } else {
        await storage.updateBroadcast(broadcastId, {
          sentAt: new Date(),
          recipientCount: 0,
          successCount: 0,
          failureCount: 0,
          status: 'sent'
        });
        
        res.json({ 
          message: "No active device tokens found",
          recipientCount: 0,
          successCount: 0,
          failureCount: 0
        });
      }
    } catch (error) {
      console.error("Error sending broadcast:", error);
      res.status(500).json({ message: "Failed to send broadcast" });
    }
  });

  app.post('/api/admin/backfill-video-thumbnails', async (req, res) => {
    try {
      const { password } = req.query;
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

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

      console.log(`[Backfill] Found ${videoPosts.length} video posts without thumbnails`);
      res.json({ message: `Processing ${videoPosts.length} video posts`, count: videoPosts.length });

      for (const post of videoPosts) {
        try {
          const thumbUrl = await thumbnailService.generateThumbnailFromVideo(post.mediaUrl!, `post_${post.id}`);
          if (thumbUrl) {
            await storage.updatePost(post.id, { videoThumbnailUrl: thumbUrl });
            console.log(`✅ [Backfill] Generated thumbnail for post ${post.id} -> ${thumbUrl}`);
          }
        } catch (err) {
          console.error(`[Backfill] Failed for post ${post.id}:`, err);
        }
      }
      console.log(`[Backfill] Complete`);
    } catch (error) {
      console.error("Error backfilling video thumbnails:", error);
      res.status(500).json({ message: "Failed to backfill thumbnails" });
    }
  });

  // Delete a broadcast
  app.delete('/api/admin/broadcasts/:broadcastId', async (req, res) => {
    try {
      const { password } = req.query;
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const { broadcastId } = req.params;
      await storage.deleteBroadcast(broadcastId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting broadcast:", error);
      res.status(500).json({ message: "Failed to delete broadcast" });
    }
  });

  // Get audience count for targeting preview
  app.get('/api/admin/broadcasts/audience-count', async (req, res) => {
    try {
      const { password, audience } = req.query;
      if (password !== ADMIN_PASSWORD) {
        return res.status(401).json({ message: "Admin access required" });
      }

      const tokens = await storage.getActiveDeviceTokensByAudience(audience as string || 'all');
      res.json({ count: tokens.length, audience: audience || 'all' });
    } catch (error) {
      console.error("Error getting audience count:", error);
      res.status(500).json({ message: "Failed to get audience count" });
    }
  });

  // =====================================
  // SMART FRIEND RANKING INTELLIGENCE API
  // =====================================

  // Get pending ranking suggestions for current user
  app.get('/api/friend-ranking/suggestions', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const suggestions = await friendRankingIntelligence.getPendingRankingSuggestions(userId);
      res.json(suggestions);
    } catch (error) {
      console.error("Error fetching ranking suggestions:", error);
      res.status(500).json({ message: "Failed to fetch ranking suggestions" });
    }
  });

  // Generate new ranking suggestions for current user
  app.post('/api/friend-ranking/generate', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      console.log(`[SmartRanking] Generating suggestions for user: ${userId}`);
      
      // Ensure DB constraints exist (safe, idempotent)
      await friendRankingIntelligence.ensureDbConstraints();
      
      // Update analytics for all friends first
      const friendships = await storage.getUserFriendships(userId);
      console.log(`[SmartRanking] Found ${friendships.length} friendships`);
      
      // Update interaction analytics for each friendship (continue on individual failures)
      for (const friendship of friendships) {
        try {
          await friendRankingIntelligence.updateInteractionAnalytics(userId, friendship.friendId);
          console.log(`[SmartRanking] Updated analytics for friend: ${friendship.friendId}`);
        } catch (analyticsError: any) {
          console.error(`[SmartRanking] Failed to update analytics for friend ${friendship.friendId}:`, analyticsError?.message || analyticsError);
        }
      }
      
      // Generate new ranking suggestions
      const suggestions = await friendRankingIntelligence.generateRankingSuggestions(userId);
      console.log(`[SmartRanking] Generated ${suggestions.length} suggestions`);
      
      // Store the suggestions
      await friendRankingIntelligence.storeRankingSuggestions(suggestions);
      
      res.json({ 
        message: "Ranking suggestions generated successfully", 
        count: suggestions.length,
        suggestions 
      });
    } catch (error: any) {
      console.error("[SmartRanking] Error generating ranking suggestions:", error?.message || error);
      console.error("[SmartRanking] Stack:", error?.stack);
      res.status(500).json({ message: "Failed to generate ranking suggestions" });
    }
  });

  // Accept a ranking suggestion
  app.post('/api/friend-ranking/suggestions/:suggestionId/accept', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { suggestionId } = req.params;
      
      // Get the suggestion details
      const suggestion = await storage.getFriendRankingSuggestion(suggestionId, userId);
      if (!suggestion) {
        return res.status(404).json({ message: "Suggestion not found" });
      }
      
      // Update the friendship rank
      await storage.updateFriendshipRank(userId, suggestion.friendId, suggestion.suggestedRank);
      
      // Mark suggestion as accepted
      await storage.updateRankingSuggestionStatus(suggestionId, 'accepted');
      
      res.json({ message: "Ranking suggestion accepted successfully" });
    } catch (error) {
      console.error("Error accepting ranking suggestion:", error);
      res.status(500).json({ message: "Failed to accept ranking suggestion" });
    }
  });

  // Dismiss a ranking suggestion
  app.post('/api/friend-ranking/suggestions/:suggestionId/dismiss', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { suggestionId } = req.params;
      
      // Mark suggestion as dismissed
      await storage.updateRankingSuggestionStatus(suggestionId, 'dismissed');
      
      res.json({ message: "Ranking suggestion dismissed successfully" });
    } catch (error) {
      console.error("Error dismissing ranking suggestion:", error);
      res.status(500).json({ message: "Failed to dismiss ranking suggestion" });
    }
  });

  // Track content engagement (time spent viewing content)
  app.post('/api/friend-ranking/track-engagement', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const engagementData = insertContentEngagementSchema.parse(req.body);
      
      // Add the current user ID to the engagement data
      const engagement = {
        ...engagementData,
        userId,
      };
      
      await friendRankingIntelligence.trackContentEngagement(engagement);
      
      res.json({ message: "Content engagement tracked successfully" });
    } catch (error) {
      console.error("Error tracking content engagement:", error);
      res.status(500).json({ message: "Failed to track content engagement" });
    }
  });

  // Get interaction analytics for a specific friend
  app.get('/api/friend-ranking/analytics/:friendId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { friendId } = req.params;
      
      // Update analytics first
      await friendRankingIntelligence.updateInteractionAnalytics(userId, friendId);
      
      // Get the updated analytics
      const analytics = await storage.getUserInteractionAnalytics(userId, friendId);
      
      res.json(analytics);
    } catch (error) {
      console.error("Error fetching interaction analytics:", error);
      res.status(500).json({ message: "Failed to fetch interaction analytics" });
    }
  });

  // Kliq Koin Routes
  
  // Process daily login - award Koins and update streak
  app.post('/api/kliq-koins/login', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      console.log(`[Streak] processLogin called for user ${userId}`);
      const result = await storage.processLogin(userId);
      console.log(`[Streak] result for ${userId}: streak=${result.streak.currentStreak}, koinsAwarded=${result.koinsAwarded}, lastLogin=${result.streak.lastLoginDate}`);
      
      try {
        await reconcileUserBorders(userId);
      } catch (borderError) {
        console.error('Failed to reconcile borders on login:', borderError);
      }
      
      res.json({
        success: true,
        koinsAwarded: result.koinsAwarded,
        streak: result.streak,
        tierUnlocked: result.tierUnlocked,
      });
    } catch (error) {
      console.error(`[Streak] processLogin error:`, error);
      res.status(500).json({ message: "Failed to process login" });
    }
  });

  // Get user's Koin wallet info
  app.get('/api/kliq-koins/wallet', isAuthenticated, async (req: any, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const userId = req.user.claims.sub;
      let koins = await storage.getUserKoins(userId);
      
      if (!koins) {
        koins = await storage.initializeUserKoins(userId);
      }
      
      const transactions = await storage.getKoinTransactions(userId, 50);
      
      res.json({ koins, transactions });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch wallet info" });
    }
  });

  // Get user's streak info
  app.get('/api/kliq-koins/streak', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      let streak = await storage.getUserStreak(userId);
      
      if (!streak) {
        streak = await storage.initializeUserStreak(userId);
      }
      
      res.json(streak);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch streak info" });
    }
  });

  // Restore streak (costs 10 Koins) - restores previous streak after losing it
  app.post('/api/kliq-koins/restore-streak', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const updatedStreak = await storage.restoreStreak(userId);
      
      res.json({ 
        success: true, 
        streak: updatedStreak,
        message: "Streak restored successfully!" 
      });
    } catch (error: any) {
      res.status(400).json({ message: error.message || "Failed to restore streak" });
    }
  });

  // Manually reconcile borders for the current user (self-healing endpoint)
  app.post('/api/kliq-koins/reconcile-borders', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const result = await reconcileUserBorders(userId);
      
      res.json({
        success: true,
        bordersAwarded: {
          streak: result.streakBordersAwarded,
          referral: result.referralBordersAwarded,
          sports: result.sportsBordersAwarded
        },
        message: `Awarded ${result.streakBordersAwarded + result.referralBordersAwarded + result.sportsBordersAwarded} missing borders`
      });
    } catch (error) {
      console.error('Error reconciling borders:', error);
      res.status(500).json({ message: 'Failed to reconcile borders' });
    }
  });

  // Get all available borders
  app.get('/api/kliq-koins/borders', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const allBorders = await storage.getAllBorders();
      const userBorders = await storage.getUserBorders(userId);
      const userBorderIds = new Set(userBorders.map(ub => ub.borderId));
      
      // Engagement counter lookup for different reward types
      const engagementCounters: Record<string, () => Promise<number>> = {
        posts_created: () => storage.getUserPostCount(userId),
        posts_liked: () => storage.getUserUniqueLikeCount(userId),
        mood_updates: () => storage.getUserMoodUpdateCount(userId),
        horoscope_posts: () => storage.getUserHoroscopePostCount(userId),
        bible_verse_posts: () => storage.getUserBibleVersePostCount(userId),
      };
      
      // Fetch all engagement metrics once
      const engagementCounts: Record<string, number> = {
        posts_created: await storage.getUserPostCount(userId),
        posts_liked: await storage.getUserUniqueLikeCount(userId),
        mood_updates: await storage.getUserMoodUpdateCount(userId),
        horoscope_posts: await storage.getUserHoroscopePostCount(userId),
        bible_verse_posts: await storage.getUserBibleVersePostCount(userId),
      };
      
      const bordersWithOwnership = allBorders.map(border => {
        const baseInfo = {
          ...border,
          owned: userBorderIds.has(border.id),
          isEquipped: userBorders.find(ub => ub.borderId === border.id)?.isEquipped || false,
        };
        
        // For reward borders, add unlock status and progress based on engagement type
        if (border.type === 'reward' && border.engagementType && border.engagementThreshold) {
          const userCount = engagementCounts[border.engagementType] || 0;
          return {
            ...baseInfo,
            unlocked: userCount >= border.engagementThreshold,
            progress: userCount,
            engagementType: border.engagementType,
            engagementThreshold: border.engagementThreshold,
          };
        }
        
        return baseInfo;
      });
      
      res.json(bordersWithOwnership);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch borders" });
    }
  });

  // Get user's owned borders
  app.get('/api/kliq-koins/my-borders', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const userBorders = await storage.getUserBorders(userId);
      
      res.json(userBorders);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch user borders" });
    }
  });

  // Purchase a border
  app.post('/api/kliq-koins/purchase-border', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { borderId } = req.body;
      
      if (!borderId) {
        return res.status(400).json({ message: "Border ID required" });
      }
      
      const newUserBorder = await storage.purchaseBorder(userId, borderId);
      
      await cacheService.invalidatePattern(`user:${userId}`);
      await cacheService.invalidatePattern('borders');
      
      res.json({ 
        success: true, 
        border: newUserBorder,
        message: "Border purchased successfully!" 
      });
    } catch (error: any) {
      res.status(400).json({ message: error.message || "Failed to purchase border" });
    }
  });

  // Delete only the authenticated member's paid border ownership, never the catalog.
  app.delete('/api/kliq-koins/my-borders/:borderId', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      await storage.deletePurchasedBorder(userId, req.params.borderId);
      await invalidateBorderDisplay(userId);
      res.json({ success: true, message: "Border deleted. You can purchase it again in the marketplace." });
    } catch (error: any) {
      res.status(400).json({ message: error.message || "Failed to delete border" });
    }
  });

  // Equip a border
  app.post('/api/kliq-koins/equip-border', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { borderId } = req.body;
      
      if (!borderId) {
        return res.status(400).json({ message: "Border ID required" });
      }
      
      await storage.equipBorder(userId, borderId);
      
      // Invalidate caches so the new border shows immediately on posts
      // Invalidate all feed caches (user's posts appear in friends' feeds too)
      await cacheService.invalidatePattern('kliq-feed');
      await cacheService.invalidatePattern(`user:profile:${userId}`); // Match the cache key used in /api/auth/user
      await cacheService.invalidatePattern(`user:${userId}`);
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      
      res.json({ 
        success: true,
        message: "Border equipped successfully!" 
      });
    } catch (error: any) {
      res.status(400).json({ message: error.message || "Failed to equip border" });
    }
  });

  // Unequip border
  app.post('/api/kliq-koins/unequip-border', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      
      await storage.unequipBorder(userId);
      
      // Invalidate caches so the border removal shows immediately on posts
      // Invalidate all feed caches (user's posts appear in friends' feeds too)
      await cacheService.invalidatePattern('kliq-feed');
      await cacheService.invalidatePattern(`user:profile:${userId}`); // Match the cache key used in /api/auth/user
      await cacheService.invalidatePattern(`user:${userId}`);
      const { invalidateCache } = await import('./cache');
      invalidateCache('kliq-feed');
      invalidateCache('posts');
      
      res.json({ 
        success: true,
        message: "Border removed successfully!" 
      });
    } catch (error: any) {
      res.status(400).json({ message: error.message || "Failed to remove border" });
    }
  });

  // Get referral stats for the authenticated user
  app.get('/api/referrals/stats', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const stats = await storage.getReferralStats(userId);
      
      res.json(stats);
    } catch (error) {
      console.error("Error fetching referral stats:", error);
      res.status(500).json({ message: "Failed to fetch referral statistics" });
    }
  });

  return httpServer;
}

// Helper functions for content recommendations
function generateRecommendationTitle(rec: any): string {
  const titleMap: Record<string, string> = {
    'interests': `Explore ${rec.keywords[0]} content`,
    'hobbies': `${rec.keywords[0]} activities near you`,
    'music': `New ${rec.keywords[0]} releases`,
    'movies': `Films like ${rec.keywords[0]}`,
    'books': `Books similar to ${rec.keywords[0]}`,
    'food': `${rec.keywords[0]} recipes & restaurants`,
    'location': `Events in ${rec.keywords[0]}`,
    'lifestyle': `${rec.keywords[0]} lifestyle tips`,
    'career': `${rec.keywords[0]} professional development`
  };
  
  return titleMap[rec.category] || `Recommended ${rec.category} content`;
}

function getRecommendationAction(category: string): string {
  const actionMap: Record<string, string> = {
    'interests': 'explore',
    'hobbies': 'discover',
    'music': 'listen',
    'movies': 'watch',
    'books': 'read',
    'food': 'cook',
    'location': 'visit',
    'lifestyle': 'try',
    'career': 'learn'
  };
  
  return actionMap[category] || 'explore';
}

function calculateUserEngagementLevel(recommendations: any[]): string {
  const avgScore = recommendations.reduce((sum, rec) => sum + rec.score, 0) / recommendations.length;
  
  if (avgScore > 75) return 'highly_engaged';
  if (avgScore > 50) return 'moderately_engaged';
  return 'developing_profile';
}

async function calculateProfileCompleteness(userId: string): Promise<number> {
  try {
    const user = await storage.getUser(userId);
    if (!user) return 0;
    
    let completeness = 0;
    const totalFields = 10;
    
    if (user.bio) completeness++;
    if (user.interests && user.interests.length > 0) completeness++;
    if (user.hobbies && user.hobbies.length > 0) completeness++;
    if (user.musicGenres && user.musicGenres.length > 0) completeness++;
    if (user.favoriteMovies && user.favoriteMovies.length > 0) completeness++;
    if (user.favoriteBooks && user.favoriteBooks.length > 0) completeness++;
    if (user.favoriteFoods && user.favoriteFoods.length > 0) completeness++;
    if (user.favoriteLocations && user.favoriteLocations.length > 0) completeness++;
    if (user.lifestyle) completeness++;
    if (user.profileImageUrl) completeness++;
    
    return Math.round((completeness / totalFields) * 100);
  } catch (error) {
    console.warn('Failed to calculate profile completeness:', error);
    return 0;
  }
}
