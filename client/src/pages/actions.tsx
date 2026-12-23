import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { buildApiUrl, buildWebSocketUrl, resolveAssetUrl } from "@/lib/apiConfig";
import fixWebmDuration from "fix-webm-duration";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { 
  Video, 
  Users, 
  MessageCircle, 
  Send, 
  Play, 
  Square, 
  Eye,
  Settings,
  Mic,
  MicOff,
  Camera,
  CameraOff,
  SwitchCamera,
  Trash2
} from "lucide-react";
import { PageWrapper } from "@/components/PageWrapper";
import { LiveHlsPlayer } from "@/components/LiveHlsPlayer";
import { getAuthToken } from "@/lib/tokenStorage";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatNativeDate } from "@/i18n/formatting";

interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  profileImageUrl?: string;
}

interface Action {
  id: string;
  title: string;
  description: string;
  status: "live" | "ended";
  viewerCount: number;
  thumbnailUrl?: string;
  recordingUrl?: string;
  recordingDuration?: number; // Duration in seconds
  streamKey: string;
  chatEnabled: boolean;
  createdAt: string;
  author: {
    id: string;
    firstName: string;
    lastName: string;
    profileImageUrl?: string;
  };
  viewers: any[];
}

interface ChatMessage {
  id: string;
  message: string;
  createdAt: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
  };
}

export default function Actions() {
  useUiLanguage();
  const [showCreateAction, setShowCreateAction] = useState(false);
  const [selectedAction, setSelectedAction] = useState<Action | null>(null);
  const [showStreamControls, setShowStreamControls] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatMessage, setChatMessage] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [processingActionId, setProcessingActionId] = useState<string | null>(null);
  const [processingTitle, setProcessingTitle] = useState<string>("");
  const [streamReadySignal, setStreamReadySignal] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");

  const isIOS =
    typeof navigator !== "undefined" &&
    (/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  const isAndroid =
    typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  const isMobileDevice = isIOS || isAndroid;
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const myRecordingsRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const ingestWsRef = useRef<WebSocket | null>(null);
  const roomWsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const wakeLockRef = useRef<any>(null);
  const liveStreamActiveRef = useRef<boolean>(false);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingStartTimeRef = useRef<number | null>(null);
  const recordingMimeTypeRef = useRef<string>('video/webm');
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Keep phone screen awake while streaming live on iOS/Android
  useEffect(() => {
    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator && (navigator as any).wakeLock?.request) {
          wakeLockRef.current = await (navigator as any).wakeLock.request("screen");
        }
      } catch {
        // Wake lock is optional; ignore if unsupported or denied
      }
    };

    const releaseWakeLock = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {}
        wakeLockRef.current = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && isStreaming) {
        void requestWakeLock();
      }
    };

    if (isStreaming) {
      void requestWakeLock();
      document.addEventListener("visibilitychange", handleVisibility);
    } else {
      void releaseWakeLock();
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      void releaseWakeLock();
    };
  }, [isStreaming]);

  // Track elapsed stream time while broadcasting (up to 60:00 cap)
  useEffect(() => {
    if (!isStreaming) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      if (recordingStartTimeRef.current) {
        setElapsedSeconds(Math.floor((Date.now() - recordingStartTimeRef.current) / 1000));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [isStreaming]);

  const [newAction, setNewAction] = useState({
    title: "",
    description: "",
    chatEnabled: true,
  });

  // Get current user
  const { data: userData } = useQuery<User>({
    queryKey: ["/api/auth/user"],
  });

  // Get all live actions
  const { data: actions, isLoading } = useQuery<Action[]>({
    queryKey: ["/api/actions"],
    refetchInterval: 5000, // Refresh every 5 seconds
  });

  // Get user's saved recordings (max 10)
  const { data: myRecordings, isLoading: recordingsLoading } = useQuery<Action[]>({
    queryKey: ["/api/actions/my-recordings"],
    enabled: !!userData,
  });

  // Create action mutation
  const createActionMutation = useMutation({
    mutationFn: async (actionData: any) => {
      const response = await apiRequest("POST", "/api/actions", actionData);
      return response;
    },
    onSuccess: async (newAction) => {
      // Clear enterprise cache first to prevent stale data
      try {
        const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
        await enhancedCache.removeByPattern('/api/actions');
        await enhancedCache.removeByPattern('/api/kliq-feed');
      } catch (e) {
        console.log('Cache clear error (non-critical):', e);
      }
      // Wait for actions list to refresh before showing the new action
      await queryClient.refetchQueries({ queryKey: ["/api/actions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/posts"] }); // Refresh posts to show the auto-post
      queryClient.invalidateQueries({ queryKey: ["/api/kliq-koins/wallet"] });
      // Refetch kliq-feed so action appears on headlines immediately
      queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
      await queryClient.refetchQueries({ queryKey: ["/api/kliq-feed"] });
      setShowCreateAction(false);
      
      // Find the fully populated action from the refetched list
      const fullAction = queryClient.getQueryData<Action[]>(["/api/actions"])?.find(a => a.id === newAction.id);
      if (fullAction) {
        setSelectedAction(fullAction);
        setupWebSocket(fullAction.id);
      }
      
      setNewAction({ title: "", description: "", chatEnabled: true });
      toast({
        title: "Action ready!",
        description: "Tap Start Streaming when you're ready to go live.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to start action",
        variant: "destructive",
      });
    },
  });

  const endActionMutation = useMutation({
    mutationFn: async (actionId: string) => {
      await apiRequest("PUT", `/api/actions/${actionId}/end`);
    },
    onSuccess: async () => {
      try {
        const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
        await enhancedCache.removeByPattern('/api/actions');
        await enhancedCache.removeByPattern('/api/kliq-feed');
      } catch (e) {
        console.log('Cache clear error (non-critical):', e);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
      await queryClient.refetchQueries({ queryKey: ["/api/kliq-feed"] });
      setSelectedAction(null);
      setIsStreaming(false);
      stopStream();
      if (ws) {
        ws.close();
        setWs(null);
      }
      toast({
        title: "Action ended",
        description: "Your live stream has ended.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to end stream. Please try again.",
        variant: "destructive",
      });
    },
  });

  // Delete action mutation
  const deleteActionMutation = useMutation({
    mutationFn: async (actionId: string) => {
      await apiRequest("DELETE", `/api/actions/${actionId}`);
    },
    onSuccess: async () => {
      // Clear enterprise cache first to prevent stale data
      try {
        const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
        await enhancedCache.removeByPattern('/api/actions');
        await enhancedCache.removeByPattern('/api/kliq-feed');
      } catch (e) {
        console.log('Cache clear error (non-critical):', e);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/actions/my-recordings"] }); // Refresh recordings list
      queryClient.invalidateQueries({ queryKey: ["/api/posts"] }); // Remove auto-generated post
      // Refetch kliq-feed so action is removed from headlines immediately
      queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
      await queryClient.refetchQueries({ queryKey: ["/api/kliq-feed"] });
      await queryClient.refetchQueries({ queryKey: ["/api/actions/my-recordings"] });
      setSelectedAction(null);
      setIsStreaming(false);
      stopStream();
      if (ws) {
        ws.close();
        setWs(null);
      }
      toast({
        title: "Stream deleted",
        description: "Your live stream has been permanently removed",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to delete stream",
        variant: "destructive",
      });
    },
  });

  // Join action mutation
  const joinActionMutation = useMutation({
    mutationFn: async (actionId: string) => {
      await apiRequest("POST", `/api/actions/${actionId}/join`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
    },
  });

  // Leave action mutation
  const leaveActionMutation = useMutation({
    mutationFn: async (actionId: string) => {
      await apiRequest("POST", `/api/actions/${actionId}/leave`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
    },
  });

  // Setup WebSocket connection
  const setupWebSocket = (actionId: string) => {
    // Use buildWebSocketUrl for cross-domain production (AWS Amplify → Replit backend)
    const wsUrl = buildWebSocketUrl('/ws');
    const websocket = new WebSocket(wsUrl);

    websocket.onopen = () => {
      console.log("WebSocket connected");
      if (userData?.id) {
        websocket.send(JSON.stringify({
          type: 'join_action',
          actionId,
          userId: userData.id
        }));
      }
    };

    websocket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      switch (data.type) {
        case 'action_chat':
          setChatMessages(prev => [...prev, {
            id: Date.now().toString(),
            message: data.message,
            createdAt: data.timestamp,
            user: {
              id: data.userId,
              firstName: data.userName,
              lastName: ""
            }
          }]);
          break;
        case 'stream_ready':
          setStreamReadySignal(prev => prev + 1);
          break;
        case 'viewer_joined':
        case 'viewer_left':
          queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
          break;
        case 'action_ended':
          setSelectedAction(null);
          setIsStreaming(false);
          toast({
            title: "Stream ended",
            description: "The live stream has ended",
          });
          break;
      }
    };

    websocket.onclose = () => {
      console.log("WebSocket disconnected");
    };

    roomWsRef.current = websocket;
    setWs(websocket);
  };

  // Start camera stream and send live binary chunks to /ws/live-ingest
  const startStream = async () => {
    if (!selectedAction) return;
    try {
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      const videoConstraints: MediaTrackConstraints = isMobileDevice
        ? {
            facingMode: { ideal: facingMode },
            width: { ideal: 720, max: 1280 },
            height: { ideal: 1280, max: 1280 },
            frameRate: { ideal: 30, max: 30 },
          }
        : {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          };

      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: audioConstraints,
        });
      } catch (constraintErr: any) {
        if (constraintErr?.name === "OverconstrainedError" || constraintErr?.name === "NotFoundError") {
          mediaStream = await navigator.mediaDevices.getUserMedia({
            video: isMobileDevice ? { facingMode } : true,
            audio: true,
          });
        } else {
          throw constraintErr;
        }
      }

      mediaStreamRef.current = mediaStream;
      setStream(mediaStream);
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
      }

      recordedChunksRef.current = [];
      const preferredMimeTypes = [
        'video/webm;codecs=h264,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
      ];
      const mimeType = preferredMimeTypes.find((type) =>
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)
      ) || '';

      if (!mimeType) {
        mediaStream.getTracks().forEach(track => track.stop());
        setStream(null);
        toast({
          title: "Live streaming not supported",
          description: "Your browser doesn't support live video capture. Please use Chrome or Safari.",
          variant: "destructive",
        });
        return;
      }

      const token = getAuthToken();
      if (!token) {
        mediaStream.getTracks().forEach(track => track.stop());
        setStream(null);
        toast({
          title: "Sign in required",
          description: "Please sign in again before starting a live stream.",
          variant: "destructive",
        });
        return;
      }

      console.log('[LiveIngest] Using MediaRecorder mimeType:', mimeType);
      recordingMimeTypeRef.current = mimeType;

      const ingestUrl = buildWebSocketUrl('/ws/live-ingest');
      const ingestWs = new WebSocket(ingestUrl);
      ingestWsRef.current = ingestWs;

      const waitForReady = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Live stream server connection timed out. Please try again.'));
        }, 12_000);

        ingestWs.onopen = () => {
          ingestWs.send(JSON.stringify({
            type: 'auth',
            token,
            actionId: selectedAction.id,
            mimeType,
          }));
        };

        ingestWs.onmessage = async (event) => {
          try {
            const msg = JSON.parse(typeof event.data === 'string' ? event.data : '');
            if (msg.type === 'ready') {
              clearTimeout(timeout);
              resolve();
            } else if (msg.type === 'error') {
              clearTimeout(timeout);
              reject(new Error(msg.message || 'Failed to start live broadcast'));
            } else if (msg.type === 'stream_warning') {
              toast({
                title: "5 minutes remaining",
                description: "Live streams have a 1-hour maximum and will end automatically in 5 minutes.",
              });
            } else if (msg.type === 'finalized') {
              liveStreamActiveRef.current = false;
              stopStream();
              setSelectedAction(null);
              try {
                const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
                await enhancedCache.removeByPattern('/api/actions');
                await enhancedCache.removeByPattern('/api/kliq-feed');
              } catch {}
              queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
              queryClient.invalidateQueries({ queryKey: ["/api/actions/my-recordings"] });
              queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
              toast({
                title: msg.reason === 'max_duration' ? "1-hour limit reached" : "Live stream ended",
                description: msg.recordingUrl
                  ? "Your replay is saved and posted to Headlines."
                  : "Your live stream has ended.",
              });
            }
          } catch {
            // Ignore non-JSON frames
          }
        };

        ingestWs.onerror = () => {
          clearTimeout(timeout);
          reject(new Error('Could not connect to live streaming server.'));
        };

        ingestWs.onclose = () => {
          if (liveStreamActiveRef.current) {
            liveStreamActiveRef.current = false;
            stopStream();
          }
        };
      });

      await waitForReady;

      const mediaRecorder = new MediaRecorder(mediaStream, {
        mimeType,
        videoBitsPerSecond: 1_500_000,
        audioBitsPerSecond: 128_000,
      });

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0 && ingestWsRef.current?.readyState === WebSocket.OPEN) {
          ingestWsRef.current.send(event.data);
        }
      };

      mediaRecorder.start(1000);
      mediaRecorderRef.current = mediaRecorder;
      recordingStartTimeRef.current = Date.now();
      liveStreamActiveRef.current = true;
      setIsStreaming(true);

      toast({
        title: "You are LIVE!",
        description: "Your friends can watch live on Headlines in a few seconds (1-hour max).",
      });
    } catch (error: any) {
      if (ingestWsRef.current) {
        try { ingestWsRef.current.close(); } catch {}
        ingestWsRef.current = null;
      }
      liveStreamActiveRef.current = false;
      stopStream();
      toast({
        title: "Could not start live stream",
        description: error?.message || "Please allow camera access and try again.",
        variant: "destructive",
      });
    }
  };

  // Stop camera stream and recorder
  const stopStream = () => {
    // Stop the MediaRecorder
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    
    const activeStream = mediaStreamRef.current || stream;
    if (activeStream) {
      activeStream.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
      setStream(null);
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }
    setIsStreaming(false);
  };
  
  const uploadRecording = async (actionId: string): Promise<string | null> => {
    const chunks = recordedChunksRef.current;
    console.log(`[RecUpload] Starting upload for action ${actionId}, chunks: ${chunks.length}`);
    
    if (chunks.length === 0) {
      console.log('[RecUpload] No recorded chunks to upload');
      return null;
    }
    
    try {
      setIsUploading(true);
      
      const detectedType = recordingMimeTypeRef.current || 'video/webm';
      console.log(`[RecUpload] Using MIME type from MediaRecorder: ${detectedType}`);
      
      let blob = new Blob(chunks, { type: detectedType });
      const blobSizeMB = (blob.size / 1024 / 1024).toFixed(2);
      console.log(`[RecUpload] Blob created: ${blobSizeMB}MB, type: ${detectedType}`);
      
      if (blob.size === 0) {
        console.warn('[RecUpload] Blob is empty, skipping upload');
        return null;
      }
      
      const recordingDurationMs = recordingStartTimeRef.current 
        ? (Date.now() - recordingStartTimeRef.current) 
        : 0;
      const recordingDuration = Math.round(recordingDurationMs / 1000);
      
      if (detectedType.includes('webm') && recordingDurationMs > 0) {
        try {
          console.log(`[RecUpload] Fixing WebM duration metadata: ${recordingDurationMs}ms, original size: ${blob.size}`);
          const fixedBlob = await fixWebmDuration(blob, recordingDurationMs, { logger: false });
          if (fixedBlob && fixedBlob.size > 0) {
            blob = fixedBlob;
            console.log(`[RecUpload] WebM duration fixed successfully, new size: ${blob.size}`);
          } else {
            console.warn('[RecUpload] fix-webm-duration returned empty blob, using original');
          }
        } catch (e) {
          console.warn('[RecUpload] fix-webm-duration failed, using original blob:', e);
        }
      }
      
      const { getAuthToken } = await import('@/lib/tokenStorage');
      const token = getAuthToken();
      console.log(`[RecUpload] Auth token present: ${!!token}, length: ${token?.length || 0}`);
      
      if (!token) {
        throw new Error('No auth token available');
      }
      
      const headers: Record<string, string> = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
      
      const CHUNK_SIZE = 1024 * 1024; // 1MB raw = ~1.33MB base64 per chunk — fewer round trips
      const arrayBuffer = await blob.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuffer);
      const totalChunks = Math.ceil(uint8.length / CHUNK_SIZE);
      
      console.log(`[RecUpload] Using chunked upload: ${totalChunks} chunks of ~${(CHUNK_SIZE / 1024).toFixed(0)}KB`);
      
      // Step 1: Initialize upload session
      const initUrl = buildApiUrl('/api/actions/upload-recording/init');
      console.log(`[RecUpload] Init: ${initUrl}`);
      const initRes = await fetch(initUrl, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ actionId, totalChunks, mimeType: detectedType, duration: recordingDuration }),
      });
      
      if (!initRes.ok) {
        const errText = await initRes.text().catch(() => '');
        throw new Error(`Init failed (${initRes.status}): ${errText}`);
      }
      
      const { uploadId } = await initRes.json();
      console.log(`[RecUpload] Upload session: ${uploadId}`);
      
      // Step 2: Send chunks sequentially with retry + timeout
      const CHUNK_TIMEOUT_MS = 45_000; // 45s per chunk — plenty for slow mobile
      const MAX_RETRIES = 3;

      // Fast base64: process in 8 KB batches via String.fromCharCode.apply
      // instead of character-by-character concatenation (which is O(n²) on
      // immutable strings and takes 15–25s per 384 KB chunk on mobile).
      const toBase64 = (bytes: Uint8Array): string => {
        const BATCH = 8192;
        let binary = '';
        for (let j = 0; j < bytes.length; j += BATCH) {
          binary += String.fromCharCode.apply(null, bytes.subarray(j, j + BATCH) as unknown as number[]);
        }
        return btoa(binary);
      };

      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, uint8.length);
        const base64 = toBase64(uint8.subarray(start, end));

        let lastErr: Error | null = null;
        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), CHUNK_TIMEOUT_MS);
          try {
            const chunkUrl = buildApiUrl('/api/actions/upload-recording/chunk');
            const chunkRes = await fetch(chunkUrl, {
              method: 'POST',
              headers,
              credentials: 'include',
              body: JSON.stringify({ uploadId, chunkIndex: i, data: base64 }),
              signal: controller.signal,
            });
            clearTimeout(timer);
            if (!chunkRes.ok) {
              const errText = await chunkRes.text().catch(() => '');
              throw new Error(`Chunk ${i + 1}/${totalChunks} failed (${chunkRes.status}): ${errText}`);
            }
            lastErr = null;
            break; // success
          } catch (e: any) {
            clearTimeout(timer);
            lastErr = e;
            const isAbort = e?.name === 'AbortError';
            console.warn(`[RecUpload] Chunk ${i + 1}/${totalChunks} attempt ${attempt + 1} failed (${isAbort ? 'timeout' : e?.message}), ${attempt + 1 < MAX_RETRIES ? 'retrying…' : 'giving up'}`);
            if (attempt + 1 < MAX_RETRIES) {
              await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); // back-off
            }
          }
        }
        if (lastErr) throw lastErr;
        console.log(`[RecUpload] Chunk ${i + 1}/${totalChunks} sent`);
      }
      
      // Step 3: Complete upload
      const completeUrl = buildApiUrl('/api/actions/upload-recording/complete');
      const completeRes = await fetch(completeUrl, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ uploadId, duration: recordingDuration, expectedSize: uint8.length }),
      });
      
      if (!completeRes.ok) {
        const errText = await completeRes.text().catch(() => '');
        throw new Error(`Complete failed (${completeRes.status}): ${errText}`);
      }
      
      const data = await completeRes.json();
      console.log('[RecUpload] SUCCESS:', data.recordingUrl);
      
      recordedChunksRef.current = [];
      
      return data.recordingUrl;
    } catch (error: any) {
      const errMsg = error?.message || String(error);
      console.error('[RecUpload] FAILED:', errMsg, error?.name, error?.stack?.substring(0, 300));
      toast({
        title: "Upload failed",
        description: `Recording upload error: ${errMsg.substring(0, 100)}`,
        variant: "destructive",
      });
      return null;
    } finally {
      setIsUploading(false);
    }
  };

  // Toggle video
  const toggleVideo = () => {
    if (stream) {
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setIsVideoEnabled(videoTrack.enabled);
      }
    }
  };

  // Toggle audio
  const toggleAudio = () => {
    if (stream) {
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setIsAudioEnabled(audioTrack.enabled);
      }
    }
  };

  // Handle action selection
  const handleSelectAction = (action: Action) => {
    setSelectedAction(action);
    setupWebSocket(action.id);
    
    // Join action if not the creator
    if (userData && action.author.id !== userData.id) {
      joinActionMutation.mutate(action.id);
    }
  };

  // Handle create action
  const handleCreateAction = () => {
    if (!newAction.title.trim()) {
      toast({
        title: "Missing title",
        description: "Please provide a title for your action",
        variant: "destructive",
      });
      return;
    }

    createActionMutation.mutate(newAction);
  };

  const handleEndAction = async () => {
    if (selectedAction) {
      const actionId = selectedAction.id;
      const actionTitle = selectedAction.title || "Stream";
      const recorder = mediaRecorderRef.current;
      const ingestWs = ingestWsRef.current;
      const wasLiveIngest = liveStreamActiveRef.current;

      if (wasLiveIngest) {
        liveStreamActiveRef.current = false;

        // Flush final MediaRecorder chunk into ingest WebSocket before telling server to stop
        if (recorder && recorder.state !== 'inactive') {
          await new Promise<void>((resolve) => {
            const timeout = setTimeout(resolve, 2500);
            recorder.onstop = () => {
              clearTimeout(timeout);
              resolve();
            };
            try {
              if (recorder.state === 'recording') recorder.requestData();
              recorder.stop();
            } catch {
              clearTimeout(timeout);
              resolve();
            }
          });
        }

        stopStream();
        setSelectedAction(null);
        setProcessingActionId(actionId);
        setProcessingTitle(actionTitle);

        if (ws) {
          ws.close();
          setWs(null);
        }

        // Wait for server to finalize the already-recorded MP4 replay (usually 2-5 seconds)
        if (ingestWs && ingestWs.readyState === WebSocket.OPEN) {
          await new Promise<void>((resolve) => {
            const fallbackTimer = setTimeout(resolve, 25_000);
            const prevOnMessage = ingestWs.onmessage;
            ingestWs.onmessage = (event) => {
              try {
                const msg = JSON.parse(typeof event.data === 'string' ? event.data : '');
                if (msg.type === 'finalized') {
                  clearTimeout(fallbackTimer);
                  resolve();
                  return;
                }
              } catch {}
              prevOnMessage?.call(ingestWs, event);
            };
            ingestWs.onclose = () => {
              clearTimeout(fallbackTimer);
              resolve();
            };
            try {
              ingestWs.send(JSON.stringify({ type: 'stop' }));
            } catch {
              clearTimeout(fallbackTimer);
              resolve();
            }
          });
          try { ingestWs.close(); } catch {}
        } else {
          try {
            await apiRequest("PUT", `/api/actions/${actionId}/end`);
          } catch (e) {
            console.error('[EndAction] Fallback end API error:', e);
          }
        }
        ingestWsRef.current = null;

        setProcessingActionId(null);
        setProcessingTitle("");

        try {
          const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
          await enhancedCache.removeByPattern('/api/actions');
          await enhancedCache.removeByPattern('/api/kliq-feed');
        } catch {}
        queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
        queryClient.invalidateQueries({ queryKey: ["/api/actions/my-recordings"] });
        queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
        await queryClient.refetchQueries({ queryKey: ["/api/actions/my-recordings"] });
        await queryClient.refetchQueries({ queryKey: ["/api/kliq-feed"] });

        toast({
          title: "Replay saved!",
          description: "Your live stream replay is ready on Headlines.",
        });
        return;
      }

      const hasRecording = recorder && recorder.state !== 'inactive';
      
      if (ws) {
        ws.send(JSON.stringify({
          type: 'action_ended',
          actionId
        }));
      }
      
      if (hasRecording) {
        console.log('[EndAction] Has recording, waiting for MediaRecorder to stop...');
        mediaRecorderRef.current = null;
        
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(() => {
            console.warn('[EndAction] MediaRecorder onstop timeout after 5s');
            resolve();
          }, 5000);
          
          recorder.onstop = () => {
            console.log(`[EndAction] MediaRecorder stopped, chunks: ${recordedChunksRef.current.length}, total size: ${recordedChunksRef.current.reduce((s, c) => s + c.size, 0)} bytes`);
            clearTimeout(timeout);
            resolve();
          };
          
          try {
            if (recorder.state === 'recording') {
              recorder.requestData();
            }
            recorder.stop();
          } catch (e) {
            console.warn('[EndAction] MediaRecorder.stop() error:', e);
            clearTimeout(timeout);
            resolve();
          }
        });
        
        stopStream();
        setSelectedAction(null);
        setIsStreaming(false);
        if (ws) {
          ws.close();
          setWs(null);
        }
        
        setProcessingActionId(actionId);
        setProcessingTitle(actionTitle);
        
        setTimeout(() => {
          myRecordingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
        
        try {
          await apiRequest("PUT", `/api/actions/${actionId}/end`);
          console.log('[EndAction] Action ended via API');
        } catch (e) {
          console.error('[EndAction] Error ending action:', e);
        }
        
        const result = await uploadRecording(actionId);
        
        setProcessingActionId(null);
        setProcessingTitle("");
        
        try {
          const { enhancedCache } = await import('@/lib/enterprise/enhancedCache');
          await enhancedCache.removeByPattern('/api/actions');
          await enhancedCache.removeByPattern('/api/kliq-feed');
        } catch (e) {}
        queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
        queryClient.invalidateQueries({ queryKey: ["/api/actions/my-recordings"] });
        queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
        await queryClient.refetchQueries({ queryKey: ["/api/actions/my-recordings"] });
        await queryClient.refetchQueries({ queryKey: ["/api/kliq-feed"] });
        
        if (result) {
          toast({
            title: "Recording saved!",
            description: "Your stream recording is ready to view.",
          });
        }
      } else {
        endActionMutation.mutate(actionId);
      }
    }
  };

  // Send chat message
  const handleSendMessage = () => {
    if (!chatMessage.trim() || !selectedAction || !ws || !userData) return;

    ws.send(JSON.stringify({
      type: 'action_chat',
      actionId: selectedAction.id,
      message: chatMessage,
      userId: userData.id,
      userName: `${userData.firstName} ${userData.lastName}`.trim()
    }));

    setChatMessage("");
  };

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop(); } catch {}
      }
      if (ingestWsRef.current) {
        try { ingestWsRef.current.close(); } catch {}
      }
      if (roomWsRef.current) {
        try { roomWsRef.current.close(); } catch {}
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  if (isLoading || !userData) {
    return (
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        <div className="animate-pulse space-y-4">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="bg-gray-800">
              <CardContent className="p-6">
                <div className="h-4 bg-gray-700 rounded w-3/4 mb-2"></div>
                <div className="h-4 bg-gray-700 rounded w-1/2"></div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (selectedAction) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main video area */}
          <div className="lg:col-span-2">
            <Card className="bg-gray-800 border-gray-700">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-white text-xl">{selectedAction.title}</CardTitle>
                    <p className="text-gray-400 text-sm">{selectedAction.description}</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Badge className="bg-red-600 text-white">
                      <div className="w-2 h-2 bg-white rounded-full mr-2"></div>
          {uiText("LIVE")}
                    </Badge>
                    <Badge variant="secondary">
                      <Eye className="w-3 h-3 mr-1" />
                      {selectedAction.viewerCount}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              
              <CardContent className="p-0">
                <div
                  className={`relative bg-black overflow-hidden ${
                    isMobileDevice && userData && selectedAction.author.id === userData.id
                      ? "aspect-[3/4] max-h-[68dvh] mx-auto"
                      : "aspect-video"
                  }`}
                >
                  {userData && selectedAction.author.id === userData.id ? (
                    // Streamer view
                    <div className="relative w-full h-full">
                      <video
                        ref={videoRef}
                        autoPlay
                        muted
                        playsInline
                        className={`w-full h-full object-cover ${
                          isMobileDevice && facingMode === "user" ? "scale-x-[-1]" : ""
                        }`}
                        data-testid="video-stream"
                      />
                      
                      {!isVideoEnabled && (
                        <div className="absolute inset-0 bg-gray-900 flex items-center justify-center">
                          <CameraOff className="w-16 h-16 text-gray-400" />
                        </div>
                      )}
                      
                      {isStreaming && (
                        <div className="absolute top-3 left-3 flex items-center gap-2 bg-black/70 text-white text-xs font-mono px-2.5 py-1 rounded-full">
                          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                          <span>
                            {String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:
                            {String(elapsedSeconds % 60).padStart(2, '0')} / 60:00
                          </span>
                        </div>
                      )}

                      {/* Stream controls */}
                      <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 flex items-center gap-2 w-max max-w-[92%]">
                        {!isStreaming ? (
                          <>
                            {isMobileDevice && (
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setFacingMode(prev => prev === "user" ? "environment" : "user")}
                                className="bg-black/75 hover:bg-black/90 text-white border border-white/20"
                                data-testid="button-switch-camera"
                              >
                                <SwitchCamera className="w-4 h-4 mr-1.5" />
                                {facingMode === "user" ? uiText("Front") : uiText("Back")}
                              </Button>
                            )}
                            <Button
                              onClick={startStream}
                              className="bg-red-600 hover:bg-red-700 text-white"
                              data-testid="button-start-stream"
                            >
                              <Play className="w-4 h-4 mr-2" />
                              {uiText("Start Streaming")}
                            </Button>
                            <Button
                              type="button"
                              onClick={handleEndAction}
                              variant="outline"
                              size="sm"
                              className="bg-black/75 hover:bg-red-900/90 text-white border border-white/25"
                              data-testid="button-end-stream-unstarted"
                            >
                              <Square className="w-4 h-4 mr-1.5" />
                              {uiText("End Stream")}
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              onClick={toggleVideo}
                              variant={isVideoEnabled ? "secondary" : "destructive"}
                              size="sm"
                              data-testid="button-toggle-video"
                            >
                              {isVideoEnabled ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                            </Button>
                            <Button
                              onClick={toggleAudio}
                              variant={isAudioEnabled ? "secondary" : "destructive"}
                              size="sm"
                              data-testid="button-toggle-audio"
                            >
                              {isAudioEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                            </Button>
                            <Button
                              onClick={handleEndAction}
                              variant="destructive"
                              size="sm"
                              data-testid="button-end-stream"
                            >
                              <Square className="w-4 h-4 mr-2" />
                              {uiText("End Stream")}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    // Viewer view
                    <LiveHlsPlayer
                      actionId={selectedAction.id}
                      authorName={selectedAction.author.firstName || "User"}
                      streamReadySignal={streamReadySignal}
                      onStreamEnded={() => {
                        setSelectedAction(null);
                        queryClient.invalidateQueries({ queryKey: ["/api/actions"] });
                        queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
                      }}
                    />
                  )}
                </div>
              </CardContent>
            </Card>
            
            <div className="mt-4 flex justify-between">
              <Button
                onClick={() => setSelectedAction(null)}
                variant="outline"
                className="border-gray-600 text-gray-300 hover:bg-gray-700"
                data-testid="button-back-to-actions"
              >
                {uiText("Back to Actions")}
              </Button>
              
              <div className="flex gap-2">
                {userData && selectedAction.author.id === userData.id && (
                  <Button
                    onClick={() => deleteActionMutation.mutate(selectedAction.id)}
                    variant="destructive"
                    disabled={deleteActionMutation.isPending}
                    data-testid="button-delete-stream"
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    {deleteActionMutation.isPending ? uiText("Deleting...") : uiText("Delete Stream")}
                  </Button>
                )}
                
                {userData && selectedAction.author.id !== userData.id && (
                  <Button
                    onClick={() => leaveActionMutation.mutate(selectedAction.id)}
                    variant="outline"
                    className="border-red-600 text-red-400 hover:bg-red-900"
                    data-testid="button-leave-stream"
                  >
                    {uiText("Leave Stream")}
                  </Button>
                )}
              </div>
            </div>
          </div>
          
          {/* Chat sidebar */}
          {selectedAction.chatEnabled && (
            <div>
              <Card className="bg-gray-800 border-gray-700 h-[600px] flex flex-col">
                <CardHeader className="pb-3">
                  <CardTitle className="text-white flex items-center">
                    <MessageCircle className="w-5 h-5 mr-2" />
                    {uiText("Live Chat")}
                  </CardTitle>
                </CardHeader>
                
                <CardContent className="flex-1 flex flex-col p-4">
                  <ScrollArea className="flex-1 mb-4">
                    <div className="space-y-2">
                      {chatMessages.map((msg) => (
                        <div key={msg.id} className="text-sm">
                          <span className="font-semibold text-pink-400">
                            {msg.user.firstName}:
                          </span>
                          <span className="text-gray-300 ml-2">{msg.message}</span>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                  
                  <div className="flex space-x-2">
                    <Input
                      value={chatMessage}
                      onChange={(e) => setChatMessage(e.target.value)}
                      placeholder={uiText("Type a message...")}
                      className="bg-gray-700 border-gray-600 text-white"
                      onKeyPress={(e) => e.key === "Enter" && handleSendMessage()}
                      data-testid="input-chat-message"
                    />
                    <Button
                      onClick={handleSendMessage}
                      size="sm"
                      className="bg-pink-600 hover:bg-pink-700"
                      data-testid="button-send-message"
                    >
                      <Send className="w-4 h-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <PageWrapper>
      <div className="w-full max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px] mx-auto p-4 md:p-6 space-y-4 md:space-y-6">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-white mb-2">{uiText("Action")}</h1>
            <p className="text-gray-400">{uiText("Live streams from your kliq")}</p>
          </div>
        
        <Dialog open={showCreateAction} onOpenChange={setShowCreateAction}>
          <DialogTrigger asChild>
            <Button className="bg-gradient-to-r from-red-600 to-pink-600 text-white">
              <Video className="w-4 h-4 mr-2" />
              {uiText("Start Action")}
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-white border-border max-w-md">
            <DialogHeader>
              <DialogTitle className="text-black">{uiText("Start New Action")}</DialogTitle>
              <DialogDescription className="text-gray-600">
                {uiText("Start a live stream to share with your kliq")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label className="text-gray-700">{uiText("Title")}</Label>
                <Input
                  value={newAction.title}
                  onChange={(e) => setNewAction(prev => ({ ...prev, title: e.target.value }))}
                  placeholder={uiText("What's your action about?")}
                  className="bg-white border-gray-300 text-black placeholder:text-gray-500"
                  data-testid="input-action-title"
                />
              </div>
              
              <div>
                <Label className="text-gray-700">{uiText("Description")}</Label>
                <Textarea
                  value={newAction.description}
                  onChange={(e) => setNewAction(prev => ({ ...prev, description: e.target.value }))}
                  placeholder={uiText("Tell your kliq what to expect")}
                  className="bg-white border-gray-300 text-black placeholder:text-gray-500 resize-none"
                  rows={3}
                  data-testid="input-action-description"
                />
              </div>

              <div className="flex items-center space-x-2">
                <Switch
                  checked={newAction.chatEnabled}
                  onCheckedChange={(checked) => setNewAction(prev => ({ ...prev, chatEnabled: checked }))}
                  data-testid="switch-chat-enabled"
                />
                <Label className="text-gray-700">{uiText("Enable live chat")}</Label>
              </div>

              <div className="flex space-x-2 pt-4">
                <Button
                  onClick={handleCreateAction}
                  disabled={createActionMutation.isPending}
                  className="flex-1 bg-gradient-to-r from-red-600 to-pink-600 text-white"
                  data-testid="button-create-action"
                >
                  {createActionMutation.isPending ? uiText("Starting...") : uiText("Start Action")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setShowCreateAction(false)}
                  className="border-gray-300 text-gray-700 hover:bg-gray-100"
                >
                  {uiText("Cancel")}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Live Actions Grid */}
      {actions && Array.isArray(actions) && actions.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6">
          {actions.map((action: Action) => (
            <Card
              key={action.id}
              className="bg-gray-800 border-gray-700 hover:border-pink-500 transition-colors cursor-pointer"
              onClick={() => handleSelectAction(action)}
              data-testid={`card-action-${action.id}`}
            >
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between mb-2">
                  <Badge className="bg-red-600 text-white">
                    <div className="w-2 h-2 bg-white rounded-full mr-2"></div>
                    {uiText("LIVE")}
                  </Badge>
                  <Badge variant="secondary">
                    <Eye className="w-3 h-3 mr-1" />
                    {action.viewerCount}
                  </Badge>
                </div>
                <CardTitle className="text-white text-lg">{action.title}</CardTitle>
                <p className="text-gray-400 text-sm">{action.description}</p>
              </CardHeader>
              
              <CardContent>
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    {action.author.profileImageUrl ? (
                      <img
                        src={resolveAssetUrl(action.author.profileImageUrl)}
                        alt={uiText("{{name}}'s profile", { name: action.author.firstName })}
                        className="w-8 h-8 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-8 h-8 bg-gradient-to-r from-pink-500 to-purple-500 rounded-full flex items-center justify-center text-white text-sm font-semibold">
                        {action.author.firstName?.[0] || '?'}
                      </div>
                    )}
                    <div>
                      <p className="text-white text-sm">
                        {action.author.firstName} {action.author.lastName}
                      </p>
                      <p className="text-gray-400 text-xs">
                        {uiText("Started {{time}}", { time: formatNativeDate(new Date(action.createdAt), { hour: "numeric", minute: "2-digit" }) })}
                      </p>
                    </div>
                  </div>
                  
                  {action.chatEnabled && (
                    <MessageCircle className="w-4 h-4 text-gray-400" />
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (!myRecordings || myRecordings.length === 0) && (
        <Card className="bg-gray-800 border-gray-700">
          <CardContent className="py-16 text-center">
            <Video className="w-16 h-16 mx-auto mb-4 text-gray-400" />
            <h3 className="text-xl font-semibold text-white mb-2">{uiText("No live actions")}</h3>
            <p className="text-gray-400 mb-4">
              {uiText("Be the first to start a live stream in your kliq!")}
            </p>
              <Button
                onClick={() => setShowCreateAction(true)}
                className="bg-gradient-to-r from-red-600 to-pink-600 text-white"
              >
                <Video className="w-4 h-4 mr-2" />
                {uiText("Start Your First Action")}
              </Button>
            </CardContent>
          </Card>
        )}

      {/* My Recordings Section */}
      <div className="mt-8" ref={myRecordingsRef}>
        <h2 className="text-xl font-semibold text-white mb-4">{uiText("My Recordings")}</h2>
        <p className="text-gray-400 text-sm mb-4">{uiText("Your last 10 recorded streams (oldest auto-deleted when limit reached)")}</p>
        
        {processingActionId && (
          <Card className="bg-gray-800 border-purple-500 border-2 mb-4 animate-pulse">
            <CardContent className="py-8 text-center">
              <div className="flex flex-col items-center gap-3">
                <div className="w-10 h-10 border-4 border-purple-500 border-t-transparent rounded-full animate-spin" />
                <h3 className="text-white font-semibold">{uiText("Processing Stream Recording")}</h3>
                <p className="text-gray-400 text-sm">{uiText("{{title}} is being uploaded and processed...", { title: processingTitle })}</p>
                <p className="text-gray-500 text-xs">{uiText("This may take a few seconds")}</p>
              </div>
            </CardContent>
          </Card>
        )}
        
        {recordingsLoading ? (
          <Card className="bg-gray-800 border-gray-700">
            <CardContent className="py-8 text-center">
              <p className="text-gray-400">{uiText("Loading recordings...")}</p>
            </CardContent>
          </Card>
        ) : myRecordings && myRecordings.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
            {myRecordings.map((recording) => (
              <Card
                key={recording.id}
                className="bg-gray-800 border-gray-700 hover:border-purple-500 transition-colors"
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between mb-2">
                    <Badge className="bg-purple-600 text-white">
                      <Play className="w-3 h-3 mr-1" />
                      {uiText("REPLAY")}
                    </Badge>
                    <span className="text-gray-400 text-xs">
                      {formatNativeDate(recording.createdAt, { month: "short", day: "numeric", year: "numeric" })}
                    </span>
                  </div>
                  <CardTitle className="text-white text-base">{recording.title}</CardTitle>
                  {recording.description && (
                    <p className="text-gray-400 text-sm line-clamp-2">{recording.description}</p>
                  )}
                </CardHeader>
                
                <CardContent className="pt-2">
                  {recording.recordingUrl && (
                    <video
                      controls
                      playsInline
                      webkit-playsinline="true"
                      className="w-full rounded-lg aspect-video bg-black"
                      preload="metadata"
                      poster={recording.thumbnailUrl ? resolveAssetUrl(recording.thumbnailUrl) : undefined}
                      src={resolveAssetUrl(recording.recordingUrl)}
                    >
                      {uiText("Your browser does not support video playback.")}
                    </video>
                  )}
                  
                  <div className="flex items-center justify-between mt-3">
                    <div className="flex items-center gap-2">
                      <p className="text-gray-400 text-xs">
                        {formatNativeDate(recording.createdAt, { hour: "numeric", minute: "2-digit" })}
                      </p>
                      {recording.recordingDuration && recording.recordingDuration > 0 && (
                        <Badge variant="outline" className="text-gray-400 border-gray-600 text-xs">
                          {recording.recordingDuration >= 60 
                            ? `${Math.floor(recording.recordingDuration / 60)}m ${recording.recordingDuration % 60}s`
                            : `${recording.recordingDuration}s`}
                        </Badge>
                      )}
                    </div>
                    <Button
                      onClick={() => deleteActionMutation.mutate(recording.id)}
                      variant="ghost"
                      size="sm"
                      className="text-red-400 hover:text-red-300 hover:bg-red-900/20"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <Card className="bg-gray-800 border-gray-700">
            <CardContent className="py-8 text-center">
              <Video className="w-12 h-12 mx-auto mb-3 text-gray-500" />
              <p className="text-gray-400">{uiText("No recordings yet")}</p>
              <p className="text-gray-500 text-sm mt-1">{uiText("Your completed streams will appear here")}</p>
            </CardContent>
          </Card>
        )}
      </div>

      </div>
    </PageWrapper>
  );
}