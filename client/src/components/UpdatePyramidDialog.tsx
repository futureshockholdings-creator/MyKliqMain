import { useRef, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { apiRequest } from "@/lib/queryClient";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { useToast } from "@/hooks/use-toast";
import { uiText } from "@/i18n/interfaceText";

type PyramidFriend = {
  id: string;
  rank: number;
  friend: { id: string; firstName?: string; lastName?: string; profileImageUrl?: string };
};

export function UpdatePyramidDialog({ friends }: { friends: PyramidFriend[] }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PyramidFriend[]>([]);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const client = useQueryClient();
  const { toast } = useToast();

  const move = (from: number, to: number) => {
    setDraft(previous => {
      if (to < 0 || to >= previous.length) return previous;
      const next = [...previous];
      const [friend] = next.splice(from, 1);
      next.splice(to, 0, friend);
      return next;
    });
  };

  const save = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      // apiRequest returns parsed JSON, not a browser Response.
      const saved: { friendIds: string[] } = await apiRequest("PUT", "/api/friends/pyramid-order", {
        friendIds: draft.map(row => row.friend.id),
      });
      await client.cancelQueries({ queryKey: ["/api/friends"] }, { revert: false });
      client.setQueryData<PyramidFriend[]>(["/api/friends"], previous => {
        const rows = previous ?? friends;
        const ranks = new Map(saved.friendIds.map((id, index) => [id, index + 1]));
        return rows.map(row => ({ ...row, rank: ranks.get(row.friend.id) ?? row.rank }))
          .sort((a, b) => a.rank - b.rank);
      });
      setOpen(false);
      setDraft([]);
      toast({ title: uiText("Pyramid updated!") });
      void client.invalidateQueries({ queryKey: ["/api/friends"] })
        .catch(() => console.warn("[Pyramid] Order saved; background refresh unavailable"));
    } catch (error) {
      toast({
        title: uiText("Unable to save pyramid"),
        description: error instanceof Error ? error.message : uiText("Please try again."),
        variant: "destructive",
      });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex justify-center">
        <Button className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={friends.length < 2} onClick={() => {
          setDraft([...friends].sort((a, b) => a.rank - b.rank));
          setOpen(true);
        }}>
          {uiText("Update Pyramid")}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={value => {
        if (inFlight.current) return;
        setOpen(value);
        if (!value) setDraft([]);
      }}>
        <DialogContent className="flex max-h-[85dvh] flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>{uiText("Update Pyramid")}</DialogTitle>
            <DialogDescription>
              {uiText("Use the arrows or choose a position. Changes apply only when you save.")}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto space-y-3" aria-busy={saving}>
            {draft.map((row, index) => {
              const name = [row.friend.firstName, row.friend.lastName].filter(Boolean).join(" ") || uiText("Friend");
              return (
                <div key={row.friend.id} className="flex items-center gap-2 rounded-md border p-2">
                  <Avatar className="h-9 w-9 shrink-0">
                    <AvatarImage src={row.friend.profileImageUrl ? resolveAssetUrl(row.friend.profileImageUrl) : undefined} alt="" />
                    <AvatarFallback>{name.slice(0, 1)}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 break-words text-sm">{name}</span>
                  <select
                    aria-label={`${uiText("Position")}: ${name}`}
                    className="min-h-11 rounded-md border bg-background px-1 text-foreground"
                    value={index}
                    disabled={saving}
                    onChange={event => move(index, Number(event.target.value))}
                  >
                    {draft.map((_, position) => <option key={position} value={position}>{position + 1}</option>)}
                  </select>
                  <div className="flex shrink-0 flex-col">
                    <Button variant="ghost" className="h-11 w-11 p-0" disabled={saving || index === 0}
                      aria-label={`${uiText("Move up")}: ${name}`} onClick={() => move(index, index - 1)}>
                      <ArrowUp className="h-5 w-5" />
                    </Button>
                    <Button variant="ghost" className="h-11 w-11 p-0" disabled={saving || index === draft.length - 1}
                      aria-label={`${uiText("Move down")}: ${name}`} onClick={() => move(index, index + 1)}>
                      <ArrowDown className="h-5 w-5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex shrink-0 justify-end gap-2">
            <Button variant="outline" disabled={saving} onClick={() => { setOpen(false); setDraft([]); }}>
              {uiText("Cancel")}
            </Button>
            <Button disabled={saving} onClick={save}>{uiText(saving ? "Saving..." : "Save")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
