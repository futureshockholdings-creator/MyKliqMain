import admin from 'firebase-admin';
import { getMessaging } from 'firebase-admin/messaging';
import type { DeviceToken } from '@shared/schema';

export interface NotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface SendNotificationResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export class FirebaseNotificationService {
  private initialized: boolean = false;

  constructor() {
    this.initialize();
  }

  private initialize() {
    if (this.initialized) {
      return;
    }

    try {
      // Check if Firebase Admin SDK credentials are configured
      const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
      
      if (!serviceAccountJson) {
        console.warn('⚠️  Firebase Admin SDK not configured. Set FIREBASE_SERVICE_ACCOUNT env var to enable push notifications.');
        return;
      }

      // Parse service account JSON
      const serviceAccount = JSON.parse(serviceAccountJson);

      // Initialize Firebase Admin SDK
      // Check if already initialized (admin.apps is an array)
      if (!admin.apps || admin.apps.length === 0) {
        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount as any)
        });
        console.log('✅ Firebase Admin SDK initialized successfully');
      } else {
        console.log('ℹ️  Firebase Admin SDK already initialized');
      }

      this.initialized = true;
    } catch (error) {
      console.error('❌ Failed to initialize Firebase Admin SDK:', error);
    }
  }

  /**
   * Send push notification to a single device
   */
  async sendToDevice(
    token: string,
    payload: NotificationPayload
  ): Promise<SendNotificationResult> {
    if (!this.initialized) {
      console.log('📱 Push notification simulated (Firebase not configured):', { token: token.slice(0, 20) + '...', ...payload });
      return {
        success: false,
        error: 'Firebase Admin SDK not initialized'
      };
    }

    try {
      const message = {
        notification: {
          title: payload.title,
          body: payload.body
        },
        data: payload.data || {},
        token: token
      };

      const messageId = await getMessaging().send(message);
      
      console.log('✅ Notification sent successfully:', messageId);
      return {
        success: true,
        messageId
      };
    } catch (error: any) {
      console.error('❌ Error sending notification:', error.message);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Send push notification to multiple devices
   */
  async sendToMultipleDevices(
    tokens: string[],
    payload: NotificationPayload
  ): Promise<{
    successCount: number;
    failureCount: number;
    results: SendNotificationResult[];
  }> {
    if (!this.initialized) {
      console.log('📱 Multicast notification simulated (Firebase not configured):', { deviceCount: tokens.length, ...payload });
      return {
        successCount: 0,
        failureCount: tokens.length,
        results: tokens.map(() => ({
          success: false,
          error: 'Firebase Admin SDK not initialized'
        }))
      };
    }

    if (tokens.length === 0) {
      return { successCount: 0, failureCount: 0, results: [] };
    }

    try {
      const message = {
        notification: {
          title: payload.title,
          body: payload.body
        },
        data: payload.data || {},
        tokens: tokens
      };

      const response = await getMessaging().sendEachForMulticast(message);
      
      console.log(`✅ Multicast sent: ${response.successCount} succeeded, ${response.failureCount} failed`);
      
      return {
        successCount: response.successCount,
        failureCount: response.failureCount,
        results: response.responses.map(r => ({
          success: r.success,
          messageId: r.messageId,
          error: r.error?.message
        }))
      };
    } catch (error: any) {
      console.error('❌ Error sending multicast notification:', error.message);
      return {
        successCount: 0,
        failureCount: tokens.length,
        results: tokens.map(() => ({
          success: false,
          error: error.message
        }))
      };
    }
  }

  /**
   * Data-only PWA messages: the worker owns display, avoiding Firebase's
   * automatic notification plus a second manually displayed notification.
   * Native mobile send methods remain unchanged.
   */
  async sendPwaToMultipleDevices(tokens: string[], payload: NotificationPayload) {
    if (!tokens.length) return { successCount: 0, failureCount: 0 };
    if (!this.initialized) {
      console.warn("[PWA Push] Firebase Admin SDK not initialized");
      return { successCount: 0, failureCount: tokens.length };
    }
    let successCount = 0;
    let failureCount = 0;
    // Firebase accepts at most 500 recipients in one multicast request.
    for (let start = 0; start < tokens.length; start += 500) {
      const batch = tokens.slice(start, start + 500);
      try {
        const result = await getMessaging().sendEachForMulticast({
          tokens: batch,
          data: { ...payload.data, title: payload.title, body: payload.body },
          webpush: { headers: { TTL: "3600", Urgency: "high" } },
        });
        successCount += result.successCount;
        failureCount += result.failureCount;
      } catch (error) {
        console.error("[PWA Push] Firebase delivery failed:", error instanceof Error ? error.message : "unknown error");
        failureCount += batch.length;
      }
    }
    return { successCount, failureCount };
  }

  /** Visible Apple notification, sound and icon count for the iPhone app. */
  async sendToIosApp(tokens: string[], payload: NotificationPayload, badge: number) {
    const expiredTokens: string[] = [];
    if (!this.initialized) return { successCount: 0, failureCount: tokens.length, expiredTokens };
    try {
      const result = await getMessaging().sendEachForMulticast({
        tokens: tokens.slice(0, 500),
        notification: { title: payload.title, body: payload.body },
        data: payload.data || {},
        apns: { payload: { aps: { badge, sound: "default" } } },
      });
      result.responses.forEach((response, index) => {
        if (response.error?.code === "messaging/registration-token-not-registered") {
          expiredTokens.push(tokens[index]);
        } else if (response.error) {
          console.warn("[iPhone Push] Delivery failed:", response.error.code);
        }
      });
      return { successCount: result.successCount, failureCount: result.failureCount, expiredTokens };
    } catch (error) {
      console.error("[iPhone Push] Firebase delivery failed:", error instanceof Error ? error.message : "unknown error");
      return { successCount: 0, failureCount: tokens.length, expiredTokens };
    }
  }

  /**
   * Send data-only message (no notification UI)
   */
  async sendDataMessage(
    token: string,
    data: Record<string, string>
  ): Promise<SendNotificationResult> {
    if (!this.initialized) {
      console.log('📱 Data message simulated (Firebase not configured):', { token: token.slice(0, 20) + '...', data });
      return {
        success: false,
        error: 'Firebase Admin SDK not initialized'
      };
    }

    try {
      const message = {
        data: data,
        token: token
      };

      const messageId = await getMessaging().send(message);
      
      console.log('✅ Data message sent successfully:', messageId);
      return {
        success: true,
        messageId
      };
    } catch (error: any) {
      console.error('❌ Error sending data message:', error.message);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Send notification to a topic
   */
  async sendToTopic(
    topic: string,
    payload: NotificationPayload
  ): Promise<SendNotificationResult> {
    if (!this.initialized) {
      console.log('📱 Topic notification simulated (Firebase not configured):', { topic, ...payload });
      return {
        success: false,
        error: 'Firebase Admin SDK not initialized'
      };
    }

    try {
      const message = {
        notification: {
          title: payload.title,
          body: payload.body
        },
        data: payload.data || {},
        topic: topic
      };

      const messageId = await getMessaging().send(message);
      
      console.log('✅ Topic notification sent successfully:', messageId);
      return {
        success: true,
        messageId
      };
    } catch (error: any) {
      console.error('❌ Error sending topic notification:', error.message);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Helper: Send notification to all devices for a specific user
   */
  async sendToUser(
    deviceTokens: DeviceToken[],
    payload: NotificationPayload
  ): Promise<{
    successCount: number;
    failureCount: number;
  }> {
    const activeTokens = deviceTokens
      .filter(dt => dt.isActive && dt.token)
      .map(dt => dt.token);

    if (activeTokens.length === 0) {
      console.log('⚠️  No active device tokens found for user');
      return { successCount: 0, failureCount: 0 };
    }

    const result = await this.sendToMultipleDevices(activeTokens, payload);
    return {
      successCount: result.successCount,
      failureCount: result.failureCount
    };
  }

  /**
   * Check if Firebase is initialized and ready
   */
  isInitialized(): boolean {
    return this.initialized;
  }
}

// Export singleton instance
export const firebaseNotificationService = new FirebaseNotificationService();
