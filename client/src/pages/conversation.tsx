import { useState, useEffect, useRef } from "react";
import { useParams, useLocation, Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send, X, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { apiRequest } from "@/lib/queryClient";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { useAuth } from "@/hooks/useAuth";
import type { User, Meme, Moviecon } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { MessageMediaPicker } from "@/components/MessageMediaPicker";
import { MemeDisplay } from "@/components/MemeDisplay";
import { MovieconDisplay } from "@/components/MovieconDisplay";
import { PageWrapper } from "@/components/PageWrapper";
import { VideoCallButton } from "@/components/VideoCallButton";
import { YouTubeEmbedList } from "@/components/YouTubeEmbed";
import { extractYouTubeUrlsFromText } from "@/lib/youtubeUtils";
import { TwitchEmbedList } from "@/components/TwitchEmbed";
import { extractTwitchUrlsFromText } from "@/lib/twitchUtils";
import { SocialMediaEmbedList } from "@/components/SocialMediaEmbed";
import { extractSocialMediaUrlsFromText } from "@/lib/socialMediaUtils";
import { LinkPreviewList } from "@/components/LinkPreviewCard";
import { extractGenericUrlsFromText } from "@/lib/linkPreviewUtils";
import { LinkifyText } from "@/components/LinkifyText";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatRelativeDate } from "@/i18n/formatting";

interface ConversationParticipant {
  id: string;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  profileImageUrl?: string | null;
}

interface MessageData {
  id: string;
  content: string;
  senderId: string;
  receiverId: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  memeId?: string;
  movieconId?: string;
  isRead: boolean;
  createdAt: string;
  sender: {
    id: string;
    email: string;
    firstName?: string;
    lastName?: string;
    profileImageUrl?: string;
  };
  receiver: {
    id: string;
    email: string;
    firstName?: string;
    lastName?: string;
    profileImageUrl?: string;
  };
  gif?: {
    id: string;
    createdAt: Date | null;
    updatedAt: Date | null;
    title: string;
    height: number | null;
    width: number | null;
    description: string | null;
    url: string;
    thumbnailUrl: string | null;
    tags: string[] | null;
    category: string;
    fileSize: number | null;
    trending: boolean | null;
    featured: boolean | null;
    uploadedBy: string | null;
  };
  meme?: {
    id: string;
    createdAt: Date | null;
    updatedAt: Date | null;
    title: string;
    height: number | null;
    width: number | null;
    description: string | null;
    imageUrl: string;
    thumbnailUrl: string | null;
    tags: string[] | null;
    category: string;
    fileSize: number | null;
    isAnimated: boolean | null;
    trending: boolean | null;
    featured: boolean | null;
    uploadedBy: string | null;
  };
  moviecon?: {
    id: string;
    createdAt: Date | null;
    updatedAt: Date | null;
    title: string;
    duration: number;
    height: number | null;
    width: number | null;
    description: string | null;
    thumbnailUrl: string | null;
    videoUrl: string;
    tags: string[] | null;
    category: string;
    movieSource: string | null;
    fileSize: number | null;
    trending: boolean | null;
    featured: boolean | null;
    uploadedBy: string | null;
  };
}

interface ConversationData {
  id: string;
  messages: MessageData[];
}

const isUnavailableRecipient = (error: unknown) =>
  error instanceof Error && /^(?:403|404):/.test(error.message);

export function Conversation() {
  useUiLanguage();
  const { conversationId } = useParams<{ conversationId: string }>();
  // Direct-message routes identify the recipient, including before a thread exists.
  const otherUserId = conversationId;
  const { user } = useAuth() as unknown as { user: User | null };
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [messageText, setMessageText] = useState("");
  const [selectedMedia, setSelectedMedia] = useState<{
    type: "meme" | "moviecon" | "image" | "video";
    data: any;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const shouldFocusPrefillRef = useRef(false);

  const {
    data: conversation, isLoading, isSuccess: isConversationSuccess,
    isFetchedAfterMount, error: conversationError, refetch: refetchConversation,
    isFetching: isConversationFetching,
  } = useQuery<ConversationData>({
    queryKey: ["/api/messages/conversation", otherUserId],
    queryFn: () => apiRequest("GET", `/api/messages/conversation/${encodeURIComponent(otherUserId)}`),
    enabled: !!otherUserId && !!user && otherUserId !== user.id,
    retry: (failureCount, error) => !isUnavailableRecipient(error) && failureCount < 2,
    refetchOnMount: "always",
    staleTime: 5000, // Consider data stale after 5 seconds
    gcTime: 5 * 60 * 1000, // Cache for 5 minutes
    refetchInterval: 3000, // Poll every 3 seconds for new messages
  });
  const recipientUnavailable = (!!user && otherUserId === user.id) ||
    isUnavailableRecipient(conversationError);
  // Cached profile/history is not proof of current membership. Wait for the
  // server's membership check before exposing any conversation controls.
  const canOpenConversation = isFetchedAfterMount && isConversationSuccess && !recipientUnavailable;

  useEffect(() => {
    if (recipientUnavailable) navigate("/messages", { replace: true });
  }, [recipientUnavailable, navigate]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const isBirthdayPrefill = params.get("prefill") === "birthday";
    if (isBirthdayPrefill) {
      setMessageText("Happy Birthday! ");
      shouldFocusPrefillRef.current = true;
      params.delete("prefill");
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", nextUrl);
    } else {
      setMessageText("");
      shouldFocusPrefillRef.current = false;
    }
    setSelectedMedia(null);
  }, [otherUserId]);

  const { data: recipient, isPending: isRecipientPending, refetch: refetchRecipient } = useQuery<ConversationParticipant>({
    // Reuse the profile screen's cache so its Message button opens with the
    // recipient's identity already available, without depending on message history.
    queryKey: ["/api/user/profile", otherUserId],
    queryFn: () => apiRequest("GET", `/api/user/profile/${otherUserId}`),
    enabled: !!otherUserId && !!user && canOpenConversation,
    placeholderData: () => {
      const friends = queryClient.getQueryData<{ friend: ConversationParticipant }[]>(["/api/friends"]);
      const friend = friends?.find(row => row.friend?.id === otherUserId)?.friend;
      if (friend) return friend;
      const inbox = queryClient.getQueryData<{ otherUser?: ConversationParticipant }[]>(["/api/messages/conversations"]);
      return inbox?.find(row => row.otherUser?.id === otherUserId)?.otherUser;
    },
  });
  const firstMessage = conversation?.messages?.[0];
  const messageParticipant = firstMessage?.sender?.id === otherUserId
    ? firstMessage.sender
    : firstMessage?.receiver?.id === otherUserId ? firstMessage.receiver : null;
  const displayUser = recipient?.id === otherUserId ? recipient : messageParticipant;

  // Mark message & birthday notifications as read when opening the conversation
  useEffect(() => {
    if (otherUserId && canOpenConversation) {
      // Mark notifications from this sender as read
      apiRequest("PATCH", `/api/notifications/mark-read-by-related/${otherUserId}`, {
        types: ["message", "incognito_message", "birthday"]
      }).then(() => {
        // Invalidate notifications cache to update badge counts
        queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      }).catch((err) => {
        console.error("Failed to mark notifications as read:", err);
      });
    }
  }, [otherUserId, canOpenConversation, queryClient]);

  // Focus the input at the end of the editable birthday prefill once ready
  useEffect(() => {
    if (shouldFocusPrefillRef.current && displayUser && canOpenConversation && messageInputRef.current) {
      shouldFocusPrefillRef.current = false;
      const input = messageInputRef.current;
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }, [displayUser, canOpenConversation]);

  const sendMessageMutation = useMutation({
    mutationFn: async (messageData: {
      content?: string;
      mediaUrl?: string;
      mediaType?: "image" | "video";
      memeId?: string;
      movieconId?: string;
    }) => {
      if (!canOpenConversation) throw new Error("403: Recipient is unavailable");
      return apiRequest("POST", `/api/messages/send`, {
        receiverId: otherUserId,
        ...messageData,
      });
    },
    onSuccess: () => {
      setMessageText("");
      setSelectedMedia(null);
      queryClient.invalidateQueries({ queryKey: ["/api/messages/conversation", otherUserId] });
      queryClient.invalidateQueries({ queryKey: ["/api/messages/conversations"] });
      queryClient.refetchQueries({ queryKey: ["/api/messages/conversation", otherUserId] });
      scrollToBottom();
    },
    onError: (error) => {
      if (isUnavailableRecipient(error)) {
        navigate("/messages", { replace: true });
        return;
      }
      toast({
        title: "Error",
        description: "Failed to send message. Please try again.",
        variant: "destructive",
      });
    },
  });

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOpenConversation || !displayUser || displayUser.id !== otherUserId || isLoading) return;
    const content = messageText.trim();
    
    if (content || selectedMedia) {
      const messageData: any = {};
      
      if (content) {
        messageData.content = content;
      }
      
      if (selectedMedia) {
        switch (selectedMedia.type) {
          case "meme":
            // MEMEs come from the memes table, so use memeId
            messageData.memeId = selectedMedia.data.id;
            break;
          case "moviecon":
            messageData.movieconId = selectedMedia.data.id;
            break;
          case "image":
          case "video":
            messageData.mediaUrl = selectedMedia.data.url;
            messageData.mediaType = selectedMedia.type;
            break;
        }
      }
      
      sendMessageMutation.mutate(messageData);
    }
  };

  const handleMemeSelect = (meme: Meme) => {
    setSelectedMedia({ type: "meme", data: meme });
  };

  const handleMovieconSelect = (moviecon: Moviecon) => {
    setSelectedMedia({ type: "moviecon", data: moviecon });
  };

  const handleMediaSelect = (mediaUrl: string, mediaType: "image" | "video") => {
    setSelectedMedia({ type: mediaType, data: { url: mediaUrl } });
  };

  const clearSelectedMedia = () => {
    setSelectedMedia(null);
  };

  const getDisplayName = (userData: ConversationParticipant) => {
    const fullName = [userData.firstName, userData.lastName].filter(Boolean).join(" ").trim();
    if (fullName) return fullName;
    return userData.email?.split("@")[0] || "Unknown User";
  };

  const getInitials = (userData: ConversationParticipant) => {
    if (userData.firstName && userData.lastName) {
      return `${userData.firstName[0]}${userData.lastName[0]}`.toUpperCase();
    }
    if (userData.firstName) return userData.firstName[0].toUpperCase();
    if (userData.lastName) return userData.lastName[0].toUpperCase();
    return userData.email?.[0]?.toUpperCase() || "U";
  };

  if (recipientUnavailable) return null;

  if (!canOpenConversation && conversationError) {
    return (
      <PageWrapper showFooter={false} className="bg-background text-foreground p-4">
        <div className="max-w-2xl lg:max-w-4xl 2xl:max-w-5xl mx-auto space-y-4">
          <Link to="/messages">
            <Button variant="ghost" size="sm"><ArrowLeft className="w-4 h-4" /></Button>
          </Link>
          <p>{uiText("Unable to load your kliq members.")}</p>
          <Button onClick={() => void refetchConversation()} disabled={isConversationFetching}>
            {uiText("Try again")}
          </Button>
        </div>
      </PageWrapper>
    );
  }

  if (!canOpenConversation || (!displayUser && (isLoading || isRecipientPending))) {
    return (
      <PageWrapper showFooter={false} className="bg-background text-foreground p-4">
        <div className="max-w-2xl lg:max-w-4xl 2xl:max-w-5xl mx-auto">
          <div className="flex items-center gap-4 mb-6">
            <Link to="/messages">
              <Button variant="ghost" size="sm" data-testid="button-back">
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </Link>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-muted rounded-full animate-pulse"></div>
              <div className="h-4 bg-muted rounded w-32 animate-pulse"></div>
            </div>
          </div>
        </div>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper showFooter={false} className="bg-background text-foreground">
      <div className="flex flex-col flex-1">
        {/* Header */}
        <div className="border-b border-border p-4 bg-background">
          <div className="max-w-2xl lg:max-w-4xl 2xl:max-w-5xl mx-auto">
            <div className="flex items-center gap-4">
              <Link to="/messages">
                <Button variant="ghost" size="sm" data-testid="button-back">
                  <ArrowLeft className="w-4 h-4" />
                </Button>
              </Link>
              {displayUser ? (
                <div className="flex items-center justify-between flex-1">
                  <div className="flex items-center gap-3">
                    <Avatar className="w-10 h-10">
                      <AvatarImage src={resolveAssetUrl(displayUser.profileImageUrl)} alt={getDisplayName(displayUser)} />
                      <AvatarFallback className="bg-blue-100 text-blue-600">
                        {getInitials(displayUser)}
                      </AvatarFallback>
                    </Avatar>
                    <h1 className="text-lg font-semibold text-foreground" data-testid="text-conversation-title">
                      {getDisplayName(displayUser)}
                    </h1>
                  </div>
                  <VideoCallButton 
                    recipientId={displayUser.id}
                    recipientName={getDisplayName(displayUser)}
                  />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3" role="alert">
                  <p className="text-sm text-muted-foreground">
                    {uiText("Couldn't load this recipient. Try again before sending a message.")}
                  </p>
                  <Button variant="outline" size="sm" onClick={() => void refetchRecipient()}>
                    {uiText("Try again")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Message Input - at top */}
        <div className="border-b border-border p-4 bg-background">
          <div className="max-w-2xl lg:max-w-4xl 2xl:max-w-5xl mx-auto">
            {/* Selected media preview */}
            {selectedMedia && (
              <div className="mb-3 p-3 bg-white text-black rounded-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {selectedMedia.type === "meme" && (
                      <>
                        <span className="text-sm font-medium">{uiText("😂 MEME selected:")}</span>
                        <span className="text-sm text-gray-700">{selectedMedia.data.title}</span>
                      </>
                    )}
                    {selectedMedia.type === "moviecon" && (
                      <>
                        <span className="text-sm font-medium">{uiText("🎬 Moviecon selected:")}</span>
                        <span className="text-sm text-gray-700">{selectedMedia.data.title}</span>
                      </>
                    )}
                    {(selectedMedia.type === "image" || selectedMedia.type === "video") && (
                      <>
                        <span className="text-sm font-medium">
                          {selectedMedia.type === "image" ? uiText("📷 Photo") : uiText("🎥 Video")} {uiText("selected")}
                        </span>
                      </>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearSelectedMedia}
                    data-testid="button-clear-media"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}
            
            <form onSubmit={handleSendMessage} className="flex gap-2">
              {displayUser && canOpenConversation && <MessageMediaPicker
                onSelectMeme={handleMemeSelect}
                onSelectMoviecon={handleMovieconSelect}
                onSelectMedia={handleMediaSelect}
              />}
              <Input
                ref={messageInputRef}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder={uiText("Type your message...")}
                className="flex-1 bg-white text-gray-900 border-gray-300 placeholder:text-gray-500"
                disabled={!displayUser || sendMessageMutation.isPending}
                data-testid="input-message"
              />
              <Button
                type="submit"
                disabled={!displayUser || isLoading || (!messageText.trim() && !selectedMedia) || sendMessageMutation.isPending}
                data-testid="button-send-message"
              >
                <Send className="w-4 h-4" />
              </Button>
            </form>
          </div>
        </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 bg-background">
        <div className="max-w-2xl lg:max-w-4xl 2xl:max-w-5xl mx-auto space-y-4">
          {isLoading ? (
            <div className="text-center py-12" role="status">
              <p className="text-muted-foreground">{uiText("Loading messages...")}</p>
            </div>
          ) : (!conversation?.messages || conversation.messages.length === 0) ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">
                {uiText("No messages yet. Start the conversation!")}
              </p>
            </div>
          ) : (
            conversation.messages.map((message) => {
              const isOwn = user && String(message.senderId) === String(user.id);
              return (
                <div
                  key={message.id}
                  className={`flex ${isOwn ? "justify-end" : "justify-start"}`}
                  data-testid={`message-${message.id}`}
                >
                  <div className={`flex gap-3 max-w-xs lg:max-w-md ${isOwn ? "flex-row-reverse" : ""}`}>
                    <Avatar className="w-8 h-8">
                      <AvatarImage src={resolveAssetUrl(message.sender.profileImageUrl)} />
                      <AvatarFallback className="bg-blue-100 text-blue-600 text-xs">
                        {getInitials(message.sender)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div
                        className={`rounded-lg ${
                          isOwn
                            ? "bg-white text-black"
                            : "bg-white text-black"
                        }`}
                        data-testid={`text-message-content-${message.id}`}
                      >
                        {/* Text content */}
                        {message.content && (
                          (() => {
                            const { cleanText: ytCleanText, youtubeUrls } = extractYouTubeUrlsFromText(message.content);
                            const { cleanText: twCleanText, twitchUrls } = extractTwitchUrlsFromText(ytCleanText);
                            const { cleanText: smCleanText, socialUrls } = extractSocialMediaUrlsFromText(twCleanText);
                            const { cleanText, genericUrls } = extractGenericUrlsFromText(smCleanText || '');
                            return (
                              <div className="px-4 py-2">
                                {cleanText && (
                                  <p className="whitespace-pre-wrap break-words">
                                    <LinkifyText text={cleanText} />
                                  </p>
                                )}
                                {youtubeUrls.length > 0 && (
                                  <div className="mt-2">
                                    <YouTubeEmbedList urls={youtubeUrls} />
                                  </div>
                                )}
                                {twitchUrls.length > 0 && (
                                  <div className="mt-2">
                                    <TwitchEmbedList urls={twitchUrls} />
                                  </div>
                                )}
                                {socialUrls.length > 0 && (
                                  <div className="mt-2">
                                    <SocialMediaEmbedList urls={socialUrls} className="max-w-[14rem]" />
                                  </div>
                                )}
                                {genericUrls.length > 0 && (
                                  <div className="mt-2">
                                    <LinkPreviewList urls={genericUrls} className="max-w-[14rem]" />
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        )}
                        
                        {/* Media content */}
                        {message.mediaUrl && (
                          <div className="rounded-lg overflow-hidden">
                            {message.mediaType === "image" ? (
                              <img 
                                src={resolveAssetUrl(message.mediaUrl)} 
                                alt={uiText("Shared image")} 
                                className="max-w-xs max-h-64 object-cover rounded-lg"
                              />
                            ) : (
                              <video 
                                src={resolveAssetUrl(message.mediaUrl)} 
                                controls
                                playsInline
                                preload="metadata"
                                className="max-w-xs max-h-64 rounded-lg"
                              />
                            )}
                          </div>
                        )}
                        
                        {/* MEME/GIF content */}
                        {(message.meme || message.gif) && (
                          <div className="rounded-lg overflow-hidden">
                            <MemeDisplay meme={message.meme || message.gif} className="max-w-xs" />
                          </div>
                        )}
                        
                        {/* Moviecon content */}
                        {message.moviecon && (
                          <div className="rounded-lg overflow-hidden">
                            <MovieconDisplay moviecon={message.moviecon} className="max-w-xs" />
                          </div>
                        )}
                      </div>
                      <div className={`text-xs text-muted-foreground mt-1 ${isOwn ? "text-right" : "text-left"}`}>
                        {formatRelativeDate(message.createdAt)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>
      </div>
    </PageWrapper>
  );
}