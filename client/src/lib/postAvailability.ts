import { toast } from "@/hooks/use-toast";

/** Only an explicit missing/inaccessible response establishes unavailability. */
export function isPostUnavailable(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 403 || status === 404 || status === 410 ||
    (error instanceof Error && /^(403|404|410):/.test(error.message));
}

export function showPostUnavailable() {
  toast({ title: "this post is no longer available", duration: 3000 });
}
