import { enterpriseFetch } from "./enterprise/enterpriseFetch";

type PreparationResult = {
  status: "busy" | "processing" | "ready" | "failed";
  mediaUrl?: string;
  message?: string;
};

/** Wait on short requests, not a single long-running mobile connection. */
export async function prepareVideoForPlayback(
  videoUploadTicket: string,
  onStatus: (message: string) => void,
): Promise<string> {
  const deadline = Date.now() + 20 * 60 * 1000;
  let first = true;
  let temporaryFailures = 0;
  while (Date.now() < deadline) {
    let result: PreparationResult;
    try {
      result = await enterpriseFetch<PreparationResult>("/api/media/video/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoUploadTicket, retry: first }),
        skipCache: true, skipDisk: true, cache: "no-store", priority: "critical",
      });
      if (result?.status !== "busy") first = false;
      temporaryFailures = 0;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/^(400|401|403|404):/.test(message)) {
        throw new Error("The video upload could not be prepared. Please choose the original file again.");
      }
      if (++temporaryFailures >= 4) {
        throw new Error("Video preparation lost its connection. Your uploaded file is retained; please try again.");
      }
      onStatus("Reconnecting to video preparation…");
      await new Promise(resolve => setTimeout(resolve, 3000));
      continue;
    }
    if (result?.status === "ready" &&
        typeof result.mediaUrl === "string" && result.mediaUrl.startsWith("/objects/compatible-videos/")) {
      return result.mediaUrl;
    }
    if (result?.status === "failed") {
      throw new Error(result.message || "The video could not be prepared. Please try again.");
    }
    if (!result || !["busy", "processing"].includes(result.status)) {
      throw new Error("Video preparation returned an unexpected response. Please try again.");
    }
    onStatus(result.status === "busy"
      ? "Another video is being prepared. Yours will start shortly…"
      : "Preparing your video for playback on iPhone, Android and desktop…");
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  throw new Error("This video is taking longer to prepare. Your uploaded file is retained; please try again.");
}
