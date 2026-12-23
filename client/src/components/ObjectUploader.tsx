import { useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import Uppy from "@uppy/core";
import { Dashboard } from "@uppy/react";
import "@uppy/core/dist/style.min.css";
import "@uppy/dashboard/dist/style.min.css";
import AwsS3 from "@uppy/aws-s3";
import type { UploadResult } from "@uppy/core";
import { Camera, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { uploadSinglePart } from "@/lib/singlePartUpload";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

type ObjectUploadResult = UploadResult<Record<string, unknown>, Record<string, unknown>>;
type CompletedUploadFile = NonNullable<ObjectUploadResult["successful"]>[number];

interface ObjectUploaderProps {
  maxNumberOfFiles?: number;
  maxFileSize?: number;
  allowedFileTypes?: string[];
  inputAccept?: string;
  showCameraCapture?: boolean;
  onGetUploadParameters: (file: { name: string; type: string; size: number }) => Promise<{
    method: "PUT";
    url: string;
    headers?: Record<string, string>;
  }>;
  onComplete?: (
    result: UploadResult<Record<string, unknown>, Record<string, unknown>>
  ) => void | Promise<unknown>;
  buttonClassName?: string;
  completionMessage?: string;
  directSelection?: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  children: ReactNode;
}

/**
 * A file upload component that renders as a button and provides a modal interface for
 * file management.
 * 
 * Features:
 * - Renders as a customizable button that opens a file upload modal
 * - Provides a modal interface for:
 *   - File selection
 *   - File preview
 *   - Upload progress tracking
 *   - Upload status display
 * 
 * The component uses Uppy under the hood to handle all file upload functionality.
 * All file management features are automatically handled by the Uppy dashboard modal.
 * 
 * @param props - Component props
 * @param props.maxNumberOfFiles - Maximum number of files allowed to be uploaded
 *   (default: 1)
 * @param props.maxFileSize - Maximum file size in bytes (default: 10MB)
 * @param props.onGetUploadParameters - Function to get upload parameters (method and URL).
 *   Typically used to fetch a presigned URL from the backend server for direct-to-S3
 *   uploads.
 * @param props.onComplete - Callback function called when upload is complete. Typically
 *   used to make post-upload API calls to update server state and set object ACL
 *   policies.
 * @param props.buttonClassName - Optional CSS class name for the button
 * @param props.children - Content to be rendered inside the button
 * @param props.directSelection - Select and upload directly, with progress in the
 *   parent composer instead of a second picker dialog.
 */
export function ObjectUploader({
  maxNumberOfFiles = 1,
  maxFileSize = 10485760, // 10MB default
  allowedFileTypes,
  inputAccept,
  showCameraCapture = false,
  onGetUploadParameters,
  onComplete,
  buttonClassName,
  completionMessage,
  directSelection = false,
  disabled = false,
  onBusyChange,
  children,
}: ObjectUploaderProps) {
  useUiLanguage();
  const [showModal, setShowModal] = useState(false);
  const { toast } = useToast();
  const [retry, setRetry] = useState<{ result?: ObjectUploadResult; message?: string } | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [phase, setPhase] = useState<"uploading" | "preparing">("uploading");
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoCameraInput = useRef<HTMLInputElement>(null);
  const videoCameraInput = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const latest = useRef({ onGetUploadParameters, onComplete, onBusyChange, maxFileSize, maxNumberOfFiles });
  latest.current = { onGetUploadParameters, onComplete, onBusyChange, maxFileSize, maxNumberOfFiles };
  const completing = useRef(false);
  const retryLock = useRef(false);
  const retainedTransfers = useRef(new Map<string, CompletedUploadFile>());

  const setBusy = (value: boolean) => {
    busy.current = value;
    setIsBusy(value);
    latest.current.onBusyChange?.(value);
  };

  const photosOnly = !!allowedFileTypes?.length && allowedFileTypes.every(type =>
    type.startsWith("image/") || /^\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?|avif)$/i.test(type)
  );
  const videosOnly = !!allowedFileTypes?.length && allowedFileTypes.every(type =>
    type.startsWith("video/") || /^\.(mp4|mov|hevc|h265|avi|mkv|3gp|webm|m4v|mpeg|mpg)$/i.test(type)
  );
  const photosAndVideos = !photosOnly && !videosOnly && !!allowedFileTypes?.length &&
    allowedFileTypes.every(type =>
      /^(image|video)\//.test(type) ||
      /^\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?|avif|mp4|mov|hevc|h265|avi|mkv|3gp|webm|m4v|mpeg|mpg)$/i.test(type)
    );
  const uploadTitle = photosOnly ? uiText("Add photos")
    : videosOnly ? uiText("Add videos")
    : photosAndVideos ? uiText("Add photos or videos")
    : uiText("Add files");
  const chooseLabel = photosOnly ? uiText("Choose photos from your device")
    : videosOnly ? uiText("Choose videos from your device")
    : photosAndVideos ? uiText("Choose photos or videos from your device")
    : uiText("Choose files from your device");

  const finishUpload = async (result: ObjectUploadResult) => {
    if (completing.current) return;
    for (const file of result.successful || []) retainedTransfers.current.set(file.id, file);
    // retryAll only reports the files it retried. Keep the successful part of
    // a mixed batch too, so it is attached without transferring it again.
    const completedResult = { ...result, successful: [...retainedTransfers.current.values()] };
    completing.current = true;
    setIsRetrying(true);
    setBusy(true);
    setPhase("preparing");
    try {
      if (result.failed?.length) {
        const failure: unknown = result.failed[0]?.error;
        const message = typeof failure === "string" ? failure
          : failure instanceof Error ? failure.message : undefined;
        setRetry({
          message: typeof message === "string" && !/https?:\/\//i.test(message)
            ? message.slice(0, 300) : undefined,
        });
        return; // Keep all files so retryAll can resume the failed transfer.
      }
      if (!completedResult.successful.length) return;
      await latest.current.onComplete?.(completedResult);
      setRetry(null);
      setShowModal(false);
      // Only discard files after BOTH transfer and profile/media save succeed.
      uppy.cancelAll();
    } catch (error) {
      const message = error instanceof Error && !/https?:\/\//i.test(error.message)
        ? error.message.slice(0, 300) : undefined;
      setRetry({ result: completedResult, message }); // Retry preparation/save, not the transfer.
    } finally {
      completing.current = false;
      retryLock.current = false;
      setIsRetrying(false);
      setBusy(false);
    }
  };
  
  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  };

  const [uppy] = useState<Uppy>(() =>
    new Uppy({
      restrictions: {
        maxNumberOfFiles,
        maxFileSize,
        allowedFileTypes: allowedFileTypes || ['*'], // Use provided types or allow all
      },
      autoProceed: false,
    })
      .use(AwsS3, {
        shouldUseMultipart: false,
        uploadPartBytes: uploadSinglePart,
        getUploadParameters: async (file) => {
          const params = await latest.current.onGetUploadParameters({
            name: file.name || 'file',
            type: file.type || 'application/octet-stream',
            size: file.size || 0,
          });
          return {
            ...params,
            headers: { "Content-Type": file.type || "application/octet-stream", ...params.headers },
          };
        },
      })
      .on("upload", () => {
        setPhase("uploading");
        setUploadProgress(0);
        setBusy(true);
      })
      .on("progress", progress => setUploadProgress(progress))
      .on("cancel-all", () => retainedTransfers.current.clear())
      .on("restriction-failed", (file, error) => {
        console.error("Upload restriction failed:", error);
        
        let errorMessage = "Upload failed";
        let description = error.message;
        
        if (file) {
          const fileSize = formatFileSize(file.size || 0);
          const maxSize = formatFileSize(latest.current.maxFileSize);
          
          if (error.message.includes("exceeds maximum allowed size")) {
            errorMessage = "File too large";
            description = `"${file.name}" is ${fileSize}, but the maximum size is ${maxSize}. Please choose a smaller file.`;
          } else if (error.message.includes("type is not allowed")) {
            errorMessage = "Unsupported file type";
            const fileExt = file.name?.split('.').pop()?.toUpperCase() || "this type";
            description = `${fileExt} files are not supported. Please choose a different file format.`;
          } else if (error.message.includes("maximum number of files")) {
            errorMessage = "Too many files";
            const limit = latest.current.maxNumberOfFiles;
            description = `You can only upload ${limit} file${limit > 1 ? 's' : ''} at a time.`;
          }
        }
        
        toast({
          title: errorMessage,
          description,
          variant: "destructive",
        });
      })
      .on("upload-error", (file, error) => {
        // The completion handler presents a retry action and retains the file.
        // Never log presigned storage URLs or the full upload error payload.
        const status = (error as any)?.source?.status;
        console.warn(`[ObjectUploader] Transfer interrupted; status=${typeof status === "number" ? status : "unknown"}`);
      })
      .on("complete", (result) => {
        void finishUpload(result);
      })
  );

  const retryUpload = () => {
    if (!retry || isBusy || retryLock.current) return;
    retryLock.current = true;
    if (retry.result) {
      void finishUpload(retry.result);
    } else {
      setIsRetrying(true);
      setPhase("uploading");
      setBusy(true);
      void uppy.retryAll().catch(() => {
        retryLock.current = false;
        setIsRetrying(false);
        setBusy(false);
      });
    }
  };

  const handleFilesSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (!files.length || busy.current) return;
    // A replacement selection is deliberate. Until then, retain any
    // failed transfer/completed upload for the inline retry action.
    if (retry) {
      uppy.cancelAll();
      setRetry(null);
    }
    uppy.setOptions({
      restrictions: {
        maxNumberOfFiles, maxFileSize,
        allowedFileTypes: allowedFileTypes || ["*"],
      },
    });
    try {
      uppy.addFiles(files.map(file => ({
        name: file.name, type: file.type, data: file, source: "device",
      })));
    } catch {
      // Restriction failures already produce their own explanation.
      // Unexpected picker errors must not crash the posting dialog.
      if (!uppy.getFiles().length) {
        setRetry({ message: "This selection could not be added. Please choose your file again." });
        return;
      }
    }
    if (!uppy.getFiles().length) return;
    setPhase("uploading");
    setUploadProgress(0);
    setBusy(true);
    void uppy.upload().catch(() => {
      setRetry({ message: "Your upload was interrupted. Your selection is retained; please try again." });
      setBusy(false);
    });
  };

  const resolvedAccept = inputAccept ?? (allowedFileTypes?.filter(type => type !== "*").join(",") || undefined);

  return (
    <div className={directSelection ? "w-full min-w-0 max-w-full" : undefined}>
      <Button
        type="button"
        disabled={disabled || isBusy}
        onClick={() => {
          if (busy.current) return;
          if (directSelection) fileInput.current?.click();
          else setShowModal(true);
        }}
        className={buttonClassName}
      >
        {children}
      </Button>

      {directSelection && showCameraCapture && (
        <div className="mt-2 grid grid-cols-2 gap-2 min-w-0">
          <Button
            type="button"
            variant="outline"
            disabled={disabled || isBusy}
            onClick={() => {
              if (busy.current) return;
              photoCameraInput.current?.click();
            }}
            className="bg-white text-black border-2 border-black hover:bg-gray-50 w-full min-w-0 px-2.5 py-2 h-auto whitespace-normal text-xs sm:text-sm leading-tight"
            data-testid="button-camera-photo"
          >
            <Camera className="w-4 h-4 mr-1.5 shrink-0" />
            <span>{uiText("Take Photo")}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || isBusy}
            onClick={() => {
              if (busy.current) return;
              videoCameraInput.current?.click();
            }}
            className="bg-white text-black border-2 border-black hover:bg-gray-50 w-full min-w-0 px-2.5 py-2 h-auto whitespace-normal text-xs sm:text-sm leading-tight"
            data-testid="button-camera-video"
          >
            <Video className="w-4 h-4 mr-1.5 shrink-0" />
            <span>{uiText("Record Video")}</span>
          </Button>
        </div>
      )}

      {directSelection ? (
        <>
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            aria-label={chooseLabel}
            accept={resolvedAccept}
            multiple={maxNumberOfFiles > 1}
            onChange={handleFilesSelected}
          />
          {showCameraCapture && (
            <>
              <input
                ref={photoCameraInput}
                type="file"
                className="hidden"
                aria-label={uiText("Take Photo")}
                accept="image/*"
                capture="environment"
                onChange={handleFilesSelected}
              />
              <input
                ref={videoCameraInput}
                type="file"
                className="hidden"
                aria-label={uiText("Record Video")}
                accept="video/*"
                capture="environment"
                onChange={handleFilesSelected}
              />
            </>
          )}
          {isBusy && (
            <div role="status" aria-live="polite" className="mt-3 space-y-2 text-sm text-center">
              <p>{phase === "preparing"
                ? uiText(completionMessage || "Preparing your media…")
                : `${uiText("Uploading…")} ${Math.round(uploadProgress)}%`}</p>
              <progress
                aria-label={phase === "preparing" ? uiText("Preparing media") : uiText("Upload progress")}
                max={100}
                value={phase === "uploading" ? uploadProgress : undefined}
                className="h-2 w-full accent-blue-600"
              />
            </div>
          )}
          {retry && !isBusy && (
            <div role="alert" className="mt-3 space-y-2 text-sm">
              <p>{uiText(retry.message || "Your file is retained. Please try again to finish adding it.")}</p>
              <Button type="button" variant="outline" onClick={retryUpload}>
                {uiText("Try again")}
              </Button>
            </div>
          )}
        </>
      ) : (
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent showCancelButton className="max-w-3xl gap-0 overflow-hidden p-0" aria-describedby={undefined}>
          <DialogHeader className="px-4 pt-4 pb-2 pr-12 text-left">
            <DialogTitle>{uploadTitle}</DialogTitle>
          </DialogHeader>
          {isRetrying && (
            <p role="status" aria-live="polite" className="px-4 pb-3 text-sm text-center">
              {completionMessage ? uiText(completionMessage) : uiText("Finishing your upload…")}
            </p>
          )}
          <Dashboard
            uppy={uppy}
            width="100%"
            height="min(650px, calc(100dvh - 8rem))"
            proudlyDisplayPoweredByUppy={false}
            doneButtonHandler={null}
            locale={{
              strings: {
                // Preserve Uppy's clickable placeholders and upload behavior.
                // Avoid desktop-only drag/drop language in every selection mode.
                dropPasteFiles: "%{browseFiles}",
                dropPasteFolders: "%{browseFolders}",
                dropPasteBoth: "%{browseFiles} or %{browseFolders}",
                dropPasteImportFiles: "%{browseFiles}",
                dropPasteImportFolders: "%{browseFolders}",
                dropPasteImportBoth: "%{browseFiles} or %{browseFolders}",
                browseFiles: chooseLabel,
                browseFolders: uiText("Choose a folder from your device"),
                addMoreFiles: uiText("Add more"),
              },
            }}
          />
        </DialogContent>
      </Dialog>
      )}
      <AlertDialog open={!directSelection && retry !== null} onOpenChange={open => { if (!open && !isRetrying) setRetry(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{uiText("Try that again")}</AlertDialogTitle>
            <AlertDialogDescription>
              {retry?.message ? uiText(retry.message) : retry?.result
                ? uiText("Your file uploaded, but the change hasn’t been saved yet. We’ve kept it ready so you can try again.")
                : uiText("Your upload couldn’t be finished yet. We’ve kept your selection so you can try again.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRetrying}>{uiText("Not now")}</AlertDialogCancel>
            <Button
              data-testid="button-retry-upload"
              disabled={isRetrying}
              type="button"
              onClick={retryUpload}
            >
              {isRetrying ? uiText("Trying again…") : uiText("Try again")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}