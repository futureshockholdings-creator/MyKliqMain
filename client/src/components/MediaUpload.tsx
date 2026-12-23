import { useState, useRef, useEffect } from "react";
import { ObjectUploader } from "./ObjectUploader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Video, X, Upload, Wand2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { prepareVideoForPlayback } from "@/lib/prepareUploadedVideo";
import { useToast } from "@/hooks/use-toast";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatDisplayNumber } from "@/i18n/formatting";
import { PhotoEditorModal, type PhotoEditorState } from "./PhotoEditorModal";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type UploadResult = any;

interface UploadedMediaObject {
  objectURL: string;
  type: "image" | "video";
}

interface CapturedUploadResult {
  mediaUrl: string;
  fileName?: string;
  videoUploadTicket?: string;
}

interface MediaUploadProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (uploadedObject?: UploadedMediaObject) => void;
  type: "post" | "story" | "event";
  userId: string;
}

const IMAGE_EXTENSION_PATTERN = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?|avif|svg)$/i;

export function MediaUpload({ open, onOpenChange, onSuccess, type, userId }: MediaUploadProps) {
  useUiLanguage();
  const [content, setContent] = useState("");
  // Support multiple media items for posts
  const [uploadedMediaItems, setUploadedMediaItems] = useState<{
    url: string;
    previewUrl?: string;
    originalUrl?: string;
    originalPreviewUrl?: string;
    editorState?: PhotoEditorState;
    type: "image" | "video";
    fileName?: string;
    fileSize?: number;
  }[]>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const photoEditorClosingRef = useRef(false);
  const photoEditorCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [videoPreparationMessage, setVideoPreparationMessage] = useState("");
  const [isMediaBusy, setIsMediaBusy] = useState(false);
  const mediaBusy = useRef(false);
  const videoTickets = useRef(new Map<string, string>());
  const preparedVideos = useRef(new Map<string, string>());
  const { toast } = useToast();

  // Legacy single media getter for backward compatibility
  const uploadedMedia = uploadedMediaItems.length > 0 ? uploadedMediaItems[0] : null;

  const isMobileDevice =
    typeof navigator !== "undefined" &&
    (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  };

  const handleGetUploadParameters = async (_file: { name: string; type: string; size: number }) => {
    try {
      const response = await apiRequest("POST", "/api/media/upload");
      
      if (!response?.uploadURL) {
        throw new Error("No upload URL received from server");
      }
      if (response.videoUploadTicket) {
        videoTickets.current.set(response.uploadURL.split("?")[0], response.videoUploadTicket);
      }
      
      return {
        method: "PUT" as const,
        url: response.uploadURL,
      };
    } catch (error) {
      console.error("Error getting upload parameters:", error);
      toast({
        title: "Upload Error",
        description: "Failed to get upload URL. Please try again.",
        variant: "destructive"
      });
      throw error;
    }
  };

  const handleUploadComplete = async (result: UploadResult) => {
    if (result.successful && result.successful.length > 0) {
      // Handle multiple files
      const newMediaItems: {
        url: string;
        previewUrl?: string;
        originalUrl?: string;
        originalPreviewUrl?: string;
        type: "image" | "video";
        fileName: string;
        fileSize: number;
      }[] = [];
      try {
      for (const uploadedFile of result.successful) {
        const fileType = uploadedFile.type || '';
        const isImageByName = IMAGE_EXTENSION_PATTERN.test(uploadedFile.name || '');
        const mediaType = (fileType.startsWith('image/') || (!fileType.startsWith('video/') && isImageByName)) ? 'image' : 'video';
        
        // The uploadURL contains the presigned URL with query parameters (signature, etc.)
        // We need to strip the query parameters to get the actual file URL
        const presignedUrl = uploadedFile.uploadURL || uploadedFile.response?.uploadURL || '';
        let mediaUrl = presignedUrl.split('?')[0]; // Remove query parameters
        if (!mediaUrl) throw new Error("The upload did not return a file location. Please try again.");
        if (mediaType === "video") {
          const ticket = videoTickets.current.get(mediaUrl);
          if (!ticket) throw new Error("Please publish the updated backend before uploading videos.");
          let readyUrl = preparedVideos.current.get(mediaUrl);
          if (!readyUrl) {
            readyUrl = await prepareVideoForPlayback(ticket, setVideoPreparationMessage);
            preparedVideos.current.set(mediaUrl, readyUrl);
          }
          mediaUrl = readyUrl;
        }
        
        const localPreviewUrl =
          mediaType === "image" && uploadedFile.data instanceof Blob
            ? URL.createObjectURL(uploadedFile.data)
            : undefined;

        newMediaItems.push({
          url: mediaUrl,
          previewUrl: localPreviewUrl,
          originalUrl: mediaUrl,
          originalPreviewUrl: localPreviewUrl,
          type: mediaType as "image" | "video",
          fileName: uploadedFile.name || 'uploaded-file',
          fileSize: uploadedFile.size || 0
        });
      }
      } finally {
        setVideoPreparationMessage("");
      }
      
      // Add new items to existing array (for posts) or replace (for stories/events)
      if (type === "post") {
        setUploadedMediaItems(prev => [
          ...prev, ...newMediaItems.filter(item => !prev.some(existing => existing.url === item.url)),
        ].slice(0, 10)); // A completion retry must not attach the same upload twice.
      } else {
        setUploadedMediaItems(newMediaItems.slice(0, 1)); // Single item for stories/events
      }

      const totalSize = result.successful.reduce((acc: number, f: any) => acc + (f.size || 0), 0);
      const sizeWarning = totalSize > 200 * 1024 * 1024;
      
      toast({
        title: type === "post" ? uiText("Ready to post") : uiText("Media ready"),
        description: sizeWarning 
          ? `${result.successful.length} file(s) uploaded (${formatFileSize(totalSize)}). Note: Large files.`
          : type === "post"
            ? uiText("Your media is attached. Add a caption if you like, then tap Post.")
            : uiText("Your media is attached and ready.")
      });
    } else if (result.failed && result.failed.length > 0) {
      console.error("Upload failed:", result.failed);
      toast({
        title: "Upload failed",
        description: result.failed[0]?.error || "Failed to upload media. Please try again.",
        variant: "destructive"
      });
    }
  };

  const handleSubmit = async () => {
    if (mediaBusy.current || isUploading) return;
    if (type === "event") {
      // For events, just pass the media data back to parent
      if (!uploadedMedia) {
        toast({
          title: "Error",
          description: "Please upload media for your event",
          variant: "destructive"
        });
        return;
      }
      
      const uploadedObject = {
        objectURL: uploadedMedia.url,
        type: uploadedMedia.type,
      };
      
      onSuccess(uploadedObject);
      onOpenChange(false);
      setContent("");
      setUploadedMediaItems([]);
      return;
    }

    if (uploadedMediaItems.length === 0 && !content.trim()) {
      toast({
        title: "Error",
        description: "Please add some content or media to your " + type,
        variant: "destructive"
      });
      return;
    }

    setIsUploading(true);
    try {
      const payload: {
        userId: string;
        content: string | null;
        mediaUrl: string | null;
        mediaType: "image" | "video" | null;
        mediaItems?: { url: string; type: "image" | "video" }[];
        expiresAt?: string;
      } = {
        userId,
        content: content.trim() || null,
        mediaUrl: uploadedMediaItems.length > 0 ? uploadedMediaItems[0].url : null,
        mediaType: uploadedMediaItems.length > 0 ? uploadedMediaItems[0].type : null,
      };

      // For posts, include all media items if there are multiple
      if (type === "post" && uploadedMediaItems.length > 0) {
        payload.mediaItems = uploadedMediaItems.map(item => ({
          url: item.url,
          type: item.type,
        }));
      }

      if (type === "story") {
        // Stories expire after 24 hours
        const expiresAt = new Date();
        expiresAt.setHours(expiresAt.getHours() + 24);
        payload.expiresAt = expiresAt.toISOString();
      }

      await apiRequest("POST", `/api/${type === "post" ? "posts" : "stories"}`, payload);
      
      toast({
        title: `${type === "post" ? "Post" : "Story"} created!`,
        description: `Your ${type} has been shared with your kliq on the Headlines`
      });

      onSuccess();
      onOpenChange(false);
      setContent("");
      setUploadedMediaItems([]);
    } catch (error) {
      toast({
        title: "Error",
        description: `Failed to create ${type}`,
        variant: "destructive"
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleSaveEditedPhoto = async (
    editedBlob: Blob,
    editedFileName: string,
    editorState: PhotoEditorState
  ) => {
    if (editingIndex === null) return;
    const targetIndex = editingIndex;
    setIsUploading(true);
    try {
      const { buildApiUrl } = await import("../lib/apiConfig");
      const { getAuthToken } = await import("../lib/tokenStorage");

      const uploadUrl = buildApiUrl("/api/media/upload-direct");
      const token = getAuthToken();
      const headers: HeadersInit = {
        "Content-Type": "image/jpeg",
      };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const response = await fetch(uploadUrl, {
        method: "POST",
        headers,
        body: editedBlob,
        credentials: "include",
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "Upload failed");
        throw new Error(`Upload failed (${response.status}): ${errorText}`);
      }

      const result = (await response.json()) as CapturedUploadResult;
      if (!result?.mediaUrl) {
        throw new Error("No media URL received from server");
      }

      const nextPreviewUrl = URL.createObjectURL(editedBlob);

      setUploadedMediaItems((prev) =>
        prev.map((item, idx) => {
          if (idx !== targetIndex) return item;
          const preservedOriginalUrl = item.originalUrl || item.url;
          const preservedOriginalPreviewUrl = item.originalPreviewUrl || item.previewUrl;
          // Only revoke a prior edited previewUrl; keep originalPreviewUrl alive for future re-edits.
          if (
            item.previewUrl?.startsWith("blob:") &&
            item.previewUrl !== preservedOriginalPreviewUrl
          ) {
            URL.revokeObjectURL(item.previewUrl);
          }
          return {
            ...item,
            url: result.mediaUrl,
            previewUrl: nextPreviewUrl,
            originalUrl: preservedOriginalUrl,
            originalPreviewUrl: preservedOriginalPreviewUrl,
            editorState,
            fileName: editedFileName,
            fileSize: editedBlob.size,
          };
        })
      );

      toast({
        title: uiText("Photo updated!"),
        description: uiText("Your edits are saved and ready to post."),
      });
    } catch (error) {
      console.error("[PhotoEditor] Failed to upload edited photo:", error);
      toast({
        title: uiText("Error"),
        description: uiText("Failed to save edited photo. Please try again."),
        variant: "destructive",
      });
      throw error;
    } finally {
      setIsUploading(false);
    }
  };

  const removeMedia = (index?: number) => {
    const revokeItemUrls = (item?: { previewUrl?: string; originalPreviewUrl?: string }) => {
      if (!item) return;
      if (item.previewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(item.previewUrl);
      }
      if (
        item.originalPreviewUrl?.startsWith("blob:") &&
        item.originalPreviewUrl !== item.previewUrl
      ) {
        URL.revokeObjectURL(item.originalPreviewUrl);
      }
    };

    if (index !== undefined) {
      // Remove specific item by index
      setUploadedMediaItems(prev => {
        revokeItemUrls(prev[index]);
        return prev.filter((_, i) => i !== index);
      });
    } else {
      // Remove all items (for backward compatibility)
      setUploadedMediaItems(prev => {
        prev.forEach(revokeItemUrls);
        return [];
      });
    }
  };

  const closePhotoEditor = () => {
    photoEditorClosingRef.current = true;
    if (photoEditorCloseTimerRef.current) {
      clearTimeout(photoEditorCloseTimerRef.current);
    }
    setEditingIndex(null);
    // Keep the parent MediaUpload dialog guarded briefly so trailing touch/click
    // or Radix outside-interaction events from closing the editor cannot dismiss it.
    photoEditorCloseTimerRef.current = setTimeout(() => {
      photoEditorClosingRef.current = false;
      photoEditorCloseTimerRef.current = null;
    }, 350);
  };

  useEffect(() => {
    return () => {
      if (photoEditorCloseTimerRef.current) {
        clearTimeout(photoEditorCloseTimerRef.current);
      }
    };
  }, []);

  const handleComposerOpenChange = (nextOpen: boolean) => {
    // Do not dismiss the draft while the photo editor is open/closing, or while
    // bytes are transferring or a playback copy is being attached.
    if (
      !nextOpen &&
      (editingIndex !== null ||
        photoEditorClosingRef.current ||
        mediaBusy.current ||
        isUploading)
    ) {
      return;
    }
    onOpenChange(nextOpen);
  };

  return (
    <>
    <Dialog open={open} onOpenChange={handleComposerOpenChange}>
      <DialogContent
        className="w-[calc(100%_-_1.5rem)] max-w-[calc(100vw_-_1.5rem)] sm:max-w-xl p-4 sm:p-6 overflow-x-hidden bg-card border-border"
        onPointerDownOutside={(e) => {
          if (editingIndex !== null || photoEditorClosingRef.current) {
            e.preventDefault();
          }
        }}
        onInteractOutside={(e) => {
          if (editingIndex !== null || photoEditorClosingRef.current) {
            e.preventDefault();
          }
        }}
        onEscapeKeyDown={(e) => {
          if (editingIndex !== null || photoEditorClosingRef.current) {
            e.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-foreground">
            {type === "event" ? uiText("Add Media to Event") : `Create ${type === "post" ? "Post" : "Story"}`}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {type === "event" 
              ? uiText("Upload photos or videos for your event (max 250MB)") 
              : uiText("Share photos or videos with your kliq (max 250MB)")}
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4 min-w-0">
          {type !== "event" && (
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={type === "post"
                ? uiText("What's happening in your kliq?")
                : uiText("What's happening in your story?")}
              className="bg-white text-black placeholder-gray-500 border-gray-300"
              rows={3}
            />
          )}

          {uploadedMediaItems.length > 0 && (
            <>
              {/* Multi-image thumbnail grid for posts */}
              {type === "post" && uploadedMediaItems.length > 1 ? (
                <Card className="relative bg-muted border-border">
                  <CardContent className="p-3">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-sm text-foreground font-medium">
                        {uiText("{{length}} file", { "length": uploadedMediaItems.length })}{uploadedMediaItems.length > 1 ? uiText("s") : ''} {uiText("uploaded")}
                      </p>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => removeMedia()}
                        className="text-destructive hover:bg-destructive/10"
                      >
                        {uiText("Clear All")}
                      </Button>
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {uploadedMediaItems.map((media, index) => (
                        <div key={index} className="relative group aspect-square">
                          {media.type === "image" ? (
                            <>
                              <img
                                src={media.previewUrl || resolveAssetUrl(media.url) || media.url}
                                alt={uiText("Upload {{count}}", { count: formatDisplayNumber(index + 1) })}
                                className="w-full h-full object-cover rounded-md"
                              />
                              <button
                                type="button"
                                onClick={() => setEditingIndex(index)}
                                className="absolute bottom-1 left-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-black transition-colors"
                                data-testid={`button-edit-photo-${index}`}
                              >
                                {uiText("Edit")}
                              </button>
                            </>
                          ) : (
                            <div className="w-full h-full bg-gray-800 rounded-md flex items-center justify-center">
                              <Video className="w-6 h-6 text-blue-400" />
                            </div>
                          )}
                          <Button
                            size="icon"
                            variant="destructive"
                            onClick={() => removeMedia(index)}
                            className="absolute -top-1 -right-1 w-5 h-5 rounded-full opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                    {uploadedMediaItems.length < 10 && (
                      <p className="text-xs text-muted-foreground mt-2">
                        {uiText("You can add up to")} {10 - uploadedMediaItems.length} {uiText("more file")}{10 - uploadedMediaItems.length !== 1 ? uiText("s") : ''}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ) : (
                /* Single file preview for stories/events or single post image */
                <Card className="relative bg-muted border-border">
                  <CardContent className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center space-x-3 min-w-0">
                        {uploadedMedia?.type === "image" ? (
                          <img
                            src={uploadedMedia.previewUrl || resolveAssetUrl(uploadedMedia.url) || uploadedMedia.url}
                            alt={uiText("Selected photo")}
                            className="w-12 h-12 rounded-md object-cover border border-border shrink-0"
                          />
                        ) : (
                          <Video className="w-8 h-8 text-blue-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm text-foreground font-medium">
                            {uploadedMedia?.type === "image" ? uiText("Image") : uiText("Video")} {uiText("uploaded")}
                          </p>
                          {uploadedMedia?.fileName && (
                            <p className="text-xs text-muted-foreground truncate max-w-[180px]">
                              {uploadedMedia.fileName}
                            </p>
                          )}
                          {uploadedMedia?.fileSize && (
                            <p className="text-xs text-muted-foreground">
                              {formatFileSize(uploadedMedia.fileSize)}
                              {uploadedMedia.fileSize > 200 * 1024 * 1024 && uiText(" ⚠️ Large file")}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {uploadedMedia?.type === "image" && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => setEditingIndex(0)}
                            disabled={isUploading || isMediaBusy}
                            className="bg-purple-700 hover:bg-purple-800 text-white font-semibold h-8 px-2.5 text-xs"
                            data-testid="button-edit-photo-0"
                          >
                            <Wand2 className="w-3.5 h-3.5 mr-1" />
                            {uiText("Edit Photo")}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => removeMedia()}
                          className="text-destructive hover:bg-destructive/10"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
              
              {uploadedMedia?.fileSize && uploadedMedia.fileSize > 200 * 1024 * 1024 && uploadedMedia.type === "video" && (
                <Card className="bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800">
                  <CardContent className="p-3">
                    <p className="text-xs text-amber-800 dark:text-amber-200">
                      💡 <strong>{uiText("Tip:")}</strong> {uiText("Large videos may take longer to upload and view. Consider compressing your video before uploading for faster sharing and better compatibility.")}
                    </p>
                  </CardContent>
                </Card>
              )}
            </>
          )}

          {/* Upload Options */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <ObjectUploader
                maxNumberOfFiles={type === "post" ? Math.max(1, 10 - uploadedMediaItems.length) : 1}
                directSelection
                disabled={isUploading || (type === "post" && uploadedMediaItems.length >= 10)}
                onBusyChange={value => {
                  mediaBusy.current = value;
                  setIsMediaBusy(value);
                }}
                maxFileSize={262144000} // 250MB
                allowedFileTypes={[
                  // Image formats
                  'image/*',
                  '.jpg', '.jpeg', '.png', '.gif', '.webp',
                  '.heic', '.heif', '.bmp', '.tiff', '.tif',
                  // Video formats  
                  'video/*',
                  '.mp4', '.mov', '.hevc', '.h265', '.avi',
                  '.mkv', '.3gp', '.webm'
                ]}
                inputAccept={isMobileDevice ? "image/*,video/*" : undefined}
                showCameraCapture={isMobileDevice}
                onGetUploadParameters={handleGetUploadParameters}
                onComplete={handleUploadComplete}
                completionMessage={videoPreparationMessage}
                buttonClassName="bg-white text-black border-2 border-black hover:bg-gray-50 w-full min-w-0 whitespace-normal h-auto py-2.5 text-center"
              >
                <Upload className="w-4 h-4 mr-2" />
                {uiText("📸 Add Photos & Videos")}
              </ObjectUploader>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
              <Button
                variant="outline"
                onClick={() => handleComposerOpenChange(false)}
                disabled={isUploading || isMediaBusy}
                className="border-border text-muted-foreground hover:bg-muted w-full sm:w-auto"
                data-testid="button-cancel"
              >
                {uiText("Cancel")}
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={isUploading || isMediaBusy || !!videoPreparationMessage}
                className="bg-primary hover:bg-primary/90 text-primary-foreground w-full sm:w-auto"
                data-testid="button-submit-post"
              >
                {type === "event"
                  ? (isUploading ? uiText("Uploading...") : uiText("Upload Media"))
                  : (isUploading ? uiText("Sharing...") : type === "post" ? uiText("Post") : uiText("Share Story"))}
              </Button>
            </div>
          </div>
          {videoPreparationMessage && !isMediaBusy && (
            <p role="status" aria-live="polite" className="text-sm text-center">
              {uiText(videoPreparationMessage)}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>

    {editingIndex !== null && uploadedMediaItems[editingIndex]?.type === "image" && (
      <PhotoEditorModal
        open={editingIndex !== null}
        imageUrl={
          uploadedMediaItems[editingIndex].originalPreviewUrl ||
          uploadedMediaItems[editingIndex].previewUrl ||
          resolveAssetUrl(
            uploadedMediaItems[editingIndex].originalUrl ||
              uploadedMediaItems[editingIndex].url
          ) ||
          uploadedMediaItems[editingIndex].originalUrl ||
          uploadedMediaItems[editingIndex].url
        }
        fileName={uploadedMediaItems[editingIndex].fileName}
        initialState={uploadedMediaItems[editingIndex].editorState}
        onClose={closePhotoEditor}
        onSave={handleSaveEditedPhoto}
      />
    )}
    </>
  );
}