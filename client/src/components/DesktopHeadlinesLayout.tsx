import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FilterManager } from "@/components/filter-manager";
import { SportsCarousel } from "@/components/SportsCarousel";
import { TopFriendsBox, type TopFriendEntry } from "@/components/TopFriendsBox";
import { InviteCard } from "@/components/InviteCard";
import { resolveProfileImageUrl } from "@/lib/apiConfig";
import { useNotifications } from "@/hooks/useNotifications";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatDisplayNumber } from "@/i18n/formatting";
import {
  Bell,
  MessageCircle,
  Palette,
  Settings,
  X,
} from "lucide-react";

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px) and (min-height: 501px)";

/**
 * Returns true on desktop web viewports (>= 1024px wide and > 500px tall) so
 * mobile browsers, phone landscape, and PWAs keep their untouched single-column
 * Headlines experience.
 */
export function useIsDesktopWeb(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const update = () => setIsDesktop(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  return isDesktop;
}

interface DesktopHeadlinesMastheadProps {
  firstName?: string | null;
  kliqMemberCount: number;
}

export function DesktopHeadlinesMasthead({
  firstName,
  kliqMemberCount,
}: DesktopHeadlinesMastheadProps) {
  useUiLanguage();

  const formattedDate = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  return (
    <div
      className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card/90 backdrop-blur px-5 py-3.5 shadow-sm"
      data-testid="desktop-headlines-masthead"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-xl font-extrabold tracking-tight text-foreground">
            {firstName
              ? `${uiText("Headlines")} · ${firstName}`
              : uiText("Headlines")}
          </h1>
          <Badge variant="secondary" className="text-xs font-semibold">
            {kliqMemberCount} / 28 {uiText("in your kliq")}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">{formattedDate}</p>
      </div>
    </div>
  );
}

interface DesktopHeadlinesSidebarProps {
  userData: any;
  kliqMemberCount: number;
  friendsList: TopFriendEntry[];
  allSportsUpdates: any[];
  showFeedInviteCard: boolean;
  onDismissInviteCard: () => void;
  filters: any[];
  showFilters: boolean;
  onToggleFilters: () => void;
  onAddFilter: (keyword: string) => void;
  onRemoveFilter: (filterId: string) => void;
}

export function DesktopHeadlinesSidebar({
  userData,
  kliqMemberCount,
  friendsList,
  allSportsUpdates,
  showFeedInviteCard,
  onDismissInviteCard,
  filters,
  showFilters,
  onToggleFilters,
  onAddFilter,
  onRemoveFilter,
}: DesktopHeadlinesSidebarProps) {
  useUiLanguage();
  const { getTotalUnreadCount, getMessageCount } = useNotifications();
  const unreadAlerts = getTotalUnreadCount();
  const unreadMessages = getMessageCount();

  const displayName =
    [userData?.firstName, userData?.lastName].filter(Boolean).join(" ") ||
    userData?.email?.split("@")[0] ||
    uiText("Member");

  return (
    <aside
      className="space-y-5 min-w-0"
      data-testid="desktop-headlines-sidebar"
    >
      {/* Member & Quick Navigation Hub */}
      <Card className="bg-card border-border shadow-sm">
        <CardContent className="p-4 space-y-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar className="w-11 h-11 border-2 border-primary shrink-0">
              <AvatarImage
                src={resolveProfileImageUrl(userData?.profileImageUrl, userData?.updatedAt)}
              />
              <AvatarFallback className="bg-muted text-foreground font-bold">
                {userData?.firstName?.[0] || "U"}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground truncate">{displayName}</p>
              <p className="text-xs text-muted-foreground">
                {kliqMemberCount} / 28 {uiText("friends in your kliq")}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("mykliq:open-notifications"))}
              className="relative flex items-center gap-2 rounded-lg border border-border bg-muted/40 hover:bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-colors text-left"
              data-testid="desktop-box-alerts"
            >
              <Bell className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">{uiText("Alerts")}</span>
              {unreadAlerts > 0 && (
                <span className="ml-auto inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                  {unreadAlerts > 99 ? `${formatDisplayNumber(99)}+` : formatDisplayNumber(unreadAlerts)}
                </span>
              )}
            </button>
            <Link
              href="/messages"
              className="relative flex items-center gap-2 rounded-lg border border-border bg-muted/40 hover:bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-colors"
              data-testid="desktop-box-messages"
            >
              <MessageCircle className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">{uiText("Messages")}</span>
              {unreadMessages > 0 && (
                <span className="ml-auto inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                  {unreadMessages > 99 ? `${formatDisplayNumber(99)}+` : formatDisplayNumber(unreadMessages)}
                </span>
              )}
            </Link>
            <Link
              href="/themes"
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 hover:bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-colors"
              data-testid="desktop-box-themes"
            >
              <Palette className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">{uiText("Themes")}</span>
            </Link>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("mykliq:open-settings"))}
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 hover:bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-colors text-left"
              data-testid="desktop-box-settings"
            >
              <Settings className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">{uiText("Settings")}</span>
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Live Sports Hub (pinned beside the feed on desktop) */}
      {allSportsUpdates.length > 0 && (
        <div className="min-w-0">
          <SportsCarousel updates={allSportsUpdates} />
        </div>
      )}

      {/* Top 3 Friends from the Kliq Pyramid (below sports carousel on desktop) */}
      <TopFriendsBox friends={friendsList} variant="desktop" />

      {/* Kliq Invite Card (shown in the desktop rail when eligible) */}
      {showFeedInviteCard && userData?.inviteCode && userData?.firstName && (
        <Card className="bg-card border-primary/30 shadow-sm relative">
          <CardHeader className="pb-2 pr-10">
            <h3 className="text-sm font-bold text-foreground">
              {uiText("Grow Your Kliq")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {uiText("Share your invite code with close friends.")}
            </p>
            <button
              type="button"
              onClick={onDismissInviteCard}
              aria-label={uiText("Dismiss invite card")}
              className="absolute top-3 right-3 rounded-full p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </CardHeader>
          <CardContent className="pt-0">
            <InviteCard
              firstName={userData.firstName}
              inviteCode={userData.inviteCode}
              kliqClosed={userData.kliqClosed ?? false}
              showNote={false}
            />
          </CardContent>
        </Card>
      )}

      {/* Content Filters */}
      <Card className="bg-card border-border shadow-sm">
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-secondary">🚫</span>
              <span className="text-sm font-semibold text-foreground truncate">
                {uiText("Content Filters")}
              </span>
              <Badge variant="secondary" className="text-xs shrink-0">
                {uiText("{{length}} active", { length: filters.length })}
              </Badge>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={onToggleFilters}
              className="text-xs h-8 shrink-0"
            >
              {showFilters ? uiText("Hide") : uiText("Manage")}
            </Button>
          </div>
          {showFilters && (
            <div className="mt-3">
              <FilterManager
                filters={filters}
                onAddFilter={onAddFilter}
                onRemoveFilter={onRemoveFilter}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </aside>
  );
}
