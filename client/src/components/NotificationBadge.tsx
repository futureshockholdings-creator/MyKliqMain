import { useState, useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Bell, MessageCircle, Users, Calendar, Heart, MessageSquare, Radio, MapPin, Cake } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import type { Notification } from "@shared/schema";

interface NotificationBadgeProps {
  type?: "all" | "messages" | "friends" | "events" | "likes" | "comments" | "streams" | "meetups" | "birthdays";
  className?: string;
  size?: "sm" | "md" | "lg";
  showCount?: boolean;
  showIcon?: boolean;
  maxCount?: number;
}

const typeIcons = {
  all: Bell,
  messages: MessageCircle,
  friends: Users,
  events: Calendar,
  likes: Heart,
  comments: MessageSquare,
  streams: Radio,
  meetups: MapPin,
  birthdays: Cake,
};

export function NotificationBadge({ 
  type = "all", 
  className, 
  size = "md",
  showCount = true,
  showIcon = true,
  maxCount = 99
}: NotificationBadgeProps) {
  const [isVisible, setIsVisible] = useState(false);

  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ["/api/notifications"],
    refetchInterval: 15000, // Poll every 15 seconds for new notifications
    staleTime: 10000, // Consider data stale after 10 seconds
  });

  // Map badge types to actual notification types
  const getNotificationTypes = (badgeType: string) => {
    switch (badgeType) {
      case "messages": return ["message", "incognito_message"];
      case "friends": return ["friend_request"];
      case "events": return ["event_invite"];
      case "likes": return ["post_like"];
      case "comments": return ["comment", "comment_like"];
      case "streams": return ["live_stream"];
      case "meetups": return ["meetup_invite"];
      case "birthdays": return ["birthday"];
      default: return [];
    }
  };

  // Filter notifications based on badge type
  const filteredNotifications = type === "all" 
    ? notifications.filter((n: Notification) => !n.isRead && n.isVisible)
    : notifications.filter((n: Notification) => !n.isRead && n.isVisible && getNotificationTypes(type).includes(n.type));
  
  const unreadCount = filteredNotifications.length;
  
  // Check if any of the filtered notifications are incognito messages (yellow bubble)
  const hasIncognitoMessages = filteredNotifications.some((n: Notification) => n.type === "incognito_message");
  const hasNotifications = unreadCount > 0;
  

  useEffect(() => {
    if (hasNotifications) {
      setIsVisible(true);
      // Add pulse animation when new notifications arrive
      const timer = setTimeout(() => setIsVisible(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [hasNotifications]);

  if (!hasNotifications && !showIcon) return null;

  const Icon = typeIcons[type];
  const displayCount = unreadCount > maxCount ? `${maxCount}+` : unreadCount.toString();

  const sizeClasses = {
    sm: "h-4 w-4 text-xs",
    md: "h-5 w-5 text-sm", 
    lg: "h-6 w-6 text-base"
  };

  // Standalone pill mode (used in mobile bottom bar & desktop sidebar):
  // render directly with no extra inline-flex wrapper or negative offsets so
  // it aligns identically with the Alerts red bubble and centers the count.
  if (!showIcon) {
    if (!hasNotifications || !showCount) return null;
    return (
      <div
        className={cn(
          "h-5 min-w-5 px-1 rounded-full flex items-center justify-center leading-none font-bold text-[11px] select-none",
          hasIncognitoMessages
            ? "bg-yellow-400 text-black"
            : "bg-destructive text-destructive-foreground",
          isVisible && "animate-bounce",
          className
        )}
        data-testid={`notification-count-${type}`}
      >
        <span className="leading-none">{displayCount}</span>
      </div>
    );
  }

  return (
    <div className="relative inline-flex items-center" data-testid={`notification-badge-${type}`}>
      <Icon 
        className={cn(
          sizeClasses[size],
          hasNotifications ? "text-primary animate-pulse" : "text-muted-foreground",
          className
        )}
      />
      
      {hasNotifications && showCount && (
        <Badge 
          variant={hasIncognitoMessages ? "secondary" : "destructive"}
          className={cn(
            "absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center p-0 px-1 text-[11px] font-bold leading-none",
            hasIncognitoMessages && "!bg-yellow-400 !text-black !border-yellow-400 hover:!bg-yellow-500 [&>*]:!text-black",
            isVisible && "animate-bounce",
            size === "sm" && "h-4 min-w-4 text-[10px]",
            size === "lg" && "h-6 min-w-6 text-xs",
            className
          )}
          data-testid={`notification-count-${type}`}
        >
          {displayCount}
        </Badge>
      )}

      {hasNotifications && (
        <div className={cn(
          "absolute top-0 right-0 h-2 w-2 rounded-full",
          hasIncognitoMessages ? "bg-yellow-400" : "bg-destructive",
          isVisible && "animate-ping"
        )} />
      )}
    </div>
  );
}