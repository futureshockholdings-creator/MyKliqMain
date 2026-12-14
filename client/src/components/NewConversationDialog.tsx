import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, MessageCircle, Search } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface KliqFriend {
  id: string;
  rank: number;
  friend: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    profileImageUrl?: string | null;
  };
}

export function NewConversationDialog() {
  useUiLanguage();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data: friends = [], isPending, isError, refetch, isFetching } = useQuery<KliqFriend[]>({
    queryKey: ["/api/friends"],
    enabled: open,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const getName = (friend: KliqFriend["friend"]) =>
    [friend.firstName, friend.lastName].filter(Boolean).join(" ") || uiText("Kliq member");
  const query = search.trim().toLocaleLowerCase();
  const visibleFriends = [...friends]
    .sort((a, b) => a.rank - b.rank)
    .filter(({ friend }) => getName(friend).toLocaleLowerCase().includes(query));

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setSearch("");
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          className="max-w-full h-auto min-h-10 whitespace-normal bg-primary text-primary-foreground hover:bg-primary/90"
          data-testid="button-new-conversation"
        >
          <MessageCircle className="mr-2 h-4 w-4 shrink-0" />
          {uiText("New Conversation")}
        </Button>
      </DialogTrigger>
      <DialogContent showCancelButton className="flex max-h-[80dvh] flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{uiText("New Conversation")}</DialogTitle>
          <DialogDescription>
            {uiText("Choose a member of your kliq to start a conversation.")}
          </DialogDescription>
        </DialogHeader>
        <div className="relative shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          <Input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder={uiText("Search members...")}
            aria-label={uiText("Search members")}
            className="bg-white pl-10 text-black"
            data-testid="input-search-conversation-members"
          />
        </div>
        <div className="min-h-0 overflow-y-auto">
          {isPending ? (
            <div className="flex items-center justify-center gap-2 py-8" role="status">
              <Loader2 className="h-4 w-4 animate-spin" />
              {uiText("Loading kliq members...")}
            </div>
          ) : isError ? (
            <div className="space-y-3 py-6 text-center">
              <p>{uiText("Unable to load your kliq members.")}</p>
              <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                {uiText("Try again")}
              </Button>
            </div>
          ) : friends.length === 0 ? (
            <div className="space-y-3 py-6 text-center">
              <p>{uiText("Add members to your kliq to start a conversation.")}</p>
              <Button asChild variant="outline">
                <Link href="/kliq" onClick={() => handleOpenChange(false)}>
                  {uiText("MyKliq")}
                </Link>
              </Button>
            </div>
          ) : visibleFriends.length === 0 ? (
            <p className="py-6 text-center">{uiText("No matching members found.")}</p>
          ) : (
            <div className="space-y-1">
              {visibleFriends.map(({ friend }) => (
                <Link
                  key={friend.id}
                  href={`/messages/${encodeURIComponent(friend.id)}`}
                  onClick={() => handleOpenChange(false)}
                  className="flex min-h-14 items-center gap-3 rounded-md border border-transparent p-2 text-card-foreground hover:border-border hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  data-testid={`link-new-conversation-${friend.id}`}
                >
                  <Avatar className="h-10 w-10 shrink-0">
                    <AvatarImage src={resolveAssetUrl(friend.profileImageUrl)} />
                    <AvatarFallback className="bg-primary text-primary-foreground">
                      {[friend.firstName?.[0], friend.lastName?.[0]].filter(Boolean).join("") || "U"}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 break-words font-medium">{getName(friend)}</span>
                  <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
