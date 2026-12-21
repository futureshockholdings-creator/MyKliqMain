import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { BorderedAvatar } from "@/components/BorderedAvatar";
import { resolveProfileImageUrl } from "@/lib/apiConfig";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { Crown } from "lucide-react";

export interface TopFriendEntry {
  id: string;
  friendId: string;
  rank?: number | null;
  friend?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    profileImageUrl?: string | null;
    updatedAt?: string | Date | null;
    equippedBorder?: {
      imageUrl?: string | null;
      name?: string | null;
    } | null;
  } | null;
}

interface TopFriendsBoxProps {
  friends: TopFriendEntry[];
  variant?: "mobile" | "desktop";
}

export function TopFriendsBox({ friends, variant = "mobile" }: TopFriendsBoxProps) {
  useUiLanguage();
  const isMobile = variant === "mobile";

  const topThree = [...friends]
    .filter((entry) => entry?.friend?.id)
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
    .slice(0, 3);

  if (topThree.length === 0) return null;

  return (
    <Card
      className="bg-card border-border shadow-sm"
      data-testid="top-friends-box"
    >
      <CardContent className="p-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5 min-w-0">
            <Crown className="w-4 h-4 text-primary shrink-0" />
            <h3 className="text-sm font-bold text-foreground truncate">
              {uiText("Top Friends")}
            </h3>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          {topThree.map((entry, idx) => {
            const friend = entry.friend!;
            const displayName =
              friend.firstName?.trim() ||
              friend.email?.split("@")[0] ||
              uiText("Friend");
            const initials =
              `${friend.firstName?.[0] || ""}${friend.lastName?.[0] || ""}`.toUpperCase() ||
              displayName[0]?.toUpperCase() ||
              "?";

            return (
              <Link
                key={friend.id}
                href={`/user/${friend.id}`}
                className="flex flex-col items-center gap-1.5 rounded-lg p-1.5 hover:bg-muted/60 transition-colors min-w-0"
                data-testid={`top-friend-${idx + 1}`}
              >
                <div className="relative">
                  <BorderedAvatar
                    src={resolveProfileImageUrl(friend.profileImageUrl, friend.updatedAt)}
                    alt={displayName}
                    fallback={initials}
                    borderImageUrl={friend.equippedBorder?.imageUrl}
                    borderName={friend.equippedBorder?.name}
                    size={isMobile ? "lg" : "feed"}
                  />
                  <span
                    className={
                      isMobile
                        ? "absolute -bottom-1 -right-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold leading-none text-primary-foreground shadow"
                        : "absolute -bottom-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground shadow"
                    }
                  >
                    {idx + 1}
                  </span>
                </div>
                <span
                  className={
                    isMobile
                      ? "text-sm font-medium text-foreground truncate max-w-full text-center"
                      : "text-xs font-medium text-foreground truncate max-w-full text-center"
                  }
                >
                  {displayName}
                </span>
              </Link>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
