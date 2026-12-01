import { useEffect, useRef, useState } from "react";
import { OverlayPortal } from "@/components/ui/overlay-portal";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { X, Check, Trash2, Bell, MessageCircle, Users, Calendar, Heart, MessageSquare, Radio, MapPin, Cake } from "lucide-react";
import { formatRelativeDate, formatDisplayNumber } from "@/i18n/formatting";
import { apiRequest } from "@/lib/queryClient";
import { enterpriseFetch } from "@/lib/enterprise/enterpriseFetch";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { Notification } from "@shared/schema";
import { useLocation } from "wouter";
import { getNotificationTarget } from "@shared/notificationTarget";
import { uiText, useUiLanguage, localizeInterfaceMessage } from "@/i18n/interfaceText";

interface NotificationPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

const typeIcons = {
  message: MessageCircle,
  friend_request: Users,
  event_invite: Calendar,
  post_like: Heart,
  comment: MessageSquare,
  story_view: MessageCircle,
  live_stream: Radio,
  meetup_invite: MapPin,
  birthday: Cake,
};

const priorityColors = {
  low: "text-muted-foreground",
  normal: "text-foreground",
  high: "text-orange-500 dark:text-orange-400",
  urgent: "text-red-500 dark:text-red-400",
};

export function NotificationPanel({ isOpen, onClose }: NotificationPanelProps) {
  useUiLanguage();
  const [, navigate] = useLocation();
  const [selectedTab, setSelectedTab] = useState("all");
  const [deleteConfirmationType, setDeleteConfirmationType] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const openingAlert = useRef<AbortController | null>(null);

  // Closing the panel must also cancel any pending navigation from an alert.
  useEffect(() => {
    if (!isOpen) setDeleteConfirmationType(null);
    return () => {
      openingAlert.current?.abort();
      openingAlert.current = null;
    };
  }, [isOpen]);

  const { data: notifications = [], isLoading } = useQuery<Notification[]>({
    queryKey: ["/api/notifications"],
    enabled: isOpen,
  });

  const markAsReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      await apiRequest("PATCH", `/api/notifications/${notificationId}`, {
        isRead: true,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to mark notification as read",
        variant: "destructive",
      });
    },
  });

  const openNotification = async (notification: Notification) => {
    if (openingAlert.current || !isOpen) return;
    const controller = new AbortController();
    openingAlert.current = controller;
    if (!notification.isRead) markAsReadMutation.mutate(notification.id);
    const showUnavailable = () => toast({
      title: "This post is no longer available.",
      duration: 3000,
    });

    try {
      const target = getNotificationTarget(notification);
      const url = new URL(target, window.location.origin);
      const postId = url.searchParams.get("post");
      const commentId = url.searchParams.get("comment");

      if (url.pathname === "/" && (postId || commentId)) {
        const params = new URLSearchParams(
          commentId ? { commentId } : { postId: postId! },
        );
        // Check current, member-safe availability before closing Alerts. Never
        // trust a cached feed entry: its post may have been deleted since loading.
        const result = await enterpriseFetch<{ items: unknown[] }>(
          `/api/kliq-feed?${params.toString()}`,
          {
            skipCache: true,
            skipDisk: true,
            cache: "no-store",
            priority: "critical",
            signal: controller.signal,
          },
        );
        if (controller.signal.aborted) return;
        if (!result.items?.length) {
          showUnavailable();
          return;
        }
      }

      if (controller.signal.aborted) return;
      onClose();
      navigate(target);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Error && /^(403|404|410):/.test(error.message)) {
        showUnavailable();
      } else {
        toast({
          title: "Unable to open this alert. Please try again.",
          duration: 3000,
        });
      }
      // Keep the panel, selected tab, and underlying page intact on failure.
    } finally {
      if (openingAlert.current === controller) openingAlert.current = null;
    }
  };

  const markAllAsReadMutation = useMutation({
    mutationFn: async (type?: string) => {
      await apiRequest("PATCH", "/api/notifications/mark-all-read", {
        type: type === "all" ? undefined : type,
      });
    },
    onMutate: async (type?: string) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["/api/notifications"] });
      
      // Get current notifications
      const previousNotifications = queryClient.getQueryData<Notification[]>(["/api/notifications"]);
      
      // Optimistically update all notifications as read
      queryClient.setQueryData<Notification[]>(["/api/notifications"], (old) => {
        if (!old) return old;
        return old.map((n) => {
          if (type && type !== "all" && n.type !== type) return n;
          return { ...n, isRead: true };
        });
      });
      
      return { previousNotifications };
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: "All notifications marked as read",
      });
    },
    onError: (_, __, context) => {
      // Rollback on error
      if (context?.previousNotifications) {
        queryClient.setQueryData(["/api/notifications"], context.previousNotifications);
      }
      toast({
        title: "Error",
        description: "Failed to mark notifications as read",
        variant: "destructive",
      });
    },
    // Skip invalidateQueries to prevent refetch from overwriting optimistic update
    // The optimistic update already reflects the correct state
  });


  const deleteAllNotificationsMutation = useMutation({
    mutationFn: async (type?: string) => {
      await apiRequest("DELETE", "/api/notifications/delete-all", {
        type: type === "all" ? undefined : type,
      });
    },
    onMutate: async (type?: string) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["/api/notifications"] });
      
      // Get current notifications
      const previousNotifications = queryClient.getQueryData<Notification[]>(["/api/notifications"]);
      
      // Optimistically remove notifications
      queryClient.setQueryData<Notification[]>(["/api/notifications"], (old) => {
        if (!old) return old;
        if (!type || type === "all") return [];
        return old.filter((n) => n.type !== type);
      });
      
      return { previousNotifications };
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: "All notifications deleted",
      });
    },
    onError: (_, __, context) => {
      // Rollback on error
      if (context?.previousNotifications) {
        queryClient.setQueryData(["/api/notifications"], context.previousNotifications);
      }
      toast({
        title: "Error",
        description: "Failed to delete all notifications",
        variant: "destructive",
      });
    },
    // Skip invalidateQueries to prevent refetch from overwriting optimistic update
    // The optimistic update already reflects the correct state
  });




  const filteredNotifications = notifications.filter((notification: Notification) => {
    if (!notification.isVisible) return false;
    if (selectedTab === "all") return true;
    return notification.type === selectedTab;
  });

  const unreadCount = notifications.filter((n: Notification) => !n.isRead && n.isVisible).length;

  const notificationTabs = [
    { value: "all", label: "All", icon: Bell },
    { value: "message", label: "Messages", icon: MessageCircle },
    { value: "friend_request", label: "Friends", icon: Users },
    { value: "event_invite", label: "Events", icon: Calendar },
    { value: "post_like", label: "Likes", icon: Heart },
    { value: "comment", label: "Comments", icon: MessageSquare },
  ];

  if (!isOpen) return null;

  return (
    <OverlayPortal>
    <div className="fixed inset-0 z-modal bg-black/50 backdrop-blur-sm" data-testid="notification-panel-overlay">
      <div className="fixed right-2 md:right-4 top-2 md:top-4 bottom-16 md:bottom-4 w-[calc(100vw-1rem)] md:w-96 max-w-[calc(100vw-1rem)]">
        <Card className="h-full flex flex-col bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-lg font-semibold text-foreground">
              {uiText("Notifications")}
              {unreadCount > 0 && (
                <Badge variant="destructive" className="ml-2">
                  {formatDisplayNumber(unreadCount)}
                </Badge>
              )}
            </CardTitle>
            <div className="flex items-center space-x-2">
              {unreadCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => markAllAsReadMutation.mutate(selectedTab)}
                  disabled={markAllAsReadMutation.isPending}
                  data-testid="mark-all-read-button"
                >
                  <Check className="h-4 w-4" />
                </Button>
              )}
              {filteredNotifications.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleteConfirmationType(selectedTab)}
                  disabled={deleteAllNotificationsMutation.isPending}
                  aria-label={uiText("Delete notifications")}
                  data-testid="delete-all-notifications-button"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                data-testid="close-notification-panel"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 p-0">
            <Tabs value={selectedTab} onValueChange={setSelectedTab} className="h-full flex flex-col">
              <TabsList className="grid grid-cols-3 w-full px-4 mb-2">
                {notificationTabs.slice(0, 3).map((tab) => {
                  const Icon = tab.icon;
                  const tabCount = notifications.filter((n: Notification) => 
                    n.isVisible && !n.isRead && (tab.value === "all" || n.type === tab.value)
                  ).length;
                  
                  return (
                    <TabsTrigger 
                      key={tab.value} 
                      value={tab.value} 
                      className="text-xs relative"
                      data-testid={`notification-tab-${tab.value}`}
                    >
                      <Icon className="h-3 w-3 mr-1" />
                      {uiText(tab.label)}
                      {tabCount > 0 && (
                        <Badge variant="destructive" className="ml-1 h-4 w-4 p-0 text-[10px] flex items-center justify-center">
                          {formatDisplayNumber(tabCount)}
                        </Badge>
                      )}
                    </TabsTrigger>
                  );
                })}
              </TabsList>



              <ScrollArea className="flex-1 px-4">
                <TabsContent value={selectedTab} className="space-y-2 mt-0">
                  {isLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <div className="text-muted-foreground">{uiText("Loading notifications...")}</div>
                    </div>
                  ) : filteredNotifications.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <Bell className="h-12 w-12 text-muted-foreground mb-2" />
                      <p className="text-muted-foreground">{uiText("No notifications")}</p>
                    </div>
                  ) : (
                    filteredNotifications.map((notification: Notification) => {
                      const Icon = typeIcons[notification.type as keyof typeof typeIcons];
                      return (
                        <Card
                          key={notification.id}
                          className={cn(
                            "transition-colors",
                            notification.actionUrl && "cursor-pointer hover:bg-accent/50",
                            !notification.isRead && "border-primary bg-primary/5"
                          )}
                          data-testid={`notification-item-${notification.id}`}
                          role={notification.actionUrl ? "button" : undefined}
                          tabIndex={notification.actionUrl ? 0 : undefined}
                          onClick={() => openNotification(notification)}
                          onKeyDown={(event) => {
                            if (notification.actionUrl && (event.key === "Enter" || event.key === " ")) {
                              event.preventDefault();
                              openNotification(notification);
                            }
                          }}
                        >
                          <CardContent className="p-3">
                            <div className="flex items-start space-x-3">
                              <div className="flex-shrink-0">
                                {Icon && (
                                  <Icon 
                                    className={cn(
                                      "h-5 w-5",
                                      priorityColors[notification.priority as keyof typeof priorityColors]
                                    )} 
                                  />
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between">
                                  <h4 className={cn(
                                    "text-sm font-medium truncate",
                                    !notification.isRead && "font-semibold"
                                  )}>
                                    {localizeInterfaceMessage(notification.title)}
                                  </h4>
                                  {!notification.isRead && (
                                    <div className="h-2 w-2 bg-primary rounded-full flex-shrink-0" />
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                                  {notification.type === "message" || notification.type === "incognito_message"
                                    ? notification.message
                                    : localizeInterfaceMessage(notification.message)}
                                </p>
                                <p className="text-xs text-muted-foreground mt-1">
                                  {formatRelativeDate(new Date(notification.createdAt || Date.now()), { addSuffix: true })}
                                </p>
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })
                  )}
                </TabsContent>
              </ScrollArea>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
    <AlertDialog
      open={deleteConfirmationType !== null}
      onOpenChange={(open) => {
        if (!open) setDeleteConfirmationType(null);
      }}
    >
      <AlertDialogContent data-testid="delete-notifications-confirmation">
        <AlertDialogHeader>
          <AlertDialogTitle>{uiText("Delete notifications?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {deleteConfirmationType === "all"
              ? uiText("Are you sure you want to delete all notifications? This cannot be undone.")
              : uiText("Are you sure you want to delete all notifications in this category? This cannot be undone.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{uiText("Cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleteAllNotificationsMutation.isPending}
            onClick={() => {
              if (deleteConfirmationType !== null && !deleteAllNotificationsMutation.isPending) {
                deleteAllNotificationsMutation.mutate(deleteConfirmationType);
              }
            }}
            data-testid="confirm-delete-notifications"
          >
            {uiText("Delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </OverlayPortal>
  );
}