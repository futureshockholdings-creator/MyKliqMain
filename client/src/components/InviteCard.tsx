import { Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { getInviteMessage, getInviteUrl, shareInvite } from "@/lib/deviceDetection";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface InviteCardProps {
  firstName: string;
  inviteCode: string;
  kliqClosed?: boolean;
  showNote?: boolean;
}

export function InviteCard({ firstName, inviteCode, kliqClosed, showNote = true }: InviteCardProps) {
  useUiLanguage();
  const { toast } = useToast();
  const inviteUrl = getInviteUrl(inviteCode);

  const copyInviteMessage = async () => {
    try {
      const fullMessage = getInviteMessage(firstName, inviteCode);
      await navigator.clipboard.writeText(fullMessage);
      toast({
        title: uiText("Copied!"),
        description: uiText("VIP invite link and message copied to clipboard"),
      });
    } catch {
      toast({
        title: uiText("Error"),
        description: uiText("Failed to copy invite message"),
        variant: "destructive",
      });
    }
  };

  const handleShareInvite = async () => {
    try {
      const outcome = await shareInvite(firstName, inviteCode);
      if (outcome === "copied") {
        toast({
          title: uiText("Copied!"),
          description: uiText("VIP invite link and message copied to clipboard"),
        });
      }
    } catch {
      toast({
        title: uiText("Error"),
        description: uiText("Failed to share invite message"),
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-3">
      <div className="bg-muted rounded-lg p-3 space-y-3">
        <div className="text-sm text-muted-foreground font-medium" data-testid="text-invite-message">
          {uiText("{{firstName}} wants you to join their Kliq on MyKliq! Use Invite Code {{inviteCode}}", {
            firstName,
            inviteCode,
          })}{" "}
          {'— "MyKliq, MyPeople, MySpace"'}
          <div className="mt-1.5">
            <a
              href={`/invite/${encodeURIComponent(inviteCode)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-blue-700 dark:text-blue-300 underline break-all"
              data-testid="link-vip-invite-preview"
            >
              {inviteUrl}
            </a>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={handleShareInvite}
            className="flex-1 border-2 border-black font-bold gap-1.5"
            style={{ backgroundColor: "#00c853", color: "#000000" }}
            data-testid="button-share-invite"
          >
            <Share2 className="w-4 h-4 text-black" />
            <span>{uiText("Share VIP Invite")}</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={copyInviteMessage}
            className="shrink-0 border-2 border-border bg-card text-card-foreground font-bold gap-1.5"
            data-testid="button-copy-invite"
          >
            <Copy className="w-4 h-4" />
            <span>{uiText("Copy")}</span>
          </Button>
        </div>
      </div>
      {showNote && (
        <p className="text-xs text-card-foreground">
          {kliqClosed
            ? uiText("Your kliq is closed to new members. Existing friends can still use your code but new people cannot join.")
            : uiText("Share your VIP invite link in any messaging app to send a tappable MyKliq invite ticket.")}
        </p>
      )}
    </div>
  );
}
