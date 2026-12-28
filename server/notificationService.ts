import { createHash } from "crypto";
import { db } from "./db";
import { notifications, deviceTokens, type InsertNotification, type Notification } from "@shared/schema";
import { eq, and, desc, inArray, like, not } from "drizzle-orm";
import { deleteCache } from "./redis";
import { sendPwaNotification } from "./pwaNotificationService";
import { getNotificationTarget } from "@shared/notificationTarget";
import { FIRST_LIKE_ALERT_PREFIX, firstLikeAlertId } from "./likeAlertIdentity";

export class NotificationService {
  // Create a new notification
  async createNotification(data: InsertNotification) {
    const [notification] = await db
      .insert(notifications)
      .values(data)
      .returning();
    await this.deliverNotification(notification);
    return notification;
  }

  async createLikeNotification(
    data: InsertNotification & { type: "post_like" | "comment_like"; relatedId: string; relatedType: "post" | "action" | "comment" },
    likerId: string,
  ) {
    if (data.userId === likerId) return null;
    // The primary key is the concurrency guard: separate requests/instances
    // can create only one alert for this member and this specific target.
    const [notification] = await db.insert(notifications).values({
      ...data,
      id: firstLikeAlertId(data.userId, likerId, data.relatedType, data.relatedId),
    }).onConflictDoNothing({ target: notifications.id }).returning();
    if (!notification) return null;
    await this.deliverNotification(notification);
    return notification;
  }

  private async deliverNotification(notification: Notification) {
    // Invalidate the notification cache for this user so they see the new alert immediately
    try {
      await deleteCache(`notifications:${notification.userId}:all`);
      await deleteCache(`notifications:${notification.userId}:${notification.type}`);
    } catch (e) {
      console.error('[NotificationService] Cache invalidation failed:', e);
    }
    
    // Await delivery so an autoscale request does not end before the push is
    // queued. A delivery failure must never roll back a persisted in-app alert.
    try {
      await sendPwaNotification(notification);
    } catch (error) {
      console.error("[NotificationService] PWA delivery failed:", error instanceof Error ? error.message : "unknown error");
    }
  }

  async invalidateUserCache(userId: string, types: string[] = []) {
    try {
      await Promise.all(["all", ...Array.from(new Set(types))].map(type =>
        deleteCache(`notifications:${userId}:${type}`)));
    } catch (error) {
      console.error("[NotificationService] Cache invalidation failed:", error);
    }
  }

  async createDiscordSharingNotificationsInTx(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    params: {
    userIds: string[];
    eventId: string;
    guildName: string;
    enabledChannelNames: string[];
    disabledChannelNames: string[];
    revoked?: boolean;
  }) {
    const userIds = Array.from(new Set(params.userIds));
    if (userIds.length === 0) return [];

    const enabled = [...params.enabledChannelNames].sort((a, b) => a.localeCompare(b));
    const disabled = [...params.disabledChannelNames].sort((a, b) => a.localeCompare(b));
    const channelSummary = [
      enabled.length ? `Enabled: ${enabled.map(name => `#${name}`).join(", ")}.` : "",
      disabled.length ? `Disabled: ${disabled.map(name => `#${name}`).join(", ")}.` : "",
    ].filter(Boolean).join(" ");
    const data = {
      type: "system" as const,
      title: params.revoked
        ? `Discord sharing revoked for ${params.guildName}`
        : `Discord sharing changed for ${params.guildName}`,
      message: params.revoked
        ? `${params.guildName} no longer shares Discord channels with MyKliq.`
        : `${params.guildName} changed its permitted channels. ${channelSummary}`,
      actionUrl: "/settings#discord-sharing",
      relatedId: params.eventId,
      relatedType: "discord_sharing_audit",
      priority: "high",
    };

    const inserted = await Promise.all(userIds.map(async userId => {
      const [notification] = await tx
        .insert(notifications)
        .values({ ...data, userId })
        .returning();
      return notification;
    }));
    return inserted;
  }

  async notifyDiscordSharingChanged(params: {
    userIds: string[];
    title: string;
    message: string;
  }) {
    const userIds = Array.from(new Set(params.userIds));
    if (userIds.length === 0) return;

    try {
      await Promise.all(userIds.flatMap(userId => [
        deleteCache(`notifications:${userId}:all`),
        deleteCache(`notifications:${userId}:system`),
      ]));
    } catch (error) {
      console.error("[NotificationService] Cache invalidation failed:", error);
    }

    try {
      const tokens = await db.select({ token: deviceTokens.token })
        .from(deviceTokens)
        .where(and(inArray(deviceTokens.userId, userIds), eq(deviceTokens.isActive, true)));
      const expoTokens = tokens.map(({ token }) => token).filter(token => token.startsWith("ExponentPushToken["));
      if (expoTokens.length === 0) return;
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(expoTokens.map(to => ({
          to,
          title: params.title,
          body: params.message,
          data: { actionUrl: "/settings#discord-sharing" },
        }))),
      });
      if (!response.ok) console.error("[NotificationService] Expo notification delivery failed:", response.status);
    } catch (error) {
      console.error("[NotificationService] Expo notification delivery failed:", error);
    }
  }

  // Get notifications for a user
  async getUserNotifications(userId: string, type?: string) {
    // Optimized: Build conditions array for better index usage
    const conditions = [
      eq(notifications.userId, userId),
      eq(notifications.isVisible, true)
    ];

    // Only filter by type if it's specified and not "all"
    if (type && type !== "all" && type !== "undefined") {
      conditions.push(eq(notifications.type, type as any));
    }

    return await db
      .select()
      .from(notifications)
      .where(and(...conditions))
      .orderBy(desc(notifications.createdAt));
  }

  // Mark notification as read
  async markAsRead(notificationId: string, userId: string) {
    const [notification] = await db
      .update(notifications)
      .set({ 
        isRead: true, 
        readAt: new Date() 
      })
      .where(and(
        eq(notifications.id, notificationId),
        eq(notifications.userId, userId)
      ))
      .returning();
    await this.invalidateUserCache(userId, notification ? [notification.type] : []);
    return notification;
  }

  // Mark all notifications as read for a user
  async markAllAsRead(userId: string, type?: string) {
    // Optimized: Build conditions array for better performance
    const conditions = [
      eq(notifications.userId, userId),
      eq(notifications.isRead, false),
      eq(notifications.isVisible, true)
    ];

    // Only filter by type if it's specified and not "all" or undefined
    if (type && type !== "all" && type !== "undefined") {
      conditions.push(eq(notifications.type, type as any));
    }
    
    const whereClause = and(...conditions);
    
    const updatedNotifications = await db
      .update(notifications)
      .set({ 
        isRead: true, 
        readAt: new Date() 
      })
      .where(whereClause)
      .returning();
    
    await this.invalidateUserCache(userId, updatedNotifications.map(n => n.type));
    return updatedNotifications;
  }

  // Hide/delete a notification
  async hideNotification(notificationId: string, userId: string) {
    const [notification] = await db
      .update(notifications)
      .set({ isVisible: false })
      .where(and(
        eq(notifications.id, notificationId),
        eq(notifications.userId, userId)
      ))
      .returning();
    await this.invalidateUserCache(userId, notification ? [notification.type] : []);
    return notification;
  }

  // Like-alert identities survive clearing so a re-like cannot recreate them.
  // The cleared record has no message/name and is excluded from lists/badges.
  async deleteNotification(notificationId: string, userId: string) {
    const notification = await db.transaction(async tx => {
      const owned = and(eq(notifications.id, notificationId), eq(notifications.userId, userId));
      const [retained] = await tx.update(notifications)
        .set({ isVisible: false, isRead: true, readAt: new Date(), title: "", message: "", actionUrl: null })
        .where(and(owned, like(notifications.id, `${FIRST_LIKE_ALERT_PREFIX}%`)))
        .returning();
      if (retained) return retained;
      const [deleted] = await tx.delete(notifications)
        .where(and(owned, not(like(notifications.id, `${FIRST_LIKE_ALERT_PREFIX}%`))))
        .returning();
      return deleted;
    });
    await this.invalidateUserCache(userId, notification ? [notification.type] : []);
    return notification;
  }

  // Delete all notifications for a user (optionally filtered by type)
  async deleteAllNotifications(userId: string, type?: string) {
    // Optimized: Build conditions array for better performance
    const conditions = [
      eq(notifications.userId, userId),
      eq(notifications.isVisible, true)
    ];

    // Only filter by type if it's specified and not "all" or undefined
    if (type && type !== "all" && type !== "undefined") {
      conditions.push(eq(notifications.type, type as any));
    }
    
    const whereClause = and(...conditions);
    
    const deletedNotifications = await db.transaction(async tx => {
      const retained = await tx.update(notifications)
        .set({ isVisible: false, isRead: true, readAt: new Date(), title: "", message: "", actionUrl: null })
        .where(and(whereClause, like(notifications.id, `${FIRST_LIKE_ALERT_PREFIX}%`)))
        .returning();
      const deleted = await tx.delete(notifications)
        .where(and(whereClause, not(like(notifications.id, `${FIRST_LIKE_ALERT_PREFIX}%`))))
        .returning();
      return [...retained, ...deleted];
    });
    
    await this.invalidateUserCache(userId, deletedNotifications.map(n => n.type));
    return deletedNotifications;
  }

  // Clean up expired notifications
  async cleanupExpiredNotifications() {
    const now = new Date();
    const deletedNotifications = await db
      .delete(notifications)
      .where(and(
        eq(notifications.isVisible, true),
        not(like(notifications.id, `${FIRST_LIKE_ALERT_PREFIX}%`)),
        // notifications.expiresAt < now (need proper comparison)
      ))
      .returning();
    
    return deletedNotifications;
  }

  // Helper methods for creating specific notification types
  async notifyNewMessage(receiverId: string, senderId: string, senderName: string, messagePreview: string) {
    return this.createNotification({
      userId: receiverId,
      type: "message",
      title: `New message from ${senderName}`,
      message: messagePreview,
      actionUrl: "/messages",
      relatedId: senderId,
      relatedType: "user",
      priority: "normal",
    });
  }

  // Create single incognito message notification (yellow bubble alert only)
  async notifyIncognitoMessage(receiverId: string, senderId: string, senderName: string, messagePreview: string, groupId?: string) {
    // For group chats, use groupId as relatedId with type "group_chat"
    // For individual chats, use senderId as relatedId with type "user"
    const isGroupMessage = !!groupId;
    const relatedId = isGroupMessage ? groupId : senderId;
    const relatedType = isGroupMessage ? "group_chat" : "user";
    const actionUrl = isGroupMessage ? `/group-chat/${groupId}` : "/messages";
    const title = isGroupMessage 
      ? `🔒 Group message from ${senderName}` 
      : `🔒 Incognito message from ${senderName}`;
    
    // Create only the incognito_message notification (yellow bubble)
    // Opening the conversation will mark this as read and clear the bubble
    const notification = await this.createNotification({
      userId: receiverId,
      type: "incognito_message",
      title,
      message: messagePreview,
      actionUrl,
      relatedId,
      relatedType,
      priority: "high",
    });

    return { alert: notification };
  }

  async notifyFriendRequest(userId: string, fromUserId: string, fromUserName: string) {
    return this.createNotification({
      userId,
      type: "friend_request",
      title: "New friend request",
      message: `${fromUserName} wants to be friends`,
      actionUrl: "/friends",
      relatedId: fromUserId,
      relatedType: "user",
      priority: "normal",
    });
  }

  async notifyEventInvite(userId: string, eventId: string, eventTitle: string, inviterName: string) {
    return this.createNotification({
      userId,
      type: "event_invite",
      title: "Event invitation",
      message: `${inviterName} invited you to "${eventTitle}"`,
      actionUrl: `/events/${eventId}`,
      relatedId: eventId,
      relatedType: "event",
      priority: "normal",
    });
  }

  async notifyPostLike(userId: string, likerName: string, postId: string, likerId: string) {
    return this.createLikeNotification({
      userId,
      type: "post_like",
      title: "Post liked",
      message: `${likerName} liked your post`,
      actionUrl: getNotificationTarget({ type: "post_like", relatedType: "post", relatedId: postId }),
      relatedId: postId,
      relatedType: "post",
      priority: "low",
    }, likerId);
  }

  async notifyPostShare(userId: string, sharerName: string, postId: string) {
    return this.createNotification({
      userId,
      type: "post_share",
      title: "Post shared",
      message: `${sharerName} shared your post to their Headlines`,
      actionUrl: getNotificationTarget({ type: "post_share", relatedType: "post", relatedId: postId }),
      relatedId: postId,
      relatedType: "post",
      priority: "medium",
    });
  }

  async notifyComment(userId: string, commenterName: string, postId: string, commentPreview: string, commenterId: string) {
    // Enforce this for both post comments and replies, regardless of caller.
    if (userId === commenterId) return null;
    return this.createNotification({
      userId,
      type: "comment",
      title: "New comment",
      message: `${commenterName} commented: ${commentPreview}`,
      actionUrl: getNotificationTarget({ type: "comment", relatedType: "post", relatedId: postId }),
      relatedId: postId,
      relatedType: "post",
      priority: "normal",
    });
  }

  async notifyCommentLike(userId: string, likerName: string, commentId: string, commentPreview: string, likerId: string) {
    return this.createLikeNotification({
      userId,
      type: "comment_like",
      title: "Comment liked",
      message: `${likerName} liked your comment: ${commentPreview}`,
      actionUrl: getNotificationTarget({ type: "comment_like", relatedType: "comment", relatedId: commentId }),
      relatedId: commentId,
      relatedType: "comment",
      priority: "low",
    }, likerId);
  }

  async notifyLiveStream(userId: string, streamerName: string, streamTitle: string, streamId: string) {
    return this.createNotification({
      userId,
      type: "live_stream",
      title: "Live stream started",
      message: `${streamerName} is live: ${streamTitle}`,
      actionUrl: `/`,
      relatedId: streamId,
      relatedType: "action",
      priority: "high",
    });
  }

  async notifyBirthday(userId: string, birthdayUserName: string, birthdayUserId: string, year: number = new Date().getFullYear()) {
    if (userId === birthdayUserId) return null;
    const [notification] = await db
      .insert(notifications)
      .values({
        id: `birthday:${year}:${userId}:${birthdayUserId}`,
        userId,
        type: "birthday",
        title: "Birthday reminder",
        message: `It's ${birthdayUserName}'s birthday today!`,
        actionUrl: getNotificationTarget({ type: "birthday", relatedType: "user", relatedId: birthdayUserId }),
        relatedId: birthdayUserId,
        relatedType: "user",
        priority: "normal",
      })
      .onConflictDoNothing({ target: notifications.id })
      .returning();
    if (!notification) return null;
    await this.deliverNotification(notification);
    return notification;
  }

  async notifyCalendarReminder(userId: string, note: { id: string; userId: string; noteDate: string; title: string }) {
    // The ID repeats for synced copies, so each member is alerted only once.
    const entry = createHash("sha256").update(`${note.userId}:${note.title}`).digest("hex").slice(0, 24);
    const [notification] = await db
      .insert(notifications)
      .values({
        id: `calendar:${note.noteDate}:${userId}:${entry}`,
        userId,
        type: "system",
        title: "Calendar Reminder",
        message: `${note.title} is today!`,
        actionUrl: "/calendar",
        relatedId: note.id,
        relatedType: "calendar_note",
        priority: "normal",
      })
      .onConflictDoNothing({ target: notifications.id })
      .returning();
    if (!notification) return null;
    await this.deliverNotification(notification);
    return notification;
  }

  async notifyNewEvent(userId: string, creatorName: string, event: { id: string; title: string }) {
    return this.createNotification({
      userId,
      type: "event_invite",
      title: "New event",
      message: `${creatorName} added "${event.title}"`,
      actionUrl: "/events",
      relatedId: event.id,
      relatedType: "event",
      priority: "normal",
    });
  }

  async notifyMissedCall(call: { callId: string; callerId: string; userId: string; groupId?: string }, callerName: string) {
    // Group calls started from the Kliq page use a "kliq_video_" ID, not a chat.
    const actionUrl = !call.groupId
      ? `/user/${encodeURIComponent(call.callerId)}`
      : call.groupId.startsWith("kliq_video_") ? "/kliq" : `/group-chat/${encodeURIComponent(call.groupId)}`;
    const [notification] = await db
      .insert(notifications)
      .values({
        id: `missed-call:${call.callId}:${call.userId}`,
        userId: call.userId,
        type: "system",
        title: call.groupId ? "Missed group call" : "Missed call",
        message: call.groupId ? `You missed a group video call from ${callerName}` : `You missed a video call from ${callerName}`,
        actionUrl,
        relatedId: call.callerId,
        relatedType: "missed_call",
        priority: "high",
      })
      .onConflictDoNothing({ target: notifications.id })
      .returning();
    if (!notification) return null;
    await this.deliverNotification(notification);
    return notification;
  }

  async notifyPostRemoved(userId: string, reason: string, actionTaken: string, adminNotes?: string, contentType: "post" | "comment" = "post") {
    const actionDescriptions: Record<string, string> = {
      "post_removed": "Your post has been removed for violating community guidelines.",
      "warning": "You have received a warning for content that may violate community guidelines.",
      "none": "Your reported post has been reviewed and no action was taken.",
    };

    const baseDescription = actionDescriptions[actionTaken] || "Your post has been reviewed by our moderation team.";
    const description = contentType === "comment" ? baseDescription.replace(/\bpost\b/g, "comment") : baseDescription;
    
    let message = `${description} Reason reported: ${reason}.`;
    if (actionTaken === "post_removed" || actionTaken === "warning") {
      message += " Repeated violations may result in account suspension. Please review our community guidelines.";
    }

    return this.createNotification({
      userId,
      type: "system",
      title: "Content Moderation Notice",
      message,
      actionUrl: "/community-guidelines",
      priority: "high",
    });
  }
}

export const notificationService = new NotificationService();